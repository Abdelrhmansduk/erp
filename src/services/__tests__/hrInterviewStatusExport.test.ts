import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import {
  createInitialInterviewStage,
  exportStageSegmentedByStatusWorkbookXlsx,
  mapInterviewCandidatesForUniversalExport,
  resolveCandidatesForStatusExport,
  scheduleInterviewsByTotalDuration,
  type HrInterviewCandidateRow,
} from '../hrInterviewSchedulerEngine';
import { SECTION_CONFIGS } from '../exportService';
import { isMonetaryColumnHeader } from '../excelThemeEngine';

function makeCandidate(
  idx: number,
  status: 'qualified' | 'waitlist' | 'rejected' | 'pending',
  sent = false,
  hasCv = false,
  score?: number
): HrInterviewCandidateRow {
  return {
    id: `cand-${idx}`,
    orderIndex: idx,
    candidateName: `Candidate ${idx}`,
    phone: `+9665000000${String(idx).padStart(2, '0')}`,
    email: `cand${idx}@example.com`,
    jobTitle: 'مطور برمجيات',
    department: 'التقنية',
    nationality: 'SA',
    nationalId: '',
    location: 'المقر الرئيسي — الرياض',
    interviewer: 'لجنة الموارد البشرية',
    notes: '',
    included: true,
    qualificationStatus: status,
    cvStorageId: hasCv ? `cv-${idx}` : undefined,
    cvFileName: hasCv ? `cv_${idx}.pdf` : undefined,
    evaluationScore: score,
    slotDurationMinutes: 6,
    startTime24: '14:00',
    endTime24: '14:06',
    startTimeAr: '02:00 مساءً',
    endTimeAr: '02:06 مساءً',
    exactArrivalTime24: '13:55',
    exactArrivalTimeAr: '01:55 مساءً',
    exactArrivalTimeEn: '01:55 PM',
    whatsappStatus: sent ? 'sent' : 'idle',
    emailStatus: 'idle',
  };
}

