import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  Upload,
  FileSpreadsheet,
  Clock,
  Calendar,
  Send,
  Mail,
  MessageSquare,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  CheckCircle2,
  Download,
  Sliders,
  Eye,
  Copy,
  RotateCcw,
  Users,
  MapPin,
  X,
  ClipboardPaste,
  Check,
  AlertCircle,
  Sparkles,
  Award,
  ChevronLeft,
  UserCheck,
  Layers,
  Edit3,
  Building2,
  Globe,
  Undo2,
  Redo2,
  FileText,
  FolderUp,
  ClipboardCheck,
  Filter,
  GitMerge,
  CheckSquare,
} from 'lucide-react';
import {
  type HrInterviewCandidateRow,
  type HrInterviewScheduleConfig,
  type HrInterviewStage,
  type InterviewQualificationStatus,
  type InterviewMessageLanguageMode,
  type DetectedSheetPreview,
  type DetectedWorkbookSheetPreview,
  type InterviewCanonicalField,
  type StoredHrInterviewBatch,
  STAGE_NAME_PRESETS,
  COMPANY_MESSAGE_NAME_PRESETS,
  getSuggestedStageNameAr,
  createInitialInterviewStage,
  normalizeStoredBatchToStages,
  createNextStageFromQualified,
  parseInterviewWorkbookAllSheets,
  parsePastedTabularText,
  buildCandidatesFromSheetPreview,
  mergeCandidateListsDeduplicated,
  scheduleInterviewsByTotalDuration,
  buildInterviewWhatsAppLink,
  resolveCandidateMessageLanguage,
  getCandidateLanguageBadgeLabelAr,
  dispatchCandidateWhatsAppInvite,
  dispatchCandidateEmailInvite,
  downloadInterviewUploadTemplateXlsx,
  exportScheduledInterviewsXlsx,
  exportAllStagesWorkbookXlsx,
  parseTime24ToMinutes,
  formatMinutesToTime24,
  formatDateWithArabicDay,
  DEFAULT_WHATSAPP_INTERVIEW_TEMPLATE,
  DEFAULT_WHATSAPP_INTERVIEW_TEMPLATE_EN,
  DEFAULT_EMAIL_SUBJECT_TEMPLATE,
  DEFAULT_EMAIL_BODY_AR_TEMPLATE,
  DEFAULT_EMAIL_BODY_EN_TEMPLATE,
  DEFAULT_QUALIFIED_STAGE_WHATSAPP_TEMPLATE,
  DEFAULT_QUALIFIED_STAGE_WHATSAPP_TEMPLATE_EN,
  DEFAULT_QUALIFIED_STAGE_EMAIL_SUBJECT_TEMPLATE,
  DEFAULT_QUALIFIED_STAGE_EMAIL_BODY_AR_TEMPLATE,
  DEFAULT_QUALIFIED_STAGE_EMAIL_BODY_EN_TEMPLATE,
} from '../../services/hrInterviewSchedulerEngine';
import {
  type InterviewEvaluationTypeCode,
  type InterviewEvaluationTemplate,
  type MatchedCvUploadItem,
  createDefaultEvaluationTemplates,
  loadInterviewQuestionTemplates,
  saveInterviewQuestionTemplate,
  exportCandidateEvaluationsXlsx,
} from '../../services/hrInterviewCvAndEvaluationEngine';
import {
  type MagicEyeActiveTab,
  HrCandidateMagicEyeModal,
  HrBulkCvMatcherModal,
  HrQuestionBankDocumentModal,
} from './HrCandidateMagicEyeAndEvaluationModal';
import { realErpDataStore } from '../../services/realErpDataStore';
import { useAppStore } from '../../stores/appStore';
import { cryptoRandomInt } from '../../utils/securitySanitizers';

export interface HrInterviewScheduleHubProps {
  companyId: string;
  companyName: string;
}

const CANONICAL_FIELD_LABELS: Array<{ key: InterviewCanonicalField; label: string }> = [
  { key: 'candidateName', label: 'اسم المرشح *' },
  { key: 'phone', label: 'رقم الجوال / الواتساب *' },
  { key: 'email', label: 'البريد الإلكتروني *' },
  { key: 'jobTitle', label: 'المسمى الوظيفي / المعاينة' },
  { key: 'department', label: 'القسم / الإدارة' },
  { key: 'nationality', label: 'الجنسية (لتحديد لغة الرسالة)' },
  { key: 'nationalId', label: 'رقم الهوية / الإقامة' },
  { key: 'location', label: 'مقر المعاينة' },
  { key: 'interviewer', label: 'لجنة المعاينة' },
  { key: 'customDurationMinutes', label: 'مدة خاصة (اختياري بالدقائق)' },
  { key: 'notes', label: 'ملاحظات' },
];

const TOTAL_DURATION_PRESETS = [
  { label: '60 د (ساعة)', minutes: 60 },
  { label: '90 د (ساعة ونصف)', minutes: 90 },
  { label: '120 د (ساعتان)', minutes: 120 },
  { label: '180 د (3 ساعات)', minutes: 180 },
  { label: '240 د (4 ساعات)', minutes: 240 },
  { label: '360 د (6 ساعات)', minutes: 360 },
];

type QualificationFilterMode = 'ALL' | 'qualified' | 'pending' | 'waitlist' | 'rejected';
type DeliveryFilterMode = 'ALL' | 'SENT_ANY' | 'SENT_BOTH' | 'NOT_SENT' | 'FAILED';
type CvFilterMode = 'ALL' | 'WITH_CV' | 'WITHOUT_CV';
type EvaluationFilterMode = 'ALL' | 'EVALUATED' | 'NOT_EVALUATED';
type SheetImportMode = 'append' | 'replace' | 'new_batch';

interface ScheduleHistorySnapshot {
  labelAr: string;
  stages: HrInterviewStage[];
  activeStageId: string;
}

const MAX_UNDO_HISTORY = 25;

