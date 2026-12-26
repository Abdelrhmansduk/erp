import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Download,
  ExternalLink,
  FileSignature,
  FileSpreadsheet,
  FileText,
  Layers,
  Plus,
  Printer,
  RefreshCw,
  Send,
  ShieldCheck,
  Sliders,
} from 'lucide-react';
import { useCompany } from '../contexts/CompanyContext';
import {
  GRANULAR_MILESTONE_LABELS_AR,
  MUSTACHE_MERGE_TAG_GROUPS,
  OFFICIAL_CONTRACT_FORMS_9,
  REPORT_BUILDER_AVAILABLE_COLUMNS,
  SUBSIDIARY_META,
  calculateDelayAndCancellationPenalty,
  classifyStaleFollowupDays,
  computeContractPricingWithManagerDiscount,
  evaluateContractQualityScorecard,
  getApplicableMilestonesForNationality,
  hydrateAdvancedRecruitmentFromCloud,
  issueCustomerWorkerSelectionLink,
  loadAdvancedRecruitmentSnapshot,
  normalizeRecCompanyId,
  renderMustacheTemplate,
  saveAdvancedRecruitmentSnapshot,
  tafqeetSarAr,
  type AdvancedRecruitmentStoreSnapshot,
  type AgentAlternativeRecord,
  type AgentTransmittalBatch,
  type CustomSavedReportDefinition,
  type DualStageRefundRequest,
  type DynamicDocumentTemplate,
  type GranularFollowupRecord,
  type GranularMilestoneKey,
  type ManagerDiscountMode,
  type MediationPriceOffer,
  type OfficialContractFormKey,
  type PaymentChannelKind,
  type RecruitmentSubsidiaryId,
  type StaleFollowupTier,
  type WarrantyContractRecord,
  type WarrantyOperationType,
  DEFAULT_AGENT_PAYMENT_SPLIT,
} from '../services/advancedRecruitmentOperationsEngine';
import { realErpDataStore } from '../services/realErpDataStore';
import { authService } from '../services/authService';
import { resolveEmployeeClassification } from '../services/employeeDataScopeEngine';
import { formatSaudiRiyal } from '../utils/saudiRiyal';

export type AdvancedRecruitmentTabId =
  | 'mediation-offers'
  | 'granular-followup'
  | 'agent-transmittals'
  | 'contract-19-dossier'
  | 'templates-and-reports'
  | 'warranty-quality-penalties';

interface Props {
  initialTab?: AdvancedRecruitmentTabId;
}

interface ContractDossierExtraLog {
  contractNumber: string;
  calls: Array<{ id: string; date: string; summary: string; actor: string }>;
  notes: Array<{ id: string; kind: 'إشعار دائن' | 'إشعار مدين'; amountSar: number; reason: string; date: string }>;
  expenses: Array<{ id: string; title: string; amountSar: number; date: string }>;
  auditTrail: Array<{ id: string; timestamp: string; action: string; actor: string }>;
}

const DOSSIER_EXTRA_KEY = 'KAS_CONTRACT_19_DOSSIER_LOGS_V1_';

function loadContractDossierLogs(cid: RecruitmentSubsidiaryId): Record<string, ContractDossierExtraLog> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(`${DOSSIER_EXTRA_KEY}${cid}`);
    return raw ? (JSON.parse(raw) as Record<string, ContractDossierExtraLog>) : {};
  } catch {
    return {};
  }
}

function saveContractDossierLogs(
  cid: RecruitmentSubsidiaryId,
  logs: Record<string, ContractDossierExtraLog>
): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(`${DOSSIER_EXTRA_KEY}${cid}`, JSON.stringify(logs));
  } catch {
    // ignore storage quota errors
  }
}

function openCleanPrintDocument(title: string, bodyHtml: string): void {
  if (typeof window === 'undefined') return;
  const win = window.open('', '_blank', 'width=960,height=780');
  if (!win) return;
  win.document.open();
  win.document.write(`<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<title>${title}</title>
<style>
  body { font-family: 'Readex Pro', 'Segoe UI', Tahoma, sans-serif; color: #141414; background: #ffffff; margin: 28px; line-height: 1.7; }
  .hdr { border-bottom: 2px solid #141414; padding-bottom: 14px; margin-bottom: 20px; display: flex; justify-content: space-between; align-items: flex-start; }
  .box { border: 1px solid #e0e0e0; border-radius: 16px; padding: 16px; margin-bottom: 16px; background: #fafafa; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; }
  th, td { border: 1px solid #d4d4d4; padding: 8px 10px; text-align: right; font-size: 13px; }
  th { background: #f3f3f3; font-weight: 700; }
  .sig { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-top: 32px; padding-top: 16px; border-top: 1px solid #e0e0e0; }
  @media print { button { display: none !important; } body { margin: 12px; } }
</style>
</head>
<body>
  <div style="margin-bottom:14px;">
    <button onclick="window.print()" style="background:#141414;color:#fff;border:none;border-radius:999px;padding:8px 20px;font-weight:700;cursor:pointer;">طباعة المستند الرسمي</button>
  </div>
  ${bodyHtml}
</body>
</html>`);
  win.document.close();
}

