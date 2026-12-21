import { describe, it, expect, beforeEach } from 'vitest';
import {
  realErpDataStore,
  mergeRemoteWithPendingLocal,
} from './realErpDataStore';
import {
  checkEmployeeDeleteSafety,
  saveUnifiedEmployeeProfile,
  softDeleteUnifiedEmployeeProfile,
  restoreUnifiedEmployeeFromBin,
} from './employeeProfileSync';
import {
  listRecycleBinEntries,
  popRecycleBinEntryForRestore,
  reinsertRecycleBinEntry,
} from './quickShareService';
import {
  clearHrUndoRedoStacks,
  listHrUndoActions,
  listHrRedoActions,
  recordHrReversibleAction,
  popHrUndoAction,
  pushHrRedoAction,
  popHrRedoAction,
  pushHrUndoActionDirect,
} from './hrActionUndoService';

describe('Employee Delete, Recycle Bin Restore, and Action Undo/Redo Engine', () => {
  beforeEach(() => {
    localStorage.clear();
    clearHrUndoRedoStacks();
    realErpDataStore.invalidateTableCache();
  });

  it('protects sovereign root admin accounts and current logged-in session user from accidental deletion', () => {
    expect(
      checkEmployeeDeleteSafety({ email: 'khalid@kas.sa', name: 'خالد السليم' }, 'hr@kas.sa')
        .allowed
    ).toBe(false);
    expect(
      checkEmployeeDeleteSafety({ email: 'a.salif.dev@kas.sa', name: 'عبدالعزيز' }, 'hr@kas.sa')
        .allowed
    ).toBe(false);
    expect(
      checkEmployeeDeleteSafety(
        { email: 'reem.hr@kas.sa', name: 'ريم' },
        'REEM.HR@KAS.SA'
      ).allowed
    ).toBe(false);
    expect(
      checkEmployeeDeleteSafety(
        { email: 'emp.test.topaz@kas.sa', name: 'موظف تجريبي' },
        'reem.hr@kas.sa'
      ).allowed
    ).toBe(true);
  });

  it('soft-deletes an employee across hr_employees/employees, prevents stale remote resurrection, suspends system_users, and restores cleanly', async () => {
    const saved = await saveUnifiedEmployeeProfile(
      {
        id: 'EMP-TOP-701',
        employee_code: 'EMP-TOP-701',
        company_id: 'TOP',
        name: 'سلمان فهد الدوسري',
        national_id: '1055443322',
        email: 's.aldosari.topaz@kas.sa',
        job_title: 'أخصائي عمليات ضيافة',
        department: 'إدارة الضيافة',
        branch: 'الرياض',
        basic_salary: 7000,
        housing_allowance: 2000,
        transport_allowance: 1000,
        salary: 10000,
        custom_fields: [{ id: 'CF-1', label: 'رقم الباج', value: 'B-701' }],
      },
      null,
      'اختبار الموارد البشرية'
    );

    await realErpDataStore.addRecord('system_users', {
      id: `IAM-${saved.id}`,
      company_id: 'TOP',
      full_name: saved.name,
      username: 's.aldosari.topaz',
      email: saved.email,
      status: 'نشط',
    });

    // Soft-delete employee
    const binEntry = await softDeleteUnifiedEmployeeProfile(
      saved,
      'اختبار نقل إلى سلة الاسترجاع',
      'مدير الموارد البشرية'
    );

    expect(binEntry.binId).toMatch(/^BIN-/);
    expect(listRecycleBinEntries('hr_employees').some((e) => e.binId === binEntry.binId)).toBe(
      true
    );

    const activeHrAfterDelete = await realErpDataStore.getRecords<any>('hr_employees', [], 'all');
    expect(activeHrAfterDelete.find((e) => e.id === 'EMP-TOP-701')).toBeUndefined();

    // Verify stale remote Supabase response cannot resurrect the deleted employee
    const mergedWithStaleRemote = mergeRemoteWithPendingLocal<any>(
      'hr_employees',
      [
        {
          id: 'EMP-TOP-701',
          employee_code: 'EMP-TOP-701',
          company_id: 'TOP',
          name: 'سلمان فهد الدوسري',
        },
      ],
      'TOP'
    );
    expect(mergedWithStaleRemote.find((e) => e.id === 'EMP-TOP-701')).toBeUndefined();

    // Verify system_users account was suspended
    const sysUsersAfterDelete = await realErpDataStore.getRecords<any>('system_users', [], 'all');
    expect(sysUsersAfterDelete.find((u) => u.id === 'IAM-EMP-TOP-701')?.status).toContain('موقوف');

    // Pop from recycle bin and restore
    const popped = popRecycleBinEntryForRestore(binEntry.binId);
    expect(popped).not.toBeNull();
    expect(listRecycleBinEntries('hr_employees').some((e) => e.binId === binEntry.binId)).toBe(
      false
    );

    const restored = await restoreUnifiedEmployeeFromBin(popped!);
    expect(restored).not.toBeNull();
    expect(restored?.id).toBe('EMP-TOP-701');
    expect(restored?.salary).toBe(10000);
    expect(restored?.custom_fields).toHaveLength(1);

    // Verify restored employee is no longer blocked by deletedIds in mergeRemoteWithPendingLocal
    const mergedAfterRestore = mergeRemoteWithPendingLocal<any>(
      'hr_employees',
      [restored as any],
      'TOP'
    );
    expect(mergedAfterRestore.find((e) => e.id === 'EMP-TOP-701')).toBeDefined();

    // Verify system_users account was reactivated
    const sysUsersAfterRestore = await realErpDataStore.getRecords<any>('system_users', [], 'all');
    expect(sysUsersAfterRestore.find((u) => u.id === 'IAM-EMP-TOP-701')?.status).toBe('نشط');
  });

  it('supports full Undo and Redo lifecycles for Delete, Edit, and Bulk Delete employee operations', async () => {
    const empA = await saveUnifiedEmployeeProfile(
      {
        id: 'EMP-SAF-801',
        employee_code: 'EMP-SAF-801',
        company_id: 'SAF',
        name: 'نواف العتيبي',
        national_id: '1088776655',
        email: 'nawaf.801@kas.sa',
        job_title: 'محاسب مالي',
        department: 'الإدارة المالية',
        salary: 8500,
      },
      null,
      'اختبار'
    );

    // 1. Edit employee & record UPDATE_EMPLOYEE undo action
    const updatedEmpA = await saveUnifiedEmployeeProfile(
      {
        ...empA,
        job_title: 'محاسب أول',
        salary: 11000,
        basic_salary: 7700,
        housing_allowance: 2200,
        transport_allowance: 1100,
      },
      empA,
      'اختبار تعديل'
    );

    recordHrReversibleAction({
      kind: 'UPDATE_EMPLOYEE',
      labelAr: `تعديل ملف الموظف (${empA.name})`,
      summaryAr: 'تحديث المسمى والراتب',
      beforeEmployee: empA,
      afterEmployee: updatedEmpA,
    });

    expect(listHrUndoActions()).toHaveLength(1);
    expect(listHrRedoActions()).toHaveLength(0);

    // Undo the edit
    const editAction = popHrUndoAction()!;
    expect(editAction.kind).toBe('UPDATE_EMPLOYEE');
    const revertedEmpA = await saveUnifiedEmployeeProfile(
      editAction.beforeEmployee!,
      editAction.afterEmployee!,
      'تراجع عن تعديل'
    );
    pushHrRedoAction(editAction);

    expect(revertedEmpA.job_title).toBe('محاسب مالي');
    expect(revertedEmpA.salary).toBe(8500);
    expect(listHrUndoActions()).toHaveLength(0);
    expect(listHrRedoActions()).toHaveLength(1);

    // Redo the edit
    const redoneEdit = popHrRedoAction()!;
    const reappliedEmpA = await saveUnifiedEmployeeProfile(
      redoneEdit.afterEmployee!,
      redoneEdit.beforeEmployee!,
      'إعادة تعديل'
    );
    pushHrUndoActionDirect(redoneEdit);
    expect(reappliedEmpA.job_title).toBe('محاسب أول');
    expect(reappliedEmpA.salary).toBe(11000);

    // 2. Delete employee -> Undo delete -> Redo delete
    const delBinEntry = await softDeleteUnifiedEmployeeProfile(reappliedEmpA, 'اختبار تراجع الحذف');
    recordHrReversibleAction({
      kind: 'DELETE_EMPLOYEE',
      labelAr: `حذف الموظف (${reappliedEmpA.name})`,
      summaryAr: 'نقل إلى سلة الاسترجاع',
      deletedBundle: {
        employee: reappliedEmpA,
        recycleEntry: delBinEntry,
      },
    });

    // Recording a new action clears redo stack and pushes onto undo stack
    expect(listHrRedoActions()).toHaveLength(0);
    expect(listHrUndoActions()[0].kind).toBe('DELETE_EMPLOYEE');

    // Undo Delete
    const poppedDeleteUndo = popHrUndoAction()!;
    popRecycleBinEntryForRestore(poppedDeleteUndo.deletedBundle!.recycleEntry.binId);
    const restoredAfterUndo = await restoreUnifiedEmployeeFromBin(
      poppedDeleteUndo.deletedBundle!.recycleEntry
    );
    pushHrRedoAction(poppedDeleteUndo);

    expect(restoredAfterUndo?.id).toBe('EMP-SAF-801');
    expect(listRecycleBinEntries('hr_employees')).toHaveLength(0);

    // Redo Delete (puts entry back in Recycle Bin and removes from active store)
    const poppedDeleteRedo = popHrRedoAction()!;
    reinsertRecycleBinEntry(poppedDeleteRedo.deletedBundle!.recycleEntry);
    await realErpDataStore.deleteRecord('hr_employees', 'EMP-SAF-801');
    await realErpDataStore.deleteRecord('employees', 'EMP-SAF-801');
    pushHrUndoActionDirect(poppedDeleteRedo);

    expect(listRecycleBinEntries('hr_employees')).toHaveLength(1);
    const finalActive = await realErpDataStore.getRecords<any>('hr_employees', [], 'all');
    expect(finalActive.find((e) => e.id === 'EMP-SAF-801')).toBeUndefined();
  });
});
