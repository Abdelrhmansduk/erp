import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  Upload,
  FileSpreadsheet,
  Clock,
  Calendar,
  CalendarCheck,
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
  Archive,
  Cloud,
  CloudOff,
  RefreshCw,
  GitBranch,
  ChevronsUp,
  ChevronsDown,
  Lock,
  Unlock,
} from 'lucide-react';
import {
  type HrInterviewCandidateRow,
  type HrInterviewScheduleConfig,
  type HrInterviewStage,
  type InterviewQualificationStatus,
  type InterviewWorkspaceScope,
  type CandidateMessageIntent,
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
  parsePastedTabularText,
  buildCandidatesFromSheetPreview,
  mergeCandidateListsDeduplicated,
  scheduleInterviewsByTotalDuration,
  buildInterviewWhatsAppLink,
  resolveCandidateMessageLanguage,
  resolveCandidateMessageKind,
  getCandidateMessageKindLabelAr,
  getCandidateLanguageBadgeLabelAr,
  dispatchCandidateWhatsAppInvite,
  dispatchCandidateEmailInvite,
  downloadInterviewUploadTemplateXlsx,
  exportStageSegmentedByStatusWorkbookXlsx,
  exportAllStagesWorkbookXlsx,
  mapInterviewCandidatesForUniversalExport,
  resolveCandidatesForStatusExport,
  formatInterviewQualificationLabelAr,
  type InterviewExportStatusScope,
  parseTime24ToMinutes,
  formatMinutesToTime24,
  formatDateWithArabicDay,
  type InterviewDateFilterMode,
  type InterviewTimePeriodFilterMode,
  type InterviewContactFilterMode,
  type InterviewStageFlowFilterMode,
  type InterviewLanguageFilterMode,
  getLocalIsoDate,
  resolveCandidateFilterDateIso,
  matchesInterviewDateFilter,
  matchesInterviewTimePeriodFilter,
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
  DEFAULT_QUALIFIED_OUTCOME_WHATSAPP_TEMPLATE,
  DEFAULT_QUALIFIED_OUTCOME_WHATSAPP_TEMPLATE_EN,
  DEFAULT_QUALIFIED_OUTCOME_EMAIL_SUBJECT_TEMPLATE,
  DEFAULT_QUALIFIED_OUTCOME_EMAIL_BODY_AR_TEMPLATE,
  DEFAULT_QUALIFIED_OUTCOME_EMAIL_BODY_EN_TEMPLATE,
  DEFAULT_REJECTED_APOLOGY_WHATSAPP_TEMPLATE,
  DEFAULT_REJECTED_APOLOGY_WHATSAPP_TEMPLATE_EN,
  DEFAULT_REJECTED_APOLOGY_EMAIL_SUBJECT_TEMPLATE,
  DEFAULT_REJECTED_APOLOGY_EMAIL_BODY_AR_TEMPLATE,
  DEFAULT_REJECTED_APOLOGY_EMAIL_BODY_EN_TEMPLATE,
  type CoordinateSelectedTimeOptions,
  coordinateTimeForSelectedCandidates,
  unlockSelectedCandidatesSchedule,
  reorderSelectedCandidatesBlock,
  buildSeparatedStageFromSelection,
  buildSeparatedBatchFromSelection,
  mergeSelectedCandidatesIntoStage,
} from '../../services/hrInterviewSchedulerEngine';
import {
  type ArchivedInterviewBankEntry,
  type BankedInterviewCandidateRecord,
  type InterviewTrashBinEntry,
  parseInterviewUniversalFiles,
  loadInterviewArchiveBank,
  saveCompletedInterviewsToBank,
  removeArchiveBankEntry,
  restoreBankEntryFromTrash,
  loadInterviewTrashBin,
  pushToInterviewTrashBin,
  removeTrashBinEntryPermanently,
  emptyInterviewTrashBin,
} from '../../services/hrInterviewArchiveTrashAndExtractorEngine';
import {
  HrSaveToBankModal,
  HrInterviewArchiveBankModal,
  HrInterviewTrashBinModal,
  HrVisualImageAssistModal,
} from './HrInterviewBankAndTrashModals';
import {
  type InterviewEvaluationTypeCode,
  type InterviewEvaluationTemplate,
  type InterviewQuestionItem,
  type MatchedCvUploadItem,
  DEFAULT_GENERAL_EVALUATION_CRITERIA,
  buildInitialCandidateEvaluation,
  createDefaultEvaluationTemplates,
  extractQuestionsFromWorksheetPreview,
  loadInterviewQuestionTemplates,
  parseAndMatchUploadedCvs,
  saveInterviewQuestionTemplate,
} from '../../services/hrInterviewCvAndEvaluationEngine';
import {
  type MagicEyeActiveTab,
  HrCandidateMagicEyeModal,
  HrBulkCvMatcherModal,
  HrQuestionBankDocumentModal,
} from './HrCandidateMagicEyeAndEvaluationModal';
import { hasActiveSupabaseAuthSession, realErpDataStore } from '../../services/realErpDataStore';
import { OPEN_CLOUD_SYNC_MODAL_EVENT } from '../auth/CloudSyncSessionActivationBanner';
import { useAppStore } from '../../stores/appStore';
import { cryptoRandomInt } from '../../utils/securitySanitizers';
import { ExportDropdown } from '../common/ExportDropdown';
import { ExecutiveToHrHandoffModal } from './ExecutiveToHrHandoffModal';
import {
  type BulkEditSelectedPayload,
  type SplitSelectedCandidatesSubmitPayload,
  HrBulkEditSelectedModal,
  HrCoordinateSelectedTimeModal,
  HrSplitSelectedCandidatesModal,
} from './HrSelectedCandidatesModals';
import { authService } from '../../services/authService';

