/**
 * HR Action Undo & Redo Stack Service
 * ===================================
 * Tracks reversible HR employee operations (Delete, Bulk Delete, Create, Update,
 * Promote, Restore from Recycle Bin, Bulk Restore, and Sub-record Delete) so HR
 * administrators can immediately reverse (`التراجع عن الإجراء` / Ctrl+Z) or
 * re-apply (`إعادة الإجراء` / Ctrl+Y) actions with complete data fidelity.
 */

import {
  cryptoRandomInt,
  decryptStoragePayload,
  encryptStoragePayload,
} from '../utils/securitySanitizers';
import type { RecycleBinEntry } from './quickShareService';

const HR_UNDO_STACK_KEY = 'ALSULAIM_HR_ACTION_UNDO_STACK_V1';
const HR_REDO_STACK_KEY = 'ALSULAIM_HR_ACTION_REDO_STACK_V1';
const MAX_ACTION_HISTORY = 30;

export type HrReversibleActionKind =
  | 'DELETE_EMPLOYEE'
  | 'BULK_DELETE_EMPLOYEES'
  | 'CREATE_EMPLOYEE'
  | 'UPDATE_EMPLOYEE'
  | 'PROMOTE_EMPLOYEE'
  | 'RESTORE_EMPLOYEE'
  | 'BULK_RESTORE_EMPLOYEES'
  | 'DELETE_SUB_RECORD';

export interface HrDeletedEmployeeBundle {
  employee: Record<string, any>;
  recycleEntry: RecycleBinEntry;
}

export interface HrReversibleAction {
  actionId: string;
  kind: HrReversibleActionKind;
  labelAr: string;
  summaryAr: string;
  createdAt: string;
  actorName?: string;
  companyId?: string;
  /** Single employee delete / restore */
  deletedBundle?: HrDeletedEmployeeBundle;
  /** Bulk employee delete / restore */
  deletedBundles?: HrDeletedEmployeeBundle[];
  /** Newly created employee snapshot */
  createdEmployee?: Record<string, any>;
  /** Before & after employee snapshots for edit / promotion */
  beforeEmployee?: Record<string, any>;
  afterEmployee?: Record<string, any>;
  /** Promotion record created alongside PROMOTE_EMPLOYEE */
  promotionRecord?: Record<string, any>;
  /** Sub-record (leave, advance, sanction, permission, reward, promotion) soft-delete */
  subRecordBundle?: {
    tableName: string;
    record: Record<string, any>;
    recordTitle: string;
    recycleEntry: RecycleBinEntry;
  };
}

function readActionStack(storageKey: string): HrReversibleAction[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = decryptStoragePayload(localStorage.getItem(storageKey));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as HrReversibleAction[]) : [];
  } catch {
    return [];
  }
}

function writeActionStack(storageKey: string, items: HrReversibleAction[]): void {
  const capped = items.slice(0, MAX_ACTION_HISTORY);
  try {
    if (typeof localStorage !== 'undefined') {
      if (capped.length === 0) {
        localStorage.removeItem(storageKey);
      } else {
        localStorage.setItem(storageKey, encryptStoragePayload(JSON.stringify(capped)));
      }
    }
  } catch {
    // ignore storage quota
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('erp-hr-undo-stack-changed'));
  }
}

export function listHrUndoActions(): HrReversibleAction[] {
  return readActionStack(HR_UNDO_STACK_KEY);
}

export function listHrRedoActions(): HrReversibleAction[] {
  return readActionStack(HR_REDO_STACK_KEY);
}

export function peekLastHrUndoAction(): HrReversibleAction | null {
  const stack = readActionStack(HR_UNDO_STACK_KEY);
  return stack[0] || null;
}

export function peekLastHrRedoAction(): HrReversibleAction | null {
  const stack = readActionStack(HR_REDO_STACK_KEY);
  return stack[0] || null;
}

export function recordHrReversibleAction(
  input: Omit<HrReversibleAction, 'actionId' | 'createdAt'>
): HrReversibleAction {
  const entry: HrReversibleAction = {
    ...input,
    actionId: `HR-ACT-${Date.now()}-${cryptoRandomInt(1000, 9999)}`,
    createdAt: new Date().toISOString(),
  };
  const currentUndo = readActionStack(HR_UNDO_STACK_KEY);
  writeActionStack(HR_UNDO_STACK_KEY, [entry, ...currentUndo]);
  // Recording a fresh user action invalidates stale redo branch
  writeActionStack(HR_REDO_STACK_KEY, []);
  return entry;
}

export function popHrUndoAction(): HrReversibleAction | null {
  const stack = readActionStack(HR_UNDO_STACK_KEY);
  if (stack.length === 0) return null;
  const [top, ...rest] = stack;
  writeActionStack(HR_UNDO_STACK_KEY, rest);
  return top;
}

export function pushHrUndoActionDirect(action: HrReversibleAction): void {
  const stack = readActionStack(HR_UNDO_STACK_KEY).filter((a) => a.actionId !== action.actionId);
  writeActionStack(HR_UNDO_STACK_KEY, [action, ...stack]);
}

export function pushHrRedoAction(action: HrReversibleAction): void {
  const stack = readActionStack(HR_REDO_STACK_KEY).filter((a) => a.actionId !== action.actionId);
  writeActionStack(HR_REDO_STACK_KEY, [action, ...stack]);
}

export function popHrRedoAction(): HrReversibleAction | null {
  const stack = readActionStack(HR_REDO_STACK_KEY);
  if (stack.length === 0) return null;
  const [top, ...rest] = stack;
  writeActionStack(HR_REDO_STACK_KEY, rest);
  return top;
}

export function clearHrUndoRedoStacks(): void {
  writeActionStack(HR_UNDO_STACK_KEY, []);
  writeActionStack(HR_REDO_STACK_KEY, []);
}