export const AdvancedRecruitmentSuitePage: React.FC<Props> = ({ initialTab }) => {
  const { activeCompanyId } = useCompany();
  const currentUser = authService.getCurrentUser();
  const empCls = useMemo(() => resolveEmployeeClassification(currentUser), [currentUser]);
  const lockedSub: RecruitmentSubsidiaryId | null =
    empCls.isSingleCompanyLocked && empCls.companyId !== 'KAS'
      ? normalizeRecCompanyId(empCls.companyId)
      : null;

  const [selectedSub, setSelectedSub] = useState<RecruitmentSubsidiaryId>(() =>
    lockedSub || normalizeRecCompanyId(activeCompanyId)
  );
  const [activeTab, setActiveTab] = useState<AdvancedRecruitmentTabId>(
    initialTab || 'mediation-offers'
  );
  const [store, setStore] = useState<AdvancedRecruitmentStoreSnapshot>(() =>
    loadAdvancedRecruitmentSnapshot(lockedSub || normalizeRecCompanyId(activeCompanyId))
  );
  const [banner, setBanner] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [dossierLogs, setDossierLogs] = useState<Record<string, ContractDossierExtraLog>>(() =>
    loadContractDossierLogs(lockedSub || normalizeRecCompanyId(activeCompanyId))
  );

  const currentUserName = useMemo(() => {
    const u = authService.getCurrentUser();
    return u?.full_name || u?.email || 'مشرف العمليات';
  }, []);

  useEffect(() => {
    if (initialTab) setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (lockedSub) {
      setSelectedSub(lockedSub);
      return;
    }
    if (activeCompanyId && activeCompanyId !== 'all' && activeCompanyId !== 'KAS') {
      setSelectedSub(normalizeRecCompanyId(activeCompanyId));
    }
  }, [activeCompanyId, lockedSub]);

  useEffect(() => {
    let mounted = true;
    setStore(loadAdvancedRecruitmentSnapshot(selectedSub));
    setDossierLogs(loadContractDossierLogs(selectedSub));
    void hydrateAdvancedRecruitmentFromCloud(selectedSub).then((cloudSnap) => {
      if (mounted) setStore(cloudSnap);
    });
    return () => {
      mounted = false;
    };
  }, [selectedSub]);

  const notify = useCallback((text: string, tone: 'ok' | 'err' = 'ok') => {
    setBanner({ tone, text });
  }, []);

  const persistStore = useCallback(
    (updater: (prev: AdvancedRecruitmentStoreSnapshot) => AdvancedRecruitmentStoreSnapshot) => {
      setStore((prev) => {
        const next = updater(prev);
        void saveAdvancedRecruitmentSnapshot(selectedSub, next);
        return next;
      });
    },
    [selectedSub]
  );

  /* ==========================================================================
   * TAB 1 STATE: MEDIATION OFFERS & 3-MODE MANAGER DISCOUNT CALCULATOR
   * ======================================================================== */
  const [newOfferNat, setNewOfferNat] = useState('الفلبين');
  const [newOfferProf, setNewOfferProf] = useState('عاملة منزلية');
  const [newOfferSelection, setNewOfferSelection] = useState<'معينة' | 'معروفة' | 'حسب المواصفات'>('حسب المواصفات');
  const [newOfferExp, setNewOfferExp] = useState<'سبق لها العمل' | 'جديدة'>('جديدة');
  const [newOfferAge, setNewOfferAge] = useState('23 - 36 سنة');
  const [newOfferSalary, setNewOfferSalary] = useState<number>(1500);
  const [newOfferAgentUsd, setNewOfferAgentUsd] = useState<number>(2800);
  const [newOfferPriceSar, setNewOfferPriceSar] = useState<number>(14500);

  const [calcBaseSar, setCalcBaseSar] = useState<number>(14500);
  const [calcAgentUsd, setCalcAgentUsd] = useState<number>(2800);
  const [calcDiscountMode, setCalcDiscountMode] = useState<ManagerDiscountMode>('on_office_fee_reducing_vat');
  const [calcDiscountSar, setCalcDiscountSar] = useState<number>(500);
  const [calcGovFeeSar, setCalcGovFeeSar] = useState<number>(133);
  const [calcInsuranceSar, setCalcInsuranceSar] = useState<number>(0);
  const [calcChannel, setCalcChannel] = useState<PaymentChannelKind>('platform_sadad');

  const pricingCalc = useMemo(
    () =>
      computeContractPricingWithManagerDiscount({
        baseOfferPriceSar: calcBaseSar,
        agentCostUsd: calcAgentUsd,
        managerDiscountMode: calcDiscountMode,
        managerDiscountSar: calcDiscountSar,
        nonTaxableGovFeesSar: calcGovFeeSar,
        insuranceFeeSar: calcInsuranceSar,
        paymentChannel: calcChannel,
        config: store.finConfig,
      }),
    [
      calcBaseSar,
      calcAgentUsd,
      calcDiscountMode,
      calcDiscountSar,
      calcGovFeeSar,
      calcInsuranceSar,
      calcChannel,
      store.finConfig,
    ]
  );

  const handleAddOffer = () => {
    if (!newOfferNat.trim() || newOfferPriceSar <= 0) {
      notify('يرجى إدخال الجنسية وسعر العرض بشكل صحيح.', 'err');
      return;
    }
    const item: MediationPriceOffer = {
      id: `${selectedSub}-OFF-${Date.now()}`,
      companyId: selectedSub,
      nationality: newOfferNat.trim(),
      profession: newOfferProf.trim() || 'عاملة منزلية',
      workerSelectionType: newOfferSelection,
      priorExperience: newOfferExp,
      ageBand: newOfferAge.trim() || '21 - 38 سنة',
      religion: 'الكل',
      workerMonthlySalarySar: Number(newOfferSalary) || 1200,
      agentCostUsd: Number(newOfferAgentUsd) || 0,
      offerPriceBeforeVatSar: Number(newOfferPriceSar) || 0,
      govDelegationFeeSar: store.finConfig.defaultGovDelegationFeeSar,
      isActive: true,
    };
    persistStore((prev) => ({
      ...prev,
      mediationOffers: [item, ...prev.mediationOffers],
    }));
    notify(`تم حفظ عرض الاستقدام (${item.nationality} - ${item.profession}) بنجاح.`);
  };

  /* ==========================================================================
   * TAB 2 STATE: 11-STAGE GRANULAR FOLLOW-UP, STALE RADAR & AGENT ALTERNATIVES
   * ======================================================================== */
  const [fuContractNo, setFuContractNo] = useState('');
  const [fuPlatformNo, setFuPlatformNo] = useState('');
  const [fuClientName, setFuClientName] = useState('');
  const [fuClientPhone, setFuClientPhone] = useState('');
  const [fuClientNatId, setFuClientNatId] = useState('');
  const [fuTransferClient, setFuTransferClient] = useState('');
  const [fuWorkerName, setFuWorkerName] = useState('');
  const [fuPassport, setFuPassport] = useState('');
  const [fuNationality, setFuNationality] = useState('الفلبين');
  const [fuAgentName, setFuAgentName] = useState('Al-Manila Global Manpower');
  const [fuVisaNo, setFuVisaNo] = useState('');
  const [fuVisaHijri, setFuVisaHijri] = useState('1448/06/14');
  const [fuRehabVisa, setFuRehabVisa] = useState(false);
  const [staleFilter, setStaleFilter] = useState<'ALL' | StaleFollowupTier>('ALL');
  const [bulkFollowupText, setBulkFollowupText] = useState('');

  // Agent alternative inputs
  const [altContractNo, setAltContractNo] = useState('');
  const [altClientName, setAltClientName] = useState('');
  const [altOldWorker, setAltOldWorker] = useState('');
  const [altNewWorker, setAltNewWorker] = useState('');
  const [altAgentName, setAltAgentName] = useState('');
  const [altNationality, setAltNationality] = useState('أثيوبيا');

  const handleSyncContractsToFollowup = async () => {
    const raw = await realErpDataStore
      .getRecords<{ id: string | number } & Record<string, unknown>>('contracts', [], selectedSub)
      .catch(() => [] as Array<{ id: string | number } & Record<string, unknown>>);
    if (!raw.length) {
      notify('لا توجد عقود مسجلة في جدول العقود الحالي للمزامنة، يمكنك إضافة عقد متابعة مباشرة.', 'err');
      return;
    }
    let addedCount = 0;
    persistStore((prev) => {
      const seen = new Set(prev.granularFollowups.map((f) => f.contractNumber));
      const imported: GranularFollowupRecord[] = [];
      for (const row of raw.slice(0, 40)) {
        const cNo = String(row.contract_number || row.musaned_number || '').trim();
        if (!cNo || seen.has(cNo)) continue;
        seen.add(cNo);
        addedCount += 1;
        imported.push({
          id: `${selectedSub}-FU-${Date.now()}-${addedCount}`,
          companyId: selectedSub,
          contractNumber: cNo,
          platformContractNumber: String(row.musaned_number || cNo),
          clientName: String(row.client_name || 'عميل'),
          clientPhone: String(row.client_phone || '0500000000'),
          clientNationalId: String(row.client_national_id || '1000000000'),
          workerName: String(row.maid_name || 'عاملة قيد التعيين'),
          passportNumber: String(row.maid_passport || '-'),
          nationality: String(row.nationality || 'الفلبين'),
          profession: String(row.profession || 'عاملة منزلية'),
          agentName: String(row.external_office || 'وكيل خارجي معتمد'),
          visaNumber: String(row.visa_number || '1900451200'),
          visaDateGregorian: new Date().toISOString().slice(0, 10),
          visaDateHijri: '1448/06/15',
          comprehensiveRehabVisa: false,
          goSignal: false,
          vaccineDose1: true,
          vaccineDose2: true,
          backoutCount: 0,
          milestones: {
            contract_sent: { done: true, date: new Date().toISOString().slice(0, 10), updatedBy: currentUserName },
          },
          lastUpdatedAt: new Date().toISOString(),
          marketerName: 'فريق الاستقبال',
          contractTags: ['مزامنة آلية'],
        });
      }
      return {
        ...prev,
        granularFollowups: [...imported, ...prev.granularFollowups],
      };
    });
    notify(`تم استيراد ومزامنة ${addedCount} عقداً إلى مصفوفة المتابعة الدقيقة (11 مرحلة).`);
  };

  const handleAddFollowupRecord = () => {
    if (!fuContractNo.trim() || !fuClientName.trim()) {
      notify('يرجى إدخال رقم العقد واسم العميل لإدراج سجل المتابعة.', 'err');
      return;
    }
    const rec: GranularFollowupRecord = {
      id: `${selectedSub}-FU-${Date.now()}`,
      companyId: selectedSub,
      contractNumber: fuContractNo.trim(),
      platformContractNumber: fuPlatformNo.trim() || fuContractNo.trim(),
      clientName: fuClientName.trim(),
      clientPhone: fuClientPhone.trim() || '0500000000',
      clientNationalId: fuClientNatId.trim() || '1010000000',
      sponsorshipTransferClientName: fuTransferClient.trim() || undefined,
      workerName: fuWorkerName.trim() || 'قيد الاختيار',
      passportNumber: fuPassport.trim() || '-',
      nationality: fuNationality.trim() || 'الفلبين',
      profession: 'عاملة منزلية',
      agentName: fuAgentName.trim() || 'وكيل معتمد',
      visaNumber: fuVisaNo.trim() || '1900881200',
      visaDateGregorian: new Date().toISOString().slice(0, 10),
      visaDateHijri: fuVisaHijri.trim() || '1448/06/15',
      comprehensiveRehabVisa: fuRehabVisa,
      goSignal: false,
      vaccineDose1: true,
      vaccineDose2: false,
      backoutCount: 0,
      milestones: {
        contract_sent: { done: true, date: new Date().toISOString().slice(0, 10), updatedBy: currentUserName },
      },
      lastUpdatedAt: new Date().toISOString(),
      marketerName: currentUserName,
      contractTags: fuRehabVisa ? ['تأهيل شامل'] : ['توسط قياسي'],
    };
    persistStore((prev) => ({
      ...prev,
      granularFollowups: [rec, ...prev.granularFollowups],
    }));
    setFuContractNo('');
    setFuClientName('');
    notify(`تم إدراج العقد ${rec.contractNumber} في جدول المتابعة الدقيقة.`);
  };

  const toggleMilestone = (recordId: string, key: GranularMilestoneKey) => {
    const today = new Date().toISOString().slice(0, 10);
    persistStore((prev) => ({
      ...prev,
      granularFollowups: prev.granularFollowups.map((item) => {
        if (item.id !== recordId) return item;
        const cur = item.milestones[key]?.done;
        return {
          ...item,
          milestones: {
            ...item.milestones,
            [key]: { done: !cur, date: today, updatedBy: currentUserName },
          },
          lastUpdatedAt: new Date().toISOString(),
        };
      }),
    }));
  };

  const toggleFollowupFlag = (
    recordId: string,
    field: 'goSignal' | 'vaccineDose1' | 'vaccineDose2' | 'comprehensiveRehabVisa'
  ) => {
    persistStore((prev) => ({
      ...prev,
      granularFollowups: prev.granularFollowups.map((item) =>
        item.id === recordId
          ? { ...item, [field]: !item[field], lastUpdatedAt: new Date().toISOString() }
          : item
      ),
    }));
  };

  const handleBulkFollowupPaste = () => {
    const lines = bulkFollowupText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (!lines.length) {
      notify('الصق سطوراً بصيغة: رقم_العقد,رمز_المرحلة (مثال: CNT-101,visa_stamped)', 'err');
      return;
    }
    let updated = 0;
    const today = new Date().toISOString().slice(0, 10);
    persistStore((prev) => ({
      ...prev,
      granularFollowups: prev.granularFollowups.map((rec) => {
        const matching = lines.filter((ln) => ln.split(/[,;\t]/)[0]?.trim() === rec.contractNumber);
        if (!matching.length) return rec;
        const nextMilestones = { ...rec.milestones };
        for (const m of matching) {
          const stageKey = m.split(/[,;\t]/)[1]?.trim() as GranularMilestoneKey;
          if (stageKey && stageKey in GRANULAR_MILESTONE_LABELS_AR) {
            nextMilestones[stageKey] = { done: true, date: today, updatedBy: currentUserName };
            updated += 1;
          }
        }
        return { ...rec, milestones: nextMilestones, lastUpdatedAt: new Date().toISOString() };
      }),
    }));
    notify(`تم تطبيق التحديث الجماعي على ${updated} مرحلة متابعة بنجاح.`);
    setBulkFollowupText('');
  };

  const handleAddAlternative = () => {
    if (!altContractNo.trim() || !altClientName.trim()) {
      notify('يرجى تحديد رقم العقد الأصلي واسم العميل لتسجيل بديل الوكيل.', 'err');
      return;
    }
    const rec: AgentAlternativeRecord = {
      id: `${selectedSub}-ALT-${Date.now()}`,
      companyId: selectedSub,
      originalContractNumber: altContractNo.trim(),
      clientName: altClientName.trim(),
      backedOutWorkerName: altOldWorker.trim() || 'عاملة معتذرة',
      replacementWorkerName: altNewWorker.trim() || 'بانتظار ترشيح الوكيل',
      agentName: altAgentName.trim() || 'وكيل خارجي',
      nationality: altNationality,
      inShelter: false,
      shelterName: 'مركز الإيواء الرئيسي',
      assignedToNewContract: false,
      statusAr: 'بانتظار البديل',
      daysElapsed: 0,
      updatedAt: new Date().toISOString().slice(0, 10),
    };
    persistStore((prev) => ({
      ...prev,
      agentAlternatives: [rec, ...prev.agentAlternatives],
    }));
    setAltContractNo('');
    setAltClientName('');
    notify('تم تسجيل طلب بديل الوكيل الخارجي في سجل البدائل.');
  };

  const filteredFollowups = useMemo(() => {
    return store.granularFollowups.filter((item) => {
      if (staleFilter === 'ALL') return true;
      const days = Math.max(
        0,
        Math.floor((Date.now() - new Date(item.lastUpdatedAt).getTime()) / 86_400_000)
      );
      return classifyStaleFollowupDays(days).tier === staleFilter;
    });
  }, [store.granularFollowups, staleFilter]);

  /* ==========================================================================
   * TAB 3 STATE: AGENT TRANSMITTAL BATCHES (إرساليات العقود للوكلاء)
   * ======================================================================== */
  const [trnAgentName, setTrnAgentName] = useState('Manila First International Agency');
  const [trnAgentEmail, setTrnAgentEmail] = useState('contracts@manilafirst.example');
  const [trnNationality, setTrnNationality] = useState('الفلبين');
  const [trnContractsCsv, setTrnContractsCsv] = useState('SAF-2026-1041, SAF-2026-1042, SAF-2026-1045');
  const [trnNotes, setTrnNotes] = useState('إرسالية عقود موثقة جاهزة لتصديق السفارة والفحص الطبي');

  const handleCreateTransmittal = () => {
    const nums = trnContractsCsv
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!trnAgentName.trim() || nums.length === 0) {
      notify('يرجى إدخال اسم الوكيل وأرقام العقود المراد ضمها للإرسالية.', 'err');
      return;
    }
    const seq = String(store.transmittals.length + 1).padStart(4, '0');
    const batch: AgentTransmittalBatch = {
      id: `${selectedSub}-TRN-${Date.now()}`,
      transmittalNumber: `TRN-${selectedSub}-${new Date().getFullYear()}-${seq}`,
      companyId: selectedSub,
      agentName: trnAgentName.trim(),
      agentEmail: trnAgentEmail.trim(),
      nationality: trnNationality,
      contractNumbers: nums,
      sentCount: nums.length,
      confirmedArrivalsCount: 0,
      cancelledCount: 0,
      createdAt: new Date().toISOString().slice(0, 10),
      createdBy: currentUserName,
      emailSentAt: new Date().toISOString(),
      notes: trnNotes.trim(),
    };
    persistStore((prev) => ({
      ...prev,
      transmittals: [batch, ...prev.transmittals],
    }));
    notify(`تم إصدار كشف الإرسالية ${batch.transmittalNumber} بعدد (${nums.length}) عقود.`);
  };

  const handlePrintTransmittal = (batch: AgentTransmittalBatch) => {
    const subMeta = SUBSIDIARY_META[selectedSub];
    const rowsHtml = batch.contractNumbers
      .map(
        (cNo, idx) =>
          `<tr><td>${idx + 1}</td><td><strong>${cNo}</strong></td><td>${batch.nationality}</td><td>${batch.agentName}</td><td>معتمد للإجراء والتأشير</td></tr>`
      )
      .join('');
    openCleanPrintDocument(
      `كشف إرسالية عقود - ${batch.transmittalNumber}`,
      `<div class="hdr">
        <div>
          <h2 style="margin:0;">${subMeta.nameAr}</h2>
          <div style="font-size:13px;color:#555;">${subMeta.nameEn} | ترخيص: ${subMeta.licenseNo} | س.ت: ${subMeta.crNumber}</div>
        </div>
        <div style="text-align:left;">
          <div><strong>رقم الإرسالية:</strong> ${batch.transmittalNumber}</div>
          <div><strong>التاريخ:</strong> ${batch.createdAt}</div>
        </div>
      </div>
      <div class="box">
        <div><strong>السادة الوكيل الخارجي (Foreign Partner Agency):</strong> ${batch.agentName}</div>
        <div><strong>البريد المعتمد:</strong> ${batch.agentEmail || '-'} | <strong>الدولة / الجنسية:</strong> ${batch.nationality}</div>
        <div><strong>إجمالي العقود المرفقة:</strong> ${batch.sentCount} عقود | <strong>ملاحظات:</strong> ${batch.notes || '-'}</div>
      </div>
      <table>
        <thead><tr><th>م</th><th>رقم العقد (Contract No)</th><th>الجنسية</th><th>الوكيل</th><th>التوجيه التشغيلي</th></tr></thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      <div class="sig">
        <div><strong>إعداد ومراجعة قسم التعاقدات الدولية:</strong><br/>${batch.createdBy}</div>
        <div><strong>اعتماد وختم الشركة (${subMeta.nameAr}):</strong><br/>........................................</div>
      </div>`
    );
  };

  /* ==========================================================================
   * TAB 4 STATE: 19-SECTION CONTRACT DOSSIER, 9 OFFICIAL FORMS & CV LINK
   * ======================================================================== */
  const [dosContractNo, setDosContractNo] = useState('SAF-2026-8821');
  const [dosClientName, setDosClientName] = useState('عبدالرحمن بن محمد السبيعي');
  const [dosClientNatId, setDosClientNatId] = useState('1045892310');
  const [dosClientPhone, setDosClientPhone] = useState('0554128900');
  const [dosClientCity, setDosClientCity] = useState('الرياض');
  const [dosWorkerName, setDosWorkerName] = useState('MARIA SANTOS REYES');
  const [dosPassport, setDosPassport] = useState('P8945120A');
  const [dosNationality, setDosNationality] = useState('الفلبين');
  const [dosProfession, setDosProfession] = useState('عاملة منزلية');
  const [dosWorkerSalary, setDosWorkerSalary] = useState<number>(1500);
  const [dosTotalSar, setDosTotalSar] = useState<number>(16808);
  const [dosAgentName, setDosAgentName] = useState('Manila First International Agency');
  const [dosHideSalary, setDosHideSalary] = useState(false);
  const [dosHideContact, setDosHideContact] = useState(true);

  const [newCallNote, setNewCallNote] = useState('');
  const [newFinNoteKind, setNewFinNoteKind] = useState<'إشعار دائن' | 'إشعار مدين'>('إشعار دائن');
  const [newFinNoteAmount, setNewFinNoteAmount] = useState<number>(250);
  const [newFinNoteReason, setNewFinNoteReason] = useState('');
  const [newExpenseTitle, setNewExpenseTitle] = useState('');
  const [newExpenseAmount, setNewExpenseAmount] = useState<number>(133);

  const activeDossierLog: ContractDossierExtraLog = useMemo(() => {
    return (
      dossierLogs[dosContractNo] || {
        contractNumber: dosContractNo,
        calls: [],
        notes: [],
        expenses: [],
        auditTrail: [
          {
            id: 'init-1',
            timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
            action: 'فتح ملف العقد الشامل (19 قسماً) وتوثيق البيانات الأساسية',
            actor: currentUserName,
          },
        ],
      }
    );
  }, [dossierLogs, dosContractNo, currentUserName]);

  const updateActiveDossier = (updater: (cur: ContractDossierExtraLog) => ContractDossierExtraLog) => {
    setDossierLogs((prev) => {
      const base = activeDossierLog;
      const updated = updater(base);
      const next = { ...prev, [dosContractNo]: updated };
      saveContractDossierLogs(selectedSub, next);
      return next;
    });
  };

  const handleIssueSelectionLink = () => {
    const link = issueCustomerWorkerSelectionLink({
      companyId: selectedSub,
      contractNumber: dosContractNo,
      clientName: dosClientName,
      clientPhone: dosClientPhone,
      nationality: dosNationality,
      profession: dosProfession,
      hideWorkerSalary: dosHideSalary,
      hideWorkerContact: dosHideContact,
    });
    persistStore((prev) => ({
      ...prev,
      selectionLinks: [link, ...prev.selectionLinks.filter((l) => l.contractNumber !== link.contractNumber)],
    }));
    updateActiveDossier((cur) => ({
      ...cur,
      auditTrail: [
        {
          id: `aud-${Date.now()}`,
          timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
          action: `إصدار رابط اختيار السيرة الذاتية للعميل (${link.token.slice(0, 8)}...)`,
          actor: currentUserName,
        },
        ...cur.auditTrail,
      ],
    }));
    notify(`تم إصدار رابط اختيار العمالة للعقد ${dosContractNo} بنجاح.`);
  };

  const handlePrintOfficialForm9 = (formKey: OfficialContractFormKey) => {
    const meta = SUBSIDIARY_META[selectedSub];
    const formDef = OFFICIAL_CONTRACT_FORMS_9.find((f) => f.key === formKey)!;
    const vatPart = Math.round((dosTotalSar - dosTotalSar / 1.15) * 100) / 100;
    const tafqeet = tafqeetSarAr(dosTotalSar);

    const financialBlock =
      formKey === 'recruitment_order_no_cost'
        ? `<div class="box"><strong>نسخة تشغيلية لقسم المتابعة والوكيل الخارجي:</strong> تم حجب القيم المالية الخاصة بالعميل وفق سياسة الخصوصية التشغيلية.</div>`
        : `<div class="box">
            <div><strong>إجمالي قيمة التعاقد:</strong> ${formatSaudiRiyal(dosTotalSar)} (شاملاً ضريبة القيمة المضافة ${formatSaudiRiyal(vatPart)})</div>
            <div><strong>المبلغ بالحروف (التفقيط):</strong> ${tafqeet}</div>
            <div><strong>الراتب الشهري المتفق عليه للعامل/ـة:</strong> ${formatSaudiRiyal(dosWorkerSalary)}</div>
          </div>`;

    const specialBody =
      formKey === 'philippine_embassy_contract'
        ? `<div class="box" dir="ltr" style="text-align:left;">
            <h3 style="margin-top:0;">STANDARD EMPLOYMENT CONTRACT FOR FILIPINO HOUSEHOLD SERVICE WORKERS</h3>
            <p><strong>Employer:</strong> ${dosClientName} (National ID: ${dosClientNatId}, Mobile: ${dosClientPhone}, City: ${dosClientCity})</p>
            <p><strong>Saudi Recruitment Agency:</strong> ${meta.nameEn} (License: ${meta.licenseNo})</p>
            <p><strong>Philippine PRA Partner:</strong> ${dosAgentName}</p>
            <p><strong>Worker Name:</strong> ${dosWorkerName} | <strong>Passport No:</strong> ${dosPassport} | <strong>Monthly Wage:</strong> SAR ${dosWorkerSalary} (approx. USD 400+)</p>
            <p><strong>Terms:</strong> 24-month contract, Weekly rest day, Free suitable accommodation & food, Medical coverage, Repatriation ticket upon completion.</p>
          </div>`
        : `<div class="box">
            <p>أقر أنا صاحب العمل / المستفيد <strong>${dosClientName}</strong> (هوية وطنية رقم <strong>${dosClientNatId}</strong> - جوال <strong>${dosClientPhone}</strong>) بالموافقة والاعتماد النظامي لمضمون (<strong>${formDef.titleAr}</strong>) المرتبط بالعقد رقم <strong>${dosContractNo}</strong> مع <strong>${meta.nameAr}</strong> بخصوص العاملة / العامل <strong>${dosWorkerName}</strong> (${dosNationality} - جواز سفر <strong>${dosPassport}</strong> - مهنة <strong>${dosProfession}</strong>).</p>
          </div>`;

    openCleanPrintDocument(
      `${formDef.code} - ${formDef.titleAr}`,
      `<div class="hdr">
        <div>
          <h2 style="margin:0;">${meta.nameAr}</h2>
          <div style="font-size:13px;color:#555;">ترخيص رقم: ${meta.licenseNo} | سجل تجاري: ${meta.crNumber} | الرقم الضريبي: ${meta.vatNumber}</div>
        </div>
        <div style="text-align:left;">
          <div><strong>رمز النموذج:</strong> ${formDef.code}</div>
          <div><strong>رقم العقد:</strong> ${dosContractNo}</div>
          <div><strong>تاريخ الإصدار:</strong> ${new Date().toISOString().slice(0, 10)}</div>
        </div>
      </div>
      <h3 style="margin-bottom:8px;">${formDef.titleAr} (${formDef.titleEn})</h3>
      ${specialBody}
      ${financialBlock}
      <div class="sig">
        <div><strong>توقيع صاحب العمل / المستفيد:</strong><br/>الاسم: ${dosClientName}<br/>التوقيع: ................................</div>
        <div><strong>اعتماد ${meta.nameAr}:</strong><br/>الموظف المختص: ${currentUserName}<br/>الختم الرسمي: ................................</div>
      </div>`
    );

    updateActiveDossier((cur) => ({
      ...cur,
      auditTrail: [
        {
          id: `prt-${Date.now()}`,
          timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
          action: `طباعة النموذج الرسمي (${formDef.code} - ${formDef.titleAr})`,
          actor: currentUserName,
        },
        ...cur.auditTrail,
      ],
    }));
  };

  /* ==========================================================================
   * TAB 5 STATE: MUSTACHE DYNAMIC TEMPLATE EDITOR & CUSTOM REPORT BUILDER
   * ======================================================================== */
  const activeTemplate: DynamicDocumentTemplate = useMemo(
    () =>
      store.dynamicTemplates[0] || {
        id: `${selectedSub}-TPL-DEFAULT`,
        companyId: selectedSub,
        moduleScope: 'التشغيل',
        titleAr: 'قالب عقد قياسي',
        titleEn: 'Standard Contract Template',
        headerHtml: SUBSIDIARY_META[selectedSub].nameAr,
        bodyTemplate: 'عقد رقم {{ContractNumber}} للعميل {{CustomerName_Ar}} بقيمة {{TotalWithVat}} ({{TotalTafqeetAr}}).',
        footerHtml: SUBSIDIARY_META[selectedSub].unifiedPhone,
        updatedAt: new Date().toISOString(),
      },
    [store.dynamicTemplates, selectedSub]
  );

  const [tplTitleAr, setTplTitleAr] = useState(activeTemplate.titleAr);
  const [tplScope, setTplScope] = useState<'التوسط' | 'التشغيل' | 'نقل الخدمات' | 'عام'>(activeTemplate.moduleScope);
  const [tplBody, setTplBody] = useState(activeTemplate.bodyTemplate);

  useEffect(() => {
    setTplTitleAr(activeTemplate.titleAr);
    setTplScope(activeTemplate.moduleScope);
    setTplBody(activeTemplate.bodyTemplate);
  }, [activeTemplate]);

  const sampleMustacheValues = useMemo(() => {
    const meta = SUBSIDIARY_META[selectedSub];
    return {
      ContractNumber: dosContractNo,
      PlatformContractNo: `DOC-${dosContractNo}`,
      SignDateGregorian: new Date().toISOString().slice(0, 10),
      SignDateHijri: '1448/06/15',
      ContractDuration: '24 شهراً',
      OfferPrice: formatSaudiRiyal(calcBaseSar),
      ManagerDiscount: formatSaudiRiyal(calcDiscountSar),
      VatAmount: formatSaudiRiyal(pricingCalc.vatAmountSar),
      GovFees: formatSaudiRiyal(pricingCalc.nonTaxableGovFeesSar),
      TotalWithVat: formatSaudiRiyal(pricingCalc.netPayableByClientSar),
      TotalTafqeetAr: pricingCalc.tafqeetAr,
      MarketerName: currentUserName,
      CustomerName_Ar: dosClientName,
      CustomerIdNumber: dosClientNatId,
      CustomerMobile: dosClientPhone,
      CustomerCity_Ar: dosClientCity,
      CustomerAddress: 'حي الملقا - الرياض',
      CustomerIban: 'SA4420000001234567891234',
      WorkerName: dosWorkerName,
      WorkerNationality: dosNationality,
      WorkerProfession: dosProfession,
      PassportNumber: dosPassport,
      BorderNumber: '3981204511',
      WorkerSalary: formatSaudiRiyal(dosWorkerSalary),
      RelativeNamePhone: 'JUAN REYES (+639171234567)',
      AgentName: dosAgentName,
      BranchName_Ar: meta.nameAr,
      BranchName_En: meta.nameEn,
      BranchTradingId: meta.crNumber,
      BranchLicenseNo: meta.licenseNo,
      BranchVatNo: meta.vatNumber,
      PrintDate: new Date().toISOString().slice(0, 10),
      PrintedBy: currentUserName,
    };
  }, [
    selectedSub,
    dosContractNo,
    calcBaseSar,
    calcDiscountSar,
    pricingCalc,
    currentUserName,
    dosClientName,
    dosClientNatId,
    dosClientPhone,
    dosClientCity,
    dosWorkerName,
    dosNationality,
    dosProfession,
    dosPassport,
    dosWorkerSalary,
    dosAgentName,
  ]);

  const renderedMustachePreview = useMemo(
    () => renderMustacheTemplate(tplBody, sampleMustacheValues),
    [tplBody, sampleMustacheValues]
  );

  const handleSaveTemplate = () => {
    const saved: DynamicDocumentTemplate = {
      id: `${selectedSub}-TPL-${Date.now()}`,
      companyId: selectedSub,
      moduleScope: tplScope,
      titleAr: tplTitleAr.trim() || 'قالب عقد مخصص',
      titleEn: 'Custom Dynamic Template',
      headerHtml: SUBSIDIARY_META[selectedSub].nameAr,
      bodyTemplate: tplBody,
      footerHtml: `الرقم الضريبي: ${SUBSIDIARY_META[selectedSub].vatNumber}`,
      updatedAt: new Date().toISOString(),
    };
    persistStore((prev) => ({
      ...prev,
      dynamicTemplates: [saved, ...prev.dynamicTemplates],
    }));
    notify(`تم حفظ القالب الديناميكي (${saved.titleAr}) بنجاح.`);
  };

  // Report builder state
  const [repTitleAr, setRepTitleAr] = useState('تقرير العقود والربحية المخصص للإدارة');
  const [repScope, setRepScope] = useState<'التوسط' | 'التشغيل' | 'المحاسبة'>('التوسط');
  const [selectedCols, setSelectedCols] = useState<string[]>(
    store.customReports[0]?.selectedColumns || [
      'contractNumber',
      'clientName',
      'clientPhone',
      'workerName',
      'nationality',
      'agentName',
      'totalSar',
      'netProfitSar',
    ]
  );

  const toggleReportColumn = (colKey: string) => {
    setSelectedCols((prev) =>
      prev.includes(colKey) ? prev.filter((c) => c !== colKey) : [...prev, colKey]
    );
  };

  const handleSaveAndExportCustomReport = () => {
    if (selectedCols.length === 0) {
      notify('يرجى اختيار عمود واحد على الأقل لتوليد التقرير المخصص.', 'err');
      return;
    }
    const def: CustomSavedReportDefinition = {
      id: `${selectedSub}-REP-${Date.now()}`,
      companyId: selectedSub,
      moduleScope: repScope,
      targetScreenAr: 'منشئ التقارير المخصصة',
      reportTitleAr: repTitleAr.trim() || 'تقرير مخصص',
      excelHeaderTitle: `${repTitleAr.trim()} - ${SUBSIDIARY_META[selectedSub].nameAr}`,
      selectedColumns: selectedCols,
      createdAt: new Date().toISOString().slice(0, 10),
    };
    persistStore((prev) => ({
      ...prev,
      customReports: [def, ...prev.customReports],
    }));

    const colDefs = selectedCols
      .map((k) => REPORT_BUILDER_AVAILABLE_COLUMNS.find((c) => c.key === k))
      .filter(Boolean) as Array<{ key: string; labelAr: string }>;

    const headerRow = colDefs.map((c) => `"${c.labelAr.replace(/"/g, '""')}"`).join(',');
    const sourceRows =
      store.granularFollowups.length > 0
        ? store.granularFollowups.map((f) => ({
            contractNumber: f.contractNumber,
            platformContractNumber: f.platformContractNumber,
            companyId: f.companyId,
            clientName: f.clientName,
            clientNationalId: f.clientNationalId,
            clientPhone: f.clientPhone,
            workerName: f.workerName,
            passportNumber: f.passportNumber,
            nationality: f.nationality,
            profession: f.profession,
            agentName: f.agentName,
            visaNumber: f.visaNumber,
            marketerName: f.marketerName,
            offerPriceSar: calcBaseSar,
            managerDiscountSar: calcDiscountSar,
            vatSar: pricingCalc.vatAmountSar,
            govFeeSar: pricingCalc.nonTaxableGovFeesSar,
            totalSar: pricingCalc.netPayableByClientSar,
            paidSar: pricingCalc.netPayableByClientSar,
            remainingSar: 0,
            agentCostSar: pricingCalc.agentCostSar,
            netProfitSar: pricingCalc.expectedNetProfitSar,
            goSignal: f.goSignal ? 'معتمد للسفر' : 'قيد الإجراء',
            warrantyStatus: '90 يوماً',
            lastUpdatedAt: f.lastUpdatedAt.slice(0, 10),
          }))
        : [
            {
              contractNumber: dosContractNo,
              platformContractNumber: `DOC-${dosContractNo}`,
              companyId: selectedSub,
              clientName: dosClientName,
              clientNationalId: dosClientNatId,
              clientPhone: dosClientPhone,
              workerName: dosWorkerName,
              passportNumber: dosPassport,
              nationality: dosNationality,
              profession: dosProfession,
              agentName: dosAgentName,
              visaNumber: '1900554210',
              marketerName: currentUserName,
              offerPriceSar: calcBaseSar,
              managerDiscountSar: calcDiscountSar,
              vatSar: pricingCalc.vatAmountSar,
              govFeeSar: pricingCalc.nonTaxableGovFeesSar,
              totalSar: pricingCalc.netPayableByClientSar,
              paidSar: pricingCalc.netPayableByClientSar,
              remainingSar: 0,
              agentCostSar: pricingCalc.agentCostSar,
              netProfitSar: pricingCalc.expectedNetProfitSar,
              goSignal: 'معتمد للسفر',
              warrantyStatus: '90 يوماً',
              lastUpdatedAt: new Date().toISOString().slice(0, 10),
            },
          ];

    const csvBody = sourceRows
      .map((row) =>
        colDefs
          .map((c) => `"${String((row as Record<string, unknown>)[c.key] ?? '').replace(/"/g, '""')}"`)
          .join(',')
      )
      .join('\n');

    const blob = new Blob([`\uFEFF${headerRow}\n${csvBody}`], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kas-custom-report-${selectedSub}-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    notify(`تم حفظ وتصدير التقرير المخصص (${def.reportTitleAr}) بعدد ${colDefs.length} عموداً.`);
  };

  /* ==========================================================================
   * TAB 6 STATE: WARRANTY (90 DAYS), QUALITY 10/10, PENALTIES & REFUNDS
   * ======================================================================== */
  const [warContractNo, setWarContractNo] = useState('SAF-2026-9910');
  const [warClientName, setWarClientName] = useState('فهد بن عبدالعزيز العتيبي');
  const [warWorkerName, setWarWorkerName] = useState('ALMAZ TADESSE');
  const [warNationality, setWarNationality] = useState('أثيوبيا');
  const [warArrivalDate, setWarArrivalDate] = useState(() => new Date().toISOString().slice(0, 10));

  // Quality 10/10 inputs
  const [qExecDays, setQExecDays] = useState<number>(54);
  const [qNonConf, setQNonConf] = useState<number>(0);
  const [qDirectCostPct, setQDirectCostPct] = useState<number>(68);
  const [qIndirectCostPct, setQIndirectCostPct] = useState<number>(14);
  const [qComplaints, setQComplaints] = useState<number>(0);
  const [qClientSat, setQClientSat] = useState<number>(95);
  const [qWorkerSat, setQWorkerSat] = useState<number>(92);

  const qualityScorecard = useMemo(
    () =>
      evaluateContractQualityScorecard({
        executionDays: qExecDays,
        internalNonConformityCount: qNonConf,
        directCostRatioPercent: qDirectCostPct,
        indirectCostRatioPercent: qIndirectCostPct,
        complaintsCount: qComplaints,
        clientSatisfactionPercent: qClientSat,
        workerSatisfactionPercent: qWorkerSat,
      }),
    [qExecDays, qNonConf, qDirectCostPct, qIndirectCostPct, qComplaints, qClientSat, qWorkerSat]
  );

  // Delay & Cancellation Penalty + Dual-Stage Refund
  const [penContractNo, setPenContractNo] = useState('SAF-2026-7740');
  const [penClientName, setPenClientName] = useState('خالد بن سعد الدوسري');
  const [penClientIban, setPenClientIban] = useState('SA5580000123456789012345');
  const [penTotalSar, setPenTotalSar] = useState<number>(16675);
  const [penPaidSar, setPenPaidSar] = useState<number>(16675);
  const [penDaysElapsed, setPenDaysElapsed] = useState<number>(4);
  const [penCancelledBy, setPenCancelledBy] = useState<'client' | 'office' | 'agent'>('client');

  const penaltyResult = useMemo(
    () =>
      calculateDelayAndCancellationPenalty({
        contractTotalSar: penTotalSar,
        paidAmountSar: penPaidSar,
        daysSinceSigning: penDaysElapsed,
        isCancelled: true,
        cancelledBy: penCancelledBy,
      }),
    [penTotalSar, penPaidSar, penDaysElapsed, penCancelledBy]
  );

  const handleAddWarrantyContract = () => {
    const end = new Date(new Date(warArrivalDate).getTime() + 90 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const rec: WarrantyContractRecord = {
      id: `${selectedSub}-WAR-${Date.now()}`,
      companyId: selectedSub,
      contractNumber: warContractNo.trim() || `WAR-${Date.now()}`,
      clientName: warClientName.trim() || 'عميل',
      clientPhone: '0550001122',
      workerName: warWorkerName.trim() || 'عاملة منزلية',
      nationality: warNationality,
      agentName: 'وكيل خارجي معتمد',
      arrivalDate: warArrivalDate,
      warrantyEndDate: end,
      extendedDays: 0,
      status: 'ساري تحت الضمان',
      agentSplit: { ...DEFAULT_AGENT_PAYMENT_SPLIT },
      operationsLog: [
        {
          type: 'extend_warranty',
          date: warArrivalDate,
          actor: currentUserName,
          note: 'بدء سريان فترة الضمان النظامية (90 يوماً) من تاريخ الوصول.',
        },
      ],
    };
    persistStore((prev) => ({
      ...prev,
      warranties: [rec, ...prev.warranties],
    }));
    notify(`تم فتح سجل الضمان (90 يوماً) للعقد ${rec.contractNumber} حتى ${end}.`);
  };

  const executeWarrantyAction = (id: string, action: WarrantyOperationType) => {
    const today = new Date().toISOString().slice(0, 10);
    persistStore((prev) => ({
      ...prev,
      warranties: prev.warranties.map((w) => {
        if (w.id !== id) return w;
        if (action === 'extend_warranty') {
          const newEnd = new Date(new Date(w.warrantyEndDate).getTime() + 30 * 86_400_000)
            .toISOString()
            .slice(0, 10);
          return {
            ...w,
            warrantyEndDate: newEnd,
            extendedDays: w.extendedDays + 30,
            status: 'ممدد الضمان',
            operationsLog: [
              { type: action, date: today, actor: currentUserName, note: `تمديد الضمان 30 يوماً إضافية حتى ${newEnd}` },
              ...w.operationsLog,
            ],
          };
        }
        if (action === 'receive_worker_from_client') {
          return {
            ...w,
            status: 'مستلمة من العميل',
            operationsLog: [
              { type: action, date: today, actor: currentUserName, note: 'استلام العاملة من العميل وإدخالها مركز الإيواء للمعالجة' },
              ...w.operationsLog,
            ],
          };
        }
        return {
          ...w,
          status: 'بلاغ تغيب عن العمل',
          operationsLog: [
            { type: action, date: today, actor: currentUserName, note: 'توثيق بلاغ تغيب عن العمل خلال فترة الضمان وإشعار الوكيل' },
            ...w.operationsLog,
          ],
        };
      }),
    }));
    notify('تم تنفيذ وتوثيق إجراء الضمان على العقد بنجاح.');
  };

  const handleSubmitDualStageRefund = () => {
    if (!penContractNo.trim() || !penClientName.trim()) {
      notify('يرجى إدخال رقم العقد واسم العميل لرفع طلب تعميد الاسترجاع.', 'err');
      return;
    }
    const req: DualStageRefundRequest = {
      id: `${selectedSub}-RFD-${Date.now()}`,
      companyId: selectedSub,
      contractNumber: penContractNo.trim(),
      clientName: penClientName.trim(),
      clientIban: penClientIban.trim(),
      paidAmountSar: penPaidSar,
      penaltyDeductedSar: penaltyResult.cancellationPenaltySar,
      netRefundAmountSar: penaltyResult.netRefundToClientSar,
      reasonAr: penaltyResult.cancellationRuleReasonAr,
      requestedBy: currentUserName,
      requestedAt: new Date().toISOString().slice(0, 10),
      approvalStatus: 'pending_finance_approval',
      approvedBy: null,
      approvedAt: null,
    };
    persistStore((prev) => ({
      ...prev,
      refundRequests: [req, ...prev.refundRequests],
    }));
    notify(`تم رفع طلب استرجاع المبلغ (${formatSaudiRiyal(req.netRefundAmountSar)}) لتعميد الإدارة المالية.`);
  };

  const handleApproveOrRejectRefund = (id: string, decision: 'approved_disbursed' | 'rejected') => {
    persistStore((prev) => ({
      ...prev,
      refundRequests: prev.refundRequests.map((r) =>
        r.id === id
          ? {
              ...r,
              approvalStatus: decision,
              approvedBy: currentUserName,
              approvedAt: new Date().toISOString().slice(0, 10),
            }
          : r
      ),
    }));
    notify(
      decision === 'approved_disbursed'
        ? 'تم تعميد وصرف طلب الاسترجاع المالي بنجاح.'
        : 'تم رفض طلب الاسترجاع وإعادته للمراجعة.'
    );
  };

  const allNavTabs: Array<{ id: AdvancedRecruitmentTabId; href: string; label: string }> = [
    { id: 'mediation-offers', href: 'mediation-offers-pricing', label: 'عروض الاستقدام وحاسبة خصم المدير (3 أنماط)' },
    { id: 'granular-followup', href: 'granular-followup-11', label: 'المتابعة الدقيقة (11 مرحلة + Go Signal + البدائل)' },
    { id: 'agent-transmittals', href: 'agent-transmittals', label: 'إرساليات العقود للوكلاء (Transmittal)' },
    { id: 'contract-19-dossier', href: 'contract-19-dossier', label: 'ملف العقد (19 قسماً) والنماذج الـ 9 ورابط الاختيار' },
    { id: 'templates-and-reports', href: 'custom-templates-reports', label: 'محرّر القوالب {{Mustache}} ومنشئ التقارير' },
    { id: 'warranty-quality-penalties', href: 'warranty-quality-refunds', label: 'الضمان المتقدم • الجودة 10/10 • تعميد الاسترجاع' },
  ];
  const navTabs = currentUser
    ? allNavTabs.filter((t) => authService.isTabAuthorizedForUser(currentUser, t.href))
    : allNavTabs;

  return (
    <div className="min-h-screen bg-[#ffffff] text-[#141414] p-4 md:p-6 space-y-6" dir="rtl">
      {/* Header Card */}
      <header className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-[24px] p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-xs font-semibold text-[#141414] mb-2">
            <FileSignature className="w-3.5 h-3.5" />
            <span>منظومة التوسط والوكلاء والنماذج الرسمية المتقدمة</span>
          </div>
          <h1 className="text-2xl md:text-3xl font-bold tracking-normal text-[#141414]">
            إدارة عروض الاستقدام والمتابعة الدولية والقوالب الديناميكية.
          </h1>
          <p className="text-sm text-[#707070] mt-1">
            {SUBSIDIARY_META[selectedSub].nameAr} — ترخيص {SUBSIDIARY_META[selectedSub].licenseNo} — الرقم الضريبي {SUBSIDIARY_META[selectedSub].vatNumber}
          </p>
        </div>

        {/* Subsidiary Switcher (hidden & locked for single-company employees) */}
        {lockedSub ? (
          <div className="px-4 py-2 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold">
            {SUBSIDIARY_META[lockedSub].nameAr} ({empCls.jobTitleAr})
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5 bg-[#ffffff] p-1.5 rounded-full border border-[#e0e0e0]">
            {(['SAF', 'TOP', 'YAQ', 'DAR'] as RecruitmentSubsidiaryId[]).map((sub) => (
              <button
                key={sub}
                type="button"
                onClick={() => setSelectedSub(sub)}
                className={`px-4 py-2 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                  selectedSub === sub
                    ? 'bg-[#141414] text-[#ffffff]'
                    : 'bg-transparent text-[#707070] hover:text-[#141414]'
                }`}
              >
                {sub === 'SAF'
                  ? 'السفير الماسي'
                  : sub === 'TOP'
                  ? 'توباز'
                  : sub === 'YAQ'
                  ? 'ياقوت نجد'
                  : 'دار الرواد'}
              </button>
            ))}
          </div>
        )}
      </header>

      {banner && (
        <div
          className={`rounded-[16px] px-4 py-3 text-xs font-bold border flex items-center justify-between ${
            banner.tone === 'ok'
              ? 'bg-[#f3f3f3] border-[#141414] text-[#141414]'
              : 'bg-[#f3f3f3] border-[#707070] text-[#141414]'
          }`}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="px-3 py-1 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-[11px] cursor-pointer"
          >
            إغلاق
          </button>
        </div>
      )}

      {/* Pill Navigation */}
      <nav className="flex flex-wrap gap-2 bg-[#f3f3f3] p-2 rounded-[24px] border border-[#e0e0e0]">
        {navTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id)}
            className={`px-4 py-2.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
              activeTab === t.id
                ? 'bg-[#141414] text-[#ffffff]'
                : 'bg-[#ffffff] text-[#707070] border border-[#e0e0e0] hover:text-[#141414]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {/* =====================================================================
       * TAB 1: MEDIATION OFFERS & 3-MODE MANAGER DISCOUNT CALCULATOR
       * =================================================================== */}
      {activeTab === 'mediation-offers' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <section className="xl:col-span-7 bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-6 space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-[#141414]">كتالوج عروض وأسعار الاستقدام للاستقبال</h2>
                <p className="text-xs text-[#707070]">
                  ربط السعر الأساسي وتكلفة الوكيل ($) والراتب الشهري والرسوم غير الخاضعة للضريبة ({formatSaudiRiyal(store.finConfig.defaultGovDelegationFeeSar)} حساب {store.finConfig.govDelegationExpenseAccountCode}).
                </p>
              </div>
              <span className="px-3 py-1 rounded-full bg-[#f3f3f3] text-xs font-bold">
                {store.mediationOffers.length} عروض نشطة
              </span>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 bg-[#f3f3f3] p-4 rounded-[24px]">
              <input
                value={newOfferNat}
                onChange={(e) => setNewOfferNat(e.target.value)}
                placeholder="الجنسية"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
              <input
                value={newOfferProf}
                onChange={(e) => setNewOfferProf(e.target.value)}
                placeholder="المهنة"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
              <select
                value={newOfferSelection}
                onChange={(e) => setNewOfferSelection(e.target.value as 'معينة' | 'معروفة' | 'حسب المواصفات')}
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#141414]"
              >
                <option value="حسب المواصفات">حسب المواصفات</option>
                <option value="معينة">معينة بالاسم</option>
                <option value="معروفة">معروفة لصاحب العمل</option>
              </select>
              <select
                value={newOfferExp}
                onChange={(e) => setNewOfferExp(e.target.value as 'سبق لها العمل' | 'جديدة')}
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#141414]"
              >
                <option value="جديدة">جديدة (لم يسبق لها العمل)</option>
                <option value="سبق لها العمل">سبق لها العمل</option>
              </select>
              <input
                value={newOfferAge}
                onChange={(e) => setNewOfferAge(e.target.value)}
                placeholder="الفئة العمرية"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
              <input
                type="number"
                value={newOfferSalary}
                onChange={(e) => setNewOfferSalary(Number(e.target.value))}
                placeholder="الراتب الشهري"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
              <input
                type="number"
                value={newOfferAgentUsd}
                onChange={(e) => setNewOfferAgentUsd(Number(e.target.value))}
                placeholder="تكلفة الوكيل USD"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
              <input
                type="number"
                value={newOfferPriceSar}
                onChange={(e) => setNewOfferPriceSar(Number(e.target.value))}
                placeholder="سعر العرض قبل الضريبة"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
              <div className="col-span-2 md:col-span-4 flex justify-end">
                <button
                  type="button"
                  onClick={handleAddOffer}
                  className="h-10 px-5 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>إضافة عرض استقدام للكتالوج</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-right border-collapse">
                <thead>
                  <tr className="border-b border-[#e0e0e0] text-[#707070]">
                    <th className="py-2.5 px-2">الجنسية والمهنة</th>
                    <th className="py-2.5 px-2">النوع والخبرة</th>
                    <th className="py-2.5 px-2">الراتب</th>
                    <th className="py-2.5 px-2">تكلفة الوكيل ($)</th>
                    <th className="py-2.5 px-2">العرض (قبل الضريبة)</th>
                    <th className="py-2.5 px-2">تطبيق بالحاسبة</th>
                  </tr>
                </thead>
                <tbody>
                  {store.mediationOffers.map((off) => (
                    <tr key={off.id} className="border-b border-[#f0f0f0]">
                      <td className="py-2.5 px-2 font-bold">
                        {off.nationality} — {off.profession}
                      </td>
                      <td className="py-2.5 px-2 text-[#707070]">
                        {off.workerSelectionType} | {off.priorExperience} ({off.ageBand})
                      </td>
                      <td className="py-2.5 px-2 font-semibold">{formatSaudiRiyal(off.workerMonthlySalarySar)}</td>
                      <td className="py-2.5 px-2">${off.agentCostUsd.toLocaleString()}</td>
                      <td className="py-2.5 px-2 font-bold">{formatSaudiRiyal(off.offerPriceBeforeVatSar)}</td>
                      <td className="py-2.5 px-2">
                        <button
                          type="button"
                          onClick={() => {
                            setCalcBaseSar(off.offerPriceBeforeVatSar);
                            setCalcAgentUsd(off.agentCostUsd);
                            setCalcGovFeeSar(off.govDelegationFeeSar);
                            notify(`تم تحميل عرض (${off.nationality}) في حاسبة التسعير وخصم المدير.`);
                          }}
                          className="px-3 py-1 rounded-full bg-[#f3f3f3] hover:bg-[#141414] hover:text-[#ffffff] text-[11px] font-bold cursor-pointer transition-colors"
                        >
                          محاكاة التسعير
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="xl:col-span-5 bg-[#f3f3f3] border border-[#e0e0e0] rounded-[24px] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-[#141414]">حاسبة أنماط خصم المدير والعمولات البنكية</h2>
              <Sliders className="w-4 h-4 text-[#141414]" />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-[#707070] mb-1">سعر العرض الأساسي</label>
                <input
                  type="number"
                  value={calcBaseSar}
                  onChange={(e) => setCalcBaseSar(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold focus:outline-none focus:ring-2 focus:ring-[#141414]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[#707070] mb-1">تكلفة الوكيل (USD)</label>
                <input
                  type="number"
                  value={calcAgentUsd}
                  onChange={(e) => setCalcAgentUsd(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold focus:outline-none focus:ring-2 focus:ring-[#141414]"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-[11px] font-bold text-[#707070] mb-1">نمط معالجة خصم المدير على الضريبة والربح</label>
                <select
                  value={calcDiscountMode}
                  onChange={(e) => setCalcDiscountMode(e.target.value as ManagerDiscountMode)}
                  className="w-full h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold focus:outline-none focus:ring-2 focus:ring-[#141414]"
                >
                  <option value="on_office_fee_reducing_vat">1. خصم من أتعاب المكتب مع تخفيض ضريبة القيمة المضافة تناسبياً</option>
                  <option value="on_base_cost">2. خصم مباشر من التكلفة الأساسية قبل احتساب الضريبة</option>
                  <option value="on_gross_total">3. خصم من الإجمالي النهائي للعقد دون تعديل وعاء الضريبة</option>
                  <option value="none">بدون خصم مدير</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[#707070] mb-1">قيمة خصم المدير</label>
                <input
                  type="number"
                  value={calcDiscountSar}
                  onChange={(e) => setCalcDiscountSar(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold focus:outline-none focus:ring-2 focus:ring-[#141414]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[#707070] mb-1">رسوم حكومية غير خاضعة (5001003)</label>
                <input
                  type="number"
                  value={calcGovFeeSar}
                  onChange={(e) => setCalcGovFeeSar(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold focus:outline-none focus:ring-2 focus:ring-[#141414]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[#707070] mb-1">رسوم وثيقة التأمين</label>
                <input
                  type="number"
                  value={calcInsuranceSar}
                  onChange={(e) => setCalcInsuranceSar(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold focus:outline-none focus:ring-2 focus:ring-[#141414]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[#707070] mb-1">قناة التحصيل والعمولة البنكية</label>
                <select
                  value={calcChannel}
                  onChange={(e) => setCalcChannel(e.target.value as PaymentChannelKind)}
                  className="w-full h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold focus:outline-none focus:ring-2 focus:ring-[#141414]"
                >
                  <option value="platform_sadad">سداد المنصة (125.35 رسوم ثابتة)</option>
                  <option value="platform_visa">بطاقة ائتمانية بالمنصة (2.4%)</option>
                  <option value="platform_transfer">تحويل المنصة (2.94)</option>
                  <option value="mada_pos">نقاط البيع مدى (0.8% بسقف 42)</option>
                  <option value="bank_transfer">حوالة بنكية مباشرة (0)</option>
                </select>
              </div>
            </div>

            <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-4 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-[#707070]">الوعاء الخاضع للضريبة بعد الخصم:</span>
                <span className="font-bold">{formatSaudiRiyal(pricingCalc.taxableBaseSar)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#707070]">ضريبة القيمة المضافة (15%):</span>
                <span className="font-bold">{formatSaudiRiyal(pricingCalc.vatAmountSar)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#707070]">رسوم تفويض/حكومية غير خاضعة للضريبة:</span>
                <span className="font-bold">{formatSaudiRiyal(pricingCalc.nonTaxableGovFeesSar)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#707070]">عمولة بوابة السداد المحتسبة على المكتب:</span>
                <span className="font-bold">{formatSaudiRiyal(pricingCalc.paymentGatewayFeeSar)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#707070]">تكلفة الوكيل الخارجي بالريال (سعر 3.75):</span>
                <span className="font-bold">{formatSaudiRiyal(pricingCalc.agentCostSar)}</span>
              </div>
              <div className="border-t border-[#e0e0e0] pt-2 flex justify-between text-sm">
                <span className="font-bold">الصافي المستحق على العميل:</span>
                <span className="font-bold">{formatSaudiRiyal(pricingCalc.netPayableByClientSar)}</span>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-[#707070]">صافي ربح العقد المتوقع بعد التكاليف:</span>
                <span className="font-bold">{formatSaudiRiyal(pricingCalc.expectedNetProfitSar)}</span>
              </div>
              <div className="bg-[#f3f3f3] rounded-[16px] p-2.5 text-[11px] font-semibold text-[#141414]">
                التفقيط الآلي للسندات والعقود: {pricingCalc.tafqeetAr}
              </div>
            </div>

            <div className="flex items-center justify-between bg-[#ffffff] border border-[#e0e0e0] rounded-[16px] p-3 text-xs">
              <span className="font-semibold">سياسة إثبات الإيراد المحاسبي:</span>
              <button
                type="button"
                onClick={() => {
                  const nextMode =
                    store.finConfig.revenueRecognitionMode === 'deferred_revenue'
                      ? 'direct_revenue'
                      : 'deferred_revenue';
                  persistStore((prev) => ({
                    ...prev,
                    finConfig: { ...prev.finConfig, revenueRecognitionMode: nextMode },
                  }));
                  notify(
                    nextMode === 'deferred_revenue'
                      ? 'تم تفعيل نمط الإيرادات المؤجلة (تُحول لإيراد محقق عند الوصول).'
                      : 'تم تفعيل نمط إثبات الإيراد المباشر عند توقيع العقد.'
                  );
                }}
                className="px-3.5 py-1.5 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold cursor-pointer"
              >
                {store.finConfig.revenueRecognitionMode === 'deferred_revenue'
                  ? 'إيرادات غير مستحقة (مؤجلة لحين الوصول)'
                  : 'إيرادات مباشرة فور التعاقد'}
              </button>
            </div>
          </section>
        </div>
      )}

      {/* =====================================================================
       * TAB 2: 11-STAGE GRANULAR FOLLOW-UP, STALE RADAR & AGENT ALTERNATIVES
       * =================================================================== */}
      {activeTab === 'granular-followup' && (
        <div className="space-y-6">
          <section className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-[#141414]">
                  مصفوفة المتابعة الخارجية الدقيقة (11 مرحلة شاملة TESDA و OWWA و Go Signal)
                </h2>
                <p className="text-xs text-[#707070]">
                  تشمل رادار العقود المتوقفة (10-20، 21-30، 31-40، +41 يوماً)، جرعتي اللقاح، تأشيرة التأهيل الشامل، وعميل نقل الكفالة.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleSyncContractsToFollowup()}
                className="h-10 px-4 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>مزامنة العقود السارية للمتابعة</span>
              </button>
            </div>

            {/* New Follow-up Row */}
            <div className="grid grid-cols-2 md:grid-cols-6 gap-2.5 bg-[#f3f3f3] p-4 rounded-[24px]">
              <input
                value={fuContractNo}
                onChange={(e) => setFuContractNo(e.target.value)}
                placeholder="رقم العقد الداخلي"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
              <input
                value={fuPlatformNo}
                onChange={(e) => setFuPlatformNo(e.target.value)}
                placeholder="رقم عقد التوثيق"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
              <input
                value={fuClientName}
                onChange={(e) => setFuClientName(e.target.value)}
                placeholder="اسم العميل"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
              <input
                value={fuClientPhone}
                onChange={(e) => setFuClientPhone(e.target.value)}
                placeholder="جوال العميل"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
              <input
                value={fuWorkerName}
                onChange={(e) => setFuWorkerName(e.target.value)}
                placeholder="اسم العاملة"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
              <select
                value={fuNationality}
                onChange={(e) => setFuNationality(e.target.value)}
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#141414]"
              >
                <option value="الفلبين">الفلبين (تفعيل TESDA + OWWA)</option>
                <option value="أثيوبيا">أثيوبيا</option>
                <option value="أوغندا">أوغندا</option>
                <option value="كينيا">كينيا</option>
                <option value="بنجلادش">بنجلادش</option>
                <option value="الهند">الهند</option>
              </select>
              <input
                value={fuPassport}
                onChange={(e) => setFuPassport(e.target.value)}
                placeholder="رقم الجواز"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
              <input
                value={fuAgentName}
                onChange={(e) => setFuAgentName(e.target.value)}
                placeholder="الوكيل الخارجي"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
              <input
                value={fuVisaNo}
                onChange={(e) => setFuVisaNo(e.target.value)}
                placeholder="رقم التأشيرة"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
              <input
                value={fuVisaHijri}
                onChange={(e) => setFuVisaHijri(e.target.value)}
                placeholder="تاريخ التأشيرة هجري"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
              <input
                value={fuTransferClient}
                onChange={(e) => setFuTransferClient(e.target.value)}
                placeholder="عميل نقل الكفالة (اختياري)"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
              <label className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={fuRehabVisa}
                  onChange={(e) => setFuRehabVisa(e.target.checked)}
                />
                <span>تأشيرة تأهيل شامل</span>
              </label>
              <div className="col-span-2 md:col-span-6 flex justify-end">
                <button
                  type="button"
                  onClick={handleAddFollowupRecord}
                  className="h-10 px-5 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>إدراج العقد في جدول المتابعة الدقيقة</span>
                </button>
              </div>
            </div>

            {/* 4-Tier Stale Radar Filter */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-[#707070]">رادار عدم إكمال المتابعة:</span>
              {(
                [
                  { id: 'ALL', label: 'جميع العقود' },
                  { id: 'blue_10_20', label: '10-20 يوماً بدون تحديث' },
                  { id: 'green_21_30', label: '21-30 يوماً' },
                  { id: 'yellow_31_40', label: '31-40 يوماً' },
                  { id: 'red_41_plus', label: '+41 يوماً (توقف حرج)' },
                ] as Array<{ id: 'ALL' | StaleFollowupTier; label: string }>
              ).map((tier) => (
                <button
                  key={tier.id}
                  type="button"
                  onClick={() => setStaleFilter(tier.id)}
                  className={`px-3.5 py-1.5 rounded-full text-[11px] font-bold cursor-pointer ${
                    staleFilter === tier.id
                      ? 'bg-[#141414] text-[#ffffff]'
                      : 'bg-[#f3f3f3] text-[#707070] hover:text-[#141414]'
                  }`}
                >
                  {tier.label}
                </button>
              ))}
            </div>

            {/* Follow-up Cards */}
            <div className="space-y-3">
              {filteredFollowups.length === 0 ? (
                <div className="bg-[#f3f3f3] rounded-[24px] p-6 text-center text-xs text-[#707070]">
                  لا توجد عقود مطابقة لفلتر المتابعة الحالي. اضغط "مزامنة العقود السارية للمتابعة" أو أدرج عقداً أعلاه.
                </div>
              ) : (
                filteredFollowups.map((rec) => {
                  const applicable = getApplicableMilestonesForNationality(rec.nationality);
                  const daysSince = Math.max(
                    0,
                    Math.floor((Date.now() - new Date(rec.lastUpdatedAt).getTime()) / 86_400_000)
                  );
                  const staleInfo = classifyStaleFollowupDays(daysSince);
                  return (
                    <div
                      key={rec.id}
                      className="border border-[#e0e0e0] rounded-[24px] p-4 bg-[#ffffff] space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-bold text-sm">{rec.contractNumber}</span>
                          <span className="text-xs text-[#707070] mx-2">
                            | العميل: {rec.clientName} ({rec.clientPhone}) | العاملة: {rec.workerName} ({rec.nationality}) | الوكيل: {rec.agentName}
                          </span>
                          {rec.sponsorshipTransferClientName && (
                            <span className="px-2.5 py-0.5 rounded-full bg-[#f3f3f3] text-[11px] font-bold">
                              نقل كفالة إلى: {rec.sponsorshipTransferClientName}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-3 py-1 rounded-full bg-[#f3f3f3] text-[11px] font-bold">
                            {staleInfo.labelAr}
                          </span>
                          <button
                            type="button"
                            onClick={() => toggleFollowupFlag(rec.id, 'goSignal')}
                            className={`px-3 py-1 rounded-full text-[11px] font-bold cursor-pointer ${
                              rec.goSignal
                                ? 'bg-[#141414] text-[#ffffff]'
                                : 'bg-[#f3f3f3] text-[#707070]'
                            }`}
                          >
                            Go Signal: {rec.goSignal ? 'معتمد للسفر' : 'معلق'}
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleFollowupFlag(rec.id, 'vaccineDose1')}
                            className={`px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer ${
                              rec.vaccineDose1 ? 'bg-[#141414] text-[#ffffff]' : 'bg-[#f3f3f3] text-[#707070]'
                            }`}
                          >
                            جرعة 1
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleFollowupFlag(rec.id, 'vaccineDose2')}
                            className={`px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer ${
                              rec.vaccineDose2 ? 'bg-[#141414] text-[#ffffff]' : 'bg-[#f3f3f3] text-[#707070]'
                            }`}
                          >
                            جرعة 2
                          </button>
                          {rec.comprehensiveRehabVisa && (
                            <span className="px-2.5 py-1 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold">
                              تأهيل شامل
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {applicable.map((mKey) => {
                          const done = Boolean(rec.milestones[mKey]?.done);
                          return (
                            <button
                              key={mKey}
                              type="button"
                              onClick={() => toggleMilestone(rec.id, mKey)}
                              className={`px-3 py-1.5 rounded-full text-[11px] font-bold transition-colors cursor-pointer ${
                                done
                                  ? 'bg-[#141414] text-[#ffffff]'
                                  : 'bg-[#f3f3f3] text-[#707070] hover:text-[#141414]'
                              }`}
                            >
                              {done ? '[مكتمل] ' : ''}
                              {GRANULAR_MILESTONE_LABELS_AR[mKey]}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* Bulk Milestone Updater & Agent Alternatives */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-[24px] p-6 space-y-3">
              <h3 className="text-base font-bold">التحديث الجماعي لمراحل المتابعة (CSV / لصق مباشر)</h3>
              <p className="text-xs text-[#707070]">
                أدخل كل عقد في سطر بصيغة: <code>رقم_العقد,رمز_المرحلة</code> مثل <code>SAF-2026-101,tesda_cert</code> أو <code>SAF-2026-101,visa_stamped</code>.
              </p>
              <textarea
                rows={4}
                value={bulkFollowupText}
                onChange={(e) => setBulkFollowupText(e.target.value)}
                placeholder="SAF-2026-1041,embassy_contract&#10;SAF-2026-1041,tesda_cert"
                className="w-full p-3 rounded-[16px] bg-[#ffffff] text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
              <button
                type="button"
                onClick={handleBulkFollowupPaste}
                className="h-10 px-5 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold cursor-pointer"
              >
                تنفيذ التحديث الجماعي للمراحل
              </button>
            </section>

            <section className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-6 space-y-3">
              <h3 className="text-base font-bold">سجل بدائل الوكلاء الخارجيين (Agent Alternatives)</h3>
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={altContractNo}
                  onChange={(e) => setAltContractNo(e.target.value)}
                  placeholder="رقم العقد الأصلي"
                  className="h-9 px-3 rounded-[16px] bg-[#f0f0f0] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#141414]"
                />
                <input
                  value={altClientName}
                  onChange={(e) => setAltClientName(e.target.value)}
                  placeholder="اسم العميل"
                  className="h-9 px-3 rounded-[16px] bg-[#f0f0f0] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#141414]"
                />
                <input
                  value={altOldWorker}
                  onChange={(e) => setAltOldWorker(e.target.value)}
                  placeholder="العاملة المعتذرة/المرجعة"
                  className="h-9 px-3 rounded-[16px] bg-[#f0f0f0] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#141414]"
                />
                <input
                  value={altNewWorker}
                  onChange={(e) => setAltNewWorker(e.target.value)}
                  placeholder="العاملة البديلة"
                  className="h-9 px-3 rounded-[16px] bg-[#f0f0f0] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#141414]"
                />
              </div>
              <button
                type="button"
                onClick={handleAddAlternative}
                className="h-9 px-4 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold cursor-pointer"
              >
                تسجيل بديل وكيل خارجي
              </button>
              <div className="space-y-2 max-h-44 overflow-y-auto">
                {store.agentAlternatives.map((alt) => (
                  <div
                    key={alt.id}
                    className="bg-[#f3f3f3] rounded-[16px] p-2.5 text-xs flex items-center justify-between"
                  >
                    <div>
                      <strong>{alt.originalContractNumber}</strong> — {alt.clientName} (البديل: {alt.replacementWorkerName})
                    </div>
                    <span className="px-2.5 py-0.5 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-[11px] font-bold">
                      {alt.statusAr}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* =====================================================================
       * TAB 3: AGENT TRANSMITTALS (إرساليات العقود للوكلاء)
       * =================================================================== */}
      {activeTab === 'agent-transmittals' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-5 bg-[#f3f3f3] border border-[#e0e0e0] rounded-[24px] p-6 space-y-4">
            <h2 className="text-lg font-bold">إنشاء دفعة إرسالية عقود جديدة للوكيل (Transmittal)</h2>
            <div className="space-y-3">
              <input
                value={trnAgentName}
                onChange={(e) => setTrnAgentName(e.target.value)}
                placeholder="اسم الوكيل الخارجي"
                className="w-full h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
              <input
                value={trnAgentEmail}
                onChange={(e) => setTrnAgentEmail(e.target.value)}
                placeholder="البريد الإلكتروني الرسمي للوكيل"
                className="w-full h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
              <input
                value={trnNationality}
                onChange={(e) => setTrnNationality(e.target.value)}
                placeholder="الدولة / الجنسية"
                className="w-full h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
              <textarea
                rows={3}
                value={trnContractsCsv}
                onChange={(e) => setTrnContractsCsv(e.target.value)}
                placeholder="أرقام العقود مفصولة بفاصلة"
                className="w-full p-3 rounded-[16px] bg-[#ffffff] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
              <input
                value={trnNotes}
                onChange={(e) => setTrnNotes(e.target.value)}
                placeholder="توجيهات وملاحظات الإرسالية"
                className="w-full h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#141414]"
              />
              <button
                type="button"
                onClick={handleCreateTransmittal}
                className="w-full h-11 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span>إصدار الإرسالية وتوثيق الإرسال البريدي للوكيل</span>
              </button>
            </div>
          </section>

          <section className="lg:col-span-7 bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-6 space-y-4">
            <h2 className="text-lg font-bold">سجل الإرساليات الصادرة وكشوف الوكلاء ({store.transmittals.length})</h2>
            {store.transmittals.length === 0 ? (
              <div className="bg-[#f3f3f3] rounded-[24px] p-6 text-center text-xs text-[#707070]">
                لم يتم إصدار إرساليات بعد لهذه الشركة. أنشئ أول دفعة إرسالية من النموذج الجانبي.
              </div>
            ) : (
              <div className="space-y-3">
                {store.transmittals.map((b) => (
                  <div
                    key={b.id}
                    className="border border-[#e0e0e0] rounded-[24px] p-4 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <div className="font-bold text-sm">
                        {b.transmittalNumber} — {b.agentName} ({b.nationality})
                      </div>
                      <div className="text-xs text-[#707070] mt-0.5">
                        عدد العقود المرسلة: <strong>{b.sentCount}</strong> | العقود: {b.contractNumbers.join(' ، ')}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handlePrintTransmittal(b)}
                      className="h-9 px-4 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>طباعة كشف Transmittal</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* =====================================================================
       * TAB 4: 19-SECTION CONTRACT DOSSIER, 9 FORMS & CUSTOMER CV LINK
       * =================================================================== */}
      {activeTab === 'contract-19-dossier' && (
        <div className="space-y-6">
          <section className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-[24px] p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold">ملف العقد الشامل (19 قسماً) + النماذج الرسمية الـ 9 + رابط اختيار السيرة</h2>
                <p className="text-xs text-[#707070]">
                  عدّل بيانات العقد أدناه لتعبئة كافة النماذج التسعة (بما فيها عقد السفارة الفلبينية وإقرار السن وإلغاء التأشيرة) وإصدار رابط اختيار العمالة للعميل.
                </p>
              </div>
              <button
                type="button"
                onClick={handleIssueSelectionLink}
                className="h-10 px-5 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>توليد رابط اختيار العمالة للعميل</span>
              </button>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5">
              <input
                value={dosContractNo}
                onChange={(e) => setDosContractNo(e.target.value)}
                placeholder="رقم العقد"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <input
                value={dosClientName}
                onChange={(e) => setDosClientName(e.target.value)}
                placeholder="اسم صاحب العمل"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <input
                value={dosClientNatId}
                onChange={(e) => setDosClientNatId(e.target.value)}
                placeholder="رقم الهوية"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <input
                value={dosClientPhone}
                onChange={(e) => setDosClientPhone(e.target.value)}
                placeholder="جوال العميل"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <input
                value={dosWorkerName}
                onChange={(e) => setDosWorkerName(e.target.value)}
                placeholder="اسم العاملة"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <input
                value={dosPassport}
                onChange={(e) => setDosPassport(e.target.value)}
                placeholder="رقم الجواز"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <input
                value={dosNationality}
                onChange={(e) => setDosNationality(e.target.value)}
                placeholder="الجنسية"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <input
                type="number"
                value={dosWorkerSalary}
                onChange={(e) => setDosWorkerSalary(Number(e.target.value))}
                placeholder="راتب العاملة"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <input
                type="number"
                value={dosTotalSar}
                onChange={(e) => setDosTotalSar(Number(e.target.value))}
                placeholder="إجمالي العقد"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <div className="flex items-center gap-3 px-3 bg-[#ffffff] rounded-[16px] text-[11px] font-bold">
                <label className="flex items-center gap-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={dosHideSalary}
                    onChange={(e) => setDosHideSalary(e.target.checked)}
                  />
                  <span>إخفاء الراتب بالرابط</span>
                </label>
                <label className="flex items-center gap-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={dosHideContact}
                    onChange={(e) => setDosHideContact(e.target.checked)}
                  />
                  <span>إخفاء الهاتف</span>
                </label>
              </div>
            </div>

            {/* Active Selection Links */}
            {store.selectionLinks.length > 0 && (
              <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[20px] p-4 space-y-2">
                <div className="text-xs font-bold">روابط اختيار السيرة الذاتية الصادرة للعملاء:</div>
                {store.selectionLinks.slice(0, 4).map((lnk) => {
                  const fullUrl =
                    typeof window !== 'undefined'
                      ? `${window.location.origin}/select-worker?select_worker=${lnk.token}`
                      : `/select-worker?select_worker=${lnk.token}`;
                  return (
                    <div
                      key={lnk.token}
                      className="flex flex-wrap items-center justify-between gap-2 bg-[#f3f3f3] rounded-[16px] px-3 py-2 text-xs"
                    >
                      <div>
                        <strong>{lnk.contractNumber}</strong> — {lnk.clientName} | الحالة:{' '}
                        <strong>
                          {lnk.selectedWorkerName
                            ? `تم اختيار (${lnk.selectedWorkerName})`
                            : 'بانتظار اختيار العميل'}
                        </strong>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (typeof navigator !== 'undefined' && navigator.clipboard) {
                              void navigator.clipboard.writeText(fullUrl);
                              notify('تم نسخ رابط اختيار السيرة الذاتية لإرساله للعميل.');
                            }
                          }}
                          className="px-3 py-1 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Copy className="w-3 h-3" />
                          <span>نسخ الرابط</span>
                        </button>
                        <a
                          href={fullUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="px-3 py-1 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold inline-flex items-center gap-1"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>معاينة البوابة</span>
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* 9 Official Printable Forms Grid */}
          <section className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-6 space-y-4">
            <h3 className="text-base font-bold">حزمة النماذج والمستندات التعاقدية الرسمية الـ 9 (جاهزة للطباعة الفورية)</h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {OFFICIAL_CONTRACT_FORMS_9.map((frm) => (
                <div
                  key={frm.key}
                  className="border border-[#e0e0e0] rounded-[20px] p-4 bg-[#f3f3f3] flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="text-[11px] font-bold text-[#707070]">{frm.code}</div>
                    <div className="text-sm font-bold text-[#141414] mt-0.5">{frm.titleAr}</div>
                    <p className="text-xs text-[#707070] mt-1">{frm.descriptionAr}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handlePrintOfficialForm9(frm.key)}
                    className="h-9 px-4 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>معاينة وطباعة النموذج</span>
                  </button>
                </div>
              ))}
            </div>
          </section>

          {/* Calls, Credit/Debit Notes, Expenses & Chronological Audit Trail */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <section className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5 space-y-3">
              <h4 className="text-sm font-bold">سجل مكالمات وتواصل العقد</h4>
              <div className="flex gap-2">
                <input
                  value={newCallNote}
                  onChange={(e) => setNewCallNote(e.target.value)}
                  placeholder="ملخص المكالمة مع العميل أو الوكيل"
                  className="flex-1 h-9 px-3 rounded-[16px] bg-[#f0f0f0] text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newCallNote.trim()) return;
                    updateActiveDossier((cur) => ({
                      ...cur,
                      calls: [
                        {
                          id: `c-${Date.now()}`,
                          date: new Date().toISOString().slice(0, 10),
                          summary: newCallNote.trim(),
                          actor: currentUserName,
                        },
                        ...cur.calls,
                      ],
                      auditTrail: [
                        {
                          id: `a-${Date.now()}`,
                          timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
                          action: `توثيق مكالمة: ${newCallNote.trim()}`,
                          actor: currentUserName,
                        },
                        ...cur.auditTrail,
                      ],
                    }));
                    setNewCallNote('');
                  }}
                  className="px-4 h-9 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold cursor-pointer"
                >
                  حفظ
                </button>
              </div>
              <div className="space-y-1.5 text-xs">
                {activeDossierLog.calls.map((c) => (
                  <div key={c.id} className="bg-[#f3f3f3] rounded-[14px] p-2.5">
                    <strong>{c.date}:</strong> {c.summary} ({c.actor})
                  </div>
                ))}
              </div>
            </section>

            <section className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5 space-y-3">
              <h4 className="text-sm font-bold">إشعارات دائنة/مدينة ومصاريف العقد الخاصة</h4>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={newFinNoteKind}
                  onChange={(e) => setNewFinNoteKind(e.target.value as 'إشعار دائن' | 'إشعار مدين')}
                  className="h-9 px-2 rounded-[16px] bg-[#f0f0f0] text-xs font-bold"
                >
                  <option value="إشعار دائن">إشعار دائن</option>
                  <option value="إشعار مدين">إشعار مدين</option>
                </select>
                <input
                  type="number"
                  value={newFinNoteAmount}
                  onChange={(e) => setNewFinNoteAmount(Number(e.target.value))}
                  className="h-9 px-3 rounded-[16px] bg-[#f0f0f0] text-xs font-bold"
                />
                <input
                  value={newFinNoteReason}
                  onChange={(e) => setNewFinNoteReason(e.target.value)}
                  placeholder="البيان المحاسبي للإشعار"
                  className="col-span-2 h-9 px-3 rounded-[16px] bg-[#f0f0f0] text-xs"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  updateActiveDossier((cur) => ({
                    ...cur,
                    notes: [
                      {
                        id: `n-${Date.now()}`,
                        kind: newFinNoteKind,
                        amountSar: newFinNoteAmount,
                        reason: newFinNoteReason.trim() || 'تسوية على العقد',
                        date: new Date().toISOString().slice(0, 10),
                      },
                      ...cur.notes,
                    ],
                  }));
                  setNewFinNoteReason('');
                  notify('تم قيد الإشعار المالي في ملف العقد.');
                }}
                className="h-9 px-4 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold cursor-pointer"
              >
                إضافة إشعار مالي
              </button>

              <div className="pt-2 border-t border-[#e0e0e0] flex gap-2">
                <input
                  value={newExpenseTitle}
                  onChange={(e) => setNewExpenseTitle(e.target.value)}
                  placeholder="مصروف خاص (فحص/نقل)"
                  className="flex-1 h-9 px-3 rounded-[16px] bg-[#f0f0f0] text-xs"
                />
                <input
                  type="number"
                  value={newExpenseAmount}
                  onChange={(e) => setNewExpenseAmount(Number(e.target.value))}
                  className="w-24 h-9 px-2 rounded-[16px] bg-[#f0f0f0] text-xs font-bold"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newExpenseTitle.trim()) return;
                    updateActiveDossier((cur) => ({
                      ...cur,
                      expenses: [
                        {
                          id: `ex-${Date.now()}`,
                          title: newExpenseTitle.trim(),
                          amountSar: newExpenseAmount,
                          date: new Date().toISOString().slice(0, 10),
                        },
                        ...cur.expenses,
                      ],
                    }));
                    setNewExpenseTitle('');
                  }}
                  className="px-3 h-9 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold cursor-pointer"
                >
                  قيد
                </button>
              </div>
              <div className="space-y-1 text-xs">
                {activeDossierLog.notes.map((n) => (
                  <div key={n.id} className="bg-[#f3f3f3] rounded-[12px] px-2.5 py-1.5">
                    <strong>{n.kind}:</strong> {formatSaudiRiyal(n.amountSar)} — {n.reason}
                  </div>
                ))}
                {activeDossierLog.expenses.map((ex) => (
                  <div key={ex.id} className="bg-[#f3f3f3] rounded-[12px] px-2.5 py-1.5">
                    <strong>مصروف عقد:</strong> {ex.title} ({formatSaudiRiyal(ex.amountSar)})
                  </div>
                ))}
              </div>
            </section>

            <section className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-[24px] p-5 space-y-3">
              <h4 className="text-sm font-bold">سجل الحركات الزمني للعقد (Audit Trail)</h4>
              <div className="space-y-2 max-h-64 overflow-y-auto text-xs">
                {activeDossierLog.auditTrail.map((a) => (
                  <div key={a.id} className="bg-[#ffffff] border border-[#e0e0e0] rounded-[14px] p-2.5">
                    <div className="font-bold">{a.action}</div>
                    <div className="text-[11px] text-[#707070]">
                      {a.timestamp} — بواسطة: {a.actor}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* =====================================================================
       * TAB 5: MUSTACHE TEMPLATE EDITOR & CUSTOM REPORT BUILDER
       * =================================================================== */}
      {activeTab === 'templates-and-reports' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          {/* Dynamic Mustache Template Editor */}
          <section className="xl:col-span-7 bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold">محرّر قوالب العقود والملاحق الديناميكي ({'{{Mustache}}'})</h2>
                <p className="text-xs text-[#707070]">
                  انقر على أي وسم متغير لإدراجه داخل نص القالب مع معاينة فورية وطباعة رسمية.
                </p>
              </div>
              <FileText className="w-5 h-5 text-[#141414]" />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <input
                value={tplTitleAr}
                onChange={(e) => setTplTitleAr(e.target.value)}
                placeholder="عنوان القالب"
                className="md:col-span-2 h-10 px-3 rounded-[16px] bg-[#f0f0f0] text-xs font-bold"
              />
              <select
                value={tplScope}
                onChange={(e) => setTplScope(e.target.value as 'التوسط' | 'التشغيل' | 'نقل الخدمات' | 'عام')}
                className="h-10 px-3 rounded-[16px] bg-[#f0f0f0] text-xs font-bold"
              >
                <option value="التشغيل">عقود التشغيل</option>
                <option value="التوسط">عقود التوسط</option>
                <option value="نقل الخدمات">نقل الخدمات</option>
                <option value="عام">نماذج عامة</option>
              </select>
            </div>

            <div className="space-y-2 bg-[#f3f3f3] p-3.5 rounded-[20px]">
              {MUSTACHE_MERGE_TAG_GROUPS.map((grp) => (
                <div key={grp.categoryAr} className="space-y-1">
                  <div className="text-[11px] font-bold text-[#707070]">{grp.categoryAr}:</div>
                  <div className="flex flex-wrap gap-1.5">
                    {grp.tags.map((tg) => (
                      <button
                        key={tg.token}
                        type="button"
                        onClick={() => setTplBody((prev) => `${prev} ${tg.token}`)}
                        className="px-2.5 py-1 rounded-full bg-[#ffffff] border border-[#e0e0e0] hover:bg-[#141414] hover:text-[#ffffff] text-[11px] font-semibold cursor-pointer transition-colors"
                      >
                        {tg.labelAr} <span className="font-mono">{tg.token}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <textarea
              rows={5}
              value={tplBody}
              onChange={(e) => setTplBody(e.target.value)}
              className="w-full p-4 rounded-[16px] bg-[#f0f0f0] text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#141414]"
            />

            <div className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-[20px] p-4 space-y-1.5">
              <div className="text-[11px] font-bold text-[#707070]">المعاينة الحية بعد تعويض المتغيرات والتفقيط:</div>
              <p className="text-xs leading-relaxed font-semibold text-[#141414]">{renderedMustachePreview}</p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleSaveTemplate}
                className="h-10 px-5 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold cursor-pointer"
              >
                حفظ القالب الديناميكي
              </button>
              <button
                type="button"
                onClick={() =>
                  openCleanPrintDocument(
                    tplTitleAr,
                    `<div class="hdr"><h2>${SUBSIDIARY_META[selectedSub].nameAr}</h2><div>${new Date().toISOString().slice(0, 10)}</div></div>
                     <h3>${tplTitleAr}</h3>
                     <div class="box"><p>${renderedMustachePreview}</p></div>`
                  )
                }
                className="h-10 px-5 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>طباعة المستند المدمج</span>
              </button>
            </div>
          </section>

          {/* Custom Report Builder */}
          <section className="xl:col-span-5 bg-[#f3f3f3] border border-[#e0e0e0] rounded-[24px] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold">منشئ التقارير المخصصة (Custom Report Builder)</h2>
                <p className="text-xs text-[#707070]">
                  اختر الأعمدة المطلوبة واحفظ تعريف التقرير وصدّره فوراً بصيغة Excel CSV.
                </p>
              </div>
              <FileSpreadsheet className="w-5 h-5 text-[#141414]" />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              <input
                value={repTitleAr}
                onChange={(e) => setRepTitleAr(e.target.value)}
                placeholder="اسم التقرير المخصص"
                className="md:col-span-2 h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <select
                value={repScope}
                onChange={(e) => setRepScope(e.target.value as 'التوسط' | 'التشغيل' | 'المحاسبة')}
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              >
                <option value="التوسط">قسم التوسط</option>
                <option value="التشغيل">قسم التشغيل</option>
                <option value="المحاسبة">قسم المحاسبة</option>
              </select>
            </div>

            <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[20px] p-4 max-h-64 overflow-y-auto">
              <div className="text-[11px] font-bold text-[#707070] mb-2">
                الأعمدة المتاحة ({selectedCols.length} محددة من {REPORT_BUILDER_AVAILABLE_COLUMNS.length}):
              </div>
              <div className="flex flex-wrap gap-1.5">
                {REPORT_BUILDER_AVAILABLE_COLUMNS.map((col) => {
                  const active = selectedCols.includes(col.key);
                  return (
                    <button
                      key={col.key}
                      type="button"
                      onClick={() => toggleReportColumn(col.key)}
                      className={`px-3 py-1.5 rounded-full text-[11px] font-bold cursor-pointer ${
                        active
                          ? 'bg-[#141414] text-[#ffffff]'
                          : 'bg-[#f3f3f3] text-[#707070] hover:text-[#141414]'
                      }`}
                    >
                      {col.labelAr}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={handleSaveAndExportCustomReport}
              className="w-full h-11 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>حفظ تعريف التقرير وتصدير ملف Excel CSV</span>
            </button>

            <div className="space-y-1.5 text-xs">
              <div className="font-bold text-[#707070]">التقارير المحفوظة ({store.customReports.length}):</div>
              {store.customReports.slice(0, 4).map((r) => (
                <div
                  key={r.id}
                  className="bg-[#ffffff] border border-[#e0e0e0] rounded-[14px] px-3 py-2 flex items-center justify-between"
                >
                  <span className="font-bold">{r.reportTitleAr}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setRepTitleAr(r.reportTitleAr);
                      setSelectedCols(r.selectedColumns);
                      notify(`تم تحميل أعمدة (${r.reportTitleAr}).`);
                    }}
                    className="px-3 py-1 rounded-full bg-[#f3f3f3] text-[11px] font-bold cursor-pointer"
                  >
                    استدعاء
                  </button>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* =====================================================================
       * TAB 6: WARRANTY (90 DAYS), QUALITY 10/10 & DUAL-STAGE REFUND APPROVAL
       * =================================================================== */}
      {activeTab === 'warranty-quality-penalties' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            {/* 90-Day Advanced Warranty Operations */}
            <section className="xl:col-span-6 bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-bold">إدارة عقود الضمان (90 يوماً) وتمديد الضمان والتغيب</h2>
                  <p className="text-xs text-[#707070]">
                    عمليات ما بعد الوصول: تمديد الضمان، استلام العاملة من العميل، وتوثيق بلاغ التغيب.
                  </p>
                </div>
                <ShieldCheck className="w-5 h-5 text-[#141414]" />
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-2 bg-[#f3f3f3] p-3.5 rounded-[20px]">
                <input
                  value={warContractNo}
                  onChange={(e) => setWarContractNo(e.target.value)}
                  placeholder="رقم العقد"
                  className="h-9 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
                />
                <input
                  value={warClientName}
                  onChange={(e) => setWarClientName(e.target.value)}
                  placeholder="اسم العميل"
                  className="h-9 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
                />
                <input
                  value={warWorkerName}
                  onChange={(e) => setWarWorkerName(e.target.value)}
                  placeholder="اسم العاملة"
                  className="h-9 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
                />
                <input
                  type="date"
                  value={warArrivalDate}
                  onChange={(e) => setWarArrivalDate(e.target.value)}
                  className="h-9 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
                />
                <div className="col-span-2 md:col-span-4 flex justify-end">
                  <button
                    type="button"
                    onClick={handleAddWarrantyContract}
                    className="h-9 px-4 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold cursor-pointer"
                  >
                    إدراج عقد في مراقبة الضمان (90 يوماً)
                  </button>
                </div>
              </div>

              <div className="space-y-2.5">
                {store.warranties.length === 0 ? (
                  <div className="bg-[#f3f3f3] rounded-[18px] p-4 text-xs text-[#707070] text-center">
                    أدرج عقد ضمان أعلاه لتنفيذ إجراءات التمديد أو الاستلام أو بلاغ التغيب.
                  </div>
                ) : (
                  store.warranties.map((w) => (
                    <div key={w.id} className="border border-[#e0e0e0] rounded-[20px] p-4 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-bold">
                          {w.contractNumber} — {w.clientName} | العاملة: {w.workerName} | ينتهي: {w.warrantyEndDate}
                        </div>
                        <span className="px-3 py-1 rounded-full bg-[#f3f3f3] text-[11px] font-bold">
                          {w.status}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => executeWarrantyAction(w.id, 'extend_warranty')}
                          className="px-3 py-1.5 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold cursor-pointer"
                        >
                          تمديد الضمان (+30 يوماً)
                        </button>
                        <button
                          type="button"
                          onClick={() => executeWarrantyAction(w.id, 'receive_worker_from_client')}
                          className="px-3 py-1.5 rounded-full bg-[#f3f3f3] hover:bg-[#141414] hover:text-[#ffffff] text-[11px] font-bold cursor-pointer"
                        >
                          استلام العاملة من العميل
                        </button>
                        <button
                          type="button"
                          onClick={() => executeWarrantyAction(w.id, 'report_worker_absconding')}
                          className="px-3 py-1.5 rounded-full bg-[#f3f3f3] hover:bg-[#141414] hover:text-[#ffffff] text-[11px] font-bold cursor-pointer"
                        >
                          توثيق بلاغ تغيب
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>

            {/* Contract Quality Scorecard 10/10 + 10/10 */}
            <section className="xl:col-span-6 bg-[#f3f3f3] border border-[#e0e0e0] rounded-[24px] p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-bold">بطاقة تقييم جودة العقد القياسية (الكفاءة 10/10 والفاعلية 10/10)</h2>
                  <p className="text-xs text-[#707070]">
                    تقييم آلي لمعايير سرعة الإنجاز، ضبط الجودة الداخلي، نسب التكاليف، ورضا العميل والعاملة.
                  </p>
                </div>
                <span className="px-3.5 py-1.5 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold">
                  النتيجة الكلية: {qualityScorecard.overallPercent}%
                </span>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-[#707070]">مدة التنفيذ (أيام)</label>
                  <input
                    type="number"
                    value={qExecDays}
                    onChange={(e) => setQExecDays(Number(e.target.value))}
                    className="w-full h-9 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#707070]">عدم مطابقة داخلي</label>
                  <input
                    type="number"
                    value={qNonConf}
                    onChange={(e) => setQNonConf(Number(e.target.value))}
                    className="w-full h-9 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#707070]">تكاليف غير مباشرة %</label>
                  <input
                    type="number"
                    value={qIndirectCostPct}
                    onChange={(e) => setQIndirectCostPct(Number(e.target.value))}
                    className="w-full h-9 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#707070]">عدد الشكاوى</label>
                  <input
                    type="number"
                    value={qComplaints}
                    onChange={(e) => setQComplaints(Number(e.target.value))}
                    className="w-full h-9 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#707070]">التكاليف المباشرة %</label>
                  <input
                    type="number"
                    value={qDirectCostPct}
                    onChange={(e) => setQDirectCostPct(Number(e.target.value))}
                    className="w-full h-9 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#707070]">رضا العميل %</label>
                  <input
                    type="number"
                    value={qClientSat}
                    onChange={(e) => setQClientSat(Number(e.target.value))}
                    className="w-full h-9 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#707070]">رضا العاملة %</label>
                  <input
                    type="number"
                    value={qWorkerSat}
                    onChange={(e) => setQWorkerSat(Number(e.target.value))}
                    className="w-full h-9 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
                  />
                </div>
                <div className="bg-[#ffffff] rounded-[16px] px-3 py-1.5 flex flex-col justify-center text-xs font-bold">
                  <span>الكفاءة: {qualityScorecard.efficiencyScore10}/10</span>
                  <span>الفاعلية: {qualityScorecard.effectivenessScore10}/10</span>
                </div>
              </div>

              <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[20px] p-3.5 space-y-1.5 text-xs">
                {qualityScorecard.criteria.map((c) => (
                  <div key={c.labelAr} className="flex items-center justify-between py-1 border-b border-[#f0f0f0] last:border-none">
                    <span>
                      <strong>[{c.group}]</strong> {c.labelAr}
                    </span>
                    <span className="font-bold">
                      {c.score} / {c.maxScore} {c.passed ? '[مطابق]' : '[غير محقق]'}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* Delay & Cancellation Penalty + Dual-Stage Refund Approval */}
          <section className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold">
                  حاسبة غرامات التأخير والإلغاء (إعفاء أقل من 6 أيام) وتعميد طلبات الاسترجاع المالي
                </h2>
                <p className="text-xs text-[#707070]">
                  دورة موافقة ثنائية: رفع طلب الاسترجاع من العمليات ثم تعميد الصرف البنكي من الإدارة المالية.
                </p>
              </div>
              <ClipboardCheck className="w-5 h-5 text-[#141414]" />
            </div>

            <div className="grid grid-cols-2 md:grid-cols-6 gap-3 bg-[#f3f3f3] p-4 rounded-[20px]">
              <input
                value={penContractNo}
                onChange={(e) => setPenContractNo(e.target.value)}
                placeholder="رقم العقد"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <input
                value={penClientName}
                onChange={(e) => setPenClientName(e.target.value)}
                placeholder="اسم العميل"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <input
                value={penClientIban}
                onChange={(e) => setPenClientIban(e.target.value)}
                placeholder="آيبان العميل SA..."
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <input
                type="number"
                value={penPaidSar}
                onChange={(e) => {
                  setPenPaidSar(Number(e.target.value));
                  setPenTotalSar(Number(e.target.value));
                }}
                placeholder="المبلغ المدفوع"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <input
                type="number"
                value={penDaysElapsed}
                onChange={(e) => setPenDaysElapsed(Number(e.target.value))}
                placeholder="أيام منذ التوقيع"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <select
                value={penCancelledBy}
                onChange={(e) => setPenCancelledBy(e.target.value as 'client' | 'office' | 'agent')}
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              >
                <option value="client">إلغاء بطلب العميل</option>
                <option value="office">إلغاء من طرف المكتب</option>
                <option value="agent">تعذر من الوكيل الخارجي</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 bg-[#f3f3f3] rounded-[20px] p-4 text-xs">
              <div className="space-y-1">
                <div>
                  <strong>القاعدة المطبقة:</strong> {penaltyResult.cancellationRuleReasonAr}
                </div>
                <div>
                  غرامة الإلغاء المقتطعة: <strong>{formatSaudiRiyal(penaltyResult.cancellationPenaltySar)}</strong> | غرامة تأخير (+90 يوماً):{' '}
                  <strong>{formatSaudiRiyal(penaltyResult.delayPenaltySar)}</strong> | الصافي المستحق رده للعميل:{' '}
                  <strong>{formatSaudiRiyal(penaltyResult.netRefundToClientSar)}</strong>
                </div>
              </div>
              <button
                type="button"
                onClick={handleSubmitDualStageRefund}
                className="h-10 px-5 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold cursor-pointer"
              >
                رفع طلب استرجاع لتعميد المالية
              </button>
            </div>

            {store.refundRequests.length > 0 && (
              <div className="space-y-2">
                {store.refundRequests.map((r) => (
                  <div
                    key={r.id}
                    className="border border-[#e0e0e0] rounded-[18px] p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <strong>{r.contractNumber}</strong> — {r.clientName} ({r.clientIban}) | الصافي للاسترداد:{' '}
                      <strong>{formatSaudiRiyal(r.netRefundAmountSar)}</strong> | {r.reasonAr}
                    </div>
                    <div className="flex items-center gap-2">
                      {r.approvalStatus === 'pending_finance_approval' ? (
                        <>
                          <button
                            type="button"
                            onClick={() => handleApproveOrRejectRefund(r.id, 'approved_disbursed')}
                            className="px-3.5 py-1.5 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>تعميد وصرف المبلغ</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleApproveOrRejectRefund(r.id, 'rejected')}
                            className="px-3.5 py-1.5 rounded-full bg-[#f3f3f3] text-[#141414] text-[11px] font-bold cursor-pointer"
                          >
                            رفض
                          </button>
                        </>
                      ) : (
                        <span className="px-3 py-1 rounded-full bg-[#f3f3f3] font-bold">
                          {r.approvalStatus === 'approved_disbursed'
                            ? `معتمد ومصروف (${r.approvedBy})`
                            : `مرفوض (${r.approvedBy})`}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Polarity-Inverted Mobbin Footer */}
      <footer className="bg-[#141414] text-[#ffffff] rounded-t-[24px] p-6 flex flex-wrap items-center justify-between gap-4 text-xs">
        <div className="flex items-center gap-2 font-bold">
          <Layers className="w-4 h-4" />
          <span>مجموعة خالد السليم القابضة — منظومة التوسط والتعاقدات الدولية الموحدة</span>
        </div>
        <div className="text-[#adadad]">
          الشركة النشطة: {SUBSIDIARY_META[selectedSub].nameAr} | العملة الرسمية المعتمدة: {formatSaudiRiyal(1).replace('1', '').trim()}
        </div>
      </footer>
    </div>
  );
};

export default AdvancedRecruitmentSuitePage;