export interface HrInterviewScheduleHubProps {
  companyId: string;
  companyName: string;
  isGroupScope?: boolean;
  workspaceScope?: InterviewWorkspaceScope;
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
type DeliveryFilterMode =
  | 'ALL'
  | 'SENT_ANY'
  | 'SENT_BOTH'
  | 'NOT_SENT'
  | 'FAILED'
  | 'WA_SENT'
  | 'WA_NOT_SENT'
  | 'EMAIL_SENT'
  | 'EMAIL_NOT_SENT';
type CvFilterMode = 'ALL' | 'WITH_CV' | 'WITHOUT_CV';
type EvaluationFilterMode =
  | 'ALL'
  | 'EVALUATED'
  | 'NOT_EVALUATED'
  | 'SCORE_80_PLUS'
  | 'SCORE_60_79'
  | 'SCORE_BELOW_60';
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
  isGroupScope = false,
  workspaceScope = 'hr',
}) => {
  const { addNotification } = useAppStore();
  const isExecutiveWorkspace = workspaceScope === 'executive';
  const schedulesEntity = isExecutiveWorkspace
    ? 'executive_interview_schedules'
    : 'hr_interview_schedules';
  const currentUser = authService.getCurrentUser();
  const [showExecHandoffModal, setShowExecHandoffModal] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [stages, setStages] = useState<HrInterviewStage[]>(() => {
    const initial = createInitialInterviewStage();
    if (workspaceScope === 'executive') {
      initial.config.defaultInterviewer =
        'لجنة المقابلات التنفيذية (الشيخ خالد السليم • أ. ناصر الشتوي • المستشار هاني السليم)';
    }
    return [initial];
  });
  const [activeStageId, setActiveStageId] = useState<string>(() => '');
  const [sheetPreview, setSheetPreview] = useState<DetectedSheetPreview | null>(null);
  const [customMapping, setCustomMapping] = useState<
    Partial<Record<InterviewCanonicalField, string>>
  >({});
  const [showColumnMapper, setShowColumnMapper] = useState<boolean>(false);
  const [showTemplateEditor, setShowTemplateEditor] = useState<boolean>(false);
  const [templateEditorTab, setTemplateEditorTab] = useState<
    'invite' | 'qualified' | 'rejected'
  >('invite');
  const [showPasteModal, setShowPasteModal] = useState<boolean>(false);
  const [pasteRawText, setPasteRawText] = useState<string>('');
  const [showAddRowModal, setShowAddRowModal] = useState<boolean>(false);
  const [showSequentialSenderModal, setShowSequentialSenderModal] = useState<boolean>(false);
  const [sequentialTargetMode, setSequentialTargetMode] = useState<
    'all' | 'selected' | 'qualified_and_waitlist' | 'rejected'
  >('all');
  const [sequentialCursor, setSequentialCursor] = useState<number>(0);
  const [isBulkEmailSending, setIsBulkEmailSending] = useState<boolean>(false);
  const [isDraggingFile, setIsDraggingFile] = useState<boolean>(false);
  const [isExtractingFiles, setIsExtractingFiles] = useState<boolean>(false);

  // Archive Bank (`بنك الحفظ`) & Trash Bin (`سلة المحذوفات`) & Visual Image Assist State
  const [archiveBankEntries, setArchiveBankEntries] = useState<ArchivedInterviewBankEntry[]>([]);
  const [showSaveToBankModal, setShowSaveToBankModal] = useState<boolean>(false);
  const [showArchiveBankModal, setShowArchiveBankModal] = useState<boolean>(false);
  const [trashBinEntries, setTrashBinEntries] = useState<InterviewTrashBinEntry[]>([]);
  const [showTrashBinModal, setShowTrashBinModal] = useState<boolean>(false);
  const [lastTrashBannerEntry, setLastTrashBannerEntry] =
    useState<InterviewTrashBinEntry | null>(null);
  const [visualAssistImages, setVisualAssistImages] = useState<
    Array<{ fileName: string; mimeType: string; dataUrl: string; fileSize: number }>
  >([]);
  const pendingAutoCvBindingsRef = useRef<
    Record<
      string,
      {
        cvStorageId: string;
        cvFileName: string;
        cvMimeType: string;
        cvFileSize: number;
        cvExtractedSummary: string;
      }
    >
  >({});
  const pendingCompanionCvFilesRef = useRef<File[]>([]);
  const pendingExtractedQuestionsRef = useRef<{
    questions: InterviewQuestionItem[];
    sourceLabel: string;
  } | null>(null);

  // Filters & Multi-Select State
  const [searchFilter, setSearchFilter] = useState<string>('');
  const [qualificationFilter, setQualificationFilter] =
    useState<QualificationFilterMode>('ALL');
  const [deliveryFilter, setDeliveryFilter] = useState<DeliveryFilterMode>('ALL');
  const [cvFilter, setCvFilter] = useState<CvFilterMode>('ALL');
  const [evalFilter, setEvalFilter] = useState<EvaluationFilterMode>('ALL');
  const [sheetFilter, setSheetFilter] = useState<string>('ALL');
  const [dateFilter, setDateFilter] = useState<InterviewDateFilterMode>('ALL');
  const [customDateFilter, setCustomDateFilter] = useState<string>('');
  const [timePeriodFilter, setTimePeriodFilter] =
    useState<InterviewTimePeriodFilterMode>('ALL');
  const [jobFilter, setJobFilter] = useState<string>('ALL');
  const [nationalityFilter, setNationalityFilter] = useState<string>('ALL');
  const [locationFilter, setLocationFilter] = useState<string>('ALL');
  const [contactFilter, setContactFilter] =
    useState<InterviewContactFilterMode>('ALL');
  const [stageFlowFilter, setStageFlowFilter] =
    useState<InterviewStageFlowFilterMode>('ALL');
  const [languageFilter, setLanguageFilter] =
    useState<InterviewLanguageFilterMode>('ALL');
  const [selectedRowIds, setSelectedRowIds] = useState<Set<string>>(() => new Set());
  const [exportStatusScope, setExportStatusScope] =
    useState<InterviewExportStatusScope>('MATCH_ACTIVE_VIEW');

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
  const [showSplitSelectedModal, setShowSplitSelectedModal] = useState<boolean>(false);
  const [splitInitialScheduleOverride, setSplitInitialScheduleOverride] =
    useState<CoordinateSelectedTimeOptions | null>(null);
  const [showSelectedScheduleModal, setShowSelectedScheduleModal] = useState<boolean>(false);
  const [showBulkEditSelectedModal, setShowBulkEditSelectedModal] = useState<boolean>(false);
  const [selectedExportRenumber, setSelectedExportRenumber] = useState<boolean>(true);
  const [isSavingSelectedToBank, setIsSavingSelectedToBank] = useState<boolean>(false);
  const lastSelectedRowIdRef = useRef<string | null>(null);
  const shiftCheckboxClickRef = useRef<boolean>(false);

  useEffect(() => {
    if (selectedRowIds.size === 0 && exportStatusScope === 'SELECTED_ONLY') {
      setExportStatusScope('MATCH_ACTIVE_VIEW');
    }
  }, [selectedRowIds.size, exportStatusScope]);
  const [questionBankModalType, setQuestionBankModalType] =
    useState<InterviewEvaluationTypeCode | null>(null);
  const [evalTemplates, setEvalTemplates] = useState<InterviewEvaluationTemplate[]>(() =>
    createDefaultEvaluationTemplates()
  );

  const [editingStageTitleId, setEditingStageTitleId] = useState<string | null>(null);
  const [editingStageTitleDraft, setEditingStageTitleDraft] = useState<string>('');
  const hydratedCompanyRef = useRef<string>('');
  const stagesRef = useRef<HrInterviewStage[]>(stages);
  stagesRef.current = stages;
  const activeBatchIdRef = useRef<string>(activeBatchId);
  activeBatchIdRef.current = activeBatchId;
  const activeStageIdRef = useRef<string>(activeStageId);
  activeStageIdRef.current = activeStageId;
  const isExtractingFilesRef = useRef<boolean>(isExtractingFiles);
  isExtractingFilesRef.current = isExtractingFiles;
  const savedBatchesRef = useRef<StoredHrInterviewBatch[]>(savedBatches);
  savedBatchesRef.current = savedBatches;
  const persistDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingPersistRef = useRef<{
    stages: HrInterviewStage[];
    activeStageId?: string;
    batchId?: string;
  } | null>(null);
  const lastHydrateTsRef = useRef<number>(0);
  const lastLocalMutationTsRef = useRef<number>(0);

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

  const readScopeKey = isGroupScope ? 'all' : companyId || 'SAF';
  const [cloudSessionActive, setCloudSessionActive] = useState<boolean>(() =>
    hasActiveSupabaseAuthSession()
  );
  const [isManualCloudSyncing, setIsManualCloudSyncing] = useState<boolean>(false);

  // Hydrate persisted schedule batches + evaluation question templates for active company
  const reloadSavedBatchesList = useCallback(async (scopeKey: string) => {
    const records = await realErpDataStore.getRecords<StoredHrInterviewBatch>(
      schedulesEntity,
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
  }, [schedulesEntity]);

  const hydrateAllInterviewCloudData = useCallback(
    (scopeKey: string, batchScopeOverride?: string, forceReplaceActive = false) => {
      lastHydrateTsRef.current = Date.now();
      void loadInterviewQuestionTemplates(scopeKey, workspaceScope).then((tpls) => {
        setEvalTemplates(tpls);
      });

      void loadInterviewArchiveBank(scopeKey, workspaceScope).then((bankItems) => {
        setArchiveBankEntries(bankItems);
      });

      void loadInterviewTrashBin(scopeKey, workspaceScope).then((trashItems) => {
        setTrashBinEntries(trashItems);
      });

      void reloadSavedBatchesList(batchScopeOverride || scopeKey).then((sorted) => {
        if (persistDebounceRef.current || pendingPersistRef.current || isExtractingFilesRef.current) {
          return;
        }
        const countCandidates = (list: HrInterviewStage[]) =>
          list.reduce((sum, st) => sum + (Array.isArray(st.candidates) ? st.candidates.length : 0), 0);
        const countBatchCandidates = (batch: StoredHrInterviewBatch) => {
          const direct = Array.isArray(batch.candidates) ? batch.candidates.length : 0;
          const staged = Array.isArray(batch.stages) ? countCandidates(batch.stages) : 0;
          return Math.max(direct, staged);
        };

        if (sorted.length > 0) {
          const currentBatchId = activeBatchIdRef.current;
          const matchedExisting = currentBatchId
            ? sorted.find((b) => b.id === currentBatchId)
            : undefined;
          // On initial load (no activeBatchId yet), prefer the latest batch that actually holds candidates
          // instead of landing on an empty "New List" placeholder and making candidates look missing.
          const target =
            matchedExisting ||
            sorted.find((b) => countBatchCandidates(b) > 0) ||
            sorted[0];
          const normalized = normalizeStoredBatchToStages(target);
          const incomingCount = countCandidates(normalized.stages);
          const currentCount = countCandidates(stagesRef.current);
          const incomingEpoch = target.updated_at ? Date.parse(target.updated_at) : 0;

          // Guard: never let a stale or empty background cloud snapshot erase active candidates
          // that were recently edited/imported locally unless explicitly switching company scope.
          if (
            !forceReplaceActive &&
            currentCount > 0 &&
            (incomingCount === 0 ||
              (currentBatchId === target.id &&
                incomingCount < currentCount &&
                lastLocalMutationTsRef.current > incomingEpoch))
          ) {
            return;
          }

          activeBatchIdRef.current = target.id;
          setActiveBatchId(target.id);
          stagesRef.current = normalized.stages;
          setStages(normalized.stages);
          const nextStageId = normalized.stages.some((s) => s.id === activeStageIdRef.current)
            ? activeStageIdRef.current
            : normalized.activeStageId;
          activeStageIdRef.current = nextStageId;
          setActiveStageId(nextStageId);
          return;
        }

        if (countCandidates(stagesRef.current) > 0 && !forceReplaceActive) {
          return;
        }
        const freshStage = createInitialInterviewStage();
        stagesRef.current = [freshStage];
        activeStageIdRef.current = freshStage.id;
        setStages([freshStage]);
        setActiveStageId(freshStage.id);
      });
    },
    [reloadSavedBatchesList]
  );

  useEffect(() => {
    const scopeKey = companyId || 'SAF';
    const fullHydrateKey = `${scopeKey}:${readScopeKey}`;
    if (hydratedCompanyRef.current !== fullHydrateKey) {
      const hadPreviousCompany = Boolean(hydratedCompanyRef.current);
      hydratedCompanyRef.current = fullHydrateKey;
      if (hadPreviousCompany) {
        activeBatchIdRef.current = '';
        setActiveBatchId('');
      }
      hydrateAllInterviewCloudData(scopeKey, readScopeKey, hadPreviousCompany);
    }

    const onCloudReady = () => {
      setCloudSessionActive(hasActiveSupabaseAuthSession());
      hydrateAllInterviewCloudData(companyId || 'SAF', readScopeKey, false);
    };
    const onVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        setCloudSessionActive(hasActiveSupabaseAuthSession());
        const elapsed = Date.now() - lastHydrateTsRef.current;
        if (
          elapsed >= 15_000 &&
          !persistDebounceRef.current &&
          !pendingPersistRef.current &&
          !isExtractingFilesRef.current
        ) {
          hydrateAllInterviewCloudData(companyId || 'SAF', readScopeKey, false);
        }
      }
    };
    window.addEventListener('kas-supabase-session-ready', onCloudReady);
    window.addEventListener('erp-cloud-synced', onCloudReady);
    document.addEventListener('visibilitychange', onVisibilityOrFocus);
    window.addEventListener('focus', onVisibilityOrFocus);
    return () => {
      window.removeEventListener('kas-supabase-session-ready', onCloudReady);
      window.removeEventListener('erp-cloud-synced', onCloudReady);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.removeEventListener('focus', onVisibilityOrFocus);
    };
  }, [companyId, readScopeKey, hydrateAllInterviewCloudData]);

  const persistStagesState = useCallback(
    async (
      nextStages: HrInterviewStage[],
      nextActiveStageId?: string,
      explicitBatchId?: string,
      customBatchTitle?: string
    ) => {
      const scopeKey = companyId || 'SAF';
      const nowIso = new Date().toISOString();
      lastLocalMutationTsRef.current = Date.now();
      const computedStages = nextStages.map((st) => ({
        ...st,
        candidates: scheduleInterviewsByTotalDuration(st.candidates, st.config).candidates,
      }));
      const primaryStage = computedStages[0] || createInitialInterviewStage();
      const currentActiveStageId = activeStageIdRef.current;
      const effectiveActiveId =
        nextActiveStageId && computedStages.some((s) => s.id === nextActiveStageId)
          ? nextActiveStageId
          : currentActiveStageId && computedStages.some((s) => s.id === currentActiveStageId)
            ? currentActiveStageId
            : primaryStage.id;

      const batchId = explicitBatchId || activeBatchIdRef.current || `HR-INTV-BATCH-${scopeKey}`;
      if (batchId !== activeBatchIdRef.current) {
        activeBatchIdRef.current = batchId;
        setActiveBatchId(batchId);
      }

      const prevRecord = savedBatchesRef.current.find((r) => r.id === batchId);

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

      setSavedBatches((prev) => {
        const nextList = [payload, ...prev.filter((b) => b.id !== batchId)].sort((a, b) =>
          String(b.updated_at || '').localeCompare(String(a.updated_at || ''))
        );
        savedBatchesRef.current = nextList;
        return nextList;
      });

      await realErpDataStore.addRecord<StoredHrInterviewBatch>(
        schedulesEntity,
        payload
      );
    },
    [companyId, schedulesEntity]
  );

  const flushPendingPersistNow = useCallback(() => {
    if (persistDebounceRef.current) {
      clearTimeout(persistDebounceRef.current);
      persistDebounceRef.current = null;
    }
    const pending = pendingPersistRef.current;
    if (pending) {
      pendingPersistRef.current = null;
      void persistStagesState(pending.stages, pending.activeStageId, pending.batchId);
    }
  }, [persistStagesState]);

  const scheduleDebouncedPersist = useCallback(
    (nextStages: HrInterviewStage[], nextActiveStageId?: string) => {
      lastLocalMutationTsRef.current = Date.now();
      if (persistDebounceRef.current) {
        clearTimeout(persistDebounceRef.current);
        persistDebounceRef.current = null;
      }
      if (import.meta.env?.MODE === 'test') {
        pendingPersistRef.current = null;
        void persistStagesState(nextStages, nextActiveStageId);
        return;
      }
      const targetBatchId = activeBatchIdRef.current || `HR-INTV-BATCH-${companyId || 'SAF'}`;
      pendingPersistRef.current = {
        stages: nextStages,
        activeStageId: nextActiveStageId,
        batchId: targetBatchId,
      };
      persistDebounceRef.current = setTimeout(() => {
        persistDebounceRef.current = null;
        const pending = pendingPersistRef.current;
        pendingPersistRef.current = null;
        if (pending) {
          void persistStagesState(pending.stages, pending.activeStageId, pending.batchId);
        } else {
          void persistStagesState(nextStages, nextActiveStageId, targetBatchId);
        }
      }, 450);
    },
    [companyId, persistStagesState]
  );

  useEffect(() => {
    const onPageHideOrUnload = () => {
      flushPendingPersistNow();
    };
    window.addEventListener('pagehide', onPageHideOrUnload);
    window.addEventListener('beforeunload', onPageHideOrUnload);
    return () => {
      window.removeEventListener('pagehide', onPageHideOrUnload);
      window.removeEventListener('beforeunload', onPageHideOrUnload);
      flushPendingPersistNow();
    };
  }, [flushPendingPersistNow]);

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
    if (undoStack.length === 0) return;
    const lastSnap = undoStack[undoStack.length - 1];
    const currentStages = stagesRef.current;
    const currentStageId = activeStageIdRef.current || activeStage.id;

    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prevRedo) => [
      ...prevRedo.slice(-(MAX_UNDO_HISTORY - 1)),
      {
        labelAr: lastSnap.labelAr,
        stages: JSON.parse(JSON.stringify(currentStages)) as HrInterviewStage[],
        activeStageId: currentStageId,
      },
    ]);

    stagesRef.current = lastSnap.stages;
    setStages(lastSnap.stages);
    activeStageIdRef.current = lastSnap.activeStageId;
    setActiveStageId(lastSnap.activeStageId);
    void persistStagesState(lastSnap.stages, lastSnap.activeStageId);
    addNotification({
      type: 'info',
      title: 'تم التراجع عن آخر إجراء بنجاح',
      message: `تمت استعادة الحالة السابقة قبل: (${lastSnap.labelAr}).`,
    });
  }, [undoStack, activeStage.id, persistStagesState, addNotification]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const nextSnap = redoStack[redoStack.length - 1];
    const currentStages = stagesRef.current;
    const currentStageId = activeStageIdRef.current || activeStage.id;

    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prevUndo) => [
      ...prevUndo.slice(-(MAX_UNDO_HISTORY - 1)),
      {
        labelAr: nextSnap.labelAr,
        stages: JSON.parse(JSON.stringify(currentStages)) as HrInterviewStage[],
        activeStageId: currentStageId,
      },
    ]);

    stagesRef.current = nextSnap.stages;
    setStages(nextSnap.stages);
    activeStageIdRef.current = nextSnap.activeStageId;
    setActiveStageId(nextSnap.activeStageId);
    void persistStagesState(nextSnap.stages, nextSnap.activeStageId);
    addNotification({
      type: 'info',
      title: 'تمت إعادة تطبيق الإجراء',
      message: `تمت إعادة تطبيق: (${nextSnap.labelAr}).`,
    });
  }, [redoStack, activeStage.id, persistStagesState, addNotification]);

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
      const prev = stagesRef.current;
      const currentId =
        prev.some((s) => s.id === activeStageId) ? activeStageId : prev[0]?.id;
      recordUndoSnapshot(actionLabelAr, prev, currentId);
      const next = prev.map((st) => (st.id === currentId ? updater(st) : st));
      stagesRef.current = next;
      setStages(next);
      scheduleDebouncedPersist(next, currentId);
    },
    [activeStageId, scheduleDebouncedPersist, recordUndoSnapshot]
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

  const resetAllFilters = () => {
    setQualificationFilter('ALL');
    setDeliveryFilter('ALL');
    setCvFilter('ALL');
    setEvalFilter('ALL');
    setSheetFilter('ALL');
    setDateFilter('ALL');
    setCustomDateFilter('');
    setTimePeriodFilter('ALL');
    setJobFilter('ALL');
    setNationalityFilter('ALL');
    setLocationFilter('ALL');
    setContactFilter('ALL');
    setStageFlowFilter('ALL');
    setLanguageFilter('ALL');
    setSearchFilter('');
  };

  const handleSwitchSavedBatch = (batchId: string) => {
    flushPendingPersistNow();
    const found = savedBatchesRef.current.find((b) => b.id === batchId) || savedBatches.find((b) => b.id === batchId);
    if (!found) return;
    activeBatchIdRef.current = found.id;
    setActiveBatchId(found.id);
    const normalized = normalizeStoredBatchToStages(found);
    stagesRef.current = normalized.stages;
    setStages(normalized.stages);
    activeStageIdRef.current = normalized.activeStageId;
    setActiveStageId(normalized.activeStageId);
    setSelectedRowIds(new Set());
    resetAllFilters();
    setUndoStack([]);
    setRedoStack([]);
  };

  const handleCreateNewSavedBatch = async (initialStage?: HrInterviewStage, customTitle?: string) => {
    flushPendingPersistNow();
    const scopeKey = companyId || 'SAF';
    const newBatchId = `HR-INTV-BATCH-${scopeKey}-${Date.now()}`;
    const stageToUse = initialStage || createInitialInterviewStage();
    activeBatchIdRef.current = newBatchId;
    setActiveBatchId(newBatchId);
    stagesRef.current = [stageToUse];
    setStages([stageToUse]);
    activeStageIdRef.current = stageToUse.id;
    setActiveStageId(stageToUse.id);
    setSelectedRowIds(new Set());
    resetAllFilters();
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

  const applyImportedQuestionsToTemplates = useCallback(
    async (questions: InterviewQuestionItem[], sourceLabel: string) => {
      if (questions.length === 0) return null;
      const scopeKey = companyId || 'SAF';
      const existingCustom =
        evalTemplates.find((t) => t.typeCode === 'CUSTOM') ||
        createDefaultEvaluationTemplates().find((t) => t.typeCode === 'CUSTOM');

      const updatedCustomTpl: InterviewEvaluationTemplate = {
        id: existingCustom?.id || 'EVAL-TPL-CUSTOM',
        typeCode: 'CUSTOM',
        titleAr: `بنك الأسئلة العملية (${sourceLabel})`,
        sourceDocumentName: sourceLabel,
        questionsWeightPercent: existingCustom?.questionsWeightPercent || 60,
        questions,
        generalCriteria:
          existingCustom?.generalCriteria?.length
            ? existingCustom.generalCriteria
            : DEFAULT_GENERAL_EVALUATION_CRITERIA.map((c) => ({ ...c })),
        updatedAt: new Date().toISOString(),
      };

      await saveInterviewQuestionTemplate(scopeKey, updatedCustomTpl, workspaceScope);
      const refreshed = await loadInterviewQuestionTemplates(scopeKey, workspaceScope);
      setEvalTemplates(refreshed);
      return updatedCustomTpl;
    },
    [companyId, evalTemplates, workspaceScope]
  );

  const commitImportedSheets = useCallback(
    async (sheetsToImport: DetectedWorkbookSheetPreview[], modeOverride?: SheetImportMode) => {
      if (sheetsToImport.length === 0 && !pendingExtractedQuestionsRef.current) return;
      const effectiveMode: SheetImportMode =
        modeOverride || (rawCandidates.length === 0 && importMode === 'append' ? 'replace' : importMode);

      // 1. Separate Question Bank sheets, Candidate sheets, and Summary/KPI sheets
      const questionSheets = sheetsToImport.filter((sh) => sh.sheetRole === 'questions');
      const candidateSheets = sheetsToImport.filter(
        (sh) => sh.sheetRole !== 'questions' && sh.sheetRole !== 'summary_ignore'
      );

      // 2. Extract & merge Question Bank items from Excel sheets + any standalone Word/PDF question docs
      const mergedQuestions: InterviewQuestionItem[] = [];
      const qSourceLabels: string[] = [];

      if (pendingExtractedQuestionsRef.current) {
        mergedQuestions.push(...pendingExtractedQuestionsRef.current.questions);
        if (pendingExtractedQuestionsRef.current.sourceLabel) {
          qSourceLabels.push(pendingExtractedQuestionsRef.current.sourceLabel);
        }
        pendingExtractedQuestionsRef.current = null;
      }

      for (const qSh of questionSheets) {
        const qs = extractQuestionsFromWorksheetPreview(
          qSh,
          qSh.sheetName || `بنك أسئلة (${qSh.fileName})`
        );
        if (qs.length > 0) {
          mergedQuestions.push(...qs);
          qSourceLabels.push(
            qSh.sheetName && qSh.sheetName !== qSh.fileName
              ? `${qSh.sheetName} — ${qSh.fileName}`
              : qSh.fileName
          );
        }
      }

      let activeImportedQuestionTpl: InterviewEvaluationTemplate | null = null;
      if (mergedQuestions.length > 0) {
        activeImportedQuestionTpl = await applyImportedQuestionsToTemplates(
          mergedQuestions,
          qSourceLabels.join(' + ') || 'بنك الأسئلة العملية'
        );
      }

      // If ONLY Question Bank sheet(s) were imported (and 0 candidate sheets), attach questions to existing candidates & finish!
      if (candidateSheets.length === 0) {
        if (activeImportedQuestionTpl && rawCandidates.length > 0) {
          const tplRef = activeImportedQuestionTpl;
          mutateActiveStage(
            (st) => ({
              ...st,
              candidates: st.candidates.map((c) =>
                c.evaluationCard
                  ? c
                  : {
                      ...c,
                      evaluationCard: buildInitialCandidateEvaluation(
                        c,
                        tplRef,
                        st.config.defaultInterviewer || 'لجنة الموارد البشرية'
                      ),
                    }
              ),
            }),
            `دمج بنك الأسئلة العملية (${mergedQuestions.length} سؤال)`
          );
        }
        pendingCompanionCvFilesRef.current = [];
        pendingAutoCvBindingsRef.current = {};

        if (mergedQuestions.length > 0) {
          addNotification({
            type: 'success',
            title: 'تم استخراج ودمج بنك الأسئلة العملية في بطاقات التقييم',
            message: `تم اعتماد ${mergedQuestions.length} سؤال عملي (شاملاً المحور، الإجابة النموذجية المتوقعة، وعلامة الخطر Red Flag) لمرشحي المعاينة.`,
          });
        } else {
          addNotification({
            type: 'warning',
            title: 'لا توجد صفوف مرشحين في الشيتات المحددة',
            message: 'الشيت المحدد عبارة عن ملخص مؤشرات — يرجى تحديد شيت المرشحين أو بنك الأسئلة.',
          });
        }
        return;
      }

      const firstSheet = candidateSheets[0];
      setSheetPreview(firstSheet);
      setCustomMapping(firstSheet.columnMapping);

      const autoCvMap = pendingAutoCvBindingsRef.current || {};
      let allImportedRows: HrInterviewCandidateRow[] = [];
      for (const sh of candidateSheets) {
        const sheetLabel =
          sh.sheetName && sh.sheetName !== sh.fileName
            ? `${sh.fileName} — ${sh.sheetName}`
            : sh.fileName;
        // Pass explicit customMapping only when user overrode; otherwise buildCandidatesFromSheetPreview uses sh.columnMapping
        const rows = buildCandidatesFromSheetPreview(sh, config, sh.columnMapping, sheetLabel).map(
          (row) => {
            const autoCv = autoCvMap[row.candidateName.trim().toLowerCase()];
            const withCv = autoCv
              ? {
                  ...row,
                  cvStorageId: autoCv.cvStorageId,
                  cvFileName: autoCv.cvFileName,
                  cvMimeType: autoCv.cvMimeType,
                  cvFileSize: autoCv.cvFileSize,
                  cvMatchConfidence: 100,
                  cvMatchReasonAr: 'مرفق ومستخرج تلقائياً عند الرفع',
                  cvExtractedSummary: autoCv.cvExtractedSummary,
                }
              : row;

            if (activeImportedQuestionTpl) {
              return {
                ...withCv,
                evaluationCard: buildInitialCandidateEvaluation(
                  withCv,
                  activeImportedQuestionTpl,
                  config.defaultInterviewer || 'لجنة الموارد البشرية'
                ),
              };
            }
            return withCv;
          }
        );
        allImportedRows.push(...rows);
      }
      pendingAutoCvBindingsRef.current = {};

      // 3. Auto-match any companion CV files uploaded alongside the Excel candidate list!
      let autoMatchedCvsCount = 0;
      const companionCvs = pendingCompanionCvFilesRef.current || [];
      pendingCompanionCvFilesRef.current = [];
      if (companionCvs.length > 0 && allImportedRows.length > 0) {
        const matchedItems = await parseAndMatchUploadedCvs(companionCvs, allImportedRows);
        const byCandId = new Map<string, MatchedCvUploadItem>();
        matchedItems.forEach((m) => {
          if (m.matchedCandidateId) {
            byCandId.set(m.matchedCandidateId, m);
          }
        });
        if (byCandId.size > 0) {
          autoMatchedCvsCount = byCandId.size;
          allImportedRows = allImportedRows.map((r) => {
            const hit = byCandId.get(r.id);
            if (!hit) return r;
            return {
              ...r,
              cvStorageId: hit.cvStorageId,
              cvFileName: hit.fileName,
              cvMimeType: hit.mimeType,
              cvFileSize: hit.fileSize,
              cvMatchConfidence: hit.confidence,
              cvMatchReasonAr: hit.matchReasonAr,
              cvExtractedSummary: hit.extractedSummary,
            };
          });
        }
      }

      if (allImportedRows.length === 0) {
        addNotification({
          type: 'warning',
          title: 'لا توجد صفوف مرشحين صالحة',
          message: 'تأكد من احتواء شيت المرشحين على الأسماء وأرقام الجوال أو البريد الإلكتروني.',
        });
        return;
      }

      const sourceSummaryLabel =
        candidateSheets.length === 1
          ? `${firstSheet.fileName}${firstSheet.sheetName && firstSheet.sheetName !== firstSheet.fileName ? ` (${firstSheet.sheetName})` : ''}`
          : `${candidateSheets.length} شيتات (${firstSheet.fileName})`;

      const extrasSummaryParts: string[] = [];
      if (mergedQuestions.length > 0) {
        extrasSummaryParts.push(`ودمج ${mergedQuestions.length} سؤال عملي في ملف التقييم`);
      }
      if (autoMatchedCvsCount > 0) {
        extrasSummaryParts.push(`وربط ${autoMatchedCvsCount} سيرة ذاتية تلقائياً`);
      }
      const extrasSuffix = extrasSummaryParts.length > 0 ? ` — ${extrasSummaryParts.join(' ')}` : '';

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
        if (extrasSuffix) {
          addNotification({
            type: 'success',
            title: 'تم دمج بنك الأسئلة والسير الذاتية مع القائمة الجديدة',
            message: `${allImportedRows.length} مرشح${extrasSuffix}.`,
          });
        }
        return;
      }

      if (effectiveMode === 'append' && rawCandidates.length > 0) {
        const { merged, addedCount, updatedDuplicatesCount } = mergeCandidateListsDeduplicated(
          rawCandidates,
          allImportedRows,
          deduplicateOnAppend
        );
        const mergedWithQuestions = activeImportedQuestionTpl
          ? merged.map((c) =>
              c.evaluationCard
                ? c
                : {
                    ...c,
                    evaluationCard: buildInitialCandidateEvaluation(
                      c,
                      activeImportedQuestionTpl!,
                      config.defaultInterviewer || 'لجنة الموارد البشرية'
                    ),
                  }
            )
          : merged;

        mutateActiveStage(
          (st) => ({
            ...st,
            fileName: st.fileName ? `${st.fileName} + ${sourceSummaryLabel}` : sourceSummaryLabel,
            candidates: mergedWithQuestions,
          }),
          `إضافة ${candidateSheets.length} شيت إلى القائمة`
        );
        addNotification({
          type: 'success',
          title: 'تم إلحاق المرشحين وتنسيق الأوقات بنجاح',
          message: `تم دمج ${addedCount} مرشح جديد${updatedDuplicatesCount > 0 ? ` وتحديث ${updatedDuplicatesCount} مكرر` : ''} — الإجمالي الآن ${mergedWithQuestions.length} مرشح${extrasSuffix}.`,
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
          title: 'تم رفع المرشحين وتنسيق أوقات القدوم تلقائياً',
          message: `تم استيراد ${allImportedRows.length} مرشح بمعدل ~${recomputed.averageSlotMinutes} دقيقة لكل معاينة${extrasSuffix}.`,
        });
      }
    },
    [
      rawCandidates,
      importMode,
      config,
      deduplicateOnAppend,
      applyImportedQuestionsToTemplates,
      mutateActiveStage,
      addNotification,
    ]
  );

  const processMultipleFilesUpload = async (files: File[]) => {
    if (!files || files.length === 0) return;
    setIsExtractingFiles(true);
    try {
      const universalRes = await parseInterviewUniversalFiles(files);
      if (universalRes.autoAttachedCvByRowKey) {
        pendingAutoCvBindingsRef.current = {
          ...pendingAutoCvBindingsRef.current,
          ...universalRes.autoAttachedCvByRowKey,
        };
      }
      pendingCompanionCvFilesRef.current = universalRes.companionCvFiles || [];
      pendingExtractedQuestionsRef.current =
        universalRes.extractedQuestions && universalRes.extractedQuestions.length > 0
          ? {
              questions: universalRes.extractedQuestions,
              sourceLabel: (universalRes.questionSourceNames || []).join(' + ') || 'مستند أسئلة',
            }
          : null;

      if (universalRes.visualAssistFallback && universalRes.visualAssistFallback.length > 0) {
        setVisualAssistImages(universalRes.visualAssistFallback);
      }

      const gatheredSheets = universalRes.sheets;

      // Case A: User dropped ONLY a Question Bank document (Word/PDF/TXT) -> merge into evaluation template!
      if (gatheredSheets.length === 0 && pendingExtractedQuestionsRef.current) {
        await commitImportedSheets([]);
        return;
      }

      if (gatheredSheets.length === 0) {
        if (!universalRes.visualAssistFallback || universalRes.visualAssistFallback.length === 0) {
          addNotification({
            type: 'warning',
            title: 'لم يتم العثور على بيانات مرشحين في الملفات المرفوعة',
            message:
              'تأكد من احتواء الملف (Excel / Word / PDF / صورة) على أسماء المرشحين أو أرقام التواصل أو أسئلة التقييم.',
          });
        }
        return;
      }

      if (gatheredSheets.length > 1) {
        // Pre-select candidate sheets AND question-bank sheets, and auto-UNCHECK KPI summary sheets (`لوحة الملخص والقرار`)!
        const defaultSelectedKeys = new Set<string>();
        gatheredSheets.forEach((sh, idx) => {
          if (sh.sheetRole !== 'summary_ignore') {
            defaultSelectedKeys.add(`${sh.fileName}::${sh.sheetName}::${idx}`);
          }
        });
        setPendingWorkbookSheets(gatheredSheets);
        setSelectedPendingSheetKeys(defaultSelectedKeys);
        return;
      }

      await commitImportedSheets(gatheredSheets);
    } catch (err) {
      addNotification({
        type: 'error',
        title: 'تعذر قراءة الملفات المرفوعة',
        message:
          err instanceof Error
            ? err.message
            : 'يدعم النظام ملفات Excel و Word (.docx) و PDF والصور و CSV.',
      });
    } finally {
      setIsExtractingFiles(false);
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
    setIncludeWaitlistInPromote(true);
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

    stagesRef.current = nextStages;
    setStages(nextStages);
    activeStageIdRef.current = newStage.id;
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

  const recordTrashItem = useCallback(
    async (
      payload: Omit<InterviewTrashBinEntry, 'id' | 'company_id' | 'deletedAt' | 'created_at'>
    ) => {
      const scopeKey = companyId || 'SAF';
      const created = await pushToInterviewTrashBin(scopeKey, payload, workspaceScope);
      const refreshed = await loadInterviewTrashBin(scopeKey, workspaceScope);
      setTrashBinEntries(refreshed);
      setLastTrashBannerEntry(created);
      return created;
    },
    [companyId, workspaceScope]
  );

  const handleDeleteStage = (stageIdToRemove: string) => {
    if (stages.length <= 1) return;
    const removedStage = stages.find((s) => s.id === stageIdToRemove);
    recordUndoSnapshot('حذف مرحلة من المسار', stages, activeStage.id);
    if (removedStage) {
      void recordTrashItem({
        kind: 'stage_deleted',
        titleAr: removedStage.stageNameAr,
        subtitleAr: `مرحلة تحتوي على ${removedStage.candidates.length} مرشح`,
        deletedCount: removedStage.candidates.length,
        sourceBatchId: activeBatchId,
        sourceStageId: removedStage.id,
        sourceStageNameAr: removedStage.stageNameAr,
        stagePayload: JSON.parse(JSON.stringify(removedStage)) as HrInterviewStage,
      });
    }
    const remaining = stages
      .filter((s) => s.id !== stageIdToRemove)
      .map((s, idx) => ({ ...s, stageNumber: idx + 1 }));
    const nextActive =
      activeStageId === stageIdToRemove
        ? remaining[remaining.length - 1].id
        : activeStageId;
    stagesRef.current = remaining;
    setStages(remaining);
    activeStageIdRef.current = nextActive;
    setActiveStageId(nextActive);
    void persistStagesState(remaining, nextActive);
    addNotification({
      type: 'info',
      title: 'نُقلت المرحلة إلى سلة المحذوفات',
      message: 'يمكنك التراجع فوراً أو استعادتها في أي وقت من سلة المحذوفات.',
    });
  };

  const handleSaveStageTitle = (stageId: string) => {
    const clean = editingStageTitleDraft.trim();
    setEditingStageTitleId(null);
    if (!clean) return;
    recordUndoSnapshot('تعديل مسمى المرحلة', stages, activeStage.id);
    const next = stages.map((s) => (s.id === stageId ? { ...s, stageNameAr: clean } : s));
    stagesRef.current = next;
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
    if (target) {
      void recordTrashItem({
        kind: 'single_candidate',
        titleAr: `${target.candidateName} (${target.jobTitle})`,
        subtitleAr: `من ${activeStage.stageNameAr} • جوال: ${target.phone || '—'}`,
        deletedCount: 1,
        sourceBatchId: activeBatchId,
        sourceStageId: activeStage.id,
        sourceStageNameAr: activeStage.stageNameAr,
        candidatesPayload: [JSON.parse(JSON.stringify(target)) as HrInterviewCandidateRow],
      });
    }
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
    const removedRows = rawCandidates.filter((r) => selectedRowIds.has(r.id));
    const count = removedRows.length;
    if (count > 0) {
      void recordTrashItem({
        kind: 'multiple_candidates',
        titleAr: `${count} مرشحين محددين (${removedRows.slice(0, 2).map((r) => r.candidateName).join('، ')}${count > 2 ? '...' : ''})`,
        subtitleAr: `من ${activeStage.stageNameAr}`,
        deletedCount: count,
        sourceBatchId: activeBatchId,
        sourceStageId: activeStage.id,
        sourceStageNameAr: activeStage.stageNameAr,
        candidatesPayload: JSON.parse(JSON.stringify(removedRows)) as HrInterviewCandidateRow[],
      });
    }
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
      title: 'تم نقل المرشحين المحددين إلى سلة المحذوفات',
      message: `تم نقل ${count} مرشح إلى السلة وإعادة احتساب الأوقات — متاح التراجع والاستعادة.`,
    });
  };

  const handleClearActiveStageToTrash = () => {
    if (rawCandidates.length === 0) return;
    void recordTrashItem({
      kind: 'stage_cleared',
      titleAr: `كامل مرشحي (${activeStage.stageNameAr}) — ${rawCandidates.length} مرشح`,
      subtitleAr: `المصدر: ${uploadedFileName || config.interviewDate}`,
      deletedCount: rawCandidates.length,
      sourceBatchId: activeBatchId,
      sourceStageId: activeStage.id,
      sourceStageNameAr: activeStage.stageNameAr,
      candidatesPayload: JSON.parse(JSON.stringify(rawCandidates)) as HrInterviewCandidateRow[],
    });
    mutateActiveStage(
      (st) => ({ ...st, fileName: '', candidates: [] }),
      'تفريغ مرشحي المرحلة إلى السلة'
    );
    setSheetPreview(null);
    setSelectedRowIds(new Set());
    addNotification({
      type: 'info',
      title: 'نُقل مرشحو المرحلة إلى سلة المحذوفات',
      message: 'يمكنك استعادتهم بنقرة واحدة عبر زر (تراجع) أو من سلة المحذوفات.',
    });
  };

  const handleDeleteCurrentSavedBatchToTrash = async () => {
    const scopeKey = companyId || 'SAF';
    const currentBatch = savedBatches.find((b) => b.id === activeBatchId);
    if (!currentBatch) return;

    await recordTrashItem({
      kind: 'saved_batch',
      titleAr: currentBatch.title || currentBatch.fileName || currentBatch.id,
      subtitleAr: `قائمة معاينات محفوظة (${currentBatch.candidates?.length || 0} مرشح)`,
      deletedCount: currentBatch.candidates?.length || 1,
      sourceBatchId: currentBatch.id,
      batchPayload: JSON.parse(JSON.stringify(currentBatch)) as StoredHrInterviewBatch,
    });

    await realErpDataStore.deleteRecord<StoredHrInterviewBatch>(
      schedulesEntity,
      currentBatch.id,
      []
    );
    const remainingBatches = await reloadSavedBatchesList(scopeKey);
    if (remainingBatches.length > 0) {
      handleSwitchSavedBatch(remainingBatches[0].id);
    } else {
      const freshStage = createInitialInterviewStage();
      setActiveBatchId(`${isExecutiveWorkspace ? 'EXEC' : 'HR'}-INTV-BATCH-${scopeKey}-${Date.now()}`);
      setStages([freshStage]);
      setActiveStageId(freshStage.id);
    }

    addNotification({
      type: 'info',
      title: 'نُقلت القائمة المحفوظة إلى سلة المحذوفات',
      message: 'يمكنك استعادة القائمة المحفوظة في أي وقت من سلة المحذوفات.',
    });
  };

  // ─── Restore from Trash Bin & Archive Bank Handlers ────────────────────────

  const handleRestoreTrashEntry = async (entry: InterviewTrashBinEntry) => {
    const scopeKey = companyId || 'SAF';

    if (
      (entry.kind === 'single_candidate' ||
        entry.kind === 'multiple_candidates' ||
        entry.kind === 'stage_cleared') &&
      entry.candidatesPayload &&
      entry.candidatesPayload.length > 0
    ) {
      mutateActiveStage(
        (st) => ({
          ...st,
          candidates: mergeCandidateListsDeduplicated(
            st.candidates,
            entry.candidatesPayload || [],
            true
          ).merged,
        }),
        `استعادة من سلة المحذوفات (${entry.titleAr})`
      );
    } else if (entry.kind === 'stage_deleted' && entry.stagePayload) {
      recordUndoSnapshot('استعادة مرحلة من السلة', stages, activeStage.id);
      const nextStages = [...stages, entry.stagePayload].map((s, idx) => ({
        ...s,
        stageNumber: idx + 1,
      }));
      setStages(nextStages);
      setActiveStageId(entry.stagePayload.id);
      await persistStagesState(nextStages, entry.stagePayload.id);
    } else if (entry.kind === 'saved_batch' && entry.batchPayload) {
      await realErpDataStore.addRecord<StoredHrInterviewBatch>(
        schedulesEntity,
        entry.batchPayload
      );
      await reloadSavedBatchesList(scopeKey);
      setActiveBatchId(entry.batchPayload.id);
      const normalized = normalizeStoredBatchToStages(entry.batchPayload);
      setStages(normalized.stages);
      setActiveStageId(normalized.activeStageId);
    } else if (entry.kind === 'bank_entry' && entry.bankEntryPayload) {
      await restoreBankEntryFromTrash(entry.bankEntryPayload, workspaceScope);
      const refreshedBank = await loadInterviewArchiveBank(scopeKey, workspaceScope);
      setArchiveBankEntries(refreshedBank);
    }

    const updatedTrash = await removeTrashBinEntryPermanently(scopeKey, entry.id, workspaceScope);
    setTrashBinEntries(updatedTrash);
    if (lastTrashBannerEntry?.id === entry.id) {
      setLastTrashBannerEntry(null);
    }

    addNotification({
      type: 'success',
      title: 'تمت الاستعادة بنجاح من سلة المحذوفات',
      message: `تمت استعادة (${entry.titleAr}) وإعادة احتساب الجدول تلقائياً.`,
    });
  };

  const handleRestoreAllTrash = async () => {
    const itemsCopy = [...trashBinEntries];
    for (const item of itemsCopy) {
      await handleRestoreTrashEntry(item);
    }
    setShowTrashBinModal(false);
  };

  const handleDeleteTrashPermanently = async (trashId: string) => {
    const scopeKey = companyId || 'SAF';
    const updated = await removeTrashBinEntryPermanently(scopeKey, trashId, workspaceScope);
    setTrashBinEntries(updated);
    if (lastTrashBannerEntry?.id === trashId) {
      setLastTrashBannerEntry(null);
    }
  };

  const handleEmptyTrashAll = async () => {
    const scopeKey = companyId || 'SAF';
    await emptyInterviewTrashBin(scopeKey, workspaceScope);
    setTrashBinEntries([]);
    setLastTrashBannerEntry(null);
    addNotification({
      type: 'info',
      title: 'تم إفراغ سلة المحذوفات',
      message: 'تم مسح العناصر المحذوفة من السلة نهائياً.',
    });
  };

  const handleConfirmSaveToBank = async (params: {
    title: string;
    closingNotes: string;
    startFreshBatchAfterSave: boolean;
  }) => {
    const scopeKey = companyId || 'SAF';
    const savedEntry = await saveCompletedInterviewsToBank({
      companyId: scopeKey,
      title: params.title,
      sourceBatchId: activeBatchId,
      stages,
      closingNotes: params.closingNotes,
      workspaceScope,
    });
    const refreshedBank = await loadInterviewArchiveBank(scopeKey, workspaceScope);
    setArchiveBankEntries(refreshedBank);
    setShowSaveToBankModal(false);

    if (params.startFreshBatchAfterSave) {
      await handleCreateNewSavedBatch(
        undefined,
        `قائمة معاينات جديدة (${new Date().toISOString().slice(0, 10)})`
      );
    }

    addNotification({
      type: 'success',
      title: 'تم حفظ المعاينات والمرشحين في بنك الحفظ المعتمد',
      message: `حُفظت دفعة (${savedEntry.title}) بعدد ${savedEntry.totalCandidatesCount} مرشح (متأهل: ${savedEntry.qualifiedCount} • احتياط: ${savedEntry.waitlistCount} • مستبعد: ${savedEntry.rejectedCount}).`,
    });
  };

  const handleReopenArchivedBatch = async (entry: ArchivedInterviewBankEntry) => {
    const scopeKey = companyId || 'SAF';
    const reopenedId = `HR-INTV-REOPEN-${scopeKey}-${Date.now()}`;
    const clonedStages = JSON.parse(JSON.stringify(entry.stages)) as HrInterviewStage[];
    const firstStageId = clonedStages[0]?.id || '';
    setActiveBatchId(reopenedId);
    setStages(clonedStages);
    setActiveStageId(firstStageId);
    await persistStagesState(
      clonedStages,
      firstStageId,
      reopenedId,
      `${entry.title} (مستعاد من بنك الحفظ)`
    );
    setShowArchiveBankModal(false);
    addNotification({
      type: 'success',
      title: 'تم فتح الدفعة المؤرشفة في مساحة العمل النشطة',
      message: `يمكنك الآن مراجعة أو تعديل أو إرسال الرسائل لمرشحي (${entry.title}).`,
    });
  };

  const handleDeleteBankEntryToTrash = async (entry: ArchivedInterviewBankEntry) => {
    const scopeKey = companyId || 'SAF';
    await recordTrashItem({
      kind: 'bank_entry',
      titleAr: entry.title,
      subtitleAr: `دفعة محفوظة في بنك الحفظ (${entry.totalCandidatesCount} مرشح)`,
      deletedCount: entry.totalCandidatesCount,
      bankEntryPayload: JSON.parse(JSON.stringify(entry)) as ArchivedInterviewBankEntry,
    });
    await removeArchiveBankEntry(scopeKey, entry.id, workspaceScope);
    const refreshedBank = await loadInterviewArchiveBank(scopeKey, workspaceScope);
    setArchiveBankEntries(refreshedBank);
    addNotification({
      type: 'info',
      title: 'نُقل سجل البنك إلى سلة المحذوفات',
      message: 'يمكنك استعادة هذا السجل في أي وقت من سلة المحذوفات.',
    });
  };

  const handleAddBankedCandidateToActiveStage = (cand: BankedInterviewCandidateRecord) => {
    const newRow: HrInterviewCandidateRow = {
      id: `INTV-FROM-BANK-${Date.now()}-${cryptoRandomInt(100, 999)}`,
      orderIndex: rawCandidates.length + 1,
      candidateName: cand.candidateName,
      phone: cand.phone,
      email: cand.email,
      jobTitle: cand.jobTitle,
      department: cand.department,
      nationality: cand.nationality,
      nationalId: cand.nationalId,
      location: config.defaultLocation,
      interviewer: config.defaultInterviewer,
      sourceSheetName: `بنك الحفظ (${cand.batchTitle})`,
      cvStorageId: cand.cvStorageId,
      cvFileName: cand.cvFileName,
      cvMimeType: cand.cvMimeType,
      cvFileSize: cand.cvFileSize,
      cvExtractedSummary: cand.cvExtractedSummary,
      evaluationCard: cand.evaluationCard,
      evaluationScore: cand.evaluationScore,
      evaluationNotes: cand.evaluationNotes,
      notes: `مستدعى من بنك الحفظ (${cand.batchTitle})`,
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
        candidates: mergeCandidateListsDeduplicated(st.candidates, [newRow], true).merged,
      }),
      `استدعاء المرشح (${cand.candidateName}) من بنك الحفظ`
    );

    addNotification({
      type: 'success',
      title: 'تم إدراج المرشح من بنك الحفظ في القائمة النشطة',
      message: `تمت إضافة (${cand.candidateName}) إلى (${activeStage.stageNameAr}) وتنسيق موعده تلقائياً.`,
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
    await saveInterviewQuestionTemplate(companyId || 'SAF', updated, workspaceScope);
    const refreshed = await loadInterviewQuestionTemplates(companyId || 'SAF', workspaceScope);
    setEvalTemplates(refreshed);
    addNotification({
      type: 'success',
      title: 'تم حفظ قالب الأسئلة والتقييم بنجاح',
      message: `تم تحديث (${updated.titleAr}) بـ ${updated.questions.length} سؤال لاعتماده في تقييم المرشحين.`,
    });
  };

  // ─── Single & Dual Channel Notification Dispatchers ────────────────────────

  const handleSendWhatsAppSingle = async (
    candidate: HrInterviewCandidateRow,
    messageKind: CandidateMessageIntent = 'auto'
  ) => {
    updateCandidateRow(candidate.id, { whatsappStatus: 'sending' }, 'إرسال واتساب لمرشح');
    const res = await dispatchCandidateWhatsAppInvite({
      candidate,
      config,
      companyId,
      companyNameAr: companyName,
      stageNameAr: activeStage.stageNameAr,
      stageNumber: activeStage.stageNumber,
      messageKind,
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
      const outcomeTitle =
        res.resolvedMessageKind === 'rejected'
          ? 'تم تجهيز وإرسال رسالة الشكر والاعتذار الراقية عبر الواتساب'
          : res.resolvedMessageKind === 'qualified'
            ? 'تم تجهيز وإرسال رسالة التهنئة بالتأهل عبر الواتساب'
            : 'تم إرسال رسالة الواتساب بزمن القدوم الدقيق';
      addNotification({
        type: 'success',
        title: outcomeTitle,
        message: `[${activeStage.stageNameAr}] أُرسلت الرسالة إلى (${candidate.candidateName}).`,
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
    openFallback = true,
    messageKind: CandidateMessageIntent = 'auto'
  ) => {
    updateCandidateRow(candidate.id, { emailStatus: 'sending' }, 'إرسال بريد لمرشح');
    const res = await dispatchCandidateEmailInvite({
      candidate,
      config,
      companyId,
      companyNameAr: companyName,
      stageNameAr: activeStage.stageNameAr,
      stageNumber: activeStage.stageNumber,
      messageKind,
      openFallbackIfUnconfigured: openFallback,
      workspaceScope,
      executiveSenderEmail: currentUser?.email,
      executiveSenderName: currentUser?.full_name || currentUser?.username,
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
      const emailKindText =
        res.resolvedMessageKind === 'rejected'
          ? 'رسالة الشكر والاعتذار الراقية'
          : res.resolvedMessageKind === 'qualified'
            ? 'رسالة التهنئة بالتأهل'
            : `إشعار القدوم الساعة (${candidate.exactArrivalTimeAr})`;
      addNotification({
        type: 'success',
        title: res.deliveredDirect
          ? 'تم إرسال البريد الرسمي بنجاح (HR@kas.sa)'
          : 'تم تجهيز وفتح البريد الرسمي للمرشح',
        message: `[${activeStage.stageNameAr}] ${emailKindText} لـ (${candidate.candidateName}) إلى ${candidate.email}.`,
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

  const handleSendBothChannelsSingle = async (
    candidate: HrInterviewCandidateRow,
    messageKind: CandidateMessageIntent = 'auto'
  ) => {
    await Promise.all([
      handleSendWhatsAppSingle(candidate, messageKind),
      handleSendEmailSingle(candidate, true, messageKind),
    ]);
  };

  const handleDispatchBankedCandidateOutcome = async (cand: BankedInterviewCandidateRecord) => {
    const tempRow: HrInterviewCandidateRow = {
      id: cand.id,
      orderIndex: 1,
      candidateName: cand.candidateName,
      phone: cand.phone,
      email: cand.email,
      jobTitle: cand.jobTitle,
      department: cand.department,
      nationality: cand.nationality,
      nationalId: cand.nationalId,
      location: cand.location || config.defaultLocation,
      interviewer: cand.interviewer || config.defaultInterviewer,
      notes: '',
      included: true,
      qualificationStatus: cand.finalStatus,
      slotDurationMinutes: 15,
      startTime24: '09:00',
      endTime24: '09:15',
      startTimeAr: '09:00 صباحاً',
      endTimeAr: '09:15 صباحاً',
      exactArrivalTime24: '09:00',
      exactArrivalTimeAr: '09:00 صباحاً',
      exactArrivalTimeEn: '09:00 AM',
      whatsappStatus: 'idle',
      emailStatus: 'idle',
    };
    const targetKind: CandidateMessageIntent =
      cand.finalStatus === 'rejected' ? 'rejected' : 'qualified';
    if (tempRow.phone) {
      await dispatchCandidateWhatsAppInvite({
        candidate: tempRow,
        config,
        companyId,
        companyNameAr: companyName,
        stageNameAr: cand.highestStageNameAr,
        stageNumber: cand.highestStageNumber,
        messageKind: targetKind,
        openWaWindow: true,
      });
    }
    if (tempRow.email && tempRow.email.includes('@')) {
      await dispatchCandidateEmailInvite({
        candidate: tempRow,
        config,
        companyId,
        companyNameAr: companyName,
        stageNameAr: cand.highestStageNameAr,
        stageNumber: cand.highestStageNumber,
        messageKind: targetKind,
        openFallbackIfUnconfigured: true,
      });
    }
    addNotification({
      type: 'success',
      title:
        targetKind === 'rejected'
          ? 'تم تجهيز وإرسال رسالة الشكر والاعتذار الراقية'
          : 'تم تجهيز وإرسال رسالة التهنئة بالتأهل',
      message: `تم إرسال الرسالة إلى (${cand.candidateName}) بنجاح.`,
    });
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

  const hasMultipleSourceSheets = distinctSourceSheets.length > 1;
  const todayIsoDate = getLocalIsoDate();

  const distinctJobsWithCount = useMemo(() => {
    const counts = new Map<string, number>();
    scheduledCandidates.forEach((c) => {
      const jt = (c.jobTitle || '').trim();
      if (jt) counts.set(jt, (counts.get(jt) || 0) + 1);
    });
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [scheduledCandidates]);

  const distinctNationalitiesWithCount = useMemo(() => {
    const counts = new Map<string, number>();
    let missingCount = 0;
    scheduledCandidates.forEach((c) => {
      const nat = (c.nationality || '').trim();
      if (nat) counts.set(nat, (counts.get(nat) || 0) + 1);
      else missingCount += 1;
    });
    return {
      items: Array.from(counts.entries()).sort((a, b) => b[1] - a[1]),
      missingCount,
    };
  }, [scheduledCandidates]);

  const distinctLocationsWithCount = useMemo(() => {
    const counts = new Map<string, number>();
    scheduledCandidates.forEach((c) => {
      const loc = (c.location || '').trim();
      if (loc) counts.set(loc, (counts.get(loc) || 0) + 1);
    });
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [scheduledCandidates]);

  const dateBucketCounts = useMemo(() => {
    let today = 0;
    let tomorrow = 0;
    let yesterday = 0;
    let thisWeek = 0;
    scheduledCandidates.forEach((c) => {
      const candDate = resolveCandidateFilterDateIso(
        c,
        config.interviewDate,
        hasMultipleSourceSheets
      );
      if (matchesInterviewDateFilter(candDate, 'TODAY', '', todayIsoDate)) today += 1;
      if (matchesInterviewDateFilter(candDate, 'TOMORROW', '', todayIsoDate)) tomorrow += 1;
      if (matchesInterviewDateFilter(candDate, 'YESTERDAY', '', todayIsoDate)) yesterday += 1;
      if (matchesInterviewDateFilter(candDate, 'THIS_WEEK', '', todayIsoDate)) thisWeek += 1;
    });
    return { today, tomorrow, yesterday, thisWeek };
  }, [scheduledCandidates, config.interviewDate, hasMultipleSourceSheets, todayIsoDate]);

  const visibleCandidates = useMemo(() => {
    const q = searchFilter.trim().toLowerCase();
    return scheduledCandidates.filter((c) => {
      if (qualificationFilter !== 'ALL') {
        const qStat = c.qualificationStatus || 'pending';
        if (qStat !== qualificationFilter) return false;
      }

      if (dateFilter !== 'ALL') {
        const candDate = resolveCandidateFilterDateIso(
          c,
          config.interviewDate,
          hasMultipleSourceSheets
        );
        if (!matchesInterviewDateFilter(candDate, dateFilter, customDateFilter, todayIsoDate)) {
          return false;
        }
      }

      if (timePeriodFilter !== 'ALL') {
        if (!matchesInterviewTimePeriodFilter(c.exactArrivalTime24, timePeriodFilter)) {
          return false;
        }
      }

      if (deliveryFilter !== 'ALL') {
        const waDone = c.whatsappStatus === 'sent' || c.whatsappStatus === 'opened';
        const emDone = c.emailStatus === 'sent' || c.emailStatus === 'opened';
        const anyFailed = c.whatsappStatus === 'failed' || c.emailStatus === 'failed';
        if (deliveryFilter === 'SENT_ANY' && !waDone && !emDone) return false;
        if (deliveryFilter === 'SENT_BOTH' && !(waDone && emDone)) return false;
        if (deliveryFilter === 'NOT_SENT' && (waDone || emDone)) return false;
        if (deliveryFilter === 'FAILED' && !anyFailed) return false;
        if (deliveryFilter === 'WA_SENT' && !waDone) return false;
        if (deliveryFilter === 'WA_NOT_SENT' && waDone) return false;
        if (deliveryFilter === 'EMAIL_SENT' && !emDone) return false;
        if (deliveryFilter === 'EMAIL_NOT_SENT' && emDone) return false;
      }

      if (cvFilter !== 'ALL') {
        const hasCv = Boolean(c.cvStorageId || c.cvFileName);
        if (cvFilter === 'WITH_CV' && !hasCv) return false;
        if (cvFilter === 'WITHOUT_CV' && hasCv) return false;
      }

      if (evalFilter !== 'ALL') {
        const isEvaluated = Boolean(c.evaluationCard || c.evaluationScore !== undefined);
        const numericScore = c.evaluationCard?.overallScorePercent ?? c.evaluationScore;
        if (evalFilter === 'EVALUATED' && !isEvaluated) return false;
        if (evalFilter === 'NOT_EVALUATED' && isEvaluated) return false;
        if (
          evalFilter === 'SCORE_80_PLUS' &&
          (numericScore === undefined || numericScore < 80)
        ) {
          return false;
        }
        if (
          evalFilter === 'SCORE_60_79' &&
          (numericScore === undefined || numericScore < 60 || numericScore >= 80)
        ) {
          return false;
        }
        if (
          evalFilter === 'SCORE_BELOW_60' &&
          (numericScore === undefined || numericScore >= 60)
        ) {
          return false;
        }
      }

      if (jobFilter !== 'ALL' && (c.jobTitle || '').trim() !== jobFilter) {
        return false;
      }

      if (nationalityFilter !== 'ALL') {
        const nat = (c.nationality || '').trim();
        if (nationalityFilter === '__EMPTY__') {
          if (nat !== '') return false;
        } else if (nat !== nationalityFilter) {
          return false;
        }
      }

      if (locationFilter !== 'ALL' && (c.location || '').trim() !== locationFilter) {
        return false;
      }

      if (contactFilter !== 'ALL') {
        const hasPhone = Boolean((c.phone || '').trim());
        const hasEmail = Boolean((c.email || '').trim());
        if (contactFilter === 'COMPLETE' && !(hasPhone && hasEmail)) return false;
        if (contactFilter === 'HAS_PHONE' && !hasPhone) return false;
        if (contactFilter === 'HAS_EMAIL' && !hasEmail) return false;
        if (contactFilter === 'MISSING_ANY' && hasPhone && hasEmail) return false;
        if (contactFilter === 'MISSING_BOTH' && (hasPhone || hasEmail)) return false;
      }

      if (stageFlowFilter !== 'ALL') {
        if (stageFlowFilter === 'INCLUDED' && c.included === false) return false;
        if (stageFlowFilter === 'EXCLUDED' && c.included !== false) return false;
        if (stageFlowFilter === 'PROMOTED' && !c.promotedToStageId) return false;
        if (stageFlowFilter === 'NOT_PROMOTED' && Boolean(c.promotedToStageId)) return false;
      }

      if (languageFilter !== 'ALL') {
        if (resolveCandidateMessageLanguage(c, config) !== languageFilter) return false;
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
        (c.location || '').toLowerCase().includes(q) ||
        (c.sourceSheetName || '').toLowerCase().includes(q) ||
        c.exactArrivalTimeAr.includes(q)
      );
    });
  }, [
    scheduledCandidates,
    searchFilter,
    qualificationFilter,
    dateFilter,
    customDateFilter,
    todayIsoDate,
    config,
    hasMultipleSourceSheets,
    timePeriodFilter,
    deliveryFilter,
    cvFilter,
    evalFilter,
    jobFilter,
    nationalityFilter,
    locationFilter,
    contactFilter,
    stageFlowFilter,
    languageFilter,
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

  const selectedAllCandidatesList = useMemo(
    () => scheduledCandidates.filter((c) => selectedRowIds.has(c.id)),
    [scheduledCandidates, selectedRowIds]
  );

  const selectedCandidatesList = useMemo(
    () => selectedAllCandidatesList.filter((c) => c.included !== false),
    [selectedAllCandidatesList]
  );

  const hasCustomLockedInSelection = useMemo(
    () =>
      selectedAllCandidatesList.some(
        (c) => Boolean(c.customScheduleLocked) || (c.customDurationMinutes || 0) > 0
      ),
    [selectedAllCandidatesList]
  );

  const allSelectedExcluded = useMemo(
    () =>
      selectedAllCandidatesList.length > 0 &&
      selectedAllCandidatesList.every((c) => c.included === false),
    [selectedAllCandidatesList]
  );

  const sequentialQueueCandidates = useMemo(() => {
    if (sequentialTargetMode === 'selected' && selectedCandidatesList.length > 0) {
      return selectedCandidatesList;
    }
    if (sequentialTargetMode === 'qualified_and_waitlist') {
      return scheduledCandidates.filter(
        (c) => c.qualificationStatus === 'qualified' || c.qualificationStatus === 'waitlist'
      );
    }
    if (sequentialTargetMode === 'rejected') {
      return scheduledCandidates.filter((c) => c.qualificationStatus === 'rejected');
    }
    return includedCandidates;
  }, [sequentialTargetMode, selectedCandidatesList, scheduledCandidates, includedCandidates]);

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

  const invertVisibleSelection = () => {
    setSelectedRowIds((prev) => {
      const next = new Set(prev);
      visibleCandidates.forEach((c) => {
        if (next.has(c.id)) next.delete(c.id);
        else next.add(c.id);
      });
      return next;
    });
  };

  const toggleSelectRow = (id: string, shiftKey = false) => {
    const anchorId = lastSelectedRowIdRef.current;
    lastSelectedRowIdRef.current = id;

    setSelectedRowIds((prev) => {
      const next = new Set(prev);
      if (shiftKey && anchorId && anchorId !== id) {
        const idxA = visibleCandidates.findIndex((c) => c.id === anchorId);
        const idxB = visibleCandidates.findIndex((c) => c.id === id);
        if (idxA >= 0 && idxB >= 0) {
          const start = Math.min(idxA, idxB);
          const end = Math.max(idxA, idxB);
          const shouldSelect = !prev.has(id);
          for (let i = start; i <= end; i += 1) {
            if (shouldSelect) next.add(visibleCandidates[i].id);
            else next.delete(visibleCandidates[i].id);
          }
          return next;
        }
      }
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // ─── Selected Candidates: Separation, Time Coordination, Reorder & Bulk Edit ─

  const buildBatchRecordFromStages = useCallback(
    (
      batchId: string,
      batchStages: HrInterviewStage[],
      targetActiveStageId: string,
      titleOverride?: string
    ): StoredHrInterviewBatch => {
      const scopeKey = companyId || 'SAF';
      const nowIso = new Date().toISOString();
      const computedStages = batchStages.map((st) => ({
        ...st,
        candidates: scheduleInterviewsByTotalDuration(st.candidates, st.config).candidates,
      }));
      const primaryStage = computedStages[0] || createInitialInterviewStage();
      const prevRecord = savedBatchesRef.current.find((r) => r.id === batchId);

      return {
        id: batchId,
        company_id: scopeKey,
        title:
          titleOverride ||
          prevRecord?.title ||
          `قائمة معاينات ${primaryStage.fileName || primaryStage.config.interviewDate} (${primaryStage.candidates.length} مرشح)`,
        fileName: primaryStage.fileName || '',
        config: primaryStage.config,
        candidates: primaryStage.candidates,
        stages: computedStages,
        activeStageId: targetActiveStageId,
        handoffSource: prevRecord?.handoffSource,
        updated_at: nowIso,
        created_at: prevRecord?.created_at || nowIso,
      };
    },
    [companyId]
  );

  const upsertSavedBatchWithoutSwitching = useCallback(
    async (record: StoredHrInterviewBatch) => {
      setSavedBatches((prev) => {
        const nextList = [record, ...prev.filter((b) => b.id !== record.id)].sort((a, b) =>
          String(b.updated_at || '').localeCompare(String(a.updated_at || ''))
        );
        savedBatchesRef.current = nextList;
        return nextList;
      });
      await realErpDataStore.addRecord<StoredHrInterviewBatch>(schedulesEntity, record);
    },
    [schedulesEntity]
  );

  const handleConfirmSplitSelected = async (payload: SplitSelectedCandidatesSubmitPayload) => {
    if (selectedRowIds.size === 0) return;
    flushPendingPersistNow();

    const scopeKey = companyId || 'SAF';
    const currentBatchId = activeBatchIdRef.current || `${isExecutiveWorkspace ? 'EXEC' : 'HR'}-INTV-BATCH-${scopeKey}`;

    if (payload.destinationMode === 'new_batch') {
      const { newBatch, updatedSourceStage, separatedCount } = buildSeparatedBatchFromSelection(
        scopeKey,
        activeStage,
        selectedRowIds,
        payload.separatedOptions,
        workspaceScope
      );

      if (payload.separatedOptions.sourceHandling === 'move') {
        const nextCurrentStages = stages.map((st) =>
          st.id === activeStage.id ? updatedSourceStage : st
        );
        const updatedCurrentBatchRecord = buildBatchRecordFromStages(
          currentBatchId,
          nextCurrentStages,
          activeStage.id
        );
        await upsertSavedBatchWithoutSwitching(updatedCurrentBatchRecord);

        if (!payload.switchImmediately) {
          recordUndoSnapshot(
            `فصل ونقل (${separatedCount} مرشح) لقائمة منفصلة`,
            stages,
            activeStage.id
          );
          stagesRef.current = nextCurrentStages;
          setStages(nextCurrentStages);
          setSelectedRowIds(new Set());
        }
      }

      await upsertSavedBatchWithoutSwitching(newBatch);

      if (payload.switchImmediately) {
        const targetStages = newBatch.stages || [createInitialInterviewStage()];
        const targetStageId = newBatch.activeStageId || targetStages[0].id;
        activeBatchIdRef.current = newBatch.id;
        setActiveBatchId(newBatch.id);
        stagesRef.current = targetStages;
        setStages(targetStages);
        activeStageIdRef.current = targetStageId;
        setActiveStageId(targetStageId);
        setSelectedRowIds(new Set());
        resetAllFilters();
        setUndoStack([]);
        setRedoStack([]);
      }

      setShowSplitSelectedModal(false);
      setSplitInitialScheduleOverride(null);
      addNotification({
        type: 'success',
        title: `تم إنشاء القائمة المنفصلة (${newBatch.title})`,
        message: `تم ${
          payload.separatedOptions.sourceHandling === 'move' ? 'فصل ونقل' : 'نسخ'
        } ${separatedCount} مرشح إلى قائمة مستقلة وتنسيق مواعيدهم${
          payload.switchImmediately ? ' وفتحها مباشرة.' : '.'
        }`,
      });
      return;
    }

    if (payload.destinationMode === 'new_stage') {
      recordUndoSnapshot(
        `فصل (${selectedRowIds.size} مرشح) لقسم مستقل`,
        stages,
        activeStage.id
      );
      const nextStageNumber = stages.length + 1;
      const { newStage, updatedSourceStage, separatedCount } = buildSeparatedStageFromSelection(
        activeStage,
        selectedRowIds,
        nextStageNumber,
        payload.separatedOptions
      );

      const nextStages = stages
        .map((st) => (st.id === activeStage.id ? updatedSourceStage : st))
        .concat(newStage);

      stagesRef.current = nextStages;
      setStages(nextStages);
      setSelectedRowIds(new Set());
      const nextActiveStageId = payload.switchImmediately ? newStage.id : activeStage.id;
      if (payload.switchImmediately) {
        activeStageIdRef.current = newStage.id;
        setActiveStageId(newStage.id);
        setQualificationFilter('ALL');
      }
      setShowSplitSelectedModal(false);
      setSplitInitialScheduleOverride(null);
      void persistStagesState(nextStages, nextActiveStageId);

      addNotification({
        type: 'success',
        title: `تم إنشاء قسم مستقل (${newStage.stageNameAr})`,
        message: `تم ${
          payload.separatedOptions.sourceHandling === 'move' ? 'فصل ونقل' : 'نسخ'
        } ${separatedCount} مرشح وتنسيق مواعيد القسم الجديد.`,
      });
      return;
    }

    // Destination Mode: 'existing_target'
    const [targetType, targetId] = payload.targetSelectionKey.split(':');
    if (!targetId) return;

    if (targetType === 'stage') {
      const targetStage = stages.find((s) => s.id === targetId);
      if (!targetStage) return;

      recordUndoSnapshot(
        `نقل/نسخ (${selectedAllCandidatesList.length} مرشح) إلى (${targetStage.stageNameAr})`,
        stages,
        activeStage.id
      );
      const { updatedTargetStage, addedCount, updatedDuplicatesCount } =
        mergeSelectedCandidatesIntoStage(targetStage, selectedAllCandidatesList, {
          preserveStatusAndEvaluations: payload.separatedOptions.preserveStatusAndEvaluations,
          sourceLabel: activeStage.stageNameAr,
          deduplicate: payload.deduplicateOnTargetMerge,
        });

      const nextStages = stages.map((st) => {
        if (st.id === targetId) return updatedTargetStage;
        if (st.id === activeStage.id && payload.separatedOptions.sourceHandling === 'move') {
          return {
            ...st,
            candidates: scheduleInterviewsByTotalDuration(
              st.candidates.filter((c) => !selectedRowIds.has(c.id)),
              st.config
            ).candidates,
          };
        }
        return st;
      });

      stagesRef.current = nextStages;
      setStages(nextStages);
      setSelectedRowIds(new Set());
      const nextActiveStageId = payload.switchImmediately ? targetId : activeStage.id;
      if (payload.switchImmediately) {
        activeStageIdRef.current = targetId;
        setActiveStageId(targetId);
        setQualificationFilter('ALL');
      }
      setShowSplitSelectedModal(false);
      setSplitInitialScheduleOverride(null);
      void persistStagesState(nextStages, nextActiveStageId);

      addNotification({
        type: 'success',
        title: `تم نقل/نسخ المحددين إلى (${targetStage.stageNameAr})`,
        message: `تمت إضافة ${addedCount} مرشح${
          updatedDuplicatesCount > 0 ? ` وتحديث ${updatedDuplicatesCount} مرشح مكرر` : ''
        } وإعادة جدولة الأوقات.`,
      });
      return;
    }

    if (targetType === 'batch') {
      const targetBatch = savedBatchesRef.current.find((b) => b.id === targetId);
      if (!targetBatch) return;

      const normalizedTarget = normalizeStoredBatchToStages(targetBatch);
      const primaryTargetStage = normalizedTarget.stages[0];
      if (!primaryTargetStage) return;

      const { updatedTargetStage, addedCount, updatedDuplicatesCount } =
        mergeSelectedCandidatesIntoStage(primaryTargetStage, selectedAllCandidatesList, {
          preserveStatusAndEvaluations: payload.separatedOptions.preserveStatusAndEvaluations,
          sourceLabel: activeStage.stageNameAr,
          deduplicate: payload.deduplicateOnTargetMerge,
        });

      const updatedTargetStages = normalizedTarget.stages.map((st, i) =>
        i === 0 ? updatedTargetStage : st
      );
      const updatedTargetBatchRecord = buildBatchRecordFromStages(
        targetBatch.id,
        updatedTargetStages,
        normalizedTarget.activeStageId,
        targetBatch.title
      );

      if (payload.separatedOptions.sourceHandling === 'move') {
        const nextCurrentStages = stages.map((st) =>
          st.id === activeStage.id
            ? {
                ...st,
                candidates: scheduleInterviewsByTotalDuration(
                  st.candidates.filter((c) => !selectedRowIds.has(c.id)),
                  st.config
                ).candidates,
              }
            : st
        );
        const updatedCurrentBatchRecord = buildBatchRecordFromStages(
          currentBatchId,
          nextCurrentStages,
          activeStage.id
        );
        await upsertSavedBatchWithoutSwitching(updatedCurrentBatchRecord);

        if (!payload.switchImmediately) {
          recordUndoSnapshot(
            `نقل (${selectedAllCandidatesList.length} مرشح) إلى (${targetBatch.title})`,
            stages,
            activeStage.id
          );
          stagesRef.current = nextCurrentStages;
          setStages(nextCurrentStages);
          setSelectedRowIds(new Set());
        }
      }

      await upsertSavedBatchWithoutSwitching(updatedTargetBatchRecord);

      if (payload.switchImmediately) {
        activeBatchIdRef.current = updatedTargetBatchRecord.id;
        setActiveBatchId(updatedTargetBatchRecord.id);
        stagesRef.current = updatedTargetStages;
        setStages(updatedTargetStages);
        activeStageIdRef.current = normalizedTarget.activeStageId;
        setActiveStageId(normalizedTarget.activeStageId);
        setSelectedRowIds(new Set());
        resetAllFilters();
        setUndoStack([]);
        setRedoStack([]);
      }

      setShowSplitSelectedModal(false);
      setSplitInitialScheduleOverride(null);
      addNotification({
        type: 'success',
        title: `تم إدراج المحددين في (${targetBatch.title})`,
        message: `تمت إضافة ${addedCount} مرشح${
          updatedDuplicatesCount > 0 ? ` وتحديث ${updatedDuplicatesCount} مرشح مكرر` : ''
        } مع تنسيق الأوقات.`,
      });
    }
  };

  const handleCoordinateSelectedTime = (
    options: CoordinateSelectedTimeOptions,
    openSplitAfter = false
  ) => {
    if (selectedRowIds.size === 0) return;
    mutateActiveStage(
      (st) => ({
        ...st,
        candidates: coordinateTimeForSelectedCandidates(
          st.candidates,
          selectedRowIds,
          st.config,
          options
        ),
      }),
      `تنسيق الوقت لـ (${selectedRowIds.size} مرشح محدد)`
    );
    setShowSelectedScheduleModal(false);
    addNotification({
      type: 'success',
      title: `تم تنسيق الوقت لـ (${selectedRowIds.size}) مرشح محدد`,
      message:
        options.mode === 'stage_duration_only'
          ? `تم ضبط مدة كل مرشح محدد على (${options.perCandidateMinutes} دقيقة) ضمن التسلسل الحالي.`
          : `تم تعيين مواعيد خاصة للمحددين بتاريخ (${options.interviewDate || config.interviewDate}) بدءاً من (${formatMinutesToTime24(parseTime24ToMinutes(options.sessionStartTime || '09:00'))}).`,
    });
    if (openSplitAfter) {
      setSplitInitialScheduleOverride(options);
      setShowSplitSelectedModal(true);
    }
  };

  const handleUnlockSelectedTime = () => {
    if (selectedRowIds.size === 0) return;
    mutateActiveStage(
      (st) => ({
        ...st,
        candidates: unlockSelectedCandidatesSchedule(st.candidates, selectedRowIds, st.config),
      }),
      `فك تثبيت أوقات (${selectedRowIds.size} مرشح)`
    );
    setShowSelectedScheduleModal(false);
    addNotification({
      type: 'info',
      title: 'تم فك تثبيت أوقات المحددين',
      message: 'عاد المرشحون المحددون إلى التوزيع الزمني التلقائي للمرحلة.',
    });
  };

  const handleReorderSelectedBlock = (position: 'top' | 'bottom') => {
    if (selectedRowIds.size === 0) return;
    mutateActiveStage(
      (st) => ({
        ...st,
        candidates: reorderSelectedCandidatesBlock(st.candidates, selectedRowIds, position),
      }),
      position === 'top' ? 'تقديم المحددين لأول القائمة' : 'تأخير المحددين لآخر القائمة'
    );
    addNotification({
      type: 'success',
      title: position === 'top' ? 'تم تقديم المحددين لأول الجدول' : 'تم تأخير المحددين لآخر الجدول',
      message: `أُعيد ترتيب ${selectedRowIds.size} مرشح محدد مع تحديث أوقات القدوم تلقائياً.`,
    });
  };

  const handleToggleIncludeSelected = (targetIncluded: boolean) => {
    if (selectedRowIds.size === 0) return;
    mutateActiveStage(
      (st) => ({
        ...st,
        candidates: st.candidates.map((c) =>
          selectedRowIds.has(c.id) ? { ...c, included: targetIncluded } : c
        ),
      }),
      targetIncluded ? 'إعادة تضمين المحددين بالوقت' : 'استبعاد المحددين مؤقتاً من الوقت'
    );
    addNotification({
      type: 'info',
      title: targetIncluded
        ? `تمت إعادة تضمين ${selectedRowIds.size} مرشح في الجدول`
        : `تم استبعاد ${selectedRowIds.size} مرشح مؤقتاً من توزيع الأوقات`,
      message: 'تمت إعادة احتساب جدول الأوقات لمرشحي المرحلة فوراً.',
    });
  };

  const handleApplyBulkEditSelected = (patch: BulkEditSelectedPayload) => {
    if (selectedRowIds.size === 0) return;
    mutateActiveStage(
      (st) => ({
        ...st,
        candidates: st.candidates.map((c) => {
          if (!selectedRowIds.has(c.id)) return c;
          const nextNotes = patch.notesAction
            ? patch.notesAction.mode === 'replace'
              ? patch.notesAction.text
              : [c.notes, patch.notesAction.text].filter(Boolean).join(' • ')
            : c.notes;
          return {
            ...c,
            location: patch.updateLocation !== undefined ? patch.updateLocation : c.location,
            interviewer:
              patch.updateInterviewer !== undefined ? patch.updateInterviewer : c.interviewer,
            jobTitle: patch.updateJobTitle !== undefined ? patch.updateJobTitle : c.jobTitle,
            department:
              patch.updateDepartment !== undefined ? patch.updateDepartment : c.department,
            nationality:
              patch.updateNationality !== undefined ? patch.updateNationality : c.nationality,
            companyNameOverride:
              patch.updateCompanyNameOverride !== undefined
                ? patch.updateCompanyNameOverride
                : c.companyNameOverride,
            qualificationStatus:
              patch.updateQualificationStatus !== undefined
                ? patch.updateQualificationStatus
                : c.qualificationStatus,
            included: patch.updateIncluded !== undefined ? patch.updateIncluded : c.included,
            notes: nextNotes,
          };
        }),
      }),
      `تعديل بيانات (${selectedRowIds.size} مرشح محدد)`
    );
    setShowBulkEditSelectedModal(false);
    addNotification({
      type: 'success',
      title: `تم تحديث بيانات (${selectedRowIds.size}) مرشح بنجاح`,
      message: 'طُبقت التعديلات المختارة على جميع المرشحين المحددين مع حفظ التراجع.',
    });
  };

  const handleSaveSelectedToBank = async () => {
    if (selectedAllCandidatesList.length === 0 || isSavingSelectedToBank) return;
    setIsSavingSelectedToBank(true);
    try {
      const scopeKey = companyId || 'SAF';
      const selectedSnapshotStage: HrInterviewStage = {
        ...activeStage,
        candidates: selectedAllCandidatesList,
      };
      const savedEntry = await saveCompletedInterviewsToBank({
        companyId: scopeKey,
        title: `مجموعة منتقاة (${selectedAllCandidatesList.length} مرشح) — ${activeStage.stageNameAr}`,
        sourceBatchId: activeBatchId,
        stages: [selectedSnapshotStage],
        closingNotes: `أرشفة مخصصة لعدد ${selectedAllCandidatesList.length} مرشح محدد من (${activeStage.stageNameAr}).`,
        workspaceScope,
      });
      const refreshedBank = await loadInterviewArchiveBank(scopeKey, workspaceScope);
      setArchiveBankEntries(refreshedBank);
      addNotification({
        type: 'success',
        title: 'تم حفظ المرشحين المحددين في بنك الحفظ',
        message: `أُرشف (${savedEntry.totalCandidatesCount}) مرشح محدد في بنك الحفظ ويمكن استعادتهم أو الرجوع إليهم في أي وقت.`,
      });
    } finally {
      setIsSavingSelectedToBank(false);
    }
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

  const sentAnyCount = useMemo(
    () =>
      includedCandidates.filter(
        (c) =>
          c.whatsappStatus === 'sent' ||
          c.whatsappStatus === 'opened' ||
          c.emailStatus === 'sent' ||
          c.emailStatus === 'opened'
      ).length,
    [includedCandidates]
  );

  const notSentCount = useMemo(
    () =>
      includedCandidates.filter(
        (c) =>
          c.whatsappStatus !== 'sent' &&
          c.whatsappStatus !== 'opened' &&
          c.emailStatus !== 'sent' &&
          c.emailStatus !== 'opened'
      ).length,
    [includedCandidates]
  );

  const activeFilterSummaryAr = useMemo(() => {
    const tags: string[] = [];
    if (qualificationFilter === 'qualified') tags.push('المتأهلون');
    else if (qualificationFilter === 'waitlist') tags.push('الاحتياط');
    else if (qualificationFilter === 'pending') tags.push('قيد التقييم');
    else if (qualificationFilter === 'rejected') tags.push('المستبعدون');

    if (dateFilter === 'TODAY') tags.push('اليوم');
    else if (dateFilter === 'TOMORROW') tags.push('غداً');
    else if (dateFilter === 'YESTERDAY') tags.push('أمس');
    else if (dateFilter === 'THIS_WEEK') tags.push('هذا الأسبوع');
    else if (dateFilter === 'CUSTOM' && customDateFilter) tags.push(`تاريخ ${customDateFilter}`);

    if (timePeriodFilter === 'MORNING') tags.push('الفترة الصباحية');
    else if (timePeriodFilter === 'AFTERNOON') tags.push('فترة الظهيرة والعصر');
    else if (timePeriodFilter === 'EVENING') tags.push('الفترة المسائية');

    if (deliveryFilter === 'SENT_ANY') tags.push('تم الإرسال');
    else if (deliveryFilter === 'SENT_BOTH') tags.push('مكتمل القناتين');
    else if (deliveryFilter === 'NOT_SENT') tags.push('بانتظار الإرسال');
    else if (deliveryFilter === 'FAILED') tags.push('فشل الإرسال');
    else if (deliveryFilter === 'WA_SENT') tags.push('واتساب مرسل');
    else if (deliveryFilter === 'WA_NOT_SENT') tags.push('لم يُرسل واتساب');
    else if (deliveryFilter === 'EMAIL_SENT') tags.push('بريد مرسل');
    else if (deliveryFilter === 'EMAIL_NOT_SENT') tags.push('لم يُرسل بريد');

    if (cvFilter === 'WITH_CV') tags.push('مرفق CV');
    else if (cvFilter === 'WITHOUT_CV') tags.push('بدون CV');

    if (evalFilter === 'EVALUATED') tags.push('تم تقييمه');
    else if (evalFilter === 'NOT_EVALUATED') tags.push('بانتظار التقييم');
    else if (evalFilter === 'SCORE_80_PLUS') tags.push('تقييم 80%+');
    else if (evalFilter === 'SCORE_60_79') tags.push('تقييم 60-79%');
    else if (evalFilter === 'SCORE_BELOW_60') tags.push('تقييم أقل من 60%');

    if (jobFilter !== 'ALL') tags.push(`الوظيفة: ${jobFilter}`);
    if (nationalityFilter !== 'ALL') {
      tags.push(
        nationalityFilter === '__EMPTY__'
          ? 'بدون جنسية'
          : `الجنسية: ${nationalityFilter}`
      );
    }
    if (locationFilter !== 'ALL') tags.push(`المقر: ${locationFilter}`);

    if (contactFilter === 'COMPLETE') tags.push('جوال + بريد مكتمل');
    else if (contactFilter === 'HAS_PHONE') tags.push('لديه جوال');
    else if (contactFilter === 'HAS_EMAIL') tags.push('لديه بريد');
    else if (contactFilter === 'MISSING_ANY') tags.push('ناقص جوال أو بريد');
    else if (contactFilter === 'MISSING_BOTH') tags.push('بدون تواصل');

    if (stageFlowFilter === 'INCLUDED') tags.push('مشمول بالجدول');
    else if (stageFlowFilter === 'EXCLUDED') tags.push('مستبعد مؤقتاً');
    else if (stageFlowFilter === 'PROMOTED') tags.push('مُرحّل للمرحلة التالية');
    else if (stageFlowFilter === 'NOT_PROMOTED') tags.push('غير مُرحّل بعد');

    if (languageFilter === 'bilingual') tags.push('لغة: عربي + EN');
    else if (languageFilter === 'ar') tags.push('لغة: عربي فقط');
    else if (languageFilter === 'en') tags.push('لغة: English');

    if (sheetFilter !== 'ALL') tags.push(sheetFilter);
    if (searchFilter.trim()) tags.push(`بحث: ${searchFilter.trim()}`);

    if (tags.length === 0) {
      return `كامل المرحلة (${visibleCandidates.length})`;
    }
    return `${tags.join(' + ')} (${visibleCandidates.length})`;
  }, [
    qualificationFilter,
    dateFilter,
    customDateFilter,
    timePeriodFilter,
    deliveryFilter,
    cvFilter,
    evalFilter,
    jobFilter,
    nationalityFilter,
    locationFilter,
    contactFilter,
    stageFlowFilter,
    languageFilter,
    sheetFilter,
    searchFilter,
    visibleCandidates.length,
  ]);

  const resolvedStageExport = useMemo(
    () =>
      resolveCandidatesForStatusExport({
        scope: exportStatusScope,
        scheduledCandidates,
        visibleCandidates,
        selectedRowIds,
        activeFilterSummaryAr,
      }),
    [
      exportStatusScope,
      scheduledCandidates,
      visibleCandidates,
      selectedRowIds,
      activeFilterSummaryAr,
    ]
  );

  const resolvedUniversalExportRows = useMemo(
    () =>
      mapInterviewCandidatesForUniversalExport(
        resolvedStageExport.rows,
        config,
        activeStage.stageNameAr
      ),
    [resolvedStageExport.rows, config, activeStage.stageNameAr]
  );

  const mapCandidateEvaluationsForExport = useCallback(
    (rows: HrInterviewCandidateRow[]) =>
      rows
        .filter((c) => Boolean(c.evaluationCard))
        .map((c, idx) => {
          const ev = c.evaluationCard!;
          const recLabel =
            ev.recommendation === 'hire_immediately'
              ? 'توصية بالتعيين المباشر ✓'
              : ev.recommendation === 'qualify_next_stage'
                ? 'توصية بالتأهيل للمرحلة التالية ✓'
                : ev.recommendation === 'waitlist'
                  ? 'توصية احتياط'
                  : 'عدم التأهيل';
          const qPct =
            ev.questionsMax > 0 ? Math.round((ev.questionsEarned / ev.questionsMax) * 100) : 0;
          const cPct =
            ev.generalMax > 0 ? Math.round((ev.generalEarned / ev.generalMax) * 100) : 0;
          const combinedEvNotes = [ev.strengthsNotes, ev.concernsNotes, c.evaluationNotes]
            .filter(Boolean)
            .join(' — ');
          return {
            exportSeq: idx + 1,
            stageNameAr: activeStage.stageNameAr,
            candidateName: c.candidateName,
            jobTitle: c.jobTitle,
            qualificationLabelAr: formatInterviewQualificationLabelAr(c.qualificationStatus),
            finalScorePercent: ev.overallScorePercent,
            questionsScorePercent: qPct,
            criteriaScorePercent: cPct,
            recommendationLabelAr: recLabel,
            evaluatorName: ev.evaluatorName || config.defaultInterviewer,
            evaluatedAt: ev.evaluatedAt || c.scheduledDate || config.interviewDate,
            overallNotes: combinedEvNotes,
          };
        }),
    [activeStage.stageNameAr, config.defaultInterviewer, config.interviewDate]
  );

  const resolvedEvaluationsExportRows = useMemo(
    () => mapCandidateEvaluationsForExport(resolvedStageExport.rows),
    [mapCandidateEvaluationsForExport, resolvedStageExport.rows]
  );

  const selectedUniversalExportRows = useMemo(
    () =>
      mapInterviewCandidatesForUniversalExport(
        selectedAllCandidatesList,
        config,
        activeStage.stageNameAr,
        { renumberSequentially: selectedExportRenumber }
      ),
    [selectedAllCandidatesList, config, activeStage.stageNameAr, selectedExportRenumber]
  );

  const selectedEvaluationsExportRows = useMemo(
    () => mapCandidateEvaluationsForExport(selectedAllCandidatesList),
    [mapCandidateEvaluationsForExport, selectedAllCandidatesList]
  );

  const allStagesFlattenedExportRows = useMemo(() => {
    const out: Array<Record<string, unknown>> = [];
    stages.forEach((st) => {
      const computed = scheduleInterviewsByTotalDuration(st.candidates, st.config).candidates;
      const scoped =
        exportStatusScope === 'MATCH_ACTIVE_VIEW' && qualificationFilter !== 'ALL'
          ? computed.filter((c) => c.included !== false && (c.qualificationStatus || 'pending') === qualificationFilter)
          : resolveCandidatesForStatusExport({
              scope: exportStatusScope === 'MATCH_ACTIVE_VIEW' ? 'ALL_STAGE' : exportStatusScope,
              scheduledCandidates: computed,
              visibleCandidates: computed.filter((c) => c.included !== false),
            }).rows;
      out.push(...mapInterviewCandidatesForUniversalExport(scoped, st.config, st.stageNameAr));
    });
    return out.map((r, i) => ({ ...r, exportSeq: i + 1 }));
  }, [stages, exportStatusScope, qualificationFilter]);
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

  const handleManualCloudSync = async () => {
    const activeJwt = hasActiveSupabaseAuthSession();
    setCloudSessionActive(activeJwt);
    if (!activeJwt) {
      window.dispatchEvent(new CustomEvent(OPEN_CLOUD_SYNC_MODAL_EVENT));
      return;
    }
    setIsManualCloudSyncing(true);
    try {
      if (persistDebounceRef.current) {
        clearTimeout(persistDebounceRef.current);
        persistDebounceRef.current = null;
      }
      if (stagesRef.current.some((st) => st.candidates.length > 0)) {
        await persistStagesState(stagesRef.current, activeStage.id);
      }
      const pushed = await realErpDataStore.flushPendingSyncQueue();
      hydrateAllInterviewCloudData(companyId || 'SAF', readScopeKey);
      addNotification({
        type: 'success',
        title: 'تمت المزامنة مع قاعدة البيانات السحابية بنجاح',
        message:
          pushed > 0
            ? `تم رفع وتحديث ${pushed} سجل في السحابة — البيانات متاحة الآن فوراً على الجوال وجميع المتصفحات.`
            : 'تم تحديث ومطابقة قوائم المرشحين مع قاعدة البيانات السحابية.',
      });
    } finally {
      setIsManualCloudSyncing(false);
    }
  };

  return (
    <div className="space-y-4 font-sans" dir="rtl">
      {/* HR Notification Strip when viewing or receiving Handoff Batches from Executive Committee */}
      {!isExecutiveWorkspace &&
        savedBatches.some((b) => b.handoffSource?.fromWorkspace === 'executive') && (
          <div className="rounded-[20px] bg-[#141414] text-[#ffffff] px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs">
              <span className="px-2.5 py-0.5 rounded-full bg-[#ffffff] text-[#141414] text-[10px] font-bold ml-2">
                إحالة القيادة التنفيذية
              </span>
              <strong>توجد نتائج مقابلات محالة من قسم القيادة التنفيذية بنفس الترتيب المعتمد:</strong>{' '}
              <span className="text-[#adadad]">
                يمكنك اختيارها من قائمة الدفعات المحفوظة لاستكمال إجراءات التواصل أو التعيين.
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {savedBatches
                .filter((b) => b.handoffSource?.fromWorkspace === 'executive')
                .slice(0, 3)
                .map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => handleSwitchSavedBatch(b.id)}
                    className={`px-3 py-1 rounded-full text-[11px] font-bold cursor-pointer ${
                      activeBatchId === b.id
                        ? 'bg-[#ffffff] text-[#141414]'
                        : 'bg-[#262626] text-[#ffffff] hover:bg-[#3a3a3a]'
                    }`}
                  >
                    {b.handoffSource?.referenceNo || 'دفعة محالة'} ({b.candidates?.length || 0} مرشح)
                  </button>
                ))}
            </div>
          </div>
        )}
      <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-[14px] bg-[#141414] text-[#ffffff] flex items-center justify-center shrink-0">
            <Clock className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base sm:text-lg font-bold text-[#141414] m-0">
                {isExecutiveWorkspace
                  ? 'منظومة رفع وتقييم المقابلات التنفيذية (الشيخ خالد • أ. ناصر • المستشار هاني).'
                  : 'جدولة المعاينات وتأهيل المرشحين للمرحلة الثانية وما بعدها.'}
              </h2>
              {isExecutiveWorkspace && (
                <span className="px-2.5 py-0.5 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold">
                  معزول ومستقل عن الموارد البشرية
                </span>
              )}
              <span className="px-2.5 py-0.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[#141414] text-[11px] font-bold">
                باسم: {effectiveSenderCompanyAr}
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold">
                {stages.length} {stages.length === 1 ? 'مرحلة نشطة' : 'مراحل تقييم'}
              </span>
              {cloudSessionActive ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold">
                  <Cloud className="w-3 h-3" />
                  <span>متزامن سحابياً مع الجوال والأجهزة</span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new CustomEvent(OPEN_CLOUD_SYNC_MODAL_EVENT))}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-300 text-amber-900 text-[11px] font-bold hover:bg-amber-100 cursor-pointer"
                >
                  <CloudOff className="w-3 h-3" />
                  <span>وضع محلي — اضغط لتفعيل المزامنة السحابية</span>
                </button>
              )}
            </div>
            <p className="text-xs text-[#707070] m-0 mt-1">
              يدعم رفع شيتات Excel و Word (.docx) و PDF والصور، وتجهيز رسائل التأهل (للمتأهل والاحتياط كمتأهل) والاعتذار الراقي للمستبعدين، والحفظ في بنك الحفظ مع سلة محذوفات وتراجع فوري.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {isExecutiveWorkspace && scheduledCandidates.length > 0 && (
            <button
              type="button"
              onClick={() => setShowExecHandoffModal(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold transition-colors cursor-pointer"
              title="إرسال النتائج المعتمدة إلى قسم الموارد البشرية بنفس الترتيب كاختيار"
            >
              <Send className="w-3.5 h-3.5" />
              <span>إرسال النتائج للـ HR بنفس الترتيب (اختياري)</span>
            </button>
          )}
          <button
            type="button"
            disabled={isManualCloudSyncing}
            onClick={() => void handleManualCloudSync()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#141414] hover:bg-[#2a2a2a] text-[#ffffff] text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isManualCloudSyncing ? 'animate-spin' : ''}`} />
            <span>{cloudSessionActive ? 'مزامنة مع السحابة الآن' : 'تفعيل المزامنة ورفع القائمة'}</span>
          </button>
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

          {/* Trash / Recycle Bin Button */}
          <button
            type="button"
            onClick={() => setShowTrashBinModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-xs font-bold transition-colors cursor-pointer"
            title="سلة المحذوفات مع إمكانية التراجع واستعادة أي عنصر محذوف"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>
              سلة المحذوفات{trashBinEntries.length > 0 ? ` (${trashBinEntries.length})` : ''}
            </span>
          </button>

          {/* Archive Bank Button */}
          <button
            type="button"
            onClick={() => setShowArchiveBankModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#141414] text-[#141414] text-xs font-bold transition-colors cursor-pointer"
            title="فتح بنك حفظ المعاينات والمرشحين المعتمد"
          >
            <Archive className="w-3.5 h-3.5" />
            <span>
              بنك الحفظ{archiveBankEntries.length > 0 ? ` (${archiveBankEntries.length})` : ''}
            </span>
          </button>

          {/* Finish & Save to Bank CTA */}
          {scheduledCandidates.length > 0 && (
            <button
              type="button"
              onClick={() => setShowSaveToBankModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold transition-colors cursor-pointer"
              title="إنهاء المعاينات وحفظ جميع المراحل والمرشحين والتقييمات في بنك الحفظ"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>إنهاء وحفظ في بنك الحفظ</span>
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
            disabled={isExtractingFiles}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>
              {isExtractingFiles
                ? 'جاري استخراج البيانات...'
                : 'رفع ملفات (Excel / Word / PDF / صور)'}
            </span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".xlsx,.xls,.csv,.tsv,.json,.docx,.doc,.pdf,.png,.jpg,.jpeg,.webp"
            onChange={handleFileChange}
            className="hidden"
          />
        </div>
      </div>

      {/* Instant Deletion Undo Banner (`شريط التراجع الفوري عند الحذف`) */}
      {lastTrashBannerEntry && (
        <div className="bg-[#141414] text-[#ffffff] rounded-[20px] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <Trash2 className="w-4 h-4 shrink-0" />
            <span>
              تم نقل <strong>({lastTrashBannerEntry.titleAr})</strong> إلى سلة المحذوفات — يمكنك التراجع واستعادته فوراً.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleRestoreTrashEntry(lastTrashBannerEntry)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#ffffff] text-[#141414] font-bold cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>تراجع واستعادة فوراً</span>
            </button>
            <button
              type="button"
              onClick={() => setShowTrashBinModal(true)}
              className="px-3 py-1.5 rounded-full bg-[#262626] text-[#ffffff] font-bold cursor-pointer"
            >
              فتح السلة ({trashBinEntries.length})
            </button>
            <button
              type="button"
              onClick={() => setLastTrashBannerEntry(null)}
              aria-label="إغلاق شريط التراجع"
              className="w-7 h-7 rounded-full bg-[#262626] flex items-center justify-center text-[#ffffff] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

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
                savedBatches.map((b) => {
                  const stagedCount = Array.isArray(b.stages)
                    ? b.stages.reduce(
                        (sum, st) => sum + (Array.isArray(st?.candidates) ? st.candidates.length : 0),
                        0
                      )
                    : 0;
                  const directCount = Array.isArray(b.candidates) ? b.candidates.length : 0;
                  const cCount = Math.max(stagedCount, directCount);
                  const baseLabel = b.title || b.fileName || b.id;
                  return (
                    <option key={b.id} value={b.id}>
                      {`${baseLabel} — [${cCount} مرشح]`}
                    </option>
                  );
                })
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

            {savedBatches.length > 0 && (
              <button
                type="button"
                onClick={() => void handleDeleteCurrentSavedBatchToTrash()}
                title="نقل القائمة المحفوظة الحالية إلى سلة المحذوفات (مع إمكانية الاستعادة)"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#707070] hover:text-[#141414] text-[11px] font-bold cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                <span>نقل القائمة للسلة</span>
              </button>
            )}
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
              <>
                <ExportDropdown
                  sectionKey="hr_interview_schedule"
                  data={allStagesFlattenedExportRows}
                  customTitle={`سجل جميع مراحل المعاينات (${stages.length} مراحل) — ${resolvedStageExport.statusBadgeAr}`}
                  buttonLabel={`تصدير كل المراحل بكل الصيغ (${stages.length})`}
                  variant="compact"
                />
                <button
                  type="button"
                  onClick={() => exportAllStagesWorkbookXlsx(stages, companyName, companyId)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-xs font-bold cursor-pointer"
                  title="مصنف Excel متعدد الشيتات (شيت مستقل لكل مرحلة)"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>مصنف المراحل المتعدد (.xlsx)</span>
                </button>
              </>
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
              {isExtractingFiles
                ? 'جاري استخراج بيانات المرشحين من الملفات المرفوعة...'
                : 'اسحب وأفلت شيتات Excel أو مستندات Word أو PDF أو صور هنا'}
            </div>
            <div className="text-[11px] text-[#707070] mt-1">
              {uploadedFileName
                ? `المصدر النشط: ${uploadedFileName} (${scheduledCandidates.length} مرشح)`
                : 'يستخرج الأسماء والأرقام تلقائياً من (.xlsx • .docx • .pdf • الصور • .csv)'}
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
                onClick={handleClearActiveStageToTrash}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-[#707070] hover:text-[#141414] cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                <span>تفريغ المرحلة إلى السلة</span>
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

      {/* Collapsible WhatsApp & Email Message Template Studio (Per Stage + Outcome Templates) */}
      {showTemplateEditor && (
        <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e0e0e0] pb-3">
            <div>
              <h4 className="text-sm font-bold text-[#141414] m-0">
                تخصيص قوالب رسائل ({activeStage.stageNameAr}) — واتساب وبريد رسمي
              </h4>
              <p className="text-[11px] text-[#707070] m-0 mt-0.5">
                المتغيرات المتاحة:{' '}
                <code className="bg-[#f3f3f3] px-1.5 py-0.5 rounded font-mono">
                  {'{name}'} {'{stage_name}'} {'{arrival_time}'} {'{start_time}'} {'{end_time}'}{' '}
                  {'{duration}'} {'{date_ar}'} {'{job_title}'} {'{location}'} {'{interviewer}'}
                </code>
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {(
                [
                  { id: 'invite', label: '1. قالب موعد القدوم' },
                  { id: 'qualified', label: '2. قالب التأهل (للمتأهل والاحتياط)' },
                  { id: 'rejected', label: '3. قالب الشكر والاعتذار للمستبعد' },
                ] as Array<{ id: 'invite' | 'qualified' | 'rejected'; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setTemplateEditorTab(tab.id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer ${
                    templateEditorTab === tab.id
                      ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                      : 'bg-[#f3f3f3] text-[#141414] border-[#e0e0e0]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}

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
                      qualifiedWhatsappTemplate: DEFAULT_QUALIFIED_OUTCOME_WHATSAPP_TEMPLATE,
                      qualifiedWhatsappTemplateEn: DEFAULT_QUALIFIED_OUTCOME_WHATSAPP_TEMPLATE_EN,
                      qualifiedEmailSubjectTemplate: DEFAULT_QUALIFIED_OUTCOME_EMAIL_SUBJECT_TEMPLATE,
                      qualifiedEmailBodyArTemplate: DEFAULT_QUALIFIED_OUTCOME_EMAIL_BODY_AR_TEMPLATE,
                      qualifiedEmailBodyEnTemplate: DEFAULT_QUALIFIED_OUTCOME_EMAIL_BODY_EN_TEMPLATE,
                      rejectedWhatsappTemplate: DEFAULT_REJECTED_APOLOGY_WHATSAPP_TEMPLATE,
                      rejectedWhatsappTemplateEn: DEFAULT_REJECTED_APOLOGY_WHATSAPP_TEMPLATE_EN,
                      rejectedEmailSubjectTemplate: DEFAULT_REJECTED_APOLOGY_EMAIL_SUBJECT_TEMPLATE,
                      rejectedEmailBodyArTemplate: DEFAULT_REJECTED_APOLOGY_EMAIL_BODY_AR_TEMPLATE,
                      rejectedEmailBodyEnTemplate: DEFAULT_REJECTED_APOLOGY_EMAIL_BODY_EN_TEMPLATE,
                    },
                  }));
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#f3f3f3] text-[#141414] text-xs font-bold cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>استعادة القوالب القياسية</span>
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

          {templateEditorTab === 'qualified' && (
            <div className="p-3 rounded-[14px] bg-[#f3f3f3] border border-[#141414] text-xs font-bold text-[#141414]">
              تُرسل هذه الرسالة تلقائياً لكلٍ من (المتأهل) و(الاحتياط) دون أي إشارة إلى كلمة احتياط؛ حيث يُخاطب مرشح الاحتياط كمتأهل بالكامل.
            </div>
          )}

          {templateEditorTab === 'invite' ? (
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
          ) : templateEditorTab === 'qualified' ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
              <div className="space-y-2">
                <label className="block font-bold text-[#141414]">
                  قالب واتساب التهنئة بالتأهل — عربي (للمتأهل والاحتياط)
                </label>
                <textarea
                  rows={6}
                  value={config.qualifiedWhatsappTemplate ?? DEFAULT_QUALIFIED_OUTCOME_WHATSAPP_TEMPLATE}
                  onChange={(e) => updateConfigField('qualifiedWhatsappTemplate', e.target.value)}
                  className="w-full rounded-[16px] bg-[#f0f0f0] p-3 text-xs leading-relaxed text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
                />
                <label className="block font-bold text-[#141414] pt-1">
                  Qualification WhatsApp Template — English
                </label>
                <textarea
                  rows={5}
                  dir="ltr"
                  value={config.qualifiedWhatsappTemplateEn ?? DEFAULT_QUALIFIED_OUTCOME_WHATSAPP_TEMPLATE_EN}
                  onChange={(e) => updateConfigField('qualifiedWhatsappTemplateEn', e.target.value)}
                  className="w-full rounded-[16px] bg-[#f0f0f0] p-3 text-xs text-left leading-relaxed text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
                />
              </div>
              <div className="space-y-2">
                <label className="block font-bold text-[#141414]">عنوان ونص بريد التهنئة بالتأهل (عربي)</label>
                <input
                  type="text"
                  value={config.qualifiedEmailSubjectTemplate ?? DEFAULT_QUALIFIED_OUTCOME_EMAIL_SUBJECT_TEMPLATE}
                  onChange={(e) => updateConfigField('qualifiedEmailSubjectTemplate', e.target.value)}
                  className="w-full h-9 rounded-[14px] bg-[#f0f0f0] px-3 text-xs font-bold text-[#141414]"
                />
                <textarea
                  rows={5}
                  value={config.qualifiedEmailBodyArTemplate ?? DEFAULT_QUALIFIED_OUTCOME_EMAIL_BODY_AR_TEMPLATE}
                  onChange={(e) => updateConfigField('qualifiedEmailBodyArTemplate', e.target.value)}
                  className="w-full rounded-[16px] bg-[#f0f0f0] p-3 text-xs leading-relaxed text-[#141414]"
                />
                <label className="block font-bold text-[#141414] pt-1">Qualification Email Body — English</label>
                <textarea
                  rows={5}
                  dir="ltr"
                  value={config.qualifiedEmailBodyEnTemplate ?? DEFAULT_QUALIFIED_OUTCOME_EMAIL_BODY_EN_TEMPLATE}
                  onChange={(e) => updateConfigField('qualifiedEmailBodyEnTemplate', e.target.value)}
                  className="w-full rounded-[16px] bg-[#f0f0f0] p-3 text-xs text-left leading-relaxed text-[#141414]"
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
              <div className="space-y-2">
                <label className="block font-bold text-[#141414]">
                  قالب واتساب الشكر والاعتذار الراقي للمستبعد — عربي
                </label>
                <textarea
                  rows={6}
                  value={config.rejectedWhatsappTemplate ?? DEFAULT_REJECTED_APOLOGY_WHATSAPP_TEMPLATE}
                  onChange={(e) => updateConfigField('rejectedWhatsappTemplate', e.target.value)}
                  className="w-full rounded-[16px] bg-[#f0f0f0] p-3 text-xs leading-relaxed text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
                />
                <label className="block font-bold text-[#141414] pt-1">
                  Courteous Apology WhatsApp Template — English
                </label>
                <textarea
                  rows={5}
                  dir="ltr"
                  value={config.rejectedWhatsappTemplateEn ?? DEFAULT_REJECTED_APOLOGY_WHATSAPP_TEMPLATE_EN}
                  onChange={(e) => updateConfigField('rejectedWhatsappTemplateEn', e.target.value)}
                  className="w-full rounded-[16px] bg-[#f0f0f0] p-3 text-xs text-left leading-relaxed text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
                />
              </div>
              <div className="space-y-2">
                <label className="block font-bold text-[#141414]">عنوان ونص بريد الشكر والاعتذار الراقي (عربي)</label>
                <input
                  type="text"
                  value={config.rejectedEmailSubjectTemplate ?? DEFAULT_REJECTED_APOLOGY_EMAIL_SUBJECT_TEMPLATE}
                  onChange={(e) => updateConfigField('rejectedEmailSubjectTemplate', e.target.value)}
                  className="w-full h-9 rounded-[14px] bg-[#f0f0f0] px-3 text-xs font-bold text-[#141414]"
                />
                <textarea
                  rows={5}
                  value={config.rejectedEmailBodyArTemplate ?? DEFAULT_REJECTED_APOLOGY_EMAIL_BODY_AR_TEMPLATE}
                  onChange={(e) => updateConfigField('rejectedEmailBodyArTemplate', e.target.value)}
                  className="w-full rounded-[16px] bg-[#f0f0f0] p-3 text-xs leading-relaxed text-[#141414]"
                />
                <label className="block font-bold text-[#141414] pt-1">Courteous Apology Email Body — English</label>
                <textarea
                  rows={5}
                  dir="ltr"
                  value={config.rejectedEmailBodyEnTemplate ?? DEFAULT_REJECTED_APOLOGY_EMAIL_BODY_EN_TEMPLATE}
                  onChange={(e) => updateConfigField('rejectedEmailBodyEnTemplate', e.target.value)}
                  className="w-full rounded-[16px] bg-[#f0f0f0] p-3 text-xs text-left leading-relaxed text-[#141414]"
                />
              </div>
            </div>
          )}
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
                  {/* Status-Matched Export Scope Selector (`حسب الحالة ومطابقة الحالة بالتصدير`) */}
                  <select
                    aria-label="نطاق التصدير حسب الحالة"
                    value={exportStatusScope}
                    onChange={(e) =>
                      setExportStatusScope(e.target.value as InterviewExportStatusScope)
                    }
                    className="h-8 rounded-full bg-[#f3f3f3] border border-[#141414] px-3 text-xs font-bold text-[#141414] focus:outline-none cursor-pointer"
                    title="اختر الحالة المراد تصديرها أو اتركها (مطابق للحالة والفلتر الحالي تلقائياً)"
                  >
                    <option value="MATCH_ACTIVE_VIEW">
                      {selectedRowIds.size > 0
                        ? `حسب الحالة: المحددون حالياً (${selectedRowIds.size})`
                        : `مطابق للحالة الحالية: ${activeFilterSummaryAr}`}
                    </option>
                    {selectedRowIds.size > 0 && (
                      <option value="SELECTED_ONLY">
                        المرشحون المحددون لوحدهم ({selectedRowIds.size})
                      </option>
                    )}
                    <option value="QUALIFIED">
                      حالة: المتأهلون فقط ({scheduleSummary.qualifiedCount})
                    </option>
                    <option value="QUALIFIED_AND_WAITLIST">
                      حالة: المتأهلون + الاحتياط ({scheduleSummary.qualifiedCount + scheduleSummary.waitlistCount})
                    </option>
                    <option value="WAITLIST">
                      حالة: الاحتياط فقط ({scheduleSummary.waitlistCount})
                    </option>
                    <option value="PENDING">
                      حالة: قيد التقييم فقط ({scheduleSummary.pendingEvaluationCount})
                    </option>
                    <option value="REJECTED">
                      حالة: المستبعدون فقط ({scheduleSummary.rejectedCount})
                    </option>
                    <option value="SENT_ANY">
                      حالة الإرسال: تم الإرسال لهم ({sentAnyCount})
                    </option>
                    <option value="SENT_BOTH">
                      حالة الإرسال: مكتمل واتس + بريد
                    </option>
                    <option value="NOT_SENT">
                      حالة الإرسال: بانتظار الإرسال ({notSentCount})
                    </option>
                    <option value="WITH_CV">
                      حالة CV: مرفق لهم سيرة ذاتية ({cvAttachedCount})
                    </option>
                    <option value="WITHOUT_CV">
                      حالة CV: بدون سيرة ذاتية ({scheduledCandidates.length - cvAttachedCount})
                    </option>
                    <option value="EVALUATED">
                      حالة التقييم: المقيّمون ({evaluatedCandidatesCount})
                    </option>
                    <option value="NOT_EVALUATED">
                      حالة التقييم: بانتظار التقييم
                    </option>
                    <option value="ALL_STAGE">
                      حالة: كامل المرحلة ({includedCandidates.length})
                    </option>
                  </select>

                  {isExecutiveWorkspace && (
                    <button
                      type="button"
                      onClick={() => setShowExecHandoffModal(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold cursor-pointer"
                      title="إرسال النتائج المعتمدة حسب الحالة/الترتيب الحالي إلى قسم الموارد البشرية"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>إرسال النتائج للـ HR بنفس الترتيب</span>
                    </button>
                  )}

                  {/* Universal 12-Format Export Dropdown (Excel, PDF, Word, Print, CSV, TSV, HTML, XML, JSON, MD, PNG, WhatsApp) */}
                  <ExportDropdown
                    sectionKey="hr_interview_schedule"
                    data={resolvedUniversalExportRows}
                    customTitle={`جدول (${activeStage.stageNameAr}) — ${resolvedStageExport.statusBadgeAr}`}
                    buttonLabel={`تصدير بكل الصيغ: ${resolvedStageExport.statusBadgeAr}`}
                    variant="compact"
                    showCountBadge={false}
                  />

                  {/* 1-Click Multi-Sheet Segmented Status Workbook (.xlsx: 1 sheet per status) */}
                  <button
                    type="button"
                    onClick={() =>
                      exportStageSegmentedByStatusWorkbookXlsx(
                        scheduledCandidates,
                        config,
                        companyName,
                        companyId,
                        activeStage.stageNameAr
                      )
                    }
                    title="تصدير مصنف Excel مقسّم تلقائياً إلى شيت مستقل لكل حالة (١_المتأهلون، ٢_الاحتياط، ٣_قيد_التقييم، ٤_المستبعدون، ٥_كامل_المرحلة)"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-xs font-bold cursor-pointer"
                  >
                    <Layers className="w-3.5 h-3.5" />
                    <span>مصنف كل حالة بشيت (.xlsx)</span>
                  </button>

                  {evaluatedCandidatesCount > 0 && (
                    <ExportDropdown
                      sectionKey="hr_interview_evaluations"
                      data={resolvedEvaluationsExportRows}
                      customTitle={`بطاقات تقييم (${activeStage.stageNameAr}) — ${resolvedStageExport.statusBadgeAr}`}
                      buttonLabel={`تصدير التقييمات (${resolvedEvaluationsExportRows.length}) بكل الصيغ`}
                      variant="compact"
                      showCountBadge={false}
                    />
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

          {/* Selection Command Bar & Bulk Dispatch Controls */}
          {scheduledCandidates.length > 0 && (
            <div className="pt-2.5 border-t border-[#e0e0e0] space-y-2.5 text-[11px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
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

                  {visibleCandidates.length > 0 && selectedRowIds.size > 0 && (
                    <button
                      type="button"
                      onClick={invertVisibleSelection}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] font-bold cursor-pointer"
                      title="عكس التحديد على المرشحين المعروضين حالياً"
                    >
                      <span>عكس التحديد</span>
                    </button>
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

              {selectedAllCandidatesList.length > 0 && (
                <div className="rounded-[20px] bg-[#f3f3f3] border border-[#141414] p-3 space-y-2.5">
                  {/* Selection Command Bar Header: Count, Reorder & Clear */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="px-3 py-1 rounded-full bg-[#141414] text-[#ffffff] font-bold">
                        تم اختيار {selectedAllCandidatesList.length} مرشح
                      </span>

                      <button
                        type="button"
                        onClick={() => handleReorderSelectedBlock('top')}
                        title="نقل المرشحين المحددين معاً إلى أول الجدول"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#ffffff] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] font-bold cursor-pointer"
                      >
                        <ChevronsUp className="w-3 h-3" />
                        <span>تقديم للأول</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleReorderSelectedBlock('bottom')}
                        title="نقل المرشحين المحددين معاً إلى آخر الجدول"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#ffffff] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] font-bold cursor-pointer"
                      >
                        <ChevronsDown className="w-3 h-3" />
                        <span>تأخير للآخر</span>
                      </button>

                      {hasCustomLockedInSelection && (
                        <button
                          type="button"
                          onClick={handleUnlockSelectedTime}
                          title="إلغاء التوقيت المخصص للمحددين وإعادتهم إلى جدول المرحلة التلقائي"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#ffffff] hover:bg-[#e0e0e0] border border-[#141414] text-[#141414] font-bold cursor-pointer"
                        >
                          <Unlock className="w-3 h-3" />
                          <span>فك تثبيت أوقات المحددين</span>
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => setSelectedRowIds(new Set())}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#ffffff] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#707070] hover:text-[#141414] font-bold cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                      <span>مسح التحديد</span>
                    </button>
                  </div>

                  {/* Primary Selection Workflows: Separate List, Standalone Export, Time Coordination */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setSplitInitialScheduleOverride(null);
                        setShowSplitSelectedModal(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] font-bold cursor-pointer"
                      title="فصل المرشحين المحددين في قائمة مستقلة أو قسم جديد أو نقلهم لقائمة أخرى"
                    >
                      <GitBranch className="w-3.5 h-3.5" />
                      <span>فصل في قائمة منفصلة ({selectedAllCandidatesList.length})</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowSelectedScheduleModal(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#ffffff] hover:bg-[#e0e0e0] border border-[#141414] text-[#141414] font-bold cursor-pointer"
                      title="تنسيق تاريخ وساعة ومدة المعاينة لهؤلاء المرشحين المحددين فقط"
                    >
                      <Clock className="w-3.5 h-3.5" />
                      <span>تنسيق الوقت للمحددين</span>
                    </button>

                    <ExportDropdown
                      sectionKey="hr_interview_schedule"
                      data={selectedUniversalExportRows}
                      customTitle={`المرشحون المحددون (${selectedAllCandidatesList.length}) — ${activeStage.stageNameAr}`}
                      buttonLabel={`تصدير المحددين لوحدهم (${selectedAllCandidatesList.length})`}
                      variant="compact"
                      showCountBadge={false}
                    />

                    <button
                      type="button"
                      onClick={() =>
                        setSelectedExportRenumber((v) => !v)
                      }
                      title="التبديل بين ترقيم المحددين بالتسلسل 1..N عند التصدير أو الإبقاء على أرقامهم الأصلية"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[#ffffff] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#707070] text-[10px] font-bold cursor-pointer"
                    >
                      <span>{selectedExportRenumber ? 'ترقيم التصدير: 1..N' : 'ترقيم التصدير: الأصلي'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        exportStageSegmentedByStatusWorkbookXlsx(
                          selectedAllCandidatesList,
                          config,
                          companyName,
                          companyId,
                          `المحددون_${activeStage.stageNameAr}`
                        )
                      }
                      title="تصدير مصنف Excel للمحددين لوحدهم مقسّم بشيت لكل حالة"
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#ffffff] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] font-bold cursor-pointer"
                    >
                      <Layers className="w-3 h-3" />
                      <span>مصنف المحددين (.xlsx)</span>
                    </button>

                    {selectedEvaluationsExportRows.length > 0 && (
                      <ExportDropdown
                        sectionKey="hr_interview_evaluations"
                        data={selectedEvaluationsExportRows}
                        customTitle={`تقييمات المحددين (${selectedEvaluationsExportRows.length}) — ${activeStage.stageNameAr}`}
                        buttonLabel={`تقييمات المحددين (${selectedEvaluationsExportRows.length})`}
                        variant="compact"
                        showCountBadge={false}
                      />
                    )}
                  </div>

                  {/* Secondary Selection Workflows: Status Decisions, Messaging, Bulk Edit, Bank & Trash */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#e0e0e0]">
                    <div className="flex items-center gap-1 flex-wrap">
                      <span className="text-[10px] font-bold text-[#707070] pl-1">القرار للمحددين:</span>
                      <button
                        type="button"
                        onClick={() => handleBulkQualifyTarget('qualified', 'selected')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#ffffff] hover:bg-[#141414] hover:text-[#ffffff] border border-[#141414] text-[#141414] font-bold cursor-pointer transition-colors"
                      >
                        <UserCheck className="w-3 h-3" />
                        <span>تأهيل ✓</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleBulkQualifyTarget('waitlist', 'selected')}
                        className="px-2.5 py-1 rounded-full bg-[#ffffff] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] font-bold cursor-pointer"
                      >
                        احتياط
                      </button>
                      <button
                        type="button"
                        onClick={() => handleBulkQualifyTarget('rejected', 'selected')}
                        className="px-2.5 py-1 rounded-full bg-[#ffffff] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] font-bold cursor-pointer"
                      >
                        استبعاد
                      </button>
                      <button
                        type="button"
                        onClick={() => handleBulkQualifyTarget('pending', 'selected')}
                        className="px-2.5 py-1 rounded-full bg-[#ffffff] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#707070] font-bold cursor-pointer"
                      >
                        قيد التقييم
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleIncludeSelected(allSelectedExcluded)}
                        className="px-2.5 py-1 rounded-full bg-[#ffffff] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] font-bold cursor-pointer"
                      >
                        {allSelectedExcluded ? 'إعادة تضمين بالوقت' : 'استبعاد مؤقت من الوقت'}
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        onClick={() => handleMarkDeliveryStatus('selected', 'sent')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#ffffff] hover:bg-[#e0e0e0] border border-[#141414] text-[#141414] font-bold cursor-pointer"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        <span>تم الإرسال ✓</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowBulkEditSelectedModal(true)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#ffffff] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] font-bold cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" />
                        <span>تعديل جماعي</span>
                      </button>

                      <button
                        type="button"
                        disabled={isSavingSelectedToBank}
                        onClick={() => void handleSaveSelectedToBank()}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#ffffff] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] font-bold cursor-pointer disabled:opacity-50"
                      >
                        <Archive className="w-3 h-3" />
                        <span>{isSavingSelectedToBank ? 'جاري الحفظ...' : 'حفظ ببنك الحفظ'}</span>
                      </button>

                      {isExecutiveWorkspace && (
                        <button
                          type="button"
                          onClick={() => setShowExecHandoffModal(true)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#141414] text-[#ffffff] font-bold cursor-pointer"
                        >
                          <Send className="w-3 h-3" />
                          <span>إحالة المحددين للـ HR</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={handleRemoveSelectedCandidates}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#ffffff] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#707070] hover:text-[#141414] font-bold cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>حذف للسلة</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Multi-Facet Filter Bar: Qualification + Date (Today/Tomorrow/Yesterday/Week/Custom) + Time/Job/Nationality/Contact/Delivery/CV/Evaluation/Language/Sheet */}
          {scheduledCandidates.length > 0 && (() => {
            const activeFiltersCount = [
              qualificationFilter !== 'ALL',
              dateFilter !== 'ALL',
              timePeriodFilter !== 'ALL',
              deliveryFilter !== 'ALL',
              cvFilter !== 'ALL',
              evalFilter !== 'ALL',
              jobFilter !== 'ALL',
              nationalityFilter !== 'ALL',
              locationFilter !== 'ALL',
              contactFilter !== 'ALL',
              stageFlowFilter !== 'ALL',
              languageFilter !== 'ALL',
              sheetFilter !== 'ALL',
              searchFilter.trim() !== '',
            ].filter(Boolean).length;
            return (
            <div className="pt-2.5 border-t border-[#e0e0e0] space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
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

                  <span className="text-[#d4d4d4] px-0.5 select-none">|</span>

                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#707070]">
                    <CalendarCheck className="w-3 h-3" />
                    <span>التاريخ:</span>
                  </span>
                  {(
                    [
                      { id: 'ALL', label: 'كل التواريخ' },
                      { id: 'TODAY', label: `اليوم (${dateBucketCounts.today})` },
                      { id: 'TOMORROW', label: `غداً (${dateBucketCounts.tomorrow})` },
                      { id: 'YESTERDAY', label: `أمس (${dateBucketCounts.yesterday})` },
                      { id: 'THIS_WEEK', label: `هذا الأسبوع (${dateBucketCounts.thisWeek})` },
                      { id: 'CUSTOM', label: 'تاريخ محدد' },
                    ] as Array<{ id: InterviewDateFilterMode; label: string }>
                  ).map((dp) => {
                    const active = dateFilter === dp.id;
                    return (
                      <button
                        key={dp.id}
                        type="button"
                        onClick={() => {
                          setDateFilter(dp.id);
                          if (dp.id === 'CUSTOM' && !customDateFilter) {
                            setCustomDateFilter(config.interviewDate || todayIsoDate);
                          }
                        }}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition-colors cursor-pointer border ${
                          active
                            ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                            : 'bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] border-[#e0e0e0]'
                        }`}
                      >
                        {dp.label}
                      </button>
                    );
                  })}

                  {dateFilter === 'CUSTOM' && (
                    <input
                      type="date"
                      aria-label="تاريخ محدد للفلترة"
                      value={customDateFilter}
                      onChange={(e) => setCustomDateFilter(e.target.value)}
                      className="h-7 rounded-full bg-[#ffffff] border border-[#141414] px-2.5 font-mono text-[11px] font-bold text-[#141414]"
                    />
                  )}
                </div>

                {activeFiltersCount > 0 && (
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className="px-2.5 py-1 rounded-full bg-[#141414] text-[#ffffff] text-[10.5px] font-bold cursor-pointer shrink-0"
                  >
                    إلغاء الفلاتر ({activeFiltersCount})
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <select
                    aria-label="فلترة حسب الفترة الزمنية"
                    value={timePeriodFilter}
                    onChange={(e) =>
                      setTimePeriodFilter(e.target.value as InterviewTimePeriodFilterMode)
                    }
                    className="h-7 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] px-2.5 text-[11px] font-bold text-[#141414]"
                  >
                    <option value="ALL">الفترة: الكل</option>
                    <option value="MORNING">صباحاً (قبل 12 ظهراً)</option>
                    <option value="AFTERNOON">ظهراً وعصراً (12 - 5 م)</option>
                    <option value="EVENING">مساءً (5 م فأكثر)</option>
                  </select>

                  <select
                    aria-label="فلترة حسب الوظيفة"
                    value={jobFilter}
                    onChange={(e) => setJobFilter(e.target.value)}
                    className="h-7 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] px-2.5 text-[11px] font-bold text-[#141414] max-w-[180px]"
                  >
                    <option value="ALL">الوظيفة: الكل ({distinctJobsWithCount.length})</option>
                    {distinctJobsWithCount.map(([job, cnt]) => (
                      <option key={job} value={job}>
                        {job} ({cnt})
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="فلترة حسب الجنسية"
                    value={nationalityFilter}
                    onChange={(e) => setNationalityFilter(e.target.value)}
                    className="h-7 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] px-2.5 text-[11px] font-bold text-[#141414]"
                  >
                    <option value="ALL">
                      الجنسية: الكل ({distinctNationalitiesWithCount.items.length})
                    </option>
                    {distinctNationalitiesWithCount.items.map(([nat, cnt]) => (
                      <option key={nat} value={nat}>
                        {nat} ({cnt})
                      </option>
                    ))}
                    {distinctNationalitiesWithCount.missingCount > 0 && (
                      <option value="__EMPTY__">
                        بدون جنسية ({distinctNationalitiesWithCount.missingCount})
                      </option>
                    )}
                  </select>

                  {distinctLocationsWithCount.length > 1 && (
                    <select
                      aria-label="فلترة حسب المقر"
                      value={locationFilter}
                      onChange={(e) => setLocationFilter(e.target.value)}
                      className="h-7 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] px-2.5 text-[11px] font-bold text-[#141414] max-w-[180px]"
                    >
                      <option value="ALL">
                        المقر: الكل ({distinctLocationsWithCount.length})
                      </option>
                      {distinctLocationsWithCount.map(([loc, cnt]) => (
                        <option key={loc} value={loc}>
                          {loc} ({cnt})
                        </option>
                      ))}
                    </select>
                  )}

                  <select
                    aria-label="فلترة حسب بيانات التواصل"
                    value={contactFilter}
                    onChange={(e) =>
                      setContactFilter(e.target.value as InterviewContactFilterMode)
                    }
                    className="h-7 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] px-2.5 text-[11px] font-bold text-[#141414]"
                  >
                    <option value="ALL">التواصل: الكل</option>
                    <option value="COMPLETE">جوال + بريد مكتمل</option>
                    <option value="HAS_PHONE">لديه جوال / واتساب</option>
                    <option value="HAS_EMAIL">لديه بريد إلكتروني</option>
                    <option value="MISSING_ANY">ناقص جوال أو بريد</option>
                    <option value="MISSING_BOTH">بدون جوال وبريد</option>
                  </select>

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
                    <option value="WA_SENT">واتساب: تم الإرسال</option>
                    <option value="WA_NOT_SENT">واتساب: بانتظار الإرسال</option>
                    <option value="EMAIL_SENT">البريد: تم الإرسال</option>
                    <option value="EMAIL_NOT_SENT">البريد: بانتظار الإرسال</option>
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
                    <option value="SCORE_80_PLUS">تقييم ممتاز (80%+)</option>
                    <option value="SCORE_60_79">تقييم جيد (60% - 79%)</option>
                    <option value="SCORE_BELOW_60">تقييم أقل من 60%</option>
                  </select>

                  <select
                    aria-label="فلترة حسب لغة الرسالة"
                    value={languageFilter}
                    onChange={(e) =>
                      setLanguageFilter(e.target.value as InterviewLanguageFilterMode)
                    }
                    className="h-7 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] px-2.5 text-[11px] font-bold text-[#141414]"
                  >
                    <option value="ALL">اللغة: الكل</option>
                    <option value="bilingual">ثنائي (عربي + EN)</option>
                    <option value="ar">عربي فقط</option>
                    <option value="en">English Only</option>
                  </select>

                  <select
                    aria-label="فلترة حسب حالة التضمين والترحيل"
                    value={stageFlowFilter}
                    onChange={(e) =>
                      setStageFlowFilter(e.target.value as InterviewStageFlowFilterMode)
                    }
                    className="h-7 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] px-2.5 text-[11px] font-bold text-[#141414]"
                  >
                    <option value="ALL">الجدول: الكل</option>
                    <option value="INCLUDED">مشمول بالجدول ({includedCandidates.length})</option>
                    <option value="EXCLUDED">
                      مستبعد مؤقتاً ({scheduledCandidates.length - includedCandidates.length})
                    </option>
                    <option value="PROMOTED">مُرحّل للمرحلة التالية</option>
                    <option value="NOT_PROMOTED">غير مُرحّل بعد</option>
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
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                {scheduleSummary.qualifiedCount + scheduleSummary.waitlistCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setSequentialTargetMode('qualified_and_waitlist');
                      setSequentialCursor(0);
                      setShowSequentialSenderModal(true);
                    }}
                    title="إرسال رسالة تهنئة بالتأهل لجميع المتأهلين والاحتياط (لا يُذكر للاحتياط أنه احتياط بل متأهل)"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-[11px] font-bold cursor-pointer"
                  >
                    <Send className="w-3 h-3" />
                    <span>
                      إرسال رسائل التأهل ({scheduleSummary.qualifiedCount + scheduleSummary.waitlistCount})
                    </span>
                  </button>
                )}

                {scheduleSummary.rejectedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setSequentialTargetMode('rejected');
                      setSequentialCursor(0);
                      setShowSequentialSenderModal(true);
                    }}
                    title="إرسال رسالة شكر واعتذار راقية ومهذبة عبر الواتساب والبريد للمستبعدين"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#141414] text-[#141414] text-[11px] font-bold cursor-pointer"
                  >
                    <MessageSquare className="w-3 h-3" />
                    <span>إرسال رسائل الاعتذار ({scheduleSummary.rejectedCount})</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => handleBulkQualifyTarget('qualified', 'visible')}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-[11px] font-bold cursor-pointer"
                >
                  <Check className="w-3 h-3" />
                  <span>تأهيل جميع المعروضين</span>
                </button>

                {scheduleSummary.qualifiedCount + scheduleSummary.waitlistCount > 0 && (
                  <button
                    type="button"
                    onClick={openPromoteToNextStageModal}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-[11px] font-bold cursor-pointer"
                  >
                    <Award className="w-3.5 h-3.5" />
                    <span>
                      ترحيل المتأهلين ({scheduleSummary.qualifiedCount + scheduleSummary.waitlistCount}) للمرحلة{' '}
                      {stages.length + 1} ←
                    </span>
                  </button>
                )}
              </div>
              </div>
            </div>
            );
          })()}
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
                            onClick={(e) => {
                              shiftCheckboxClickRef.current = e.shiftKey;
                            }}
                            onChange={() => {
                              const useShift = shiftCheckboxClickRef.current;
                              shiftCheckboxClickRef.current = false;
                              toggleSelectRow(cand.id, useShift);
                            }}
                            title="تحديد هذا المرشح (يدعم Shift+Click لتحديد نطاق)"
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
                              24h: {cand.exactArrivalTime24} • {resolveCandidateFilterDateIso(cand, config.interviewDate, hasMultipleSourceSheets)}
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
                            {cand.customScheduleLocked && (
                              <div className="flex items-center gap-1 pt-0.5">
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#141414] text-[#ffffff] text-[9px] font-bold">
                                  <Lock className="w-2.5 h-2.5" />
                                  <span>توقيت مخصص</span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateCandidateRow(
                                      cand.id,
                                      {
                                        customScheduleLocked: false,
                                        customStartTime24: undefined,
                                        customArrivalLeadMinutes: undefined,
                                        customDurationMinutes: undefined,
                                        scheduledDate: undefined,
                                      },
                                      'فك التوقيت المخصص للمرشح'
                                    )
                                  }
                                  title="فك التوقيت المخصص وإرجاعه إلى التسلسل التلقائي للمرحلة"
                                  className="px-1.5 py-0.5 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-[9px] font-bold cursor-pointer"
                                >
                                  فك
                                </button>
                              </div>
                            )}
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

                          {qStatus === 'waitlist' && (
                            <span
                              className="px-2 py-0.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[9px] font-bold text-[#141414]"
                              title="لا يتم إخبار المرشح بأنه احتياط؛ تُرسل له رسالة تأهل كالمتأهلين تماماً"
                            >
                              تُرسل له رسالة تأهل (دون ذكر الاحتياط)
                            </span>
                          )}

                          {qStatus === 'rejected' && (
                            <span className="px-2 py-0.5 rounded-full bg-[#f3f3f3] border border-[#141414] text-[9px] font-bold text-[#141414]">
                              رسالة شكر واعتذار جاهزة للإرسال
                            </span>
                          )}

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
                            disabled={isExcluded && qStatus === 'pending'}
                            onClick={() => void handleSendBothChannelsSingle(cand)}
                            title={getCandidateMessageKindLabelAr(
                              resolveCandidateMessageKind(cand, 'auto'),
                              qStatus
                            )}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-[11px] font-bold cursor-pointer disabled:opacity-40"
                          >
                            <Send className="w-3 h-3" />
                            <span>
                              {qStatus === 'rejected'
                                ? 'إرسال اعتذار'
                                : qStatus === 'qualified' || qStatus === 'waitlist'
                                  ? 'إرسال تأهل'
                                  : 'واتس + بريد'}
                            </span>
                          </button>

                          <button
                            type="button"
                            disabled={isExcluded && qStatus === 'pending'}
                            onClick={() => void handleSendWhatsAppSingle(cand)}
                            title={getCandidateMessageKindLabelAr(
                              resolveCandidateMessageKind(cand, 'auto'),
                              qStatus
                            )}
                            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-[11px] font-bold cursor-pointer disabled:opacity-40"
                          >
                            <MessageSquare className="w-3 h-3" />
                            <span>واتس</span>
                          </button>

                          <button
                            type="button"
                            disabled={isExcluded && qStatus === 'pending'}
                            onClick={() => void handleSendEmailSingle(cand, true)}
                            title={getCandidateMessageKindLabelAr(
                              resolveCandidateMessageKind(cand, 'auto'),
                              qStatus
                            )}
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
                  const isQuestionsSheet = sh.sheetRole === 'questions';
                  const isSummarySheet = sh.sheetRole === 'summary_ignore';
                  return (
                    <label
                      key={key}
                      className={`flex items-center justify-between gap-3 p-2.5 rounded-[14px] border cursor-pointer ${
                        isSummarySheet
                          ? 'bg-[#f3f3f3] border-[#e0e0e0] opacity-75'
                          : 'bg-[#ffffff] border-[#e0e0e0]'
                      }`}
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
                          <div className="font-bold text-[#141414] flex items-center gap-1.5 flex-wrap">
                            <span>شيت: {sh.sheetName}</span>
                            <span className="text-[#707070] font-normal">({sh.fileName})</span>
                            {isQuestionsSheet && (
                              <span className="px-2 py-0.5 rounded-full bg-[#f0f0f0] border border-[#141414] text-[#141414] text-[10px] font-bold">
                                يُدمج تلقائياً في ملف التقييم
                              </span>
                            )}
                            {isSummarySheet && (
                              <span className="px-2 py-0.5 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-[#707070] text-[10px] font-bold">
                                لوحة ملخص — مستثنى تلقائياً
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-[#707070]">
                            الأعمدة المكتشفة: {sh.headers.filter((h) => !/^عمود_\d+$/.test(h)).slice(0, 5).join(' • ') || sh.headers.slice(0, 4).join(' • ')}
                          </div>
                        </div>
                      </div>
                      {isQuestionsSheet ? (
                        <span className="px-2.5 py-1 rounded-full bg-[#141414] text-[#ffffff] font-mono text-[10px] font-bold shrink-0">
                          {sh.extractedQuestionsCount || sh.rowCount} سؤال عملي
                        </span>
                      ) : isSummarySheet ? (
                        <span className="px-2.5 py-1 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-[#707070] text-[10px] font-bold shrink-0">
                          مؤشرات فقط
                        </span>
                      ) : (
                        <span className="px-2.5 py-1 rounded-full bg-[#141414] text-[#ffffff] font-mono text-[10px] font-bold shrink-0">
                          {sh.rowCount} مرشح
                        </span>
                      )}
                    </label>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#e0e0e0]">
                <button
                  type="button"
                  onClick={() => {
                    const operationalKeys = pendingWorkbookSheets
                      .map((sh, idx) =>
                        sh.sheetRole === 'summary_ignore'
                          ? null
                          : `${sh.fileName}::${sh.sheetName}::${idx}`
                      )
                      .filter(Boolean) as string[];
                    if (selectedPendingSheetKeys.size > 0) {
                      setSelectedPendingSheetKeys(new Set());
                    } else {
                      setSelectedPendingSheetKeys(new Set(operationalKeys));
                    }
                  }}
                  className="px-3 py-1.5 rounded-full bg-[#f3f3f3] text-[#141414] font-bold cursor-pointer"
                >
                  {selectedPendingSheetKeys.size > 0
                    ? 'إلغاء تحديد الكل'
                    : 'تحديد شيتات المرشحين والأسئلة'}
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
                    استيراد ودمج ({selectedPendingSheetKeys.size}) شيت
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
          onSendWhatsApp={(cand, kind) => void handleSendWhatsAppSingle(cand, kind)}
          onSendEmail={(cand, kind) => void handleSendEmailSingle(cand, true, kind)}
          onSendBoth={(cand, kind) => void handleSendBothChannelsSingle(cand, kind)}
          onNotify={(n) => addNotification(n)}
        />
      )}

      {/* Modal: Save Completed Interviews to Archive Bank */}
      {showSaveToBankModal && (
        <HrSaveToBankModal
          defaultTitle={
            savedBatches.find((b) => b.id === activeBatchId)?.title ||
            `بنك معاينات ${uploadedFileName || config.interviewDate}`
          }
          stages={stages}
          onClose={() => setShowSaveToBankModal(false)}
          onConfirmSave={handleConfirmSaveToBank}
        />
      )}

      {/* Modal: View Archive Bank (`بنك حفظ المعاينات والمرشحين`) */}
      {showArchiveBankModal && (
        <HrInterviewArchiveBankModal
          entries={archiveBankEntries}
          companyId={companyId}
          companyName={companyName}
          activeConfig={config}
          onClose={() => setShowArchiveBankModal(false)}
          onReopenArchivedBatch={(entry) => void handleReopenArchivedBatch(entry)}
          onDeleteBankEntryToTrash={(entry) => void handleDeleteBankEntryToTrash(entry)}
          onAddBankedCandidateToActiveStage={handleAddBankedCandidateToActiveStage}
          onDispatchBankedCandidateOutcome={(cand) =>
            void handleDispatchBankedCandidateOutcome(cand)
          }
        />
      )}

      {/* Modal: Trash / Recycle Bin (`سلة المحذوفات مع التراجع`) */}
      {showTrashBinModal && (
        <HrInterviewTrashBinModal
          items={trashBinEntries}
          onClose={() => setShowTrashBinModal(false)}
          onRestoreEntry={handleRestoreTrashEntry}
          onRestoreAll={handleRestoreAllTrash}
          onDeletePermanently={handleDeleteTrashPermanently}
          onEmptyTrash={handleEmptyTrashAll}
        />
      )}

      {/* Modal: Offline Visual Image Extraction Studio */}
      {visualAssistImages.length > 0 && (
        <HrVisualImageAssistModal
          images={visualAssistImages}
          onClose={() => setVisualAssistImages([])}
          onConfirmExtractedSheet={(sheet) => {
            setVisualAssistImages([]);
            void commitImportedSheets([sheet]);
          }}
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
                    المُرسل الجماعي المتتابع (
                    {sequentialTargetMode === 'qualified_and_waitlist'
                      ? 'رسائل التأهل للمتأهلين والاحتياط'
                      : sequentialTargetMode === 'rejected'
                        ? 'رسائل الشكر والاعتذار الراقية للمستبعدين'
                        : sequentialTargetMode === 'selected'
                          ? 'المرشحون المحددون'
                          : 'الكل'}
                    ) — {activeStage.stageNameAr}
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
                        {getCandidateMessageKindLabelAr(
                          resolveCandidateMessageKind(activeCand, 'auto'),
                          activeCand.qualificationStatus
                        )}
                        {resolveCandidateMessageKind(activeCand, 'auto') === 'invite'
                          ? ` • ${activeCand.exactArrivalTimeAr}`
                          : ''}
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
      {/* Selected Candidates Modals: Split List, Custom Time Coordination & Bulk Edit */}
      <HrSplitSelectedCandidatesModal
        isOpen={showSplitSelectedModal}
        selectedCandidates={selectedAllCandidatesList}
        activeStage={activeStage}
        allStages={stages}
        savedBatches={savedBatches}
        activeBatchId={activeBatchId}
        companyName={companyName}
        initialScheduleOverride={splitInitialScheduleOverride}
        onClose={() => {
          setShowSplitSelectedModal(false);
          setSplitInitialScheduleOverride(null);
        }}
        onConfirmSplit={handleConfirmSplitSelected}
      />

      <HrCoordinateSelectedTimeModal
        isOpen={showSelectedScheduleModal}
        selectedCandidates={selectedAllCandidatesList}
        activeConfig={config}
        onClose={() => setShowSelectedScheduleModal(false)}
        onApplySchedule={(opts) => handleCoordinateSelectedTime(opts, false)}
        onUnlockSchedule={handleUnlockSelectedTime}
        onApplyAndOpenSplit={(opts) => handleCoordinateSelectedTime(opts, true)}
      />

      <HrBulkEditSelectedModal
        isOpen={showBulkEditSelectedModal}
        selectedCount={selectedAllCandidatesList.length}
        activeConfig={config}
        companyName={companyName}
        onClose={() => setShowBulkEditSelectedModal(false)}
        onApplyBulkEdit={handleApplyBulkEditSelected}
      />

      {isExecutiveWorkspace && (
        <ExecutiveToHrHandoffModal
          isOpen={showExecHandoffModal}
          onClose={() => setShowExecHandoffModal(false)}
          companyId={companyId || 'SAF'}
          executiveBatchId={activeBatchId || `EXEC-BATCH-${Date.now()}`}
          executiveBatchTitle={
            savedBatches.find((b) => b.id === activeBatchId)?.title ||
            activeStage.fileName ||
            `مقابلات القيادة التنفيذية (${activeStage.config.interviewDate})`
          }
          activeStage={activeStage}
          filteredViewCandidates={visibleCandidates}
          selectedRowIds={selectedRowIds}
          senderName={
            currentUser?.full_name ||
            (currentUser?.email?.toLowerCase().startsWith('khalid')
              ? 'الشيخ خالد عبدالعزيز السليم'
              : currentUser?.email?.toLowerCase().startsWith('hani')
              ? 'المستشار هاني السليم'
              : 'أ. ناصر شتوى الشتوى')
          }
          senderEmail={currentUser?.email || 'n.alshetwi@kas.sa'}
          onHandoffSuccess={(res) => {
            addNotification({
              type: 'success',
              title: `تم إرسال النتائج لقسم الموارد البشرية بنفس الترتيب (${res.referenceNo})`,
              message: `أُحيل (${res.candidatesCount}) مرشح بنفس الترتيب المعتمد${
                res.hrBatchId ? ' مباشرة إلى شاشة معاينات الموارد البشرية' : ''
              }${res.emailSentOk ? ' + عبر البريد الرسمي إلى HR@kas.sa' : ''}.`,
            });
          }}
        />
      )}
    </div>
  );
};

export default HrInterviewScheduleHub;