export const HrInterviewScheduleHub: React.FC<HrInterviewScheduleHubProps> = ({
  companyId,
  companyName,
}) => {
  const { addNotification } = useAppStore();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [stages, setStages] = useState<HrInterviewStage[]>(() => [
    createInitialInterviewStage(),
  ]);
  const [activeStageId, setActiveStageId] = useState<string>(() => '');
  const [sheetPreview, setSheetPreview] = useState<DetectedSheetPreview | null>(null);
  const [customMapping, setCustomMapping] = useState<
    Partial<Record<InterviewCanonicalField, string>>
  >({});
  const [showColumnMapper, setShowColumnMapper] = useState<boolean>(false);
  const [showTemplateEditor, setShowTemplateEditor] = useState<boolean>(false);
  const [showPasteModal, setShowPasteModal] = useState<boolean>(false);
  const [pasteRawText, setPasteRawText] = useState<string>('');
  const [showAddRowModal, setShowAddRowModal] = useState<boolean>(false);
  const [showSequentialSenderModal, setShowSequentialSenderModal] = useState<boolean>(false);
  const [sequentialTargetMode, setSequentialTargetMode] = useState<'all' | 'selected'>('all');
  const [sequentialCursor, setSequentialCursor] = useState<number>(0);
  const [isBulkEmailSending, setIsBulkEmailSending] = useState<boolean>(false);
  const [isDraggingFile, setIsDraggingFile] = useState<boolean>(false);

  // Filters & Multi-Select State
  const [searchFilter, setSearchFilter] = useState<string>('');
  const [qualificationFilter, setQualificationFilter] =
    useState<QualificationFilterMode>('ALL');
  const [deliveryFilter, setDeliveryFilter] = useState<DeliveryFilterMode>('ALL');
  const [cvFilter, setCvFilter] = useState<CvFilterMode>('ALL');
  const [evalFilter, setEvalFilter] = useState<EvaluationFilterMode>('ALL');
  const [sheetFilter, setSheetFilter] = useState<string>('ALL');
  const [selectedRowIds, setSelectedRowIds] = useState<Set<string>>(() => new Set());

  // Multi-Batch Saved Lists, Import Mode & Multi-Sheet Picker State
  const [activeBatchId, setActiveBatchId] = useState<string>('');
  const [savedBatches, setSavedBatches] = useState<StoredHrInterviewBatch[]>([]);
  const [mergeSourceBatchId, setMergeSourceBatchId] = useState<string>('');
  const [importMode, setImportMode] = useState<SheetImportMode>('append');
  const [deduplicateOnAppend, setDeduplicateOnAppend] = useState<boolean>(true);
  const [pendingWorkbookSheets, setPendingWorkbookSheets] = useState<
    DetectedWorkbookSheetPreview[]
  >([]);
  const [selectedPendingSheetKeys, setSelectedPendingSheetKeys] = useState<Set<string>>(
    () => new Set()
  );

  // Undo / Redo Stack State
  const [undoStack, setUndoStack] = useState<ScheduleHistorySnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<ScheduleHistorySnapshot[]>([]);

  // Magic Eye, Bulk CV Matcher & Question Bank Evaluation Modals
  const [magicEyeState, setMagicEyeState] = useState<{
    candidateId: string;
    initialTab: MagicEyeActiveTab;
  } | null>(null);
  const [showBulkCvModal, setShowBulkCvModal] = useState<boolean>(false);
  const [questionBankModalType, setQuestionBankModalType] =
    useState<InterviewEvaluationTypeCode | null>(null);
  const [evalTemplates, setEvalTemplates] = useState<InterviewEvaluationTemplate[]>(() =>
    createDefaultEvaluationTemplates()
  );

  const [editingStageTitleId, setEditingStageTitleId] = useState<string | null>(null);
  const [editingStageTitleDraft, setEditingStageTitleDraft] = useState<string>('');
  const hydratedCompanyRef = useRef<string>('');

  // Next Stage Promotion Modal State
  const [showPromoteStageModal, setShowPromoteStageModal] = useState<boolean>(false);
  const [nextStageTitleDraft, setNextStageTitleDraft] = useState<string>('');
  const [nextStageDateDraft, setNextStageDateDraft] = useState<string>('');
  const [nextStageStartTimeDraft, setNextStageStartTimeDraft] = useState<string>('09:00');
  const [nextStageTotalMinsDraft, setNextStageTotalMinsDraft] = useState<number>(90);
  const [nextStageBufferDraft, setNextStageBufferDraft] = useState<number>(0);
  const [nextStageLeadMinsDraft, setNextStageLeadMinsDraft] = useState<number>(0);
  const [nextStageCompanyArDraft, setNextStageCompanyArDraft] = useState<string>('');
  const [nextStageCompanyEnDraft, setNextStageCompanyEnDraft] = useState<string>('');
  const [nextStageLanguageModeDraft, setNextStageLanguageModeDraft] =
    useState<InterviewMessageLanguageMode>('bilingual');
  const [nextStageLocationDraft, setNextStageLocationDraft] = useState<string>('');
  const [nextStageInterviewerDraft, setNextStageInterviewerDraft] = useState<string>(
    'اللجنة الفنية والإدارة التنفيذية'
  );
  const [includeWaitlistInPromote, setIncludeWaitlistInPromote] = useState<boolean>(false);

  // Manual candidate form state
  const [manualName, setManualName] = useState('');
  const [manualPhone, setManualPhone] = useState('');
  const [manualEmail, setManualEmail] = useState('');
  const [manualJobTitle, setManualJobTitle] = useState('');
  const [manualDepartment, setManualDepartment] = useState('الموارد البشرية');
  const [manualNationality, setManualNationality] = useState('سعودي');
  const [manualNationalId, setManualNationalId] = useState('');
  const [manualLocation, setManualLocation] = useState('');
  const [manualNotes, setManualNotes] = useState('');

  // Ensure valid activeStage
  const activeStage = useMemo(() => {
    const found = stages.find((s) => s.id === activeStageId);
    return found || stages[0] || createInitialInterviewStage();
  }, [stages, activeStageId]);

  const config = activeStage.config;
  const rawCandidates = activeStage.candidates;
  const uploadedFileName = activeStage.fileName || '';

  // Recompute exact schedule whenever active stage's candidates or config change
  const scheduleSummary = useMemo(
    () => scheduleInterviewsByTotalDuration(rawCandidates, config),
    [rawCandidates, config]
  );

  const scheduledCandidates = scheduleSummary.candidates;

  // Hydrate persisted schedule batches + evaluation question templates for active company
  const reloadSavedBatchesList = useCallback(async (scopeKey: string) => {
    const records = await realErpDataStore.getRecords<StoredHrInterviewBatch>(
      'hr_interview_schedules',
      [],
      scopeKey
    );
    const sorted = Array.isArray(records)
      ? [...records].sort((a, b) =>
          String(b.updated_at || '').localeCompare(String(a.updated_at || ''))
        )
      : [];
    setSavedBatches(sorted);
    return sorted;
  }, []);

  useEffect(() => {
    const scopeKey = companyId || 'SAF';
    if (hydratedCompanyRef.current === scopeKey) return;
    hydratedCompanyRef.current = scopeKey;

    void loadInterviewQuestionTemplates(scopeKey).then((tpls) => {
      setEvalTemplates(tpls);
    });

    void reloadSavedBatchesList(scopeKey).then((sorted) => {
      if (sorted.length > 0) {
        const latest = sorted[0];
        setActiveBatchId(latest.id);
        const normalized = normalizeStoredBatchToStages(latest);
        setStages(normalized.stages);
        setActiveStageId(normalized.activeStageId);
        return;
      }
      const freshStage = createInitialInterviewStage();
      setStages([freshStage]);
      setActiveStageId(freshStage.id);
    });
  }, [companyId, reloadSavedBatchesList]);

  const persistStagesState = useCallback(
    async (
      nextStages: HrInterviewStage[],
      nextActiveStageId?: string,
      explicitBatchId?: string,
      customBatchTitle?: string
    ) => {
      const scopeKey = companyId || 'SAF';
      const nowIso = new Date().toISOString();
      const computedStages = nextStages.map((st) => ({
        ...st,
        candidates: scheduleInterviewsByTotalDuration(st.candidates, st.config).candidates,
      }));
      const primaryStage = computedStages[0] || createInitialInterviewStage();
      const effectiveActiveId =
        nextActiveStageId && computedStages.some((s) => s.id === nextActiveStageId)
          ? nextActiveStageId
          : activeStageId && computedStages.some((s) => s.id === activeStageId)
            ? activeStageId
            : primaryStage.id;

      const batchId = explicitBatchId || activeBatchId || `HR-INTV-BATCH-${scopeKey}`;
      if (batchId !== activeBatchId) setActiveBatchId(batchId);

      const existing = await realErpDataStore.getRecords<StoredHrInterviewBatch>(
        'hr_interview_schedules',
        [],
        scopeKey
      );
      const prevRecord = existing.find((r) => r.id === batchId);

      const payload: StoredHrInterviewBatch = {
        id: batchId,
        company_id: scopeKey,
        title:
          customBatchTitle ||
          prevRecord?.title ||
          `قائمة معاينات ${primaryStage.fileName || primaryStage.config.interviewDate} (${primaryStage.candidates.length} مرشح)`,
        fileName: primaryStage.fileName || '',
        config: primaryStage.config,
        candidates: primaryStage.candidates,
        stages: computedStages,
        activeStageId: effectiveActiveId,
        updated_at: nowIso,
        created_at: prevRecord?.created_at || nowIso,
      };

      if (prevRecord) {
        await realErpDataStore.updateRecord<StoredHrInterviewBatch>(
          'hr_interview_schedules',
          batchId,
          payload,
          []
        );
      } else {
        await realErpDataStore.addRecord<StoredHrInterviewBatch>(
          'hr_interview_schedules',
          payload
        );
      }
      await reloadSavedBatchesList(scopeKey);
    },
    [companyId, activeBatchId, activeStageId, reloadSavedBatchesList]
  );

  // ─── Undo / Redo Snapshot Helpers ──────────────────────────────────────────

  const recordUndoSnapshot = useCallback(
    (labelAr: string, snapshotStages: HrInterviewStage[], snapshotStageId: string) => {
      const clonedStages = JSON.parse(JSON.stringify(snapshotStages)) as HrInterviewStage[];
      setUndoStack((prev) => [
        ...prev.slice(-(MAX_UNDO_HISTORY - 1)),
        { labelAr, stages: clonedStages, activeStageId: snapshotStageId },
      ]);
      setRedoStack([]);
    },
    []
  );

  const handleUndo = useCallback(() => {
    setUndoStack((prevUndo) => {
      if (prevUndo.length === 0) return prevUndo;
      const lastSnap = prevUndo[prevUndo.length - 1];
      const remainingUndo = prevUndo.slice(0, -1);

      setStages((currentStages) => {
        setRedoStack((prevRedo) => [
          ...prevRedo.slice(-(MAX_UNDO_HISTORY - 1)),
          {
            labelAr: lastSnap.labelAr,
            stages: JSON.parse(JSON.stringify(currentStages)) as HrInterviewStage[],
            activeStageId: activeStage.id,
          },
        ]);
        return lastSnap.stages;
      });
      setActiveStageId(lastSnap.activeStageId);
      void persistStagesState(lastSnap.stages, lastSnap.activeStageId);
      addNotification({
        type: 'info',
        title: 'تم التراجع عن آخر إجراء بنجاح',
        message: `تمت استعادة الحالة السابقة قبل: (${lastSnap.labelAr}).`,
      });
      return remainingUndo;
    });
  }, [activeStage.id, persistStagesState, addNotification]);

  const handleRedo = useCallback(() => {
    setRedoStack((prevRedo) => {
      if (prevRedo.length === 0) return prevRedo;
      const nextSnap = prevRedo[prevRedo.length - 1];
      const remainingRedo = prevRedo.slice(0, -1);

      setStages((currentStages) => {
        setUndoStack((prevUndo) => [
          ...prevUndo.slice(-(MAX_UNDO_HISTORY - 1)),
          {
            labelAr: nextSnap.labelAr,
            stages: JSON.parse(JSON.stringify(currentStages)) as HrInterviewStage[],
            activeStageId: activeStage.id,
          },
        ]);
        return nextSnap.stages;
      });
      setActiveStageId(nextSnap.activeStageId);
      void persistStagesState(nextSnap.stages, nextSnap.activeStageId);
      addNotification({
        type: 'info',
        title: 'تمت إعادة تطبيق الإجراء',
        message: `تمت إعادة تطبيق: (${nextSnap.labelAr}).`,
      });
      return remainingRedo;
    });
  }, [activeStage.id, persistStagesState, addNotification]);

  // Keyboard shortcut Ctrl+Z / Ctrl+Y when not typing in an input/textarea
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        if (undoStack.length > 0) {
          e.preventDefault();
          handleUndo();
        }
      } else if (
        ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'z')
      ) {
        if (redoStack.length > 0) {
          e.preventDefault();
          handleRedo();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [undoStack.length, redoStack.length, handleUndo, handleRedo]);

  const mutateActiveStage = useCallback(
    (updater: (current: HrInterviewStage) => HrInterviewStage, actionLabelAr = 'تحديث القائمة') => {
      setStages((prev) => {
        const currentId =
          prev.some((s) => s.id === activeStageId) ? activeStageId : prev[0]?.id;
        recordUndoSnapshot(actionLabelAr, prev, currentId);
        const next = prev.map((st) => (st.id === currentId ? updater(st) : st));
        void persistStagesState(next, currentId);
        return next;
      });
    },
    [activeStageId, persistStagesState, recordUndoSnapshot]
  );

  const updateConfigField = <K extends keyof HrInterviewScheduleConfig>(
    key: K,
    value: HrInterviewScheduleConfig[K]
  ) => {
    mutateActiveStage(
      (st) => ({
        ...st,
        config: { ...st.config, [key]: value },
      }),
      'تعديل إعدادات وقت المرحلة'
    );
  };

  const handleSessionEndTimeChange = (newEndTime24: string) => {
    const startMins = parseTime24ToMinutes(config.sessionStartTime);
    let endMins = parseTime24ToMinutes(newEndTime24);
    if (endMins <= startMins) {
      endMins += 24 * 60;
    }
    const diff = Math.max(5, endMins - startMins);
    updateConfigField('totalDurationMinutes', diff);
  };

  // ─── Saved Lists Switching, Creating & Merging ─────────────────────────────

  const handleSwitchSavedBatch = (batchId: string) => {
    const found = savedBatches.find((b) => b.id === batchId);
    if (!found) return;
    setActiveBatchId(found.id);
    const normalized = normalizeStoredBatchToStages(found);
    setStages(normalized.stages);
    setActiveStageId(normalized.activeStageId);
    setSelectedRowIds(new Set());
    setSheetFilter('ALL');
    setUndoStack([]);
    setRedoStack([]);
  };

  const handleCreateNewSavedBatch = async (initialStage?: HrInterviewStage, customTitle?: string) => {
    const scopeKey = companyId || 'SAF';
    const newBatchId = `HR-INTV-BATCH-${scopeKey}-${Date.now()}`;
    const stageToUse = initialStage || createInitialInterviewStage();
    setActiveBatchId(newBatchId);
    setStages([stageToUse]);
    setActiveStageId(stageToUse.id);
    setSelectedRowIds(new Set());
    setSheetFilter('ALL');
    setUndoStack([]);
    setRedoStack([]);
    await persistStagesState(
      [stageToUse],
      stageToUse.id,
      newBatchId,
      customTitle || `قائمة معاينات جديدة (${new Date().toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' })})`
    );
    addNotification({
      type: 'success',
      title: 'تم إنشاء قائمة معاينات مستقلة جديدة',
      message: 'يمكنك الآن رفع شيتات خاصة بهذه القائمة أو دمجها مع أي قائمة أخرى متى شئت.',
    });
  };

  const handleMergeSavedBatchIntoCurrent = () => {
    if (!mergeSourceBatchId || mergeSourceBatchId === activeBatchId) return;
    const sourceBatch = savedBatches.find((b) => b.id === mergeSourceBatchId);
    if (!sourceBatch) return;
    const sourceNormalized = normalizeStoredBatchToStages(sourceBatch);
    const sourceRows = sourceNormalized.stages[0]?.candidates || sourceBatch.candidates || [];
    if (sourceRows.length === 0) {
      addNotification({
        type: 'warning',
        title: 'القائمة المختارة فارغة',
        message: 'لا يوجد مرشحون في القائمة المختارة لدمجهم.',
      });
      return;
    }

    const taggedIncoming = sourceRows.map((r) => ({
      ...r,
      id: `INTV-MRG-${Date.now()}-${cryptoRandomInt(100, 999)}-${r.orderIndex}`,
      sourceSheetName: r.sourceSheetName || sourceBatch.title || sourceBatch.fileName || 'قائمة مدمجة',
    }));

    const { merged, addedCount, updatedDuplicatesCount } = mergeCandidateListsDeduplicated(
      rawCandidates,
      taggedIncoming,
      deduplicateOnAppend
    );

    mutateActiveStage(
      (st) => ({
        ...st,
        fileName: st.fileName
          ? `${st.fileName} + ${sourceBatch.fileName || sourceBatch.title}`
          : sourceBatch.fileName || sourceBatch.title,
        candidates: merged,
      }),
      `دمج قائمة (${sourceBatch.title})`
    );
    setMergeSourceBatchId('');

    addNotification({
      type: 'success',
      title: 'تم دمج القائمة بنجاح مع القائمة الحالية',
      message: `تمت إضافة ${addedCount} مرشح جديد${updatedDuplicatesCount > 0 ? ` وتحديث بيانات ${updatedDuplicatesCount} مرشح مكرر` : ''} وإعادة جدولة الأوقات.`,
    });
  };

  // ─── Multi-Sheet & Multi-File Upload + Append/Replace/New-Batch ────────────

  const commitImportedSheets = useCallback(
    async (sheetsToImport: DetectedWorkbookSheetPreview[], modeOverride?: SheetImportMode) => {
      if (sheetsToImport.length === 0) return;
      const effectiveMode: SheetImportMode =
        modeOverride || (rawCandidates.length === 0 && importMode === 'append' ? 'replace' : importMode);

      const firstSheet = sheetsToImport[0];
      setSheetPreview(firstSheet);
      setCustomMapping(firstSheet.columnMapping);

      const allImportedRows: HrInterviewCandidateRow[] = [];
      for (const sh of sheetsToImport) {
        const sheetLabel =
          sh.sheetName && sh.sheetName !== sh.fileName
            ? `${sh.fileName} — ${sh.sheetName}`
            : sh.fileName;
        const rows = buildCandidatesFromSheetPreview(sh, config, sh.columnMapping, sheetLabel);
        allImportedRows.push(...rows);
      }

      if (allImportedRows.length === 0) {
        addNotification({
          type: 'warning',
          title: 'لا توجد صفوف مرشحين صالحة',
          message: 'تأكد من احتواء الشيتات المختارة على أسماء المرشحين وبياناتهم.',
        });
        return;
      }

      const sourceSummaryLabel =
        sheetsToImport.length === 1
          ? `${firstSheet.fileName}${firstSheet.sheetName && firstSheet.sheetName !== firstSheet.fileName ? ` (${firstSheet.sheetName})` : ''}`
          : `${sheetsToImport.length} شيتات (${firstSheet.fileName})`;

      if (effectiveMode === 'new_batch') {
        const freshStage = createInitialInterviewStage({
          ...config,
        });
        freshStage.fileName = sourceSummaryLabel;
        freshStage.candidates = scheduleInterviewsByTotalDuration(allImportedRows, freshStage.config).candidates;
        await handleCreateNewSavedBatch(
          freshStage,
          `قائمة ${sourceSummaryLabel} (${allImportedRows.length} مرشح)`
        );
        return;
      }

      if (effectiveMode === 'append' && rawCandidates.length > 0) {
        const { merged, addedCount, updatedDuplicatesCount } = mergeCandidateListsDeduplicated(
          rawCandidates,
          allImportedRows,
          deduplicateOnAppend
        );
        mutateActiveStage(
          (st) => ({
            ...st,
            fileName: st.fileName ? `${st.fileName} + ${sourceSummaryLabel}` : sourceSummaryLabel,
            candidates: merged,
          }),
          `إضافة ${sheetsToImport.length} شيت إلى القائمة`
        );
        addNotification({
          type: 'success',
          title: 'تم إلحاق الشيتات بالقائمة الحالية وتنسيق الأوقات',
          message: `تم دمج ${addedCount} مرشح جديد من (${sheetsToImport.length} شيت)${updatedDuplicatesCount > 0 ? ` وتحديث ${updatedDuplicatesCount} مكرر` : ''} — الإجمالي الآن ${merged.length} مرشح.`,
        });
      } else {
        mutateActiveStage(
          (st) => ({
            ...st,
            fileName: sourceSummaryLabel,
            candidates: allImportedRows,
          }),
          `استيراد ${sourceSummaryLabel}`
        );
        const recomputed = scheduleInterviewsByTotalDuration(allImportedRows, config);
        addNotification({
          type: 'success',
          title: 'تم رفع الشيتات وتنسيق أوقات القدوم تلقائياً',
          message: `تم استيراد ${allImportedRows.length} مرشح من (${sheetsToImport.length} شيت) بمعدل ~${recomputed.averageSlotMinutes} دقيقة لكل معاينة.`,
        });
      }
    },
    [
      rawCandidates,
      importMode,
      config,
      deduplicateOnAppend,
      mutateActiveStage,
      addNotification,
    ]
  );

  const processMultipleFilesUpload = async (files: File[]) => {
    if (!files || files.length === 0) return;
    try {
      const gatheredSheets: DetectedWorkbookSheetPreview[] = [];
      for (const file of files) {
        const fileSheets = await parseInterviewWorkbookAllSheets(file);
        fileSheets.forEach((sh) => {
          if (sh.rowCount > 0) {
            gatheredSheets.push(sh);
          }
        });
      }

      if (gatheredSheets.length === 0) {
        addNotification({
          type: 'warning',
          title: 'الملفات المرفوعة فارغة أو غير مدعومة',
          message: 'لم يتم العثور على صفوف مرشحين داخل الشيتات المرفوعة.',
        });
        return;
      }

      // If multiple worksheets exist across the workbook(s), let HR pick all or specific sheets
      if (gatheredSheets.length > 1) {
        const allKeys = new Set(
          gatheredSheets.map((sh, idx) => `${sh.fileName}::${sh.sheetName}::${idx}`)
        );
        setPendingWorkbookSheets(gatheredSheets);
        setSelectedPendingSheetKeys(allKeys);
        return;
      }

      await commitImportedSheets(gatheredSheets);
    } catch (err) {
      addNotification({
        type: 'error',
        title: 'تعذر قراءة ملفات الجدول',
        message:
          err instanceof Error
            ? err.message
            : 'تأكد من أن الملفات بصيغة Excel (.xlsx / .xls) أو CSV صالحة.',
      });
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    if (files.length > 0) {
      void processMultipleFilesUpload(files);
    }
    if (e.target) {
      e.target.value = '';
    }
  };

  const handleDropFile = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const files = e.dataTransfer.files ? Array.from(e.dataTransfer.files) : [];
    if (files.length > 0) {
      void processMultipleFilesUpload(files);
    }
  };

  const handleApplyRemappedColumns = () => {
    if (!sheetPreview) return;
    const rebuilt = buildCandidatesFromSheetPreview(sheetPreview, config, customMapping);
    mutateActiveStage((st) => ({ ...st, candidates: rebuilt }), 'تحديث ربط أعمدة الجدول');
    setShowColumnMapper(false);
    addNotification({
      type: 'success',
      title: 'تم تحديث ربط أعمدة الجدول وإعادة التنسيق',
      message: `تمت إعادة بناء بيانات ${rebuilt.length} مرشح وتحديث أوقات قدومهم بنجاح.`,
    });
  };

  const handleConfirmPasteRows = (e: React.FormEvent) => {
    e.preventDefault();
    const preview = parsePastedTabularText(pasteRawText);
    if (preview.rawRows.length === 0) {
      addNotification({
        type: 'warning',
        title: 'لا توجد بيانات صالحة للصق',
        message: 'انسخ الصفوف من Excel أو Google Sheets ثم الصقها في المربع.',
      });
      return;
    }
    const imported = buildCandidatesFromSheetPreview(
      preview,
      config,
      preview.columnMapping,
      'لصق مباشر من Excel'
    );
    setSheetPreview(preview);
    setCustomMapping(preview.columnMapping);

    const shouldReplace = importMode === 'replace' || rawCandidates.length === 0;
    const nextCandidates = shouldReplace
      ? imported
      : mergeCandidateListsDeduplicated(rawCandidates, imported, deduplicateOnAppend).merged;

    mutateActiveStage(
      (st) => ({
        ...st,
        fileName: st.fileName || 'جدول_ملصق_مباشر',
        candidates: nextCandidates,
      }),
      shouldReplace ? 'لصق جدول مرشحين' : 'إلحاق صفوف ملصقة بالقائمة'
    );
    setPasteRawText('');
    setShowPasteModal(false);
    addNotification({
      type: 'success',
      title: shouldReplace
        ? 'تم استيراد الصفوف الملصقة وتنسيق مواعيدهم'
        : 'تم إلحاق الصفوف الملصقة بالقائمة الحالية',
      message: `تمت معالجة ${imported.length} مرشح في (${activeStage.stageNameAr}) وتوزيع الزمن عليهم.`,
    });
  };

  const handleAddManualCandidate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualName.trim()) return;

    const newCandidate: HrInterviewCandidateRow = {
      id: `INTV-${Date.now()}-${cryptoRandomInt(100, 999)}`,
      orderIndex: rawCandidates.length + 1,
      candidateName: manualName.trim(),
      phone: manualPhone.trim(),
      email: manualEmail.trim(),
      jobTitle: manualJobTitle.trim() || 'مرشح للمعاينة الوظيفية',
      department: manualDepartment.trim() || 'الموارد البشرية',
      nationality: manualNationality.trim(),
      nationalId: manualNationalId.trim(),
      location: manualLocation.trim() || config.defaultLocation,
      interviewer: config.defaultInterviewer,
      notes: manualNotes.trim(),
      sourceSheetName: 'إضافة يدوية',
      included: true,
      qualificationStatus: 'pending',
      slotDurationMinutes: 15,
      startTime24: config.sessionStartTime,
      endTime24: config.sessionStartTime,
      startTimeAr: '',
      endTimeAr: '',
      exactArrivalTime24: config.sessionStartTime,
      exactArrivalTimeAr: '',
      exactArrivalTimeEn: '',
      whatsappStatus: 'idle',
      emailStatus: 'idle',
    };

    mutateActiveStage(
      (st) => ({
        ...st,
        candidates: [...st.candidates, newCandidate],
      }),
      `إضافة المرشح (${newCandidate.candidateName})`
    );

    setManualName('');
    setManualPhone('');
    setManualEmail('');
    setManualJobTitle('');
    setManualNationalId('');
    setManualLocation('');
    setManualNotes('');
    setShowAddRowModal(false);

    addNotification({
      type: 'success',
      title: 'تمت إضافة المرشح وتحديث جدول الأوقات',
      message: `تم إدراج (${newCandidate.candidateName}) في (${activeStage.stageNameAr}) وإعادة توزيع زمن المعاينات تلقائياً.`,
    });
  };

  // ─── Multi-Stage Qualification & Promotion Handlers ────────────────────────

  const openPromoteToNextStageModal = () => {
    const nextNum = stages.length + 1;
    const defaultNextTitle = getSuggestedStageNameAr(nextNum);

    const nextDate = (() => {
      const base = config.interviewDate;
      if (base && /^\d{4}-\d{2}-\d{2}$/.test(base)) {
        const [y, m, d] = base.split('-').map(Number);
        const dt = new Date(Date.UTC(y, m - 1, d + 2));
        if (!Number.isNaN(dt.getTime())) return dt.toISOString().slice(0, 10);
      }
      const fallback = new Date();
      fallback.setDate(fallback.getDate() + 2);
      return fallback.toISOString().slice(0, 10);
    })();

    const countToPromote = Math.max(1, scheduleSummary.qualifiedCount);
    setNextStageTitleDraft(defaultNextTitle);
    setNextStageDateDraft(nextDate);
    setNextStageStartTimeDraft(config.sessionStartTime || '09:00');
    setNextStageTotalMinsDraft(Math.max(30, countToPromote * 20));
    setNextStageBufferDraft(config.bufferMinutesBetween);
    setNextStageLeadMinsDraft(config.arrivalLeadMinutes);
    setNextStageCompanyArDraft(config.senderCompanyNameAr?.trim() || companyName);
    setNextStageCompanyEnDraft(config.senderCompanyNameEn?.trim() || '');
    setNextStageLanguageModeDraft(config.messageLanguageMode || 'bilingual');
    setNextStageLocationDraft(config.defaultLocation);
    setNextStageInterviewerDraft(
      nextNum === 2
        ? 'اللجنة الفنية ومدير القسم المختص'
        : nextNum >= 3
          ? 'لجنة المقابلات النهائية والإدارة التنفيذية'
          : 'لجنة الموارد البشرية'
    );
    setIncludeWaitlistInPromote(false);
    setShowPromoteStageModal(true);
  };

  const handleConfirmCreateNextStage = (e: React.FormEvent) => {
    e.preventDefault();
    const eligibleCount =
      scheduleSummary.qualifiedCount +
      (includeWaitlistInPromote ? scheduleSummary.waitlistCount : 0);

    if (eligibleCount === 0) {
      addNotification({
        type: 'warning',
        title: 'لم يتم تحديد أي مرشح متأهل بعد',
        message:
          'قم أولاً بالضغط على زر (تأهيل ✓) أمام المرشحين المجتازين في الجدول لترحيلهم إلى المرحلة التالية.',
      });
      return;
    }

    recordUndoSnapshot('إنشاء مرحلة المتأهلين التالية', stages, activeStage.id);
    const nextStageNumber = stages.length + 1;
    const { newStage, updatedSourceStage, promotedCount } = createNextStageFromQualified(
      activeStage,
      nextStageNumber,
      {
        stageNameAr: nextStageTitleDraft.trim() || getSuggestedStageNameAr(nextStageNumber),
        interviewDate: nextStageDateDraft,
        sessionStartTime: nextStageStartTimeDraft,
        totalDurationMinutes: nextStageTotalMinsDraft,
        bufferMinutesBetween: nextStageBufferDraft,
        arrivalLeadMinutes: nextStageLeadMinsDraft,
        senderCompanyNameAr: nextStageCompanyArDraft.trim() || companyName,
        senderCompanyNameEn: nextStageCompanyEnDraft.trim(),
        messageLanguageMode: nextStageLanguageModeDraft,
        defaultLocation: nextStageLocationDraft,
        defaultInterviewer: nextStageInterviewerDraft,
        includeWaitlist: includeWaitlistInPromote,
      }
    );

    const nextStages = stages
      .map((st) => (st.id === activeStage.id ? updatedSourceStage : st))
      .concat(newStage);

    setStages(nextStages);
    setActiveStageId(newStage.id);
    setQualificationFilter('ALL');
    setSelectedRowIds(new Set());
    setShowPromoteStageModal(false);
    void persistStagesState(nextStages, newStage.id);

    addNotification({
      type: 'success',
      title: `تم إنشاء (${newStage.stageNameAr}) وتنسيق مواعيد المتأهلين`,
      message: `تم ترحيل ${promotedCount} متأهل إلى القسم الجديد وتوزيع إجمالي (${newStage.config.totalDurationMinutes} دقيقة) عليهم — يمكنك الآن إرسال رسائل الواتساب والبريد لهم بزمن القدوم الجديد.`,
    });
  };

  const handleDeleteStage = (stageIdToRemove: string) => {
    if (stages.length <= 1) return;
    recordUndoSnapshot('حذف مرحلة من المسار', stages, activeStage.id);
    const remaining = stages
      .filter((s) => s.id !== stageIdToRemove)
      .map((s, idx) => ({ ...s, stageNumber: idx + 1 }));
    const nextActive =
      activeStageId === stageIdToRemove
        ? remaining[remaining.length - 1].id
        : activeStageId;
    setStages(remaining);
    setActiveStageId(nextActive);
    void persistStagesState(remaining, nextActive);
    addNotification({
      type: 'info',
      title: 'تم حذف المرحلة من المسار',
      message: 'تم تحديث تسلسل مراحل المعاينة بنجاح (يمكنك التراجع بزر تراجع).',
    });
  };

  const handleSaveStageTitle = (stageId: string) => {
    const clean = editingStageTitleDraft.trim();
    setEditingStageTitleId(null);
    if (!clean) return;
    recordUndoSnapshot('تعديل مسمى المرحلة', stages, activeStage.id);
    const next = stages.map((s) => (s.id === stageId ? { ...s, stageNameAr: clean } : s));
    setStages(next);
    void persistStagesState(next, activeStageId);
  };

  // ─── Candidate Row Mutations, Selection & Delivery Status Controls ─────────

  const updateCandidateRow = (
    id: string,
    patch: Partial<HrInterviewCandidateRow>,
    actionLabelAr = 'تعديل بيانات مرشح'
  ) => {
    mutateActiveStage(
      (st) => ({
        ...st,
        candidates: st.candidates.map((r) => (r.id === id ? { ...r, ...patch } : r)),
      }),
      actionLabelAr
    );
  };

  const moveCandidateRow = (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= rawCandidates.length) return;
    const copy = [...rawCandidates];
    const [moved] = copy.splice(index, 1);
    copy.splice(targetIdx, 0, moved);
    mutateActiveStage((st) => ({ ...st, candidates: copy }), 'تغيير ترتيب موعد مرشح');
  };

  const removeCandidateRow = (id: string) => {
    const target = rawCandidates.find((r) => r.id === id);
    mutateActiveStage(
      (st) => ({
        ...st,
        candidates: st.candidates.filter((r) => r.id !== id),
      }),
      `حذف المرشح (${target?.candidateName || ''})`
    );
    setSelectedRowIds((prev) => {
      if (!prev.has(id)) return prev;
      const copy = new Set(prev);
      copy.delete(id);
      return copy;
    });
  };

  const handleRemoveSelectedCandidates = () => {
    if (selectedRowIds.size === 0) return;
    const count = selectedRowIds.size;
    mutateActiveStage(
      (st) => ({
        ...st,
        candidates: st.candidates.filter((r) => !selectedRowIds.has(r.id)),
      }),
      `حذف ${count} مرشح محدد`
    );
    setSelectedRowIds(new Set());
    addNotification({
      type: 'info',
      title: 'تم حذف المرشحين المحددين',
      message: `تمت إزالة ${count} مرشح وإعادة احتساب أوقات المعاينة تلقائياً (متاح التراجع).`,
    });
  };

  const applyDefaultVenueToAll = () => {
    mutateActiveStage(
      (st) => ({
        ...st,
        candidates: st.candidates.map((r) => ({
          ...r,
          location: st.config.defaultLocation,
          interviewer: st.config.defaultInterviewer,
        })),
      }),
      'تعميم المقر واللجنة للكل'
    );
    addNotification({
      type: 'success',
      title: 'تم تعميم مقر المعاينة واللجنة',
      message: `تم تحديث مقر المعاينة واسم اللجنة لجميع مرشحي (${activeStage.stageNameAr}).`,
    });
  };

  const clearCustomDurations = () => {
    mutateActiveStage(
      (st) => ({
        ...st,
        candidates: st.candidates.map((r) => ({ ...r, customDurationMinutes: undefined })),
      }),
      'مساواة مدد المعاينات'
    );
    addNotification({
      type: 'info',
      title: 'تمت مساواة مدد المعاينات تلقائياً',
      message: `تم توزيع إجمالي زمن المرحلة (${config.totalDurationMinutes} دقيقة) بالتساوي على جميع المرشحين.`,
    });
  };

  // Mark "Sent to All" or "Sent to Selected" or Reset Sent Status
  const handleMarkDeliveryStatus = (
    scope: 'all' | 'selected',
    targetStatus: 'sent' | 'idle'
  ) => {
    const nowTime = new Date().toLocaleTimeString('ar-SA', {
      hour: '2-digit',
      minute: '2-digit',
    });
    const targetSet =
      scope === 'selected'
        ? selectedRowIds
        : new Set(scheduledCandidates.filter((c) => c.included !== false).map((c) => c.id));

    if (targetSet.size === 0) {
      addNotification({
        type: 'warning',
        title: 'لا يوجد مرشحون محددون',
        message: 'حدد مرشحاً واحداً على الأقل من الجدول أو استخدم زر الكل.',
      });
      return;
    }

    mutateActiveStage(
      (st) => ({
        ...st,
        candidates: st.candidates.map((c) =>
          targetSet.has(c.id)
            ? {
                ...c,
                whatsappStatus: targetStatus,
                emailStatus: targetStatus,
                whatsappSentAt: targetStatus === 'sent' ? nowTime : undefined,
                emailSentAt: targetStatus === 'sent' ? nowTime : undefined,
              }
            : c
        ),
      }),
      targetStatus === 'sent'
        ? `تحديد تم الإرسال (${targetSet.size} مرشح)`
        : `إعادة ضبط حالة الإرسال (${targetSet.size} مرشح)`
    );

    addNotification({
      type: 'success',
      title:
        targetStatus === 'sent'
          ? scope === 'all'
            ? 'تم اعتماد حالة (تم الإرسال للكل ✓)'
            : `تم اعتماد حالة (تم الإرسال لـ ${targetSet.size} مرشح محدد ✓)`
          : 'تمت إعادة ضبط حالة الإرسال إلى بانتظار الإرسال',
      message:
        targetStatus === 'sent'
          ? 'يمكنك فلترة من تم الإرسال لهم أو من لم يُرسل لهم بعد عبر شريط الفلاتر.'
          : 'يمكنك التراجع عن هذا الإجراء في أي لحظة عبر زر (تراجع).',
    });
  };

  // Bind Matched CVs to Candidates
  const handleConfirmBulkCvBindings = (
    bindings: Array<{ candidateId: string; cvItem: MatchedCvUploadItem }>
  ) => {
    if (bindings.length === 0) return;
    const byCandId = new Map(bindings.map((b) => [b.candidateId, b.cvItem]));
    mutateActiveStage(
      (st) => ({
        ...st,
        candidates: st.candidates.map((c) => {
          const matched = byCandId.get(c.id);
          if (!matched) return c;
          return {
            ...c,
            cvStorageId: matched.cvStorageId,
            cvFileName: matched.fileName,
            cvMimeType: matched.mimeType,
            cvFileSize: matched.fileSize,
            cvMatchConfidence: matched.confidence,
            cvMatchReasonAr: matched.matchReasonAr,
            cvExtractedSummary: matched.extractedSummary,
          };
        }),
      }),
      `ربط ${bindings.length} سيرة ذاتية بالمرشحين`
    );
    setShowBulkCvModal(false);
    addNotification({
      type: 'success',
      title: 'تمت مطابقة وربط السير الذاتية (CVs) بالمرشحين',
      message: `تم ربط ${bindings.length} سيرة ذاتية بنجاح — اضغط على زر (CV) أو (العين السحرية) أمام أي مرشح لمعاينتها وتقييمه.`,
    });
  };

  const handleSaveEvaluationTemplate = async (updated: InterviewEvaluationTemplate) => {
    await saveInterviewQuestionTemplate(companyId || 'SAF', updated);
    const refreshed = await loadInterviewQuestionTemplates(companyId || 'SAF');
    setEvalTemplates(refreshed);
    addNotification({
      type: 'success',
      title: 'تم حفظ قالب الأسئلة والتقييم بنجاح',
      message: `تم تحديث (${updated.titleAr}) بـ ${updated.questions.length} سؤال لاعتماده في تقييم المرشحين.`,
    });
  };

  // ─── Single & Dual Channel Notification Dispatchers ────────────────────────

  const handleSendWhatsAppSingle = async (candidate: HrInterviewCandidateRow) => {
    updateCandidateRow(candidate.id, { whatsappStatus: 'sending' }, 'إرسال واتساب لمرشح');
    const res = await dispatchCandidateWhatsAppInvite({
      candidate,
      config,
      companyId,
      companyNameAr: companyName,
      stageNameAr: activeStage.stageNameAr,
      stageNumber: activeStage.stageNumber,
      openWaWindow: true,
    });

    if (res.ok) {
      const nowTime = new Date().toLocaleTimeString('ar-SA', {
        hour: '2-digit',
        minute: '2-digit',
      });
      updateCandidateRow(
        candidate.id,
        {
          whatsappStatus: res.mode === 'cloud_api' ? 'sent' : 'opened',
          whatsappSentAt: nowTime,
        },
        'تأكيد إرسال واتساب'
      );
      addNotification({
        type: 'success',
        title: 'تم إرسال رسالة الواتساب بزمن القدوم الدقيق',
        message: `[${activeStage.stageNameAr}] أُرسل إشعار القدوم إلى (${candidate.candidateName}) الساعة (${candidate.exactArrivalTimeAr}).`,
      });
    } else {
      updateCandidateRow(candidate.id, { whatsappStatus: 'failed' }, 'فشل إرسال واتساب');
      addNotification({
        type: 'warning',
        title: 'تعذر إرسال رسالة الواتساب',
        message: res.errorAr || 'تأكد من إدخال رقم جوال صحيح للمرشح.',
      });
    }
  };

  const handleSendEmailSingle = async (
    candidate: HrInterviewCandidateRow,
    openFallback = true
  ) => {
    updateCandidateRow(candidate.id, { emailStatus: 'sending' }, 'إرسال بريد لمرشح');
    const res = await dispatchCandidateEmailInvite({
      candidate,
      config,
      companyId,
      companyNameAr: companyName,
      stageNameAr: activeStage.stageNameAr,
      stageNumber: activeStage.stageNumber,
      openFallbackIfUnconfigured: openFallback,
    });

    if (res.ok) {
      const nowTime = new Date().toLocaleTimeString('ar-SA', {
        hour: '2-digit',
        minute: '2-digit',
      });
      updateCandidateRow(
        candidate.id,
        {
          emailStatus: res.deliveredDirect ? 'sent' : 'opened',
          emailSentAt: nowTime,
          emailReferenceNo: res.referenceNo,
        },
        'تأكيد إرسال البريد'
      );
      addNotification({
        type: 'success',
        title: res.deliveredDirect
          ? 'تم إرسال البريد الرسمي بنجاح (HR@kas.sa)'
          : 'تم تجهيز وفتح البريد الرسمي للمرشح',
        message: `[${activeStage.stageNameAr}] إشعار قدوم (${candidate.candidateName}) الساعة (${candidate.exactArrivalTimeAr}) أُرسل إلى ${candidate.email}.`,
      });
      return true;
    } else {
      updateCandidateRow(candidate.id, { emailStatus: 'failed' }, 'فشل إرسال البريد');
      addNotification({
        type: 'warning',
        title: 'تعذر إرسال البريد الإلكتروني',
        message: res.errorAr || 'تأكد من صحة البريد الإلكتروني للمرشح.',
      });
      return false;
    }
  };

  const handleSendBothChannelsSingle = async (candidate: HrInterviewCandidateRow) => {
    await Promise.all([
      handleSendWhatsAppSingle(candidate),
      handleSendEmailSingle(candidate, true),
    ]);
  };

  const handleBulkSendEmails = async (scope: 'all' | 'selected' = 'all') => {
    const basePool =
      scope === 'selected'
        ? scheduledCandidates.filter((c) => selectedRowIds.has(c.id) && c.included !== false)
        : scheduledCandidates.filter((c) => c.included !== false);

    const eligible = basePool.filter(
      (c) => c.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email.trim())
    );
    if (eligible.length === 0) {
      addNotification({
        type: 'warning',
        title: 'لا توجد عناوين بريد إلكتروني صالحة',
        message:
          scope === 'selected'
            ? 'المرشحون المحددون لا يملكون عناوين بريد إلكتروني صالحة.'
            : 'يرجى التأكد من وجود بريد إلكتروني صالح للمرشحين المشمولين في هذه المرحلة.',
      });
      return;
    }

    setIsBulkEmailSending(true);
    let sentCount = 0;
    try {
      for (let i = 0; i < eligible.length; i += 1) {
        const cand = eligible[i];
        const ok = await handleSendEmailSingle(cand, eligible.length === 1);
        if (ok) sentCount += 1;
      }

      if (sentCount > 0) {
        addNotification({
          type: 'success',
          title:
            scope === 'selected'
              ? `اكتمل إرسال البريد للمحددين (${sentCount})`
              : `اكتمل إرسال البريد لمرشحي (${activeStage.stageNameAr})`,
          message: `تم إرسال إشعار زمن القدوم الدقيق إلى ${sentCount} من أصل ${eligible.length} مرشح.`,
        });
      } else {
        addNotification({
          type: 'info',
          title: 'استخدم المُرسل التتابعي عند عدم تفعيل بوابة SMTP الصامتة',
          message:
            'بوابة البريد الصامتة غير مفعلة حالياً؛ يمكنك الضغط على زر (إرسال متتابع) لإرسال البريد والواتساب لكل مرشح بنقرة واحدة.',
        });
      }
    } finally {
      setIsBulkEmailSending(false);
    }
  };

  // ─── Derived Lists, Multi-Facet Filters & Stats ────────────────────────────

  const includedCandidates = useMemo(
    () => scheduledCandidates.filter((c) => c.included !== false),
    [scheduledCandidates]
  );

  const distinctSourceSheets = useMemo(() => {
    const set = new Set<string>();
    scheduledCandidates.forEach((c) => {
      if (c.sourceSheetName && c.sourceSheetName.trim()) {
        set.add(c.sourceSheetName.trim());
      }
    });
    return Array.from(set);
  }, [scheduledCandidates]);

  const visibleCandidates = useMemo(() => {
    const q = searchFilter.trim().toLowerCase();
    return scheduledCandidates.filter((c) => {
      if (qualificationFilter !== 'ALL') {
        const qStat = c.qualificationStatus || 'pending';
        if (qStat !== qualificationFilter) return false;
      }

      if (deliveryFilter !== 'ALL') {
        const waDone = c.whatsappStatus === 'sent' || c.whatsappStatus === 'opened';
        const emDone = c.emailStatus === 'sent' || c.emailStatus === 'opened';
        const anyFailed = c.whatsappStatus === 'failed' || c.emailStatus === 'failed';
        if (deliveryFilter === 'SENT_ANY' && !waDone && !emDone) return false;
        if (deliveryFilter === 'SENT_BOTH' && !(waDone && emDone)) return false;
        if (deliveryFilter === 'NOT_SENT' && (waDone || emDone)) return false;
        if (deliveryFilter === 'FAILED' && !anyFailed) return false;
      }

      if (cvFilter !== 'ALL') {
        const hasCv = Boolean(c.cvStorageId || c.cvFileName);
        if (cvFilter === 'WITH_CV' && !hasCv) return false;
        if (cvFilter === 'WITHOUT_CV' && hasCv) return false;
      }

      if (evalFilter !== 'ALL') {
        const isEvaluated = Boolean(c.evaluationCard || c.evaluationScore !== undefined);
        if (evalFilter === 'EVALUATED' && !isEvaluated) return false;
        if (evalFilter === 'NOT_EVALUATED' && isEvaluated) return false;
      }

      if (sheetFilter !== 'ALL') {
        if ((c.sourceSheetName || '') !== sheetFilter) return false;
      }

      if (!q) return true;
      return (
        c.candidateName.toLowerCase().includes(q) ||
        c.phone.includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.jobTitle.toLowerCase().includes(q) ||
        c.department.toLowerCase().includes(q) ||
        (c.nationality || '').toLowerCase().includes(q) ||
        (c.sourceSheetName || '').toLowerCase().includes(q) ||
        c.exactArrivalTimeAr.includes(q)
      );
    });
  }, [
    scheduledCandidates,
    searchFilter,
    qualificationFilter,
    deliveryFilter,
    cvFilter,
    evalFilter,
    sheetFilter,
  ]);

  const handleBulkQualifyTarget = (
    status: InterviewQualificationStatus,
    scope: 'visible' | 'selected' = 'visible'
  ) => {
    const targetIds =
      scope === 'selected' && selectedRowIds.size > 0
        ? selectedRowIds
        : new Set(visibleCandidates.filter((c) => c.included !== false).map((c) => c.id));
    if (targetIds.size === 0) return;
    mutateActiveStage(
      (st) => ({
        ...st,
        candidates: st.candidates.map((c) =>
          targetIds.has(c.id) ? { ...c, qualificationStatus: status } : c
        ),
      }),
      `تحديث حالة التأهل لـ (${targetIds.size} مرشح)`
    );
    addNotification({
      type: 'success',
      title:
        status === 'qualified'
          ? 'تم تأهيل المرشحين بنجاح'
          : 'تم تحديث حالة التقييم للمرشحين',
      message:
        status === 'qualified'
          ? `تم وضع علامة (متأهل ✓) على ${targetIds.size} مرشح — اضغط على زر إنشاء قسم المتأهلين للمرحلة التالية.`
          : `تم تحديث حالة ${targetIds.size} مرشح.`,
    });
  };

  const selectedCandidatesList = useMemo(
    () => scheduledCandidates.filter((c) => selectedRowIds.has(c.id) && c.included !== false),
    [scheduledCandidates, selectedRowIds]
  );

  const sequentialQueueCandidates = useMemo(
    () =>
      sequentialTargetMode === 'selected' && selectedCandidatesList.length > 0
        ? selectedCandidatesList
        : includedCandidates,
    [sequentialTargetMode, selectedCandidatesList, includedCandidates]
  );

  const allVisibleSelected = useMemo(
    () =>
      visibleCandidates.length > 0 &&
      visibleCandidates.every((c) => selectedRowIds.has(c.id)),
    [visibleCandidates, selectedRowIds]
  );

  const toggleSelectAllVisible = () => {
    setSelectedRowIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        visibleCandidates.forEach((c) => next.delete(c.id));
      } else {
        visibleCandidates.forEach((c) => next.add(c.id));
      }
      return next;
    });
  };

  const toggleSelectRow = (id: string) => {
    setSelectedRowIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const magicEyeCandidate = useMemo(
    () =>
      magicEyeState
        ? scheduledCandidates.find((c) => c.id === magicEyeState.candidateId) || null
        : null,
    [scheduledCandidates, magicEyeState]
  );

  const cvAttachedCount = scheduledCandidates.filter(
    (c) => Boolean(c.cvStorageId || c.cvFileName)
  ).length;
  const evaluatedCandidatesCount = scheduledCandidates.filter(
    (c) => Boolean(c.evaluationCard)
  ).length;

  const whatsappSentCount = includedCandidates.filter(
    (c) => c.whatsappStatus === 'sent' || c.whatsappStatus === 'opened'
  ).length;
  const emailSentCount = includedCandidates.filter(
    (c) => c.emailStatus === 'sent' || c.emailStatus === 'opened'
  ).length;

  const totalHoursPart = Math.floor(config.totalDurationMinutes / 60);
  const totalMinutesPart = config.totalDurationMinutes % 60;
  const computedEndTime24 = formatMinutesToTime24(
    parseTime24ToMinutes(config.sessionStartTime) + config.totalDurationMinutes
  );

  const effectiveSenderCompanyAr = config.senderCompanyNameAr?.trim() || companyName;

  const currentStageMeta = useMemo(
    () => ({
      stageNameAr: activeStage.stageNameAr,
      stageNumber: activeStage.stageNumber,
    }),
    [activeStage.stageNameAr, activeStage.stageNumber]
  );

  return (
    <div className="space-y-4 font-sans" dir="rtl">
      {/* 1. Executive Header Banner */}
      <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-[14px] bg-[#141414] text-[#ffffff] flex items-center justify-center shrink-0">
            <Clock className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base sm:text-lg font-bold text-[#141414] m-0">
                جدولة المعاينات وتأهيل المرشحين للمرحلة الثانية وما بعدها.
              </h2>
              <span className="px-2.5 py-0.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[#141414] text-[11px] font-bold">
                باسم: {effectiveSenderCompanyAr}
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold">
                {stages.length} {stages.length === 1 ? 'مرحلة نشطة' : 'مراحل تقييم'}
              </span>
            </div>
            <p className="text-xs text-[#707070] m-0 mt-1">
              يدعم رفع أكثر من ملف وشيت ودمج القوائم، ومطابقة السير الذاتية (CVs) بالأسماء والجوال، واستخراج أسئلة المعاينة من المستندات لتقييم كل مرشح.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Undo / Redo Action History */}
          <button
            type="button"
            disabled={undoStack.length === 0}
            onClick={handleUndo}
            title={
              undoStack.length > 0
                ? `تراجع عن: ${undoStack[undoStack.length - 1].labelAr} (Ctrl+Z)`
                : 'لا توجد إجراءات سابقة للتراجع'
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-xs font-bold transition-colors cursor-pointer disabled:opacity-40"
          >
            <Undo2 className="w-3.5 h-3.5" />
            <span>تراجع{undoStack.length > 0 ? ` (${undoStack.length})` : ''}</span>
          </button>

          {redoStack.length > 0 && (
            <button
              type="button"
              onClick={handleRedo}
              title={`إعادة: ${redoStack[redoStack.length - 1].labelAr} (Ctrl+Y)`}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-xs font-bold transition-colors cursor-pointer"
            >
              <Redo2 className="w-3.5 h-3.5" />
              <span>إعادة</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowBulkCvModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#141414] text-[#141414] text-xs font-bold transition-colors cursor-pointer"
          >
            <FolderUp className="w-3.5 h-3.5" />
            <span>
              رفع ومطابقة السير (CVs){cvAttachedCount > 0 ? ` (${cvAttachedCount})` : ''}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setQuestionBankModalType('GENERAL_HR')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#141414] text-[#141414] text-xs font-bold transition-colors cursor-pointer"
          >
            <ClipboardCheck className="w-3.5 h-3.5" />
            <span>مستند أسئلة التقييم</span>
          </button>

          <button
            type="button"
            onClick={() => downloadInterviewUploadTemplateXlsx(companyId)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-xs font-bold transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>قالب الجدول (.xlsx)</span>
          </button>

          <button
            type="button"
            onClick={() => setShowPasteModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-xs font-bold transition-colors cursor-pointer"
          >
            <ClipboardPaste className="w-3.5 h-3.5" />
            <span>لصق من Excel</span>
          </button>

          <button
            type="button"
            onClick={() => setShowAddRowModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-xs font-bold transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>+ مرشح يدوياً</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold transition-colors cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>رفع شيت / عدة شيتات (Excel / CSV)</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".xlsx,.xls,.csv,.tsv,.json"
            onChange={handleFileChange}
            className="hidden"
          />
        </div>
      </div>

      {/* 2. Multi-Stage Pipeline Stepper + Saved Lists Switcher & List Merger */}
      <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-4 space-y-3">
        {/* Saved Lists & Merge Existing List Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#e0e0e0] text-xs">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-bold text-[#707070]">القوائم المحفوظة:</span>
            <select
              aria-label="اختيار القائمة النشطة"
              value={activeBatchId}
              onChange={(e) => handleSwitchSavedBatch(e.target.value)}
              className="h-8 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] px-3 font-bold text-[#141414] focus:outline-none focus:border-[#141414]"
            >
              {savedBatches.length === 0 ? (
                <option value={activeBatchId}>القائمة الحالية النشطة</option>
              ) : (
                savedBatches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title || b.fileName || b.id}
                  </option>
                ))
              )}
            </select>

            <button
              type="button"
              onClick={() => void handleCreateNewSavedBatch()}
              className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-[11px] font-bold cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              <span>+ قائمة مستقلة جديدة</span>
            </button>
          </div>

          {savedBatches.filter((b) => b.id !== activeBatchId).length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap">
              <GitMerge className="w-3.5 h-3.5 text-[#141414]" />
              <span className="text-[11px] font-bold text-[#707070]">
                إضافة قائمة محفوظة إلى القائمة الحالية:
              </span>
              <select
                aria-label="اختيار قائمة لدمجها مع القائمة الحالية"
                value={mergeSourceBatchId}
                onChange={(e) => setMergeSourceBatchId(e.target.value)}
                className="h-8 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] px-3 text-[11px] font-bold text-[#141414]"
              >
                <option value="">— اختر القائمة المراد إضافتها —</option>
                {savedBatches
                  .filter((b) => b.id !== activeBatchId)
                  .map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title || b.fileName || b.id}
                    </option>
                  ))}
              </select>
              <button
                type="button"
                disabled={!mergeSourceBatchId}
                onClick={handleMergeSavedBatchIntoCurrent}
                className="px-3 py-1 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold cursor-pointer disabled:opacity-40"
              >
                دمج مع القائمة الحالية
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#141414] pl-2">
              <Layers className="w-4 h-4" />
              <span>مراحل المعاينات وأقسام المتأهلين:</span>
            </span>

            {stages.map((st, idx) => {
              const isCurrent = st.id === activeStage.id;
              const stIncluded = st.candidates.filter((c) => c.included !== false).length;
              const stQualified = st.candidates.filter(
                (c) => c.included !== false && c.qualificationStatus === 'qualified'
              ).length;

              return (
                <React.Fragment key={st.id}>
                  {idx > 0 && <ChevronLeft className="w-4 h-4 text-[#707070] shrink-0" />}
                  <div className="inline-flex items-center gap-1">
                    {editingStageTitleId === st.id ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          handleSaveStageTitle(st.id);
                        }}
                        className="inline-flex items-center gap-1"
                      >
                        <input
                          type="text"
                          autoFocus
                          value={editingStageTitleDraft}
                          onChange={(e) => setEditingStageTitleDraft(e.target.value)}
                          onBlur={() => handleSaveStageTitle(st.id)}
                          className="h-8 rounded-full bg-[#f0f0f0] border border-[#141414] px-3 text-xs font-bold text-[#141414] focus:outline-none"
                        />
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveStageId(st.id);
                          setQualificationFilter('ALL');
                          setSelectedRowIds(new Set());
                        }}
                        className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-bold transition-all cursor-pointer border ${
                          isCurrent
                            ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                            : 'bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] border-[#e0e0e0]'
                        }`}
                      >
                        <span>{st.stageNameAr}</span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-mono ${
                            isCurrent
                              ? 'bg-[#262626] text-[#ffffff]'
                              : 'bg-[#ffffff] text-[#141414]'
                          }`}
                        >
                          {stIncluded} مرشح
                          {stQualified > 0 ? ` • ${stQualified} متأهل` : ''}
                        </span>
                      </button>
                    )}

                    {isCurrent && editingStageTitleId !== st.id && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingStageTitleId(st.id);
                          setEditingStageTitleDraft(st.stageNameAr);
                        }}
                        title="تعديل مسمى المرحلة"
                        className="w-7 h-7 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] flex items-center justify-center text-[#141414] cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" />
                      </button>
                    )}

                    {idx > 0 && (
                      <button
                        type="button"
                        onClick={() => handleDeleteStage(st.id)}
                        title="حذف هذه المرحلة"
                        className="w-7 h-7 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] flex items-center justify-center text-[#707070] hover:text-[#141414] cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </React.Fragment>
              );
            })}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {stages.length > 1 && (
              <button
                type="button"
                onClick={() => exportAllStagesWorkbookXlsx(stages, companyName, companyId)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-xs font-bold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تصدير سجل جميع المراحل ({stages.length}) (.xlsx)</span>
              </button>
            )}

            <button
              type="button"
              onClick={openPromoteToNextStageModal}
              disabled={includedCandidates.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold transition-colors cursor-pointer disabled:opacity-40"
            >
              <Award className="w-3.5 h-3.5" />
              <span>
                + إنشاء قسم المتأهلين للمرحلة {stages.length + 1} ({scheduleSummary.qualifiedCount} متأهل)
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* 3. 5-Card Monochrome KPI Summary Strip for Active Stage */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[20px] p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs font-semibold text-[#707070]">
            <span>مرشحو المرحلة الحالية</span>
            <Users className="w-4 h-4 text-[#141414]" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold text-[#141414] font-mono tabular-nums">
              {scheduleSummary.includedCount}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-[#f3f3f3] text-[#141414] text-[10px] font-bold">
              CV: {cvAttachedCount} • تقييم: {evaluatedCandidatesCount}
            </span>
          </div>
        </div>

        <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[20px] p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs font-semibold text-[#707070]">
            <span>المتأهلون للمرحلة التالية</span>
            <UserCheck className="w-4 h-4 text-[#141414]" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold text-[#141414] font-mono tabular-nums">
              {scheduleSummary.qualifiedCount}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-[#f3f3f3] text-[#707070] text-[10px] font-semibold">
              احتياط: {scheduleSummary.waitlistCount}
            </span>
          </div>
        </div>

        <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[20px] p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs font-semibold text-[#707070]">
            <span>إجمالي زمن المرحلة</span>
            <Clock className="w-4 h-4 text-[#141414]" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold text-[#141414] font-mono tabular-nums">
              {scheduleSummary.totalDurationMinutes} د
            </span>
            <span className="px-2 py-0.5 rounded-full bg-[#f3f3f3] text-[#707070] text-[10px] font-semibold">
              {totalHoursPart > 0 ? `${totalHoursPart} س ` : ''}
              {totalMinutesPart > 0 ? `${totalMinutesPart} د` : totalHoursPart > 0 ? 'كاملة' : '0 د'}
            </span>
          </div>
        </div>

        <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[20px] p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs font-semibold text-[#707070]">
            <span>زمن المعاينة الواحدة</span>
            <Sparkles className="w-4 h-4 text-[#141414]" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold text-[#141414] font-mono tabular-nums">
              {scheduleSummary.includedCount > 0 ? `${scheduleSummary.averageSlotMinutes} د` : '—'}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-[#f3f3f3] text-[#141414] text-[10px] font-semibold">
              {scheduleSummary.sessionStartAr} ← {scheduleSummary.sessionEndAr}
            </span>
          </div>
        </div>

        <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[20px] p-4 flex flex-col justify-between col-span-2 lg:col-span-1">
          <div className="flex items-center justify-between text-xs font-semibold text-[#707070]">
            <span>إشعارات المرحلة المرسلة</span>
            <Send className="w-4 h-4 text-[#141414]" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-base font-bold text-[#141414] font-mono tabular-nums">
              واتس {whatsappSentCount} • بريد {emailSentCount}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-[#f3f3f3] text-[#707070] text-[10px] font-semibold">
              من {scheduleSummary.includedCount}
            </span>
          </div>
        </div>
      </div>

      {/* 4. Drag-and-Drop Multi-Sheet Upload Zone + Stage Time Allocation Control Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Upload / Stage Source Card (4 cols) */}
        <div className="lg:col-span-4 bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5 flex flex-col justify-between space-y-3.5">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <h3 className="text-sm font-bold text-[#141414] m-0 flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4" />
                <span>
                  {activeStage.stageNumber === 1
                    ? '1. رفع شيت أو عدة شيتات ودمج القوائم'
                    : `مصدر مرشحي (${activeStage.stageNameAr})`}
                </span>
              </h3>
              {sheetPreview && (
                <button
                  type="button"
                  onClick={() => setShowColumnMapper((v) => !v)}
                  className="px-2.5 py-1 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] text-[11px] font-bold cursor-pointer"
                >
                  ربط الأعمدة ({sheetPreview.headers.length})
                </button>
              )}
            </div>
            <p className="text-[11px] text-[#707070] m-0">
              ارفع ملفاً واحداً أو عدة ملفات (وعدة شيتات داخل ملف Excel الواحد)، واختر إضافتها للقائمة الحالية أو استبدالها.
            </p>
          </div>

          {/* Import Mode Selector: Append to Existing List / Replace / New Batch */}
          <div className="space-y-1.5">
            <span className="block text-[11px] font-bold text-[#141414]">
              وضع استيراد الشيتات الجديدة:
            </span>
            <div className="flex flex-wrap gap-1">
              {(
                [
                  { id: 'append', label: '+ إضافة للقائمة الحالية' },
                  { id: 'replace', label: 'استبدال القائمة' },
                  { id: 'new_batch', label: 'كقائمة مستقلة' },
                ] as Array<{ id: SheetImportMode; label: string }>
              ).map((m) => {
                const isSelected = importMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setImportMode(m.id)}
                    className={`px-2.5 py-1 rounded-full text-[10px] font-bold border cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                        : 'bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] border-[#e0e0e0]'
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
            {importMode === 'append' && (
              <label className="inline-flex items-center gap-1.5 text-[10px] text-[#707070] cursor-pointer pt-0.5">
                <input
                  type="checkbox"
                  checked={deduplicateOnAppend}
                  onChange={(e) => setDeduplicateOnAppend(e.target.checked)}
                  className="accent-[#141414] w-3.5 h-3.5"
                />
                <span>منع تكرار المرشحين تلقائياً عند تطابق رقم الجوال أو البريد</span>
              </label>
            )}
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDraggingFile(true);
            }}
            onDragLeave={() => setIsDraggingFile(false)}
            onDrop={handleDropFile}
            onClick={() => fileInputRef.current?.click()}
            className={`rounded-[20px] border-2 border-dashed p-4 text-center transition-colors cursor-pointer ${
              isDraggingFile
                ? 'border-[#141414] bg-[#f3f3f3]'
                : 'border-[#e0e0e0] bg-[#f3f3f3]/60 hover:border-[#141414]'
            }`}
          >
            <div className="w-9 h-9 rounded-full bg-[#ffffff] border border-[#e0e0e0] flex items-center justify-center mx-auto mb-2">
              <Upload className="w-4 h-4 text-[#141414]" />
            </div>
            <div className="text-xs font-bold text-[#141414]">
              اسحب وأفلت ملفاً أو عدة ملفات وشيتات هنا
            </div>
            <div className="text-[11px] text-[#707070] mt-1">
              {uploadedFileName
                ? `المصدر النشط: ${uploadedFileName} (${scheduledCandidates.length} مرشح)`
                : 'يدعم استيراد عدة شيتات (.xlsx • .xls • .csv • .json)'}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#e0e0e0]">
            <button
              type="button"
              onClick={() => downloadInterviewUploadTemplateXlsx(companyId)}
              className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#141414] hover:underline cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>تحميل نموذج Excel الجاهز للتعبئة</span>
            </button>

            {scheduledCandidates.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  mutateActiveStage(
                    (st) => ({ ...st, fileName: '', candidates: [] }),
                    'تفريغ مرشحي المرحلة'
                  );
                  setSheetPreview(null);
                  setSelectedRowIds(new Set());
                }}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-[#707070] hover:text-[#141414] cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                <span>تفريغ مرشحي هذه المرحلة</span>
              </button>
            )}
          </div>
        </div>

        {/* Time Coordination Engine Card for Active Stage (8 cols) */}
        <div className="lg:col-span-8 bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e0e0e0] pb-3">
            <div>
              <h3 className="text-sm font-bold text-[#141414] m-0 flex items-center gap-2">
                <Sliders className="w-4 h-4" />
                <span>
                  تنسيق وقت كل معاينة في ({activeStage.stageNameAr}) بناءً على إجمالي الزمن
                </span>
              </h3>
              <p className="text-[11px] text-[#707070] m-0 mt-0.5">
                لكل مرحلة إعداداتها الزمنية المستقلة لتقسيم إجمالي زمن المرحلة وتحديد زمن القدوم بالضبط لكل مرشح.
              </p>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {TOTAL_DURATION_PRESETS.map((preset) => {
                const active = config.totalDurationMinutes === preset.minutes;
                return (
                  <button
                    key={preset.minutes}
                    type="button"
                    onClick={() => updateConfigField('totalDurationMinutes', preset.minutes)}
                    className={`px-3 py-1 rounded-full text-[11px] font-bold transition-colors cursor-pointer border ${
                      active
                        ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                        : 'bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] border-[#e0e0e0]'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
            <div>
              <label className="block font-bold text-[#141414] mb-1">تاريخ المرحلة *</label>
              <input
                type="date"
                aria-label="تاريخ المعاينة"
                value={config.interviewDate}
                onChange={(e) => updateConfigField('interviewDate', e.target.value)}
                className="w-full h-10 rounded-[16px] bg-[#f0f0f0] px-3 font-mono font-bold text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
              <span className="block text-[10px] text-[#707070] mt-1">
                {formatDateWithArabicDay(config.interviewDate)}
              </span>
            </div>

            <div>
              <label className="block font-bold text-[#141414] mb-1">وقت بدء المعاينات *</label>
              <input
                type="time"
                aria-label="وقت بدء المعاينات"
                value={config.sessionStartTime}
                onChange={(e) => updateConfigField('sessionStartTime', e.target.value || '09:00')}
                className="w-full h-10 rounded-[16px] bg-[#f0f0f0] px-3 font-mono font-bold text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
              <span className="block text-[10px] text-[#707070] mt-1">
                بداية أول معاينة: {scheduleSummary.sessionStartAr}
              </span>
            </div>

            <div>
              <label className="block font-bold text-[#141414] mb-1">
                إجمالي زمن المعاينة (دقيقة) *
              </label>
              <input
                type="number"
                min={5}
                max={1440}
                aria-label="إجمالي زمن المعاينة بالدقائق"
                value={config.totalDurationMinutes}
                onChange={(e) =>
                  updateConfigField(
                    'totalDurationMinutes',
                    Math.max(1, Math.min(1440, Number(e.target.value) || 60))
                  )
                }
                className="w-full h-10 rounded-[16px] bg-[#f0f0f0] px-3 font-mono font-bold text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
              <span className="block text-[10px] text-[#707070] mt-1">
                ينتهي الجدول: {scheduleSummary.sessionEndAr}
              </span>
            </div>

            <div>
              <label className="block font-bold text-[#141414] mb-1">أو وقت انتهاء الجلسة</label>
              <input
                type="time"
                aria-label="وقت انتهاء الجلسة"
                value={computedEndTime24}
                onChange={(e) => handleSessionEndTimeChange(e.target.value)}
                className="w-full h-10 rounded-[16px] bg-[#f0f0f0] px-3 font-mono font-bold text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
              <span className="block text-[10px] text-[#707070] mt-1">
                يحدّث إجمالي الزمن تلقائياً
              </span>
            </div>

            <div>
              <label className="block font-bold text-[#141414] mb-1">فاصل بين المعاينات (د)</label>
              <input
                type="number"
                min={0}
                max={60}
                aria-label="فاصل استراحة بين المعاينات بالدقائق"
                value={config.bufferMinutesBetween}
                onChange={(e) =>
                  updateConfigField(
                    'bufferMinutesBetween',
                    Math.max(0, Math.min(60, Number(e.target.value) || 0))
                  )
                }
                className="w-full h-10 rounded-[16px] bg-[#f0f0f0] px-3 font-mono font-bold text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
              <span className="block text-[10px] text-[#707070] mt-1">
                إجمالي الفواصل: {scheduleSummary.totalBreakMinutes} د
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-2 border-t border-[#e0e0e0] text-xs items-end">
            <div className="md:col-span-3">
              <label className="block font-bold text-[#141414] mb-1">
                هامش القدوم المبكر قبل الموعد (دقيقة)
              </label>
              <select
                aria-label="هامش القدوم المبكر قبل الموعد"
                value={config.arrivalLeadMinutes}
                onChange={(e) =>
                  updateConfigField('arrivalLeadMinutes', Math.max(0, Number(e.target.value) || 0))
                }
                className="w-full h-10 rounded-[16px] bg-[#f0f0f0] px-3 font-bold text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
              >
                <option value={0}>0 دقيقة (وقت بدء المعاينة بالضبط)</option>
                <option value={5}>قبل المعاينة بـ 5 دقائق</option>
                <option value={10}>قبل المعاينة بـ 10 دقائق</option>
                <option value={15}>قبل المعاينة بـ 15 دقيقة</option>
                <option value={20}>قبل المعاينة بـ 20 دقيقة</option>
                <option value={30}>قبل المعاينة بـ 30 دقيقة</option>
              </select>
            </div>

            <div className="md:col-span-5">
              <label className="block font-bold text-[#141414] mb-1">
                مقر انعقاد المرحلة / رابط الاجتماع
              </label>
              <input
                type="text"
                value={config.defaultLocation}
                onChange={(e) => updateConfigField('defaultLocation', e.target.value)}
                placeholder="مثال: المقر الرئيسي — الرياض (قاعة المقابلات الفنية)"
                className="w-full h-10 rounded-[16px] bg-[#f0f0f0] px-3.5 text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
            </div>

            <div className="md:col-span-4 flex items-center gap-2">
              <div className="flex-1">
                <label className="block font-bold text-[#141414] mb-1">اللجنة المختصة بالمرحلة</label>
                <input
                  type="text"
                  value={config.defaultInterviewer}
                  onChange={(e) => updateConfigField('defaultInterviewer', e.target.value)}
                  placeholder="لجنة التقييم المختصة"
                  className="w-full h-10 rounded-[16px] bg-[#f0f0f0] px-3.5 text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
                />
              </div>
              {scheduledCandidates.length > 0 && (
                <button
                  type="button"
                  onClick={applyDefaultVenueToAll}
                  title="تعميم المقر واللجنة على كافة مرشحي هذه المرحلة"
                  className="h-10 px-3.5 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-[11px] font-bold shrink-0 cursor-pointer"
                >
                  تعميم للكل
                </button>
              )}
            </div>
          </div>

          {/* Editable Company Name in Sent Messages (WhatsApp & Email) */}
          <div className="pt-3 border-t border-[#e0e0e0] space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="font-bold text-[#141414] flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5" />
                <span>اسم الشركة في الرسالة المرسلة (واتساب + بريد إلكتروني):</span>
              </label>
              <div className="flex items-center gap-1 flex-wrap">
                {COMPANY_MESSAGE_NAME_PRESETS.map((preset) => {
                  const isSelected = effectiveSenderCompanyAr === preset.nameAr;
                  return (
                    <button
                      key={preset.code}
                      type="button"
                      onClick={() => {
                        mutateActiveStage((st) => ({
                          ...st,
                          config: {
                            ...st.config,
                            senderCompanyNameAr: preset.nameAr,
                            senderCompanyNameEn: preset.nameEn,
                          },
                        }));
                      }}
                      className={`px-2.5 py-1 rounded-full text-[10px] font-bold transition-colors cursor-pointer border ${
                        isSelected
                          ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                          : 'bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] border-[#e0e0e0]'
                      }`}
                    >
                      {preset.shortLabel}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <input
                  type="text"
                  aria-label="اسم الشركة بالعربية في الرسالة المرسلة"
                  value={config.senderCompanyNameAr ?? companyName}
                  onChange={(e) => updateConfigField('senderCompanyNameAr', e.target.value)}
                  placeholder="اكتب اسم الشركة بالعربية كما سيظهر للمرشح..."
                  className="w-full h-10 rounded-[16px] bg-[#f0f0f0] px-3.5 font-bold text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
                />
                <span className="block text-[10px] text-[#707070] mt-1">
                  يُعوّض تلقائياً مكان المتغير {'{company}'} في رسائل الواتساب والبريد
                </span>
              </div>

              <div>
                <input
                  type="text"
                  dir="ltr"
                  aria-label="اسم الشركة بالإنجليزية في البريد الإلكتروني"
                  value={config.senderCompanyNameEn ?? ''}
                  onChange={(e) => updateConfigField('senderCompanyNameEn', e.target.value)}
                  placeholder="Company Name in English (optional for bilingual Email)"
                  className="w-full h-10 rounded-[16px] bg-[#f0f0f0] px-3.5 text-left font-semibold text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
                />
                <span className="block text-[10px] text-[#707070] mt-1">
                  الاسم الإنجليزي للقسم الإنجليزي في رسائل الواتساب والبريد ({'{company_en}'})
                </span>
              </div>
            </div>
          </div>

          {/* Message Language Strategy Selector: Bilingual (AR+EN) / Auto by Nationality / AR / EN */}
          <div className="pt-3 border-t border-[#e0e0e0] space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="font-bold text-[#141414] flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5" />
                <span>لغة رسائل الواتساب والبريد المرسلة:</span>
              </label>
              <span className="text-[10px] text-[#707070]">
                {(config.messageLanguageMode || 'bilingual') === 'bilingual'
                  ? 'تُرسل كل رسالة بالعربية والإنجليزية معاً لضمان الوضوح لكل الجنسيات'
                  : config.messageLanguageMode === 'by_nationality'
                    ? 'تحديد تلقائي: الجنسيات العربية بالعربي، وغير العربية بالإنجليزية'
                    : config.messageLanguageMode === 'ar'
                      ? 'إرسال جميع الرسائل باللغة العربية فقط'
                      : 'Send all WhatsApp & Email notifications in English only'}
              </span>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {(
                [
                  { id: 'bilingual', label: 'باللغتين (عربي + إنجليزي)' },
                  { id: 'by_nationality', label: 'تلقائي حسب الجنسية' },
                  { id: 'ar', label: 'عربي فقط' },
                  { id: 'en', label: 'English Only' },
                ] as Array<{ id: InterviewMessageLanguageMode; label: string }>
              ).map((opt) => {
                const active = (config.messageLanguageMode || 'bilingual') === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateConfigField('messageLanguageMode', opt.id)}
                    className={`px-3.5 py-1.5 rounded-full text-[11px] font-bold transition-colors cursor-pointer border ${
                      active
                        ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                        : 'bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] border-[#e0e0e0]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {scheduleSummary.hasDurationOverflowWarning && scheduleSummary.overflowWarningAr && (
            <div className="p-3 rounded-[16px] bg-[#f3f3f3] border border-[#141414] flex items-center gap-2 text-xs font-bold text-[#141414]">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{scheduleSummary.overflowWarningAr}</span>
            </div>
          )}
        </div>
      </div>

      {/* Collapsible Column Mapping Bar */}
      {showColumnMapper && sheetPreview && (
        <div className="bg-[#ffffff] border border-[#141414] rounded-[24px] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="text-sm font-bold text-[#141414] m-0">
                تخصيص ربط أعمدة الملف المرفوع ({sheetPreview.fileName})
              </h4>
              <p className="text-[11px] text-[#707070] m-0 mt-0.5">
                تم التعرف على الأعمدة تلقائياً — يمكنك تعديل أي عمود أدناه ثم الضغط على تطبيق الربط.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowColumnMapper(false)}
              className="w-8 h-8 rounded-full bg-[#f3f3f3] flex items-center justify-center text-[#141414] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-xs">
            {CANONICAL_FIELD_LABELS.map((f) => (
              <div key={f.key}>
                <label className="block font-bold text-[#141414] mb-1">{f.label}</label>
                <select
                  value={customMapping[f.key] ?? ''}
                  onChange={(e) =>
                    setCustomMapping((prev) => ({ ...prev, [f.key]: e.target.value }))
                  }
                  className="w-full h-9 rounded-[14px] bg-[#f0f0f0] px-2.5 text-xs font-semibold text-[#141414]"
                >
                  <option value="">— غير مربوط —</option>
                  {sheetPreview.headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[#e0e0e0]">
            <button
              type="button"
              onClick={() => setShowColumnMapper(false)}
              className="px-4 py-1.5 rounded-full bg-[#f3f3f3] text-[#141414] text-xs font-bold cursor-pointer"
            >
              إغلاق
            </button>
            <button
              type="button"
              onClick={handleApplyRemappedColumns}
              className="px-5 py-1.5 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold cursor-pointer"
            >
              تطبيق ربط الأعمدة وإعادة احتساب الأوقات
            </button>
          </div>
        </div>
      )}

      {/* Collapsible WhatsApp & Email Message Template Studio (Per Stage) */}
      {showTemplateEditor && (
        <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e0e0e0] pb-3">
            <div>
              <h4 className="text-sm font-bold text-[#141414] m-0">
                تخصيص قالب رسائل ({activeStage.stageNameAr}) — واتساب وبريد رسمي
              </h4>
              <p className="text-[11px] text-[#707070] m-0 mt-0.5">
                المتغيرات المتاحة:{' '}
                <code className="bg-[#f3f3f3] px-1.5 py-0.5 rounded font-mono">
                  {'{name}'} {'{stage_name}'} {'{arrival_time}'} {'{start_time}'} {'{end_time}'}{' '}
                  {'{duration}'} {'{date_ar}'} {'{job_title}'} {'{location}'} {'{interviewer}'}
                </code>
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const isQualStage = activeStage.stageNumber > 1;
                  mutateActiveStage((st) => ({
                    ...st,
                    config: {
                      ...st.config,
                      whatsappTemplate: isQualStage
                        ? DEFAULT_QUALIFIED_STAGE_WHATSAPP_TEMPLATE
                        : DEFAULT_WHATSAPP_INTERVIEW_TEMPLATE,
                      whatsappTemplateEn: isQualStage
                        ? DEFAULT_QUALIFIED_STAGE_WHATSAPP_TEMPLATE_EN
                        : DEFAULT_WHATSAPP_INTERVIEW_TEMPLATE_EN,
                      emailSubjectTemplate: isQualStage
                        ? DEFAULT_QUALIFIED_STAGE_EMAIL_SUBJECT_TEMPLATE
                        : DEFAULT_EMAIL_SUBJECT_TEMPLATE,
                      emailBodyArTemplate: isQualStage
                        ? DEFAULT_QUALIFIED_STAGE_EMAIL_BODY_AR_TEMPLATE
                        : DEFAULT_EMAIL_BODY_AR_TEMPLATE,
                      emailBodyEnTemplate: isQualStage
                        ? DEFAULT_QUALIFIED_STAGE_EMAIL_BODY_EN_TEMPLATE
                        : DEFAULT_EMAIL_BODY_EN_TEMPLATE,
                    },
                  }));
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#f3f3f3] text-[#141414] text-xs font-bold cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>استعادة القالب القياسي للمرحلة</span>
              </button>
              <button
                type="button"
                onClick={() => setShowTemplateEditor(false)}
                className="px-3.5 py-1.5 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold cursor-pointer"
              >
                تم
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
            <div className="space-y-2">
              <label className="block font-bold text-[#141414]">
                قالب رسالة الواتساب — العربي ({'{company}'} / {'{arrival_time}'})
              </label>
              <textarea
                rows={6}
                value={config.whatsappTemplate}
                onChange={(e) => updateConfigField('whatsappTemplate', e.target.value)}
                className="w-full rounded-[16px] bg-[#f0f0f0] p-3 text-xs leading-relaxed text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
              <label className="block font-bold text-[#141414] pt-1">
                WhatsApp Template — English ({'{company_en}'} / {'{arrival_time_en}'})
              </label>
              <textarea
                rows={6}
                dir="ltr"
                value={
                  config.whatsappTemplateEn ??
                  (activeStage.stageNumber > 1
                    ? DEFAULT_QUALIFIED_STAGE_WHATSAPP_TEMPLATE_EN
                    : DEFAULT_WHATSAPP_INTERVIEW_TEMPLATE_EN)
                }
                onChange={(e) => updateConfigField('whatsappTemplateEn', e.target.value)}
                className="w-full rounded-[16px] bg-[#f0f0f0] p-3 text-xs text-left leading-relaxed text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
            </div>

            <div className="space-y-2">
              <label className="block font-bold text-[#141414]">عنوان ونص البريد الإلكتروني الرسمي (عربي)</label>
              <input
                type="text"
                value={config.emailSubjectTemplate}
                onChange={(e) => updateConfigField('emailSubjectTemplate', e.target.value)}
                className="w-full h-9 rounded-[14px] bg-[#f0f0f0] px-3 text-xs font-bold text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
              <textarea
                rows={5}
                value={config.emailBodyArTemplate}
                onChange={(e) => updateConfigField('emailBodyArTemplate', e.target.value)}
                className="w-full rounded-[16px] bg-[#f0f0f0] p-3 text-xs leading-relaxed text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
              <label className="block font-bold text-[#141414] pt-1">Official Email Body — English</label>
              <textarea
                rows={5}
                dir="ltr"
                value={config.emailBodyEnTemplate}
                onChange={(e) => updateConfigField('emailBodyEnTemplate', e.target.value)}
                className="w-full rounded-[16px] bg-[#f0f0f0] p-3 text-xs text-left leading-relaxed text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
            </div>
          </div>
        </div>
      )}

      {/* 5. Coordinated Schedule, Multi-Select, Comprehensive Filters, CVs & Evaluation */}
      <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] overflow-hidden">
        <div className="p-4 border-b border-[#e0e0e0] space-y-3">
          {/* Primary Toolbar: Title, Search, Templates, Exports & Bulk Dispatch */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-bold text-[#141414] m-0">
                جدول ({activeStage.stageNameAr}) وتأهيل المرشحين وإرسال المواعيد ({visibleCandidates.length} من {includedCandidates.length} مرشح)
              </h3>
              {rawCandidates.some((c) => (c.customDurationMinutes || 0) > 0) && (
                <button
                  type="button"
                  onClick={clearCustomDurations}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] text-[11px] font-bold cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>مساواة المدد تلقائياً</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <input
                type="text"
                placeholder="بحث بالاسم، الجوال، الشيت، الوظيفة..."
                value={searchFilter}
                onChange={(e) => setSearchFilter(e.target.value)}
                className="h-8 w-52 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] px-3 text-xs text-[#141414] placeholder-[#707070] focus:outline-none focus:border-[#141414]"
              />

              <button
                type="button"
                onClick={() => setShowTemplateEditor((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold border transition-colors cursor-pointer ${
                  showTemplateEditor
                    ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                    : 'bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] border-[#e0e0e0]'
                }`}
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>صيغة رسائل المرحلة</span>
              </button>

              {includedCandidates.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      exportScheduledInterviewsXlsx(
                        scheduledCandidates,
                        config,
                        companyName,
                        companyId,
                        activeStage.stageNameAr
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-xs font-bold cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>تصدير المرحلة (.xlsx)</span>
                  </button>

                  {evaluatedCandidatesCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const evals = scheduledCandidates
                          .map((c) => c.evaluationCard)
                          .filter((ev): ev is NonNullable<typeof ev> => Boolean(ev));
                        if (evals.length > 0) {
                          exportCandidateEvaluationsXlsx(evals, activeStage.stageNameAr, companyId);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#141414] text-[#141414] text-xs font-bold cursor-pointer"
                    >
                      <ClipboardCheck className="w-3.5 h-3.5" />
                      <span>تصدير التقييمات ({evaluatedCandidatesCount}) (.xlsx)</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={isBulkEmailSending}
                    onClick={() =>
                      void handleBulkSendEmails(
                        selectedRowIds.size > 0 ? 'selected' : 'all'
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#141414] text-[#141414] text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    <span>
                      {isBulkEmailSending
                        ? 'جاري إرسال البريد...'
                        : selectedRowIds.size > 0
                          ? `إرسال البريد للمحددين (${selectedRowIds.size})`
                          : 'إرسال البريد للكل'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setSequentialTargetMode(selectedRowIds.size > 0 ? 'selected' : 'all');
                      setSequentialCursor(0);
                      setShowSequentialSenderModal(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>
                      {selectedRowIds.size > 0
                        ? `إرسال متتابع للمحددين (${selectedRowIds.size})`
                        : 'إرسال للكل متتابع (واتس + بريد)'}
                    </span>
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Selection, "تم الإرسال للكل / للمحددين" & Bulk Actions Strip */}
          {scheduledCandidates.length > 0 && (
            <div className="pt-2.5 border-t border-[#e0e0e0] flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={toggleSelectAllVisible}
                  className={`inline-flex items-center gap-1 px-3 py-1 rounded-full font-bold border cursor-pointer ${
                    allVisibleSelected
                      ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                      : 'bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] border-[#e0e0e0]'
                  }`}
                >
                  <CheckSquare className="w-3 h-3" />
                  <span>
                    {allVisibleSelected
                      ? `إلغاء تحديد المعروضين (${visibleCandidates.length})`
                      : `تحديد المعروضين (${visibleCandidates.length})`}
                  </span>
                </button>

                {selectedRowIds.size > 0 && (
                  <>
                    <span className="px-2.5 py-1 rounded-full bg-[#141414] text-[#ffffff] font-bold">
                      تم اختيار {selectedRowIds.size} مرشح
                    </span>
                    <button
                      type="button"
                      onClick={() => handleMarkDeliveryStatus('selected', 'sent')}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#141414] text-[#141414] font-bold cursor-pointer"
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      <span>تم الإرسال للمحددين ✓</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleBulkQualifyTarget('qualified', 'selected')}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] font-bold cursor-pointer"
                    >
                      <UserCheck className="w-3 h-3" />
                      <span>تأهيل المحددين</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleRemoveSelectedCandidates}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#707070] hover:text-[#141414] font-bold cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>حذف المحددين</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedRowIds(new Set())}
                      className="px-2.5 py-1 rounded-full text-[#707070] hover:text-[#141414] font-bold cursor-pointer"
                    >
                      مسح التحديد
                    </button>
                  </>
                )}
              </div>

              {/* 1-Click Mark "Sent to All" & Reset Sent Status */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => handleMarkDeliveryStatus('all', 'sent')}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] font-bold cursor-pointer"
                  title="وضع علامة (تم الإرسال) للواتساب والبريد على جميع مرشحي هذه المرحلة دفعة واحدة"
                >
                  <CheckCircle2 className="w-3 h-3" />
                  <span>تم الإرسال للكل ✓</span>
                </button>

                {(whatsappSentCount > 0 || emailSentCount > 0) && (
                  <button
                    type="button"
                    onClick={() =>
                      handleMarkDeliveryStatus(
                        selectedRowIds.size > 0 ? 'selected' : 'all',
                        'idle'
                      )
                    }
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#707070] hover:text-[#141414] font-bold cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>
                      {selectedRowIds.size > 0 ? 'إعادة ضبط إرسال المحددين' : 'إعادة ضبط حالة الإرسال'}
                    </span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Multi-Facet Filter Bar: Qualification + Delivery + CV + Evaluation + Source Sheet */}
          {scheduledCandidates.length > 0 && (
            <div className="pt-2.5 border-t border-[#e0e0e0] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#707070] pl-1">
                  <Filter className="w-3 h-3" />
                  <span>فلترة:</span>
                </span>
                {(
                  [
                    { id: 'ALL', label: `الكل (${includedCandidates.length})` },
                    { id: 'qualified', label: `المتأهلون (${scheduleSummary.qualifiedCount})` },
                    { id: 'pending', label: `قيد التقييم (${scheduleSummary.pendingEvaluationCount})` },
                    { id: 'waitlist', label: `احتياط (${scheduleSummary.waitlistCount})` },
                    { id: 'rejected', label: `مستبعد (${scheduleSummary.rejectedCount})` },
                  ] as Array<{ id: QualificationFilterMode; label: string }>
                ).map((pill) => {
                  const active = qualificationFilter === pill.id;
                  return (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => setQualificationFilter(pill.id)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition-colors cursor-pointer border ${
                        active
                          ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                          : 'bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] border-[#e0e0e0]'
                      }`}
                    >
                      {pill.label}
                    </button>
                  );
                })}

                <select
                  aria-label="فلترة حسب حالة الإرسال"
                  value={deliveryFilter}
                  onChange={(e) => setDeliveryFilter(e.target.value as DeliveryFilterMode)}
                  className="h-7 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] px-2.5 text-[11px] font-bold text-[#141414]"
                >
                  <option value="ALL">حالة الإرسال: الكل</option>
                  <option value="SENT_ANY">تم الإرسال (واتس أو بريد)</option>
                  <option value="SENT_BOTH">مكتمل القناتين (واتس + بريد)</option>
                  <option value="NOT_SENT">لم يُرسل بعد</option>
                  <option value="FAILED">فشل الإرسال</option>
                </select>

                <select
                  aria-label="فلترة حسب السيرة الذاتية"
                  value={cvFilter}
                  onChange={(e) => setCvFilter(e.target.value as CvFilterMode)}
                  className="h-7 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] px-2.5 text-[11px] font-bold text-[#141414]"
                >
                  <option value="ALL">السيرة الذاتية: الكل</option>
                  <option value="WITH_CV">مرفق له CV ({cvAttachedCount})</option>
                  <option value="WITHOUT_CV">
                    بدون CV ({scheduledCandidates.length - cvAttachedCount})
                  </option>
                </select>

                <select
                  aria-label="فلترة حسب ملف التقييم"
                  value={evalFilter}
                  onChange={(e) => setEvalFilter(e.target.value as EvaluationFilterMode)}
                  className="h-7 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] px-2.5 text-[11px] font-bold text-[#141414]"
                >
                  <option value="ALL">التقييم: الكل</option>
                  <option value="EVALUATED">تم تقييمه ({evaluatedCandidatesCount})</option>
                  <option value="NOT_EVALUATED">بانتظار التقييم</option>
                </select>

                {distinctSourceSheets.length > 1 && (
                  <select
                    aria-label="فلترة حسب الشيت المصدر"
                    value={sheetFilter}
                    onChange={(e) => setSheetFilter(e.target.value)}
                    className="h-7 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] px-2.5 text-[11px] font-bold text-[#141414]"
                  >
                    <option value="ALL">كل الشيتات ({distinctSourceSheets.length})</option>
                    {distinctSourceSheets.map((sh) => (
                      <option key={sh} value={sh}>
                        {sh}
                      </option>
                    ))}
                  </select>
                )}

                {(qualificationFilter !== 'ALL' ||
                  deliveryFilter !== 'ALL' ||
                  cvFilter !== 'ALL' ||
                  evalFilter !== 'ALL' ||
                  sheetFilter !== 'ALL' ||
                  searchFilter.trim() !== '') && (
                  <button
                    type="button"
                    onClick={() => {
                      setQualificationFilter('ALL');
                      setDeliveryFilter('ALL');
                      setCvFilter('ALL');
                      setEvalFilter('ALL');
                      setSheetFilter('ALL');
                      setSearchFilter('');
                    }}
                    className="px-2.5 py-1 rounded-full bg-[#141414] text-[#ffffff] text-[10px] font-bold cursor-pointer"
                  >
                    إلغاء الفلاتر
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => handleBulkQualifyTarget('qualified', 'visible')}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-[11px] font-bold cursor-pointer"
                >
                  <Check className="w-3 h-3" />
                  <span>تأهيل جميع المعروضين</span>
                </button>

                {scheduleSummary.qualifiedCount > 0 && (
                  <button
                    type="button"
                    onClick={openPromoteToNextStageModal}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-[11px] font-bold cursor-pointer"
                  >
                    <Award className="w-3.5 h-3.5" />
                    <span>
                      ترحيل الـ ({scheduleSummary.qualifiedCount}) المتأهلين إلى قسم المرحلة{' '}
                      {stages.length + 1} ←
                    </span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {scheduledCandidates.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <div className="w-12 h-12 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] flex items-center justify-center mx-auto">
              <Calendar className="w-5 h-5 text-[#141414]" />
            </div>
            <div className="text-sm font-bold text-[#141414]">
              لا يوجد مرشحون في ({activeStage.stageNameAr}) حالياً
            </div>
            <p className="text-xs text-[#707070] max-w-md mx-auto">
              ارفع ملف Excel واحد أو عدة ملفات وشيتات، أو الصق البيانات مباشرة، واربط السير الذاتية وملف أسئلة المعاينة لتقييم المرشحين.
            </p>
            <div className="flex items-center justify-center gap-2 pt-2 flex-wrap">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>رفع شيت أو عدة شيتات الآن</span>
              </button>
              <button
                type="button"
                onClick={() => downloadInterviewUploadTemplateXlsx(companyId)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[#141414] text-xs font-bold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تنزيل نموذج Excel فارغ</span>
              </button>
              <button
                type="button"
                onClick={() => setShowAddRowModal(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[#141414] text-xs font-bold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>إضافة مرشح يدوياً</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs text-[#141414]">
              <thead className="bg-[#f3f3f3] text-[#707070] font-bold border-b border-[#e0e0e0]">
                <tr>
                  <th className="p-3 text-center w-24">
                    <div className="inline-flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={allVisibleSelected}
                        onChange={toggleSelectAllVisible}
                        title="تحديد / إلغاء تحديد جميع المرشحين المعروضين"
                        aria-label="تحديد جميع المرشحين المعروضين"
                        className="accent-[#141414] w-3.5 h-3.5 cursor-pointer"
                      />
                      <span>الترتيب</span>
                    </div>
                  </th>
                  <th className="p-3">بيانات المرشح والوظيفة</th>
                  <th className="p-3">الجوال (واتساب) والبريد</th>
                  <th className="p-3">زمن القدوم بالضبط</th>
                  <th className="p-3">فترة المعاينة والمدة</th>
                  <th className="p-3 text-center">ملف التقييم والتأهل</th>
                  <th className="p-3 text-center">حالة الإبلاغ</th>
                  <th className="p-3 text-center">الإرسال • الـ CV • العين السحرية</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e0e0e0]">
                {visibleCandidates.map((cand) => {
                  const realIdx = rawCandidates.findIndex((r) => r.id === cand.id);
                  const isExcluded = cand.included === false;
                  const isRowSelected = selectedRowIds.has(cand.id);
                  const qStatus = cand.qualificationStatus || 'pending';
                  const hasCv = Boolean(cand.cvStorageId || cand.cvFileName);
                  const hasEvalCard = Boolean(cand.evaluationCard);

                  return (
                    <tr
                      key={cand.id}
                      className={`transition-colors ${
                        isExcluded
                          ? 'opacity-50 bg-[#f3f3f3]/40'
                          : isRowSelected
                            ? 'bg-[#f3f3f3]'
                            : 'hover:bg-[#f3f3f3]/50'
                      }`}
                    >
                      {/* Selection Checkbox + Order + Reorder + Time Inclusion */}
                      <td className="p-3 text-center">
                        <div className="flex items-center justify-center gap-1">
                          <input
                            type="checkbox"
                            checked={isRowSelected}
                            onChange={() => toggleSelectRow(cand.id)}
                            title="تحديد هذا المرشح للإرسال أو الإجراء الجماعي"
                            aria-label={`تحديد المرشح ${cand.candidateName}`}
                            className="accent-[#141414] w-3.5 h-3.5 cursor-pointer"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              updateCandidateRow(
                                cand.id,
                                { included: isExcluded },
                                isExcluded ? 'إعادة تضمين مرشح بالوقت' : 'استبعاد مؤقت لمرشح من الوقت'
                              )
                            }
                            title={
                              isExcluded
                                ? 'اضغط لإعادة تضمينه في حساب الأوقات'
                                : 'مشمول في توزيع الأوقات (اضغط للاستبعاد المؤقت)'
                            }
                            className={`font-mono font-bold w-6 h-6 rounded-full text-[11px] flex items-center justify-center cursor-pointer border ${
                              isExcluded
                                ? 'bg-[#ffffff] text-[#707070] border-[#e0e0e0]'
                                : 'bg-[#141414] text-[#ffffff] border-[#141414]'
                            }`}
                          >
                            {isExcluded ? '—' : cand.orderIndex}
                          </button>
                          <div className="flex flex-col">
                            <button
                              type="button"
                              disabled={realIdx <= 0}
                              onClick={() => moveCandidateRow(realIdx, -1)}
                              title="تقديم الموعد لأعلى"
                              className="p-0.5 text-[#707070] hover:text-[#141414] disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              disabled={realIdx < 0 || realIdx >= rawCandidates.length - 1}
                              onClick={() => moveCandidateRow(realIdx, 1)}
                              title="تأخير الموعد لأسفل"
                              className="p-0.5 text-[#707070] hover:text-[#141414] disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      </td>

                      {/* Candidate Name, Job, Venue, Nationality & Sheet Source */}
                      <td className="p-3 min-w-[195px]">
                        <input
                          type="text"
                          value={cand.candidateName}
                          onChange={(e) =>
                            updateCandidateRow(cand.id, { candidateName: e.target.value })
                          }
                          aria-label={`اسم المرشح ${cand.candidateName}`}
                          className="w-full bg-transparent font-bold text-[#141414] border-b border-transparent focus:border-[#141414] focus:outline-none py-0.5"
                        />
                        <input
                          type="text"
                          value={cand.jobTitle}
                          onChange={(e) =>
                            updateCandidateRow(cand.id, { jobTitle: e.target.value })
                          }
                          aria-label={`وظيفة المرشح ${cand.candidateName}`}
                          className="w-full bg-transparent text-[11px] text-[#707070] border-b border-transparent focus:border-[#141414] focus:outline-none"
                        />
                        <div className="flex items-center gap-1 mt-0.5">
                          <MapPin className="w-2.5 h-2.5 text-[#707070] shrink-0" />
                          <input
                            type="text"
                            value={cand.location}
                            onChange={(e) =>
                              updateCandidateRow(cand.id, { location: e.target.value })
                            }
                            aria-label={`مقر معاينة ${cand.candidateName}`}
                            className="w-full bg-transparent text-[10px] text-[#707070] border-b border-transparent focus:border-[#141414] focus:outline-none"
                          />
                        </div>
                        <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                          <Globe className="w-2.5 h-2.5 text-[#707070] shrink-0" />
                          <input
                            type="text"
                            value={cand.nationality || ''}
                            placeholder="الجنسية..."
                            onChange={(e) =>
                              updateCandidateRow(cand.id, { nationality: e.target.value })
                            }
                            aria-label={`جنسية ${cand.candidateName}`}
                            className="w-24 bg-[#f3f3f3] rounded-full px-2 py-0.5 text-[10px] font-semibold text-[#141414] focus:outline-none focus:ring-1 focus:ring-[#141414]"
                          />
                          <span className="px-2 py-0.5 rounded-full bg-[#141414] text-[#ffffff] text-[9px] font-bold shrink-0">
                            {getCandidateLanguageBadgeLabelAr(
                              resolveCandidateMessageLanguage(cand, config)
                            )}
                          </span>
                          {distinctSourceSheets.length > 1 && cand.sourceSheetName && (
                            <span
                              className="px-2 py-0.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[#707070] text-[9px] font-semibold truncate max-w-[130px]"
                              title={`الشيت المصدر: ${cand.sourceSheetName}`}
                            >
                              {cand.sourceSheetName}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Phone & Email */}
                      <td className="p-3 min-w-[185px] space-y-1">
                        <input
                          type="tel"
                          dir="ltr"
                          value={cand.phone}
                          placeholder="05XXXXXXXX"
                          onChange={(e) => updateCandidateRow(cand.id, { phone: e.target.value })}
                          aria-label={`جوال المرشح ${cand.candidateName}`}
                          className="w-full rounded-[10px] bg-[#f3f3f3] px-2.5 py-1 font-mono text-[11px] text-right text-[#141414] focus:outline-none focus:ring-1 focus:ring-[#141414]"
                        />
                        <input
                          type="email"
                          dir="ltr"
                          value={cand.email}
                          placeholder="email@domain.com"
                          onChange={(e) => updateCandidateRow(cand.id, { email: e.target.value })}
                          aria-label={`بريد المرشح ${cand.candidateName}`}
                          className="w-full rounded-[10px] bg-[#f3f3f3] px-2.5 py-1 font-mono text-[11px] text-right text-[#141414] focus:outline-none focus:ring-1 focus:ring-[#141414]"
                        />
                      </td>

                      {/* Exact Arrival Time Badge */}
                      <td className="p-3 whitespace-nowrap">
                        {isExcluded ? (
                          <span className="text-[#707070]">مستبعد مؤقتاً</span>
                        ) : (
                          <div className="space-y-1">
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#141414] text-[#ffffff] font-bold text-xs">
                              <Clock className="w-3 h-3" />
                              <span>{cand.exactArrivalTimeAr}</span>
                            </span>
                            <div className="text-[10px] text-[#707070] font-mono">
                              24h: {cand.exactArrivalTime24} • {config.interviewDate}
                            </div>
                          </div>
                        )}
                      </td>

                      {/* Interview Slot & Custom Duration Input */}
                      <td className="p-3 whitespace-nowrap">
                        {isExcluded ? (
                          <span className="text-[#707070]">—</span>
                        ) : (
                          <div className="space-y-1">
                            <div className="font-bold text-[#141414]">
                              {cand.startTimeAr} ← {cand.endTimeAr}
                            </div>
                            <div className="flex items-center gap-1.5 text-[11px] text-[#707070]">
                              <span>المدة:</span>
                              <input
                                type="number"
                                min={1}
                                max={480}
                                value={cand.customDurationMinutes ?? cand.slotDurationMinutes}
                                onChange={(e) => {
                                  const val = Number(e.target.value);
                                  updateCandidateRow(cand.id, {
                                    customDurationMinutes:
                                      Number.isFinite(val) && val > 0 ? Math.round(val) : undefined,
                                  });
                                }}
                                title="تخصيص مدة هذا المرشح بالدقائق (يُعاد توزيع الباقي تلقائياً)"
                                className="w-14 h-6 rounded-[8px] bg-[#f0f0f0] px-1.5 text-center font-mono font-bold text-[#141414] focus:outline-none focus:ring-1 focus:ring-[#141414]"
                              />
                              <span>د</span>
                            </div>
                          </div>
                        )}
                      </td>

                      {/* Evaluation Scorecard Button + Qualification Pills */}
                      <td className="p-3 text-center whitespace-nowrap">
                        <div className="flex flex-col items-center gap-1.5">
                          <div className="inline-flex items-center gap-1 bg-[#f3f3f3] p-0.5 rounded-full border border-[#e0e0e0]">
                            <button
                              type="button"
                              disabled={isExcluded}
                              onClick={() =>
                                updateCandidateRow(cand.id, {
                                  qualificationStatus:
                                    qStatus === 'qualified' ? 'pending' : 'qualified',
                                })
                              }
                              className={`px-2.5 py-1 rounded-full text-[10px] font-bold transition-colors cursor-pointer ${
                                qStatus === 'qualified'
                                  ? 'bg-[#141414] text-[#ffffff]'
                                  : 'text-[#141414] hover:bg-[#e0e0e0]'
                              }`}
                            >
                              {qStatus === 'qualified' ? 'متأهل ✓' : 'تأهيل'}
                            </button>

                            <button
                              type="button"
                              disabled={isExcluded}
                              onClick={() =>
                                updateCandidateRow(cand.id, {
                                  qualificationStatus:
                                    qStatus === 'waitlist' ? 'pending' : 'waitlist',
                                })
                              }
                              className={`px-2 py-1 rounded-full text-[10px] font-bold transition-colors cursor-pointer ${
                                qStatus === 'waitlist'
                                  ? 'bg-[#262626] text-[#ffffff]'
                                  : 'text-[#707070] hover:bg-[#e0e0e0]'
                              }`}
                            >
                              احتياط
                            </button>

                            <button
                              type="button"
                              disabled={isExcluded}
                              onClick={() =>
                                updateCandidateRow(cand.id, {
                                  qualificationStatus:
                                    qStatus === 'rejected' ? 'pending' : 'rejected',
                                })
                              }
                              className={`px-2 py-1 rounded-full text-[10px] font-bold transition-colors cursor-pointer ${
                                qStatus === 'rejected'
                                  ? 'bg-[#141414] text-[#ffffff]'
                                  : 'text-[#707070] hover:bg-[#e0e0e0]'
                              }`}
                            >
                              استبعاد
                            </button>
                          </div>

                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setMagicEyeState({
                                  candidateId: cand.id,
                                  initialTab: 'evaluation',
                                })
                              }
                              title="فتح ملف تقييم المقابلة والأسئلة لهذا المرشح"
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold border cursor-pointer transition-colors ${
                                hasEvalCard
                                  ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                                  : 'bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] border-[#e0e0e0]'
                              }`}
                            >
                              <ClipboardCheck className="w-3 h-3" />
                              <span>
                                {hasEvalCard
                                  ? `التقييم ${cand.evaluationCard?.overallScorePercent ?? cand.evaluationScore ?? 0}% ✓`
                                  : 'ملف التقييم'}
                              </span>
                            </button>

                            <input
                              type="number"
                              min={0}
                              max={100}
                              placeholder="%"
                              value={cand.evaluationScore ?? ''}
                              onChange={(e) => {
                                const raw = e.target.value;
                                updateCandidateRow(cand.id, {
                                  evaluationScore:
                                    raw === ''
                                      ? undefined
                                      : Math.max(0, Math.min(100, Number(raw))),
                                });
                              }}
                              aria-label={`درجة تقييم ${cand.candidateName}`}
                              className="w-12 h-6 rounded-full bg-[#f0f0f0] px-1.5 text-center font-mono text-[10px] font-bold text-[#141414] focus:outline-none focus:ring-1 focus:ring-[#141414]"
                            />
                          </div>

                          {cand.promotedToStageId && (
                            <span className="px-2 py-0.5 rounded-full bg-[#f3f3f3] border border-[#141414] text-[9px] font-bold text-[#141414]">
                              رُحّل للمرحلة التالية
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Clickable Delivery Status Badges (1-Click Toggle Sent/Idle) */}
                      <td className="p-3 text-center whitespace-nowrap">
                        <div className="flex flex-col items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              const isSent =
                                cand.whatsappStatus === 'sent' || cand.whatsappStatus === 'opened';
                              const nowTime = new Date().toLocaleTimeString('ar-SA', {
                                hour: '2-digit',
                                minute: '2-digit',
                              });
                              updateCandidateRow(
                                cand.id,
                                {
                                  whatsappStatus: isSent ? 'idle' : 'sent',
                                  whatsappSentAt: isSent ? undefined : nowTime,
                                },
                                'تبديل حالة إرسال الواتساب يدوياً'
                              );
                            }}
                            title="اضغط لتبديل حالة إرسال الواتساب يدوياً (تم الإرسال / بانتظار الإرسال)"
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold border cursor-pointer ${
                              cand.whatsappStatus === 'sent' || cand.whatsappStatus === 'opened'
                                ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                                : 'bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#707070] border-[#e0e0e0]'
                            }`}
                          >
                            {cand.whatsappStatus === 'sent' || cand.whatsappStatus === 'opened' ? (
                              <Check className="w-2.5 h-2.5" />
                            ) : null}
                            <span>
                              واتس:{' '}
                              {cand.whatsappStatus === 'sent' || cand.whatsappStatus === 'opened'
                                ? `تم ${cand.whatsappSentAt || ''}`
                                : 'بانتظار الإرسال'}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              const isSent =
                                cand.emailStatus === 'sent' || cand.emailStatus === 'opened';
                              const nowTime = new Date().toLocaleTimeString('ar-SA', {
                                hour: '2-digit',
                                minute: '2-digit',
                              });
                              updateCandidateRow(
                                cand.id,
                                {
                                  emailStatus: isSent ? 'idle' : 'sent',
                                  emailSentAt: isSent ? undefined : nowTime,
                                },
                                'تبديل حالة إرسال البريد يدوياً'
                              );
                            }}
                            title="اضغط لتبديل حالة إرسال البريد يدوياً (تم الإرسال / بانتظار الإرسال)"
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold border cursor-pointer ${
                              cand.emailStatus === 'sent' || cand.emailStatus === 'opened'
                                ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                                : 'bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#707070] border-[#e0e0e0]'
                            }`}
                          >
                            {cand.emailStatus === 'sent' || cand.emailStatus === 'opened' ? (
                              <Check className="w-2.5 h-2.5" />
                            ) : null}
                            <span>
                              بريد:{' '}
                              {cand.emailStatus === 'sent' || cand.emailStatus === 'opened'
                                ? `تم ${cand.emailSentAt || ''}`
                                : 'بانتظار الإرسال'}
                            </span>
                          </button>
                        </div>
                      </td>

                      {/* Dispatch Actions + Direct CV Preview Button + Magic Eye */}
                      <td className="p-3 text-center whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            disabled={isExcluded}
                            onClick={() => void handleSendBothChannelsSingle(cand)}
                            title="إرسال رسالة الواتساب والبريد الإلكتروني معاً بزمن القدوم بالضبط"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-[11px] font-bold cursor-pointer disabled:opacity-40"
                          >
                            <Send className="w-3 h-3" />
                            <span>واتس + بريد</span>
                          </button>

                          <button
                            type="button"
                            disabled={isExcluded}
                            onClick={() => void handleSendWhatsAppSingle(cand)}
                            title="إرسال رسالة عبر الواتساب بزمن القدوم بالضبط"
                            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-[11px] font-bold cursor-pointer disabled:opacity-40"
                          >
                            <MessageSquare className="w-3 h-3" />
                            <span>واتس</span>
                          </button>

                          <button
                            type="button"
                            disabled={isExcluded}
                            onClick={() => void handleSendEmailSingle(cand, true)}
                            title="إرسال بريد إلكتروني رسمي بزمن القدوم بالضبط"
                            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-[11px] font-bold cursor-pointer disabled:opacity-40"
                          >
                            <Mail className="w-3 h-3" />
                            <span>بريد</span>
                          </button>

                          {/* Direct CV Preview / Upload Button */}
                          <button
                            type="button"
                            onClick={() =>
                              setMagicEyeState({
                                candidateId: cand.id,
                                initialTab: 'cv',
                              })
                            }
                            title={
                              hasCv
                                ? `معاينة السيرة الذاتية المرفقة: ${cand.cvFileName || 'CV'}`
                                : 'معاينة أو إرفاق السيرة الذاتية (CV) للمرشح'
                            }
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[11px] font-bold border cursor-pointer transition-colors ${
                              hasCv
                                ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                                : 'bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] border-[#e0e0e0]'
                            }`}
                          >
                            <FileText className="w-3 h-3" />
                            <span>{hasCv ? 'CV ✓' : '+ CV'}</span>
                          </button>

                          {/* Magic Eye Button (CV + Split View + Evaluation + Message Preview) */}
                          <button
                            type="button"
                            onClick={() =>
                              setMagicEyeState({
                                candidateId: cand.id,
                                initialTab: hasCv ? 'cv' : 'evaluation',
                              })
                            }
                            title="العين السحرية: معاينة الـ CV + ملف التقييم والأسئلة + العرض المنقسم + نص الرسالة"
                            className="w-7 h-7 rounded-full bg-[#f3f3f3] hover:bg-[#141414] hover:text-[#ffffff] border border-[#141414] flex items-center justify-center text-[#141414] transition-colors cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => removeCandidateRow(cand.id)}
                            title="حذف المرشح من هذه المرحلة وإعادة توزيع الأوقات"
                            className="w-7 h-7 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] flex items-center justify-center text-[#707070] hover:text-[#141414] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal: Create Next Qualified Stage (إنشاء قسم المتأهلين للمرحلة الثانية وما بعدها) */}
      {showPromoteStageModal && (
        <div
          className="fixed inset-0 bg-[#141414]/60 backdrop-blur-sm z-[2300] flex items-center justify-center p-4"
          data-erp-modal-overlay="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowPromoteStageModal(false);
          }}
        >
          <div className="w-full max-w-2xl bg-[#ffffff] rounded-[24px] border border-[#e0e0e0] overflow-hidden">
            <div className="p-4 bg-[#141414] text-[#ffffff] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Award className="w-4 h-4" />
                <h3 className="text-sm font-bold m-0">
                  إنشاء قسم المتأهلين وترحيلهم إلى المرحلة {stages.length + 1}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowPromoteStageModal(false)}
                className="w-7 h-7 rounded-full bg-[#262626] flex items-center justify-center text-[#ffffff] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmCreateNextStage} className="p-5 space-y-4 text-xs">
              <div className="p-3.5 rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-[#141414]">
                    المرحلة المصدر: {activeStage.stageNameAr}
                  </div>
                  <div className="text-[#707070] mt-0.5">
                    سيتم نقل المرشحين المتأهلين فقط إلى قسم مستقل وتجهيز رسائل التهنئة بالتأهل مع زمن قدومهم الجديد بالضبط.
                  </div>
                </div>
                <span className="px-3.5 py-1.5 rounded-full bg-[#141414] text-[#ffffff] font-bold">
                  المتأهلون حالياً: {scheduleSummary.qualifiedCount} مرشح
                </span>
              </div>

              {/* Stage Preset Selector + Custom Title */}
              <div className="space-y-2">
                <label className="block font-bold text-[#141414]">
                  اختر المرحلة التالية أو اكتب مسمى مخصصاً *
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {STAGE_NAME_PRESETS.slice(1).map((preset) => (
                    <button
                      key={preset.stageNumber}
                      type="button"
                      onClick={() => setNextStageTitleDraft(preset.labelAr)}
                      className={`px-3 py-1.5 rounded-full text-[11px] font-bold border cursor-pointer ${
                        nextStageTitleDraft === preset.labelAr
                          ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                          : 'bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] border-[#e0e0e0]'
                      }`}
                    >
                      {preset.labelAr}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  required
                  value={nextStageTitleDraft}
                  onChange={(e) => setNextStageTitleDraft(e.target.value)}
                  placeholder="مثال: المرحلة الثانية: المقابلة الفنية والعملية"
                  className="w-full h-10 rounded-[14px] bg-[#f0f0f0] px-3.5 font-bold text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
                />
              </div>

              {/* Next Stage Schedule Configuration */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block font-bold mb-1">تاريخ المرحلة الجديدة *</label>
                  <input
                    type="date"
                    required
                    value={nextStageDateDraft}
                    onChange={(e) => setNextStageDateDraft(e.target.value)}
                    className="w-full h-10 rounded-[14px] bg-[#f0f0f0] px-3 font-mono font-bold text-[#141414]"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">وقت بدء المرحلة *</label>
                  <input
                    type="time"
                    required
                    value={nextStageStartTimeDraft}
                    onChange={(e) => setNextStageStartTimeDraft(e.target.value || '09:00')}
                    className="w-full h-10 rounded-[14px] bg-[#f0f0f0] px-3 font-mono font-bold text-[#141414]"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">إجمالي زمن المرحلة (د) *</label>
                  <input
                    type="number"
                    min={5}
                    max={1440}
                    required
                    value={nextStageTotalMinsDraft}
                    onChange={(e) =>
                      setNextStageTotalMinsDraft(Math.max(5, Number(e.target.value) || 60))
                    }
                    className="w-full h-10 rounded-[14px] bg-[#f0f0f0] px-3 font-mono font-bold text-[#141414]"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">فاصل بين المعاينات (د)</label>
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={nextStageBufferDraft}
                    onChange={(e) =>
                      setNextStageBufferDraft(Math.max(0, Number(e.target.value) || 0))
                    }
                    className="w-full h-10 rounded-[14px] bg-[#f0f0f0] px-3 font-mono font-bold text-[#141414]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">
                    اسم الشركة في رسائل المرحلة الجديدة *
                  </label>
                  <input
                    type="text"
                    required
                    value={nextStageCompanyArDraft}
                    onChange={(e) => setNextStageCompanyArDraft(e.target.value)}
                    placeholder="اكتب اسم الشركة كما سيظهر للمتأهلين..."
                    className="w-full h-10 rounded-[14px] bg-[#f0f0f0] px-3 font-bold text-[#141414]"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">
                    اسم الشركة بالإنجليزية للبريد (اختياري)
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={nextStageCompanyEnDraft}
                    onChange={(e) => setNextStageCompanyEnDraft(e.target.value)}
                    placeholder="Company Name in English"
                    className="w-full h-10 rounded-[14px] bg-[#f0f0f0] px-3 text-left text-[#141414]"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block font-bold text-[#141414]">لغة رسائل المرحلة الجديدة</label>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {(
                    [
                      { id: 'bilingual', label: 'باللغتين (عربي + EN)' },
                      { id: 'by_nationality', label: 'تلقائي حسب الجنسية' },
                      { id: 'ar', label: 'عربي فقط' },
                      { id: 'en', label: 'English Only' },
                    ] as Array<{ id: InterviewMessageLanguageMode; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setNextStageLanguageModeDraft(opt.id)}
                      className={`px-3 py-1 rounded-full text-[11px] font-bold border cursor-pointer ${
                        nextStageLanguageModeDraft === opt.id
                          ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                          : 'bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] border-[#e0e0e0]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">مقر انعقاد المرحلة الجديدة</label>
                  <input
                    type="text"
                    value={nextStageLocationDraft}
                    onChange={(e) => setNextStageLocationDraft(e.target.value)}
                    className="w-full h-10 rounded-[14px] bg-[#f0f0f0] px-3 text-[#141414]"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">اللجنة المختصة بالمرحلة الجديدة</label>
                  <input
                    type="text"
                    value={nextStageInterviewerDraft}
                    onChange={(e) => setNextStageInterviewerDraft(e.target.value)}
                    className="w-full h-10 rounded-[14px] bg-[#f0f0f0] px-3 text-[#141414]"
                  />
                </div>
              </div>

              {scheduleSummary.waitlistCount > 0 && (
                <label className="flex items-center gap-2 cursor-pointer font-bold text-[#141414]">
                  <input
                    type="checkbox"
                    checked={includeWaitlistInPromote}
                    onChange={(e) => setIncludeWaitlistInPromote(e.target.checked)}
                    className="accent-[#141414] w-4 h-4"
                  />
                  <span>
                    تضمين مرشحي قائمة الاحتياط ({scheduleSummary.waitlistCount} مرشح) مع المتأهلين
                  </span>
                </label>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-[#e0e0e0]">
                <button
                  type="button"
                  onClick={() => setShowPromoteStageModal(false)}
                  className="px-4 py-2 rounded-full bg-[#f3f3f3] text-[#141414] font-bold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-6 py-2 rounded-full bg-[#141414] text-[#ffffff] font-bold cursor-pointer"
                >
                  إنشاء قسم المتأهلين وتنسيق مواعيدهم فوراً
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Paste Directly from Excel / Google Sheets */}
      {showPasteModal && (
        <div
          className="fixed inset-0 bg-[#141414]/60 backdrop-blur-sm z-[2300] flex items-center justify-center p-4"
          data-erp-modal-overlay="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowPasteModal(false);
          }}
        >
          <div className="w-full max-w-xl bg-[#ffffff] rounded-[24px] border border-[#e0e0e0] overflow-hidden">
            <div className="p-4 bg-[#141414] text-[#ffffff] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ClipboardPaste className="w-4 h-4" />
                <h3 className="text-sm font-bold m-0">لصق جدول معلومات المعاينة مباشرة من Excel</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowPasteModal(false)}
                className="w-7 h-7 rounded-full bg-[#262626] flex items-center justify-center text-[#ffffff] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmPasteRows} className="p-5 space-y-4 text-xs">
              <p className="text-[#707070] m-0">
                حدد الخلايا في ملف Excel (شاملاً صف العناوين: الاسم، الجوال، البريد، الوظيفة، المقر) ثم الصقها هنا مباشرة (`Ctrl + V`):
              </p>
              <textarea
                rows={8}
                required
                value={pasteRawText}
                onChange={(e) => setPasteRawText(e.target.value)}
                placeholder={
                  'اسم المرشح\tرقم الجوال\tالبريد الإلكتروني\tالمسمى الوظيفي\nأحمد القحطاني\t0551234567\tahmed@example.com\tأخصائي موارد بشرية'
                }
                className="w-full rounded-[16px] bg-[#f0f0f0] p-3.5 font-mono text-xs text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
              <div className="flex justify-end gap-2 pt-2 border-t border-[#e0e0e0]">
                <button
                  type="button"
                  onClick={() => setShowPasteModal(false)}
                  className="px-4 py-2 rounded-full bg-[#f3f3f3] text-[#141414] font-bold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-full bg-[#141414] text-[#ffffff] font-bold cursor-pointer"
                >
                  استيراد وتنسيق الأوقات تلقائياً
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Add Single Candidate Manually */}
      {showAddRowModal && (
        <div
          className="fixed inset-0 bg-[#141414]/60 backdrop-blur-sm z-[2300] flex items-center justify-center p-4"
          data-erp-modal-overlay="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowAddRowModal(false);
          }}
        >
          <div className="w-full max-w-lg bg-[#ffffff] rounded-[24px] border border-[#e0e0e0] overflow-hidden">
            <div className="p-4 bg-[#141414] text-[#ffffff] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Plus className="w-4 h-4" />
                <h3 className="text-sm font-bold m-0">
                  إضافة مرشح جديد إلى ({activeStage.stageNameAr})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowAddRowModal(false)}
                className="w-7 h-7 rounded-full bg-[#262626] flex items-center justify-center text-[#ffffff] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddManualCandidate} className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">اسم المرشح الكامل *</label>
                  <input
                    type="text"
                    required
                    value={manualName}
                    onChange={(e) => setManualName(e.target.value)}
                    placeholder="الاسم الثلاثي أو الرباعي"
                    className="w-full h-10 rounded-[14px] bg-[#f0f0f0] px-3 text-[#141414]"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">المسمى الوظيفي / موضوع المعاينة *</label>
                  <input
                    type="text"
                    required
                    value={manualJobTitle}
                    onChange={(e) => setManualJobTitle(e.target.value)}
                    placeholder="مثال: محاسب مالي / أخصائي استقدام"
                    className="w-full h-10 rounded-[14px] bg-[#f0f0f0] px-3 text-[#141414]"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">رقم الجوال (واتساب) *</label>
                  <input
                    type="tel"
                    dir="ltr"
                    required
                    value={manualPhone}
                    onChange={(e) => setManualPhone(e.target.value)}
                    placeholder="05XXXXXXXX"
                    className="w-full h-10 rounded-[14px] bg-[#f0f0f0] px-3 font-mono text-right text-[#141414]"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">البريد الإلكتروني *</label>
                  <input
                    type="email"
                    dir="ltr"
                    required
                    value={manualEmail}
                    onChange={(e) => setManualEmail(e.target.value)}
                    placeholder="candidate@email.com"
                    className="w-full h-10 rounded-[14px] bg-[#f0f0f0] px-3 font-mono text-right text-[#141414]"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">القسم / الإدارة</label>
                  <input
                    type="text"
                    value={manualDepartment}
                    onChange={(e) => setManualDepartment(e.target.value)}
                    className="w-full h-10 rounded-[14px] bg-[#f0f0f0] px-3 text-[#141414]"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">الجنسية (لتحديد لغة الرسالة)</label>
                  <input
                    type="text"
                    value={manualNationality}
                    onChange={(e) => setManualNationality(e.target.value)}
                    placeholder="مثال: سعودي / مصري / الفلبين / الهند"
                    className="w-full h-10 rounded-[14px] bg-[#f0f0f0] px-3 text-[#141414]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-bold mb-1">رقم الهوية / الإقامة (اختياري)</label>
                  <input
                    type="text"
                    value={manualNationalId}
                    onChange={(e) => setManualNationalId(e.target.value)}
                    className="w-full h-10 rounded-[14px] bg-[#f0f0f0] px-3 font-mono text-[#141414]"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold mb-1">
                  مقر المعاينة (اتركه فارغاً لاستخدام مقر المرحلة الافتراضي)
                </label>
                <input
                  type="text"
                  value={manualLocation}
                  onChange={(e) => setManualLocation(e.target.value)}
                  placeholder={config.defaultLocation}
                  className="w-full h-10 rounded-[14px] bg-[#f0f0f0] px-3 text-[#141414]"
                />
              </div>

              <div>
                <label className="block font-bold mb-1">ملاحظات إضافية</label>
                <input
                  type="text"
                  value={manualNotes}
                  onChange={(e) => setManualNotes(e.target.value)}
                  className="w-full h-10 rounded-[14px] bg-[#f0f0f0] px-3 text-[#141414]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[#e0e0e0]">
                <button
                  type="button"
                  onClick={() => setShowAddRowModal(false)}
                  className="px-4 py-2 rounded-full bg-[#f3f3f3] text-[#141414] font-bold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-full bg-[#141414] text-[#ffffff] font-bold cursor-pointer"
                >
                  إدراج وحساب وقت قدومه تلقائياً
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Multi-Sheet / Multi-Workbook Picker (رفع أكثر من شيت في آن واحد) */}
      {pendingWorkbookSheets.length > 0 && (
        <div
          className="fixed inset-0 bg-[#141414]/60 backdrop-blur-sm z-[2350] flex items-center justify-center p-4"
          data-erp-modal-overlay="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPendingWorkbookSheets([]);
          }}
        >
          <div className="w-full max-w-2xl bg-[#ffffff] rounded-[24px] border border-[#e0e0e0] overflow-hidden">
            <div className="p-4 bg-[#141414] text-[#ffffff] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4" />
                <h3 className="text-sm font-bold m-0">
                  تم اكتشاف ({pendingWorkbookSheets.length}) شيتات — اختر الشيتات وطريقة الاستيراد
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPendingWorkbookSheets([])}
                className="w-7 h-7 rounded-full bg-[#262626] flex items-center justify-center text-[#ffffff] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-[#141414]">طريقة دمج الشيتات المختارة:</span>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {(
                    [
                      { id: 'append', label: '+ إضافة للقائمة الحالية' },
                      { id: 'replace', label: 'استبدال القائمة الحالية' },
                      { id: 'new_batch', label: 'كقائمة مستقلة جديدة' },
                    ] as Array<{ id: SheetImportMode; label: string }>
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setImportMode(m.id)}
                      className={`px-3 py-1 rounded-full text-[11px] font-bold border cursor-pointer ${
                        importMode === m.id
                          ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                          : 'bg-[#f3f3f3] text-[#141414] border-[#e0e0e0]'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2 max-h-64 overflow-y-auto border border-[#e0e0e0] rounded-[18px] p-3 bg-[#f3f3f3]/50">
                {pendingWorkbookSheets.map((sh, idx) => {
                  const key = `${sh.fileName}::${sh.sheetName}::${idx}`;
                  const checked = selectedPendingSheetKeys.has(key);
                  return (
                    <label
                      key={key}
                      className="flex items-center justify-between gap-3 p-2.5 rounded-[14px] bg-[#ffffff] border border-[#e0e0e0] cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            setSelectedPendingSheetKeys((prev) => {
                              const next = new Set(prev);
                              if (next.has(key)) next.delete(key);
                              else next.add(key);
                              return next;
                            });
                          }}
                          className="accent-[#141414] w-4 h-4"
                        />
                        <div>
                          <div className="font-bold text-[#141414]">
                            شيت: {sh.sheetName}{' '}
                            <span className="text-[#707070] font-normal">({sh.fileName})</span>
                          </div>
                          <div className="text-[10px] text-[#707070]">
                            الأعمدة المكتشفة: {sh.headers.slice(0, 5).join(' • ')}
                          </div>
                        </div>
                      </div>
                      <span className="px-2.5 py-1 rounded-full bg-[#141414] text-[#ffffff] font-mono text-[10px] font-bold">
                        {sh.rowCount} مرشح
                      </span>
                    </label>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#e0e0e0]">
                <button
                  type="button"
                  onClick={() => {
                    if (selectedPendingSheetKeys.size === pendingWorkbookSheets.length) {
                      setSelectedPendingSheetKeys(new Set());
                    } else {
                      setSelectedPendingSheetKeys(
                        new Set(
                          pendingWorkbookSheets.map(
                            (sh, idx) => `${sh.fileName}::${sh.sheetName}::${idx}`
                          )
                        )
                      );
                    }
                  }}
                  className="px-3 py-1.5 rounded-full bg-[#f3f3f3] text-[#141414] font-bold cursor-pointer"
                >
                  {selectedPendingSheetKeys.size === pendingWorkbookSheets.length
                    ? 'إلغاء تحديد الكل'
                    : 'تحديد جميع الشيتات'}
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPendingWorkbookSheets([])}
                    className="px-4 py-2 rounded-full bg-[#f3f3f3] text-[#141414] font-bold cursor-pointer"
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    disabled={selectedPendingSheetKeys.size === 0}
                    onClick={async () => {
                      const chosen = pendingWorkbookSheets.filter((sh, idx) =>
                        selectedPendingSheetKeys.has(`${sh.fileName}::${sh.sheetName}::${idx}`)
                      );
                      setPendingWorkbookSheets([]);
                      await commitImportedSheets(chosen);
                    }}
                    className="px-5 py-2 rounded-full bg-[#141414] text-[#ffffff] font-bold cursor-pointer disabled:opacity-40"
                  >
                    استيراد ({selectedPendingSheetKeys.size}) شيت وتنسيق الأوقات
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Magic Eye Unified Modal (CV Native Viewer + Split View + Evaluation Scorecard + Invite Message) */}
      {magicEyeCandidate && magicEyeState && (
        <HrCandidateMagicEyeModal
          candidate={magicEyeCandidate}
          config={config}
          companyName={companyName}
          stageNameAr={activeStage.stageNameAr}
          stageNumber={activeStage.stageNumber}
          initialTab={magicEyeState.initialTab}
          templates={evalTemplates}
          onClose={() => setMagicEyeState(null)}
          onUpdateCandidate={(id, patch) =>
            updateCandidateRow(id, patch, 'تحديث السيرة الذاتية أو بطاقة تقييم المرشح')
          }
          onOpenQuestionBankModal={(typeCode) => {
            setQuestionBankModalType(typeCode || 'GENERAL_HR');
          }}
          onSendWhatsApp={(cand) => void handleSendWhatsAppSingle(cand)}
          onSendEmail={(cand) => void handleSendEmailSingle(cand, true)}
          onSendBoth={(cand) => void handleSendBothChannelsSingle(cand)}
          onNotify={(n) => addNotification(n)}
        />
      )}

      {/* Modal: Bulk CV Upload & Smart Candidate Matcher */}
      {showBulkCvModal && (
        <HrBulkCvMatcherModal
          candidates={scheduledCandidates}
          onClose={() => setShowBulkCvModal(false)}
          onConfirmBindings={handleConfirmBulkCvBindings}
        />
      )}

      {/* Modal: Question Bank & Document Question Extractor Studio */}
      {questionBankModalType && (
        <HrQuestionBankDocumentModal
          initialTypeCode={questionBankModalType}
          templates={evalTemplates}
          onClose={() => setQuestionBankModalType(null)}
          onSaveTemplate={(updated) => void handleSaveEvaluationTemplate(updated)}
        />
      )}

      {/* Modal: Sequential Multi-Channel Campaign Dispatcher (All or Selected Candidates) */}
      {showSequentialSenderModal && sequentialQueueCandidates.length > 0 && (() => {
        const safeIdx = Math.min(sequentialCursor, sequentialQueueCandidates.length - 1);
        const activeCand = sequentialQueueCandidates[safeIdx];
        const doneBothCount = sequentialQueueCandidates.filter(
          (c) =>
            (c.whatsappStatus === 'sent' || c.whatsappStatus === 'opened') &&
            (c.emailStatus === 'sent' || c.emailStatus === 'opened')
        ).length;

        return (
          <div
            className="fixed inset-0 bg-[#141414]/60 backdrop-blur-sm z-[2300] flex items-center justify-center p-4"
            data-erp-modal-overlay="true"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowSequentialSenderModal(false);
            }}
          >
            <div className="w-full max-w-2xl bg-[#ffffff] rounded-[24px] border border-[#e0e0e0] overflow-hidden">
              <div className="p-4 bg-[#141414] text-[#ffffff] flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Send className="w-4 h-4" />
                  <h3 className="text-sm font-bold m-0">
                    المُرسل الجماعي المتتابع ({sequentialTargetMode === 'selected' ? 'المرشحون المحددون' : 'الكل'}) — {activeStage.stageNameAr}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowSequentialSenderModal(false)}
                  className="w-7 h-7 rounded-full bg-[#262626] flex items-center justify-center text-[#ffffff] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4 text-xs">
                <div className="flex items-center justify-between bg-[#f3f3f3] border border-[#e0e0e0] rounded-[16px] p-3">
                  <span className="font-bold text-[#141414]">
                    المرشح الحالي: {safeIdx + 1} من {sequentialQueueCandidates.length}
                  </span>
                  <span className="px-3 py-1 rounded-full bg-[#141414] text-[#ffffff] font-bold">
                    مكتمل القناتين: {doneBothCount} / {sequentialQueueCandidates.length}
                  </span>
                </div>

                {activeCand && (
                  <div className="border border-[#e0e0e0] rounded-[20px] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-sm font-bold text-[#141414]">
                          {activeCand.orderIndex}. {activeCand.candidateName}
                        </div>
                        <div className="text-[#707070]">
                          {activeCand.jobTitle} • جوال:{' '}
                          <span className="font-mono">{activeCand.phone || '—'}</span> • بريد:{' '}
                          <span className="font-mono">{activeCand.email || '—'}</span>
                        </div>
                      </div>
                      <div className="px-3.5 py-1.5 rounded-full bg-[#141414] text-[#ffffff] font-bold">
                        زمن القدوم بالضبط: {activeCand.exactArrivalTimeAr}
                      </div>
                    </div>

                    <pre className="whitespace-pre-wrap font-sans bg-[#f3f3f3] rounded-[14px] p-3 text-[11px] leading-relaxed text-[#141414] max-h-40 overflow-y-auto m-0">
                      {buildInterviewWhatsAppLink(
                        activeCand,
                        config,
                        companyName,
                        currentStageMeta
                      ).messageText}
                    </pre>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#e0e0e0]">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={safeIdx <= 0}
                          onClick={() => setSequentialCursor((c) => Math.max(0, c - 1))}
                          className="px-3 py-1.5 rounded-full bg-[#f3f3f3] text-[#141414] font-bold disabled:opacity-40 cursor-pointer"
                        >
                          السابق
                        </button>
                        <button
                          type="button"
                          disabled={safeIdx >= sequentialQueueCandidates.length - 1}
                          onClick={() =>
                            setSequentialCursor((c) =>
                              Math.min(sequentialQueueCandidates.length - 1, c + 1)
                            )
                          }
                          className="px-3 py-1.5 rounded-full bg-[#f3f3f3] text-[#141414] font-bold disabled:opacity-40 cursor-pointer"
                        >
                          تخطي للتالي
                        </button>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={async () => {
                            await handleSendWhatsAppSingle(activeCand);
                            if (safeIdx < sequentialQueueCandidates.length - 1) {
                              setSequentialCursor(safeIdx + 1);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#141414] text-[#141414] font-bold cursor-pointer"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>إرسال واتساب والتالي</span>
                        </button>

                        <button
                          type="button"
                          onClick={async () => {
                            await handleSendBothChannelsSingle(activeCand);
                            if (safeIdx < sequentialQueueCandidates.length - 1) {
                              setSequentialCursor(safeIdx + 1);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] font-bold cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>
                            {safeIdx < sequentialQueueCandidates.length - 1
                              ? 'إرسال (واتس + بريد) والانتقال للتالي'
                              : 'إرسال (واتس + بريد) وإنهاء الدفعة'}
                          </span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

export default HrInterviewScheduleHub;