describe('HR Interview Scheduler Universal Format & Status-Matched Export', () => {
  const stage = createInitialInterviewStage();
  const rawPool: HrInterviewCandidateRow[] = [
    ...Array.from({ length: 13 }, (_, i) => makeCandidate(i + 1, 'qualified', true, i < 5, 88)),
    ...Array.from({ length: 45 }, (_, i) => makeCandidate(i + 14, 'rejected', false, false)),
  ];
  const scheduled = scheduleInterviewsByTotalDuration(rawPool, stage.config).candidates;

  it('matches active filtered view (e.g. 13 qualified out of 58) automatically on MATCH_ACTIVE_VIEW', () => {
    const visibleQualified = scheduled.filter((c) => c.qualificationStatus === 'qualified');
    const res = resolveCandidatesForStatusExport({
      scope: 'MATCH_ACTIVE_VIEW',
      scheduledCandidates: scheduled,
      visibleCandidates: visibleQualified,
      activeFilterSummaryAr: 'المتأهلون (13)',
    });

    expect(res.rows).toHaveLength(13);
    expect(res.rows.every((r) => r.qualificationStatus === 'qualified')).toBe(true);
    expect(res.statusBadgeAr).toBe('المتأهلون (13)');

    // Checkbox selection overrides cleanly when specific rows are checked
    const selectedSet = new Set([scheduled[0].id, scheduled[1].id]);
    const selRes = resolveCandidatesForStatusExport({
      scope: 'MATCH_ACTIVE_VIEW',
      scheduledCandidates: scheduled,
      visibleCandidates: visibleQualified,
      selectedRowIds: selectedSet,
    });
    expect(selRes.rows).toHaveLength(2);
    expect(selRes.statusBadgeAr).toContain('المرشحون المحددون (2)');
  });

  it('filters accurately by explicit qualification, delivery, CV, and evaluation statuses', () => {
    expect(
      resolveCandidatesForStatusExport({
        scope: 'REJECTED',
        scheduledCandidates: scheduled,
        visibleCandidates: scheduled,
      }).rows
    ).toHaveLength(45);

    expect(
      resolveCandidatesForStatusExport({
        scope: 'SENT_ANY',
        scheduledCandidates: scheduled,
        visibleCandidates: scheduled,
      }).rows
    ).toHaveLength(13);

    expect(
      resolveCandidatesForStatusExport({
        scope: 'NOT_SENT',
        scheduledCandidates: scheduled,
        visibleCandidates: scheduled,
      }).rows
    ).toHaveLength(45);

    expect(
      resolveCandidatesForStatusExport({
        scope: 'WITH_CV',
        scheduledCandidates: scheduled,
        visibleCandidates: scheduled,
      }).rows
    ).toHaveLength(5);

    expect(
      resolveCandidatesForStatusExport({
        scope: 'EVALUATED',
        scheduledCandidates: scheduled,
        visibleCandidates: scheduled,
      }).rows
    ).toHaveLength(13);
  });

  it('maps status-matched rows into SECTION_CONFIGS.hr_interview_schedule for all 12 export formats', () => {
    const qualifiedOnly = scheduled.filter((c) => c.qualificationStatus === 'qualified');
    const universalRows = mapInterviewCandidatesForUniversalExport(
      qualifiedOnly,
      stage.config,
      stage.stageNameAr
    );
    expect(universalRows).toHaveLength(13);

    const cfg = SECTION_CONFIGS.hr_interview_schedule;
    expect(cfg).toBeDefined();
    const mappedFirst = cfg.dataMapper(universalRows[0]);
    expect(mappedFirst[0]).toBe(1); // orderIndex without duplicate م column
    expect(mappedFirst).toContain('متأهل للمرحلة التالية');
    expect(mappedFirst).toContain('88%');
    expect(mappedFirst).toContain('تم الإرسال');

    // Non-monetary columns NEVER get the Saudi Riyal symbol (⃁), while financial columns DO
    expect(isMonetaryColumnHeader('#')).toBe(false);
    expect(isMonetaryColumnHeader('م')).toBe(false);
    expect(isMonetaryColumnHeader('رقم الترتيب')).toBe(false);
    expect(isMonetaryColumnHeader('المدة (دقيقة)')).toBe(false);
    expect(isMonetaryColumnHeader('الأيام المتبقية')).toBe(false);
    expect(isMonetaryColumnHeader('النقرات')).toBe(false);
    expect(isMonetaryColumnHeader('قيمة العقد (⃁)')).toBe(true);
    expect(isMonetaryColumnHeader('الراتب الأساسي')).toBe(true);
    expect(isMonetaryColumnHeader('المبلغ المالي')).toBe(true);
  });

  it('builds a multi-sheet XLSX workbook with dedicated sheets per status and zero currency styles on order/duration', () => {
    const bytes = exportStageSegmentedByStatusWorkbookXlsx(
      scheduled,
      stage.config,
      'مجموعة خالد السليم',
      'HQ',
      stage.stageNameAr
    );
    expect(bytes.byteLength).toBeGreaterThan(500);
    const wb = XLSX.read(bytes, { type: 'array' });
    expect(wb.SheetNames.some((n) => n.includes('المتأهلون_13'))).toBe(true);
    expect(wb.SheetNames.some((n) => n.includes('المستبعدون_45'))).toBe(true);
    expect(wb.SheetNames.some((n) => n.includes('كامل_المرحلة_58'))).toBe(true);

    // Inspect raw OpenXML sheet1.xml to ensure SAMA currency styles (s="7" or s="8") are NOT applied to interview schedule cells
    const cfb = (XLSX as unknown as { CFB: { read: (b: Uint8Array, o: { type: string }) => unknown; find: (c: unknown, p: string) => { content: Uint8Array } | null } }).CFB.read(bytes, { type: 'array' });
    const s1 = (XLSX as unknown as { CFB: { find: (c: unknown, p: string) => { content: Uint8Array } | null } }).CFB.find(cfb, 'Root Entry/xl/worksheets/sheet1.xml');
    const s1Xml = new TextDecoder().decode(s1!.content);
    expect(s1Xml).not.toMatch(/s="[78]"/);
  });

  it('supports SELECTED_ONLY export scope and sequential 1..N renumbering for standalone selected export', () => {
    const pickedIds = new Set([scheduled[2].id, scheduled[15].id]);
    const res = resolveCandidatesForStatusExport({
      scope: 'SELECTED_ONLY',
      scheduledCandidates: scheduled,
      visibleCandidates: scheduled.slice(0, 5),
      selectedRowIds: pickedIds,
    });

    expect(res.rows).toHaveLength(2);
    expect(res.rows.map((r) => r.id)).toEqual([scheduled[2].id, scheduled[15].id]);
    expect(res.statusBadgeAr).toContain('2');

    // Original numbering keeps 3 and 16; sequential renumbering maps them to 1 and 2
    const keepOriginal = mapInterviewCandidatesForUniversalExport(
      res.rows,
      stage.config,
      stage.stageNameAr,
      { renumberSequentially: false }
    );
    expect(keepOriginal.map((r) => r.orderIndex)).toEqual([3, 16]);

    const renumbered = mapInterviewCandidatesForUniversalExport(
      res.rows,
      stage.config,
      stage.stageNameAr,
      { renumberSequentially: true }
    );
    expect(renumbered.map((r) => r.orderIndex)).toEqual([1, 2]);
  });
});
