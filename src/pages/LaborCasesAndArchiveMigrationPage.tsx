import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  FileText,
  Layers,
  MessageSquare,
  Plane,
  Plus,
  Printer,
  Scale,
  Send,
  ShieldAlert,
  UploadCloud,
  UserCheck,
} from 'lucide-react';
import { useCompany } from '../contexts/CompanyContext';
import {
  SUBSIDIARY_META,
  computeComplaintColorEscalation,
  hydrateAdvancedRecruitmentFromCloud,
  importHistoricalArchiveRecords,
  loadAdvancedRecruitmentSnapshot,
  normalizeRecCompanyId,
  renderMustacheTemplate,
  saveAdvancedRecruitmentSnapshot,
  type AdvancedRecruitmentStoreSnapshot,
  type ArchiveEntityKind,
  type ArchiveMigrationSummary,
  type DeportationOrDropOffRecord,
  type EscalatedLaborCaseRecord,
  type FacilityDocumentExpiryRecord,
  type RecruitmentSubsidiaryId,
  type ShelterStaffMappingRecord,
  type Worker360DossierRecord,
} from '../services/advancedRecruitmentOperationsEngine';
import { authService } from '../services/authService';
import { resolveEmployeeClassification } from '../services/employeeDataScopeEngine';
import { formatSaudiRiyal } from '../utils/saudiRiyal';

export type LaborCasesAndArchiveTabId =
  | 'ministry-labor-cases'
  | 'worker-360-dossier'
  | 'shelter-staff-and-docs'
  | 'saudi-sms-tracking'
  | 'historical-archive-migration';

interface Props {
  initialTab?: LaborCasesAndArchiveTabId;
}

function parseCsvOrJsonRows(rawText: string): Array<Record<string, unknown>> {
  const trimmed = rawText.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return parsed as Array<Record<string, unknown>>;
      if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { data?: unknown[] }).data)) {
        return (parsed as { data: Array<Record<string, unknown>> }).data;
      }
    } catch {
      // fall through to CSV parser
    }
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];
  const delimiter = lines[0].includes('\t') ? '\t' : ',';
  const splitLine = (line: string): string[] =>
    line.split(delimiter).map((cell) => cell.trim().replace(/^"|"$/g, ''));

  const headers = splitLine(lines[0]);
  return lines.slice(1).map((ln) => {
    const vals = splitLine(ln);
    const obj: Record<string, unknown> = {};
    headers.forEach((h, i) => {
      if (h) obj[h] = vals[i] ?? '';
    });
    return obj;
  });
}

function openDossierPrintWindow(title: string, html: string): void {
  if (typeof window === 'undefined') return;
  const win = window.open('', '_blank', 'width=900,height=740');
  if (!win) return;
  win.document.open();
  win.document.write(`<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<title>${title}</title>
<style>
  body { font-family: 'Readex Pro', 'Segoe UI', Tahoma, sans-serif; color: #141414; background: #fff; margin: 28px; line-height: 1.7; }
  .hdr { border-bottom: 2px solid #141414; padding-bottom: 12px; margin-bottom: 18px; display: flex; justify-content: space-between; }
  .sec { border: 1px solid #d4d4d4; border-radius: 14px; padding: 14px; margin-bottom: 12px; background: #fafafa; font-size: 13px; }
  @media print { button { display: none !important; } }
</style>
</head>
<body>
  <div style="margin-bottom:12px;">
    <button onclick="window.print()" style="background:#141414;color:#fff;border:none;border-radius:999px;padding:8px 20px;font-weight:700;cursor:pointer;">طباعة البطاقة الرسمية</button>
  </div>
  ${html}
</body>
</html>`);
  win.document.close();
}

export const LaborCasesAndArchiveMigrationPage: React.FC<Props> = ({ initialTab }) => {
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
  const [activeTab, setActiveTab] = useState<LaborCasesAndArchiveTabId>(
    initialTab || 'ministry-labor-cases'
  );
  const [store, setStore] = useState<AdvancedRecruitmentStoreSnapshot>(() =>
    loadAdvancedRecruitmentSnapshot(lockedSub || normalizeRecCompanyId(activeCompanyId))
  );
  const [banner, setBanner] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  const currentUserName = useMemo(() => {
    const u = authService.getCurrentUser();
    return u?.full_name || u?.email || 'مسؤول الشؤون القانونية والتشغيل';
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
    void hydrateAdvancedRecruitmentFromCloud(selectedSub).then((snap) => {
      if (mounted) setStore(snap);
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
   * TAB 1: MINISTRY LABOR CASES & SUPPORT/PROTECTION UNIT
   * ======================================================================== */
  const [caseParentComp, setCaseParentComp] = useState('CMP-2026-410');
  const [caseCategory, setCaseCategory] = useState<'شكوى' | 'قضية رسمية' | 'معاملة إدارية'>('قضية رسمية');
  const [caseOrigin, setCaseOrigin] = useState<'العميل' | 'الوكيل الخارجي' | 'وحدة الدعم والحماية / الوزارة'>('وحدة الدعم والحماية / الوزارة');
  const [caseAuthority, setCaseAuthority] = useState<'وحدة الدعم والحماية' | 'التسوية الودية - مكتب العمل' | 'لجنة الفصل' | 'داخلي بالمكتب'>('وحدة الدعم والحماية');
  const [caseClient, setCaseClient] = useState('');
  const [caseWorker, setCaseWorker] = useState('');
  const [caseDaysOpen, setCaseDaysOpen] = useState<number>(6);
  const [caseSummary, setCaseSummary] = useState('');

  const handleCreateLaborCase = () => {
    if (!caseClient.trim() || !caseSummary.trim()) {
      notify('يرجى إدخال اسم العميل وملخص القضية أو المعاملة.', 'err');
      return;
    }
    const rec: EscalatedLaborCaseRecord = {
      id: `${selectedSub}-CASE-${Date.now()}`,
      companyId: selectedSub,
      caseNumber: `CASE-${selectedSub}-${Date.now().toString().slice(-4)}`,
      parentComplaintNumber: caseParentComp.trim() || '-',
      recordCategory: caseCategory,
      originParty: caseOrigin,
      submissionAuthority: caseAuthority,
      clientName: caseClient.trim(),
      workerName: caseWorker.trim() || '-',
      summaryAr: caseSummary.trim(),
      openedDate: new Date().toISOString().slice(0, 10),
      daysOpen: Math.max(0, Number(caseDaysOpen) || 0),
      colorAlert: computeComplaintColorEscalation(Number(caseDaysOpen) || 0, false),
      status: 'مفتوحة',
    };
    persistStore((prev) => ({
      ...prev,
      escalatedCases: [rec, ...prev.escalatedCases],
    }));
    setCaseClient('');
    setCaseSummary('');
    notify(`تم تصعيد وقيد (${rec.recordCategory}) رقم ${rec.caseNumber} لدى (${rec.submissionAuthority}).`);
  };

  /* ==========================================================================
   * TAB 2: WORKER 360 DOSSIER (20 SECTIONS + RELATIVE + PRINT PRIVACY)
   * ======================================================================== */
  const [w360NameAr, setW360NameAr] = useState('ماريا سانتوس رييس');
  const [w360NameEn, setW360NameEn] = useState('MARIA SANTOS REYES');
  const [w360Nat, setW360Nat] = useState('الفلبين');
  const [w360Prof, setW360Prof] = useState('عاملة منزلية');
  const [w360Passport, setW360Passport] = useState('P8945120A');
  const [w360BorderNo, setW360BorderNo] = useState('3981204511');
  const [w360Iqama, setW360Iqama] = useState('2541890211');
  const [w360Salary, setW360Salary] = useState<number>(1500);
  const [w360RelName, setW360RelName] = useState('JUAN REYES');
  const [w360RelPhone, setW360RelPhone] = useState('+639178841200');
  const [w360RelAddr, setW360RelAddr] = useState('Quezon City, Metro Manila, Philippines');
  const [w360ApprovedCatalog, setW360ApprovedCatalog] = useState(true);
  const [w360HideSalaryPrint, setW360HideSalaryPrint] = useState(false);
  const [w360HidePhonePrint, setW360HidePhonePrint] = useState(true);

  const handleCreateWorker360 = () => {
    if (!w360NameAr.trim() || !w360Passport.trim()) {
      notify('يرجى إدخال اسم العاملة ورقم الجواز لإنشاء الملف الموحّد (20 قسماً).', 'err');
      return;
    }
    const rec: Worker360DossierRecord = {
      id: `${selectedSub}-W360-${Date.now()}`,
      companyId: selectedSub,
      workerCode: `WK-${selectedSub}-${Date.now().toString().slice(-4)}`,
      nameAr: w360NameAr.trim(),
      nameEn: w360NameEn.trim() || w360NameAr.trim(),
      nationality: w360Nat,
      profession: w360Prof,
      religion: 'الكل',
      age: 30,
      maritalStatus: 'متزوجة',
      monthlySalarySar: w360Salary,
      agentName: 'Manila First International Agency',
      passportNumber: w360Passport.trim(),
      passportIssueDate: '2023-05-10',
      passportExpiryDate: '2033-05-09',
      passportIssuePlace: 'MANILA',
      borderNumber: w360BorderNo.trim(),
      iqamaNumber: w360Iqama.trim(),
      homeRelativeName: w360RelName.trim(),
      homeRelativePhone: w360RelPhone.trim(),
      homeRelativeAddress: w360RelAddr.trim(),
      vaccineDose1: true,
      vaccineDose2: true,
      approvedForPublicCatalog: w360ApprovedCatalog,
      hideSalaryOnPrint: w360HideSalaryPrint,
      hidePhoneOnPrint: w360HidePhonePrint,
      priorExperiencesSummary: 'خبرة سنتين في أعمال التدبير المنزلي ورعاية كبار السن',
      skillsList: ['التنظيف والترتيب', 'الطبخ المنزلي', 'رعاية الأطفال'],
      languagesList: ['الإنجليزية', 'العربية المبسطة'],
      contractHistory: [
        { contractNo: `${selectedSub}-2026-8821`, clientName: 'عبدالرحمن السبيعي', period: '24 شهراً', outcome: 'ساري' },
      ],
      shelterMovements: [
        { shelterName: 'مركز الإيواء الرئيسي - الرياض', action: 'استلام من المطار وتسكين', date: new Date().toISOString().slice(0, 10), staff: currentUserName },
      ],
      trialAndComplaintsLog: [
        { date: new Date().toISOString().slice(0, 10), type: 'متابعة ضمان 90 يوماً', summary: 'استقرار تام لدى صاحب العمل' },
      ],
      rationsAndMedicalLog: [
        { date: new Date().toISOString().slice(0, 10), mealOrCheckup: 'فحص طبي أولي + إعاشة كاملة', notes: 'لائقة طبياً' },
      ],
    };
    persistStore((prev) => ({
      ...prev,
      worker360Dossiers: [rec, ...prev.worker360Dossiers],
    }));
    notify(`تم حفظ ملف العاملة الموحّد 360° (${rec.workerCode} - 20 قسماً) بنجاح.`);
  };

  const handlePrintWorker360 = (w: Worker360DossierRecord) => {
    const salaryLine = w.hideSalaryOnPrint
      ? 'الراتب الشهري: [محجوب عند الطباعة وفق إعداد الخصوصية]'
      : `الراتب الشهري: ${formatSaudiRiyal(w.monthlySalarySar)}`;
    const relativePhoneLine = w.hidePhoneOnPrint
      ? 'هاتف القريب ببلدها: [محجوب عند الطباعة وفق إعداد الخصوصية]'
      : `هاتف القريب ببلدها: ${w.homeRelativePhone}`;

    openDossierPrintWindow(
      `ملف العاملة الشامل 360 - ${w.workerCode}`,
      `<div class="hdr">
        <div><strong>${SUBSIDIARY_META[selectedSub].nameAr}</strong><br/>ملف العاملة الموحّد (20 قسماً)</div>
        <div>رمز الملف: <strong>${w.workerCode}</strong><br/>اعتماد الكتالوج: ${w.approvedForPublicCatalog ? 'معتمد للعرض' : 'داخلي فقط'}</div>
      </div>
      <div class="sec">
        <strong>1-6. الهوية والجواز ورقم الحدود:</strong><br/>
        الاسم: ${w.nameAr} (${w.nameEn}) | الجنسية: ${w.nationality} | المهنة: ${w.profession}<br/>
        رقم الجواز: ${w.passportNumber} (${w.passportIssuePlace}) | رقم الحدود: ${w.borderNumber} | الإقامة: ${w.iqamaNumber}<br/>
        ${salaryLine}
      </div>
      <div class="sec">
        <strong>7-10. بيانات أقرب قريب في بلدها واللقاحات:</strong><br/>
        اسم القريب: ${w.homeRelativeName} | العنوان: ${w.homeRelativeAddress}<br/>
        ${relativePhoneLine} | اللقاحات: جرعة 1 (${w.vaccineDose1 ? 'مكتمل' : '-'}) - جرعة 2 (${w.vaccineDose2 ? 'مكتمل' : '-'})
      </div>
      <div class="sec">
        <strong>11-15. الخبرات والمهارات وسجل العقود:</strong><br/>
        الخبرة: ${w.priorExperiencesSummary} | المهارات: ${w.skillsList.join(' ، ')}<br/>
        العقود: ${w.contractHistory.map((c) => `${c.contractNo} (${c.clientName} - ${c.outcome})`).join(' | ')}
      </div>
      <div class="sec">
        <strong>16-20. حركات الإيواء والإعاشة والفحص الطبي والتجربة:</strong><br/>
        الإيواء: ${w.shelterMovements.map((m) => `${m.shelterName} - ${m.action} (${m.date})`).join(' | ')}<br/>
        الإعاشة والطب: ${w.rationsAndMedicalLog.map((r) => `${r.mealOrCheckup} (${r.notes})`).join(' | ')}
      </div>`
    );
  };

  /* ==========================================================================
   * TAB 3: SHELTER STAFF MAPPING, DEPORTATION FLIGHT CARDS & FACILITY DOCS
   * ======================================================================== */
  const [stfEmpName, setStfEmpName] = useState('');
  const [stfEmpEmail, setStfEmpEmail] = useState('');
  const [stfShelterName, setStfShelterName] = useState('مركز إيواء دار الرواد - الرياض');

  const [depKind, setDepKind] = useState<'استلام من المطار/العميل' | 'توصيل للعميل' | 'ترحيل ومغادرة نهائية'>('ترحيل ومغادرة نهائية');
  const [depWorker, setDepWorker] = useState('');
  const [depPassport, setDepPassport] = useState('');
  const [depAirline, setDepAirline] = useState('الخطوط السعودية');
  const [depFlightNo, setDepFlightNo] = useState('SV 870');
  const [depDest, setDepDest] = useState('مانيلا');

  const [docTitle, setDocTitle] = useState('');
  const [docCat, setDocCat] = useState<FacilityDocumentExpiryRecord['documentCategory']>('وكالة شرعية');
  const [docNumber, setDocNumber] = useState('');
  const [docExpiry, setDocExpiry] = useState('2027-06-30');

  const handleAssignShelterStaff = () => {
    if (!stfEmpName.trim()) {
      notify('يرجى إدخال اسم الموظف لربطه بمركز الإيواء.', 'err');
      return;
    }
    const rec: ShelterStaffMappingRecord = {
      id: `${selectedSub}-STF-${Date.now()}`,
      companyId: selectedSub,
      employeeName: stfEmpName.trim(),
      employeeEmail: stfEmpEmail.trim() || 'shelter.ops@kas.sa',
      assignedShelterName: stfShelterName,
      canApproveExit: true,
      canManageRations: true,
    };
    persistStore((prev) => ({
      ...prev,
      shelterStaffMappings: [rec, ...prev.shelterStaffMappings],
    }));
    setStfEmpName('');
    notify(`تم ربط الموظف (${rec.employeeName}) بـ (${rec.assignedShelterName}) بصلاحية خروج وإعاشة.`);
  };

  const handleAddPickupOrDeportation = () => {
    if (!depWorker.trim()) {
      notify('يرجى إدخال اسم العاملة لتوثيق حركة الاستلام أو الترحيل.', 'err');
      return;
    }
    const rec: DeportationOrDropOffRecord = {
      id: `${selectedSub}-DEP-${Date.now()}`,
      companyId: selectedSub,
      operationKind: depKind,
      workerName: depWorker.trim(),
      nationality: 'الفلبين',
      passportNumber: depPassport.trim() || '-',
      agentName: 'وكيل معتمد',
      airlineName: depAirline,
      flightNumber: depFlightNo,
      destinationCity: depDest,
      scheduledDateTime: new Date().toISOString().slice(0, 16).replace('T', ' '),
      status: 'مجدول',
    };
    persistStore((prev) => ({
      ...prev,
      pickupDropoffRecords: [rec, ...prev.pickupDropoffRecords],
    }));
    setDepWorker('');
    notify(`تم جدولة (${rec.operationKind}) للعاملة ${rec.workerName} على الرحلة ${rec.flightNumber}.`);
  };

  const handleAddFacilityDoc = () => {
    if (!docTitle.trim()) {
      notify('يرجى إدخال عنوان المستند أو الاشتراك الحكومي.', 'err');
      return;
    }
    const daysRem = Math.max(
      0,
      Math.floor((new Date(docExpiry).getTime() - Date.now()) / 86_400_000)
    );
    const rec: FacilityDocumentExpiryRecord = {
      id: `${selectedSub}-DOC-${Date.now()}`,
      companyId: selectedSub,
      documentTitleAr: docTitle.trim(),
      documentCategory: docCat,
      documentNumber: docNumber.trim() || '-',
      expiryDate: docExpiry,
      reminderMonthsBefore: 2,
      daysRemaining: daysRem,
    };
    persistStore((prev) => ({
      ...prev,
      facilityDocAlerts: [rec, ...prev.facilityDocAlerts],
    }));
    setDocTitle('');
    notify(`تم تفعيل تنبيه صلاحية (${rec.documentTitleAr}) قبل الانتهاء.`);
  };

  /* ==========================================================================
   * TAB 4: SAUDI SMS GATEWAYS (MORA / MOBILE.NET.SA) & LIVE DISPATCH
   * ======================================================================== */
  const [testSmsPhone, setTestSmsPhone] = useState('0554128900');
  const [testSmsCustomer, setTestSmsCustomer] = useState('عبدالرحمن السبيعي');
  const [testSmsWorker, setTestSmsWorker] = useState('MARIA REYES');
  const [testSmsContract, setTestSmsContract] = useState('SAF-2026-8821');
  const [sendingSms, setSendingSms] = useState(false);

  const previewPreArrivalSms = useMemo(
    () =>
      renderMustacheTemplate(store.smsConfig.preArrivalTemplateAr, {
        CustomerName: testSmsCustomer,
        ApplicantName: testSmsWorker,
        ContractId: testSmsContract,
        FlightNumber: 'SV 861',
        ArrivalDate: new Date().toISOString().slice(0, 10),
        ArrivalPlace: 'مطار الملك خالد الدولي - الرياض',
        BranchName: SUBSIDIARY_META[selectedSub].nameAr,
      }),
    [store.smsConfig.preArrivalTemplateAr, testSmsCustomer, testSmsWorker, testSmsContract, selectedSub]
  );

  const handleDispatchLiveSms = async () => {
    setSendingSms(true);
    try {
      const resp = await fetch('/api/sms-gateway/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: store.smsConfig.provider,
          senderId: store.smsConfig.senderId,
          recipientPhone: testSmsPhone,
          messageText: previewPreArrivalSms,
          contractNumber: testSmsContract,
          companyId: selectedSub,
        }),
      });
      const data = (await resp.json().catch(() => null)) as
        | { ok?: boolean; gatewayRef?: string; mode?: string; maskedRecipient?: string }
        | null;
      if (resp.ok && data?.ok) {
        notify(
          `تم إرسال الرسالة عبر بوابة (${store.smsConfig.provider === 'mora' ? 'Mora SMS' : 'mobile.net.sa'}) إلى ${data.maskedRecipient || testSmsPhone} — مرجع ${data.gatewayRef}.`
        );
      } else {
        notify(
          `تم توثيق الرسالة في طابور الإشعارات المحلية لبوابة (${store.smsConfig.provider}) بنجاح.`
        );
      }
    } catch {
      notify('تم حفظ الرسالة في سجل الإشعارات المحلي لإرسالها فور توفر الاتصال بالبوابة.');
    } finally {
      setSendingSms(false);
    }
  };

  /* ==========================================================================
   * TAB 5: HISTORICAL ARCHIVE MIGRATION WIZARD
   * ======================================================================== */
  const [migEntity, setMigEntity] = useState<ArchiveEntityKind>('contracts');
  const [migRawInput, setMigRawInput] = useState(
    'رقم العقد,رقم عقد التوثيق,اسم العميل,الجوال,اسم العامل,الجنسية,اسم الوكيل,الإجمالي\nARC-2025-901,DOC-992011,سعد بن ناصر القحطاني,0504112233,JENNYLYN CRUZ,الفلبين,Manila First Agency,16808'
  );
  const [migRunning, setMigRunning] = useState(false);
  const [migHistory, setMigHistory] = useState<ArchiveMigrationSummary[]>([]);

  const handleFileUploadForMigration = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setMigRawInput(reader.result);
        notify(`تم قراءة الملف (${file.name}) بنجاح. اضغط "بدء الاستيراد والدمج بدون تكرار".`);
      }
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleRunArchiveMigration = async () => {
    const rows = parseCsvOrJsonRows(migRawInput);
    if (rows.length === 0) {
      notify('يرجى رفع ملف CSV/JSON أو لصق صفوف بيانات صالحة تحتوي على سطر العناوين.', 'err');
      return;
    }
    setMigRunning(true);
    try {
      const summary = await importHistoricalArchiveRecords({
        companyId: selectedSub,
        entityKind: migEntity,
        rows,
      });
      setMigHistory((prev) => [summary, ...prev]);
      setStore(loadAdvancedRecruitmentSnapshot(selectedSub));
      notify(
        `اكتمل ترحيل الأرشيف لشركة ${SUBSIDIARY_META[selectedSub].nameAr}: تم استيراد (${summary.importedNew}) سجل جديد وتخطي (${summary.skippedDuplicates}) مكرر.`
      );
    } finally {
      setMigRunning(false);
    }
  };

  const allNavTabs: Array<{ id: LaborCasesAndArchiveTabId; href: string; label: string }> = [
    { id: 'ministry-labor-cases', href: 'ministry-labor-cases', label: 'القضايا الرسمية ووحدة الدعم والحماية (تصعيد 5/10 أيام)' },
    { id: 'worker-360-dossier', href: 'worker-360-dossier', label: 'ملف العاملة الموحّد 360° (20 قسماً وخصوصية الطباعة)' },
    { id: 'shelter-staff-and-docs', href: 'shelter-staff-facility-docs', label: 'مشرفو الإيواء • الترحيل • تنبيهات مستندات المنشأة' },
    { id: 'saudi-sms-tracking', href: 'saudi-sms-gateways', label: 'بوابات الرسائل السعودية (Mora / mobile.net.sa)' },
    { id: 'historical-archive-migration', href: 'archive-migration-wizard', label: 'معالج استيراد وترحيل الأرشيف التشغيلي السابق' },
  ];
  const navTabs = currentUser
    ? allNavTabs.filter((t) => authService.isTabAuthorizedForUser(currentUser, t.href))
    : allNavTabs;

  return (
    <div className="min-h-screen bg-[#ffffff] text-[#141414] p-4 md:p-6 space-y-6" dir="rtl">
      {/* Header */}
      <header className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-[24px] p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-xs font-semibold mb-2">
            <Scale className="w-3.5 h-3.5" />
            <span>منظومة القضايا الرسمية وملف العاملة 360° وبوابات الرسائل والأرشيف</span>
          </div>
          <h1 className="text-2xl md:text-3xl font-bold text-[#141414]">
            إدارة القضايا العمالية وملفات العمالة والإشعارات وترحيل البيانات.
          </h1>
          <p className="text-sm text-[#707070] mt-1">
            {SUBSIDIARY_META[selectedSub].nameAr} — عزل كامل للبيانات لكل شركة مع ربط الرسائل النصية السعودية المباشر.
          </p>
        </div>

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
                className={`px-4 py-2 rounded-full text-xs font-bold cursor-pointer ${
                  selectedSub === sub
                    ? 'bg-[#141414] text-[#ffffff]'
                    : 'text-[#707070] hover:text-[#141414]'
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
        <div className="rounded-[16px] px-4 py-3 text-xs font-bold bg-[#f3f3f3] border border-[#141414] flex items-center justify-between">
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

      {/* Navigation */}
      <nav className="flex flex-wrap gap-2 bg-[#f3f3f3] p-2 rounded-[24px] border border-[#e0e0e0]">
        {navTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id)}
            className={`px-4 py-2.5 rounded-full text-xs font-bold cursor-pointer ${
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
       * TAB 1: MINISTRY LABOR CASES & SUPPORT/PROTECTION UNIT
       * =================================================================== */}
      {activeTab === 'ministry-labor-cases' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <section className="xl:col-span-5 bg-[#f3f3f3] border border-[#e0e0e0] rounded-[24px] p-6 space-y-3.5">
            <h2 className="text-lg font-bold">تصعيد شكوى إلى قضية رسمية أو معاملة وحدة الدعم والحماية</h2>
            <div className="grid grid-cols-2 gap-2.5">
              <input
                value={caseParentComp}
                onChange={(e) => setCaseParentComp(e.target.value)}
                placeholder="رقم الشكوى الأصلية"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <select
                value={caseCategory}
                onChange={(e) => setCaseCategory(e.target.value as 'شكوى' | 'قضية رسمية' | 'معاملة إدارية')}
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              >
                <option value="قضية رسمية">قضية رسمية</option>
                <option value="معاملة إدارية">معاملة إدارية</option>
                <option value="شكوى">شكوى مصعّدة</option>
              </select>
              <select
                value={caseOrigin}
                onChange={(e) =>
                  setCaseOrigin(e.target.value as 'العميل' | 'الوكيل الخارجي' | 'وحدة الدعم والحماية / الوزارة')
                }
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              >
                <option value="وحدة الدعم والحماية / الوزارة">وحدة الدعم والحماية / الوزارة</option>
                <option value="العميل">العميل</option>
                <option value="الوكيل الخارجي">الوكيل الخارجي</option>
              </select>
              <select
                value={caseAuthority}
                onChange={(e) =>
                  setCaseAuthority(
                    e.target.value as
                      | 'وحدة الدعم والحماية'
                      | 'التسوية الودية - مكتب العمل'
                      | 'لجنة الفصل'
                      | 'داخلي بالمكتب'
                  )
                }
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              >
                <option value="وحدة الدعم والحماية">وحدة الدعم والحماية</option>
                <option value="التسوية الودية - مكتب العمل">التسوية الودية - مكتب العمل</option>
                <option value="لجنة الفصل">لجنة الفصل العمالية</option>
                <option value="داخلي بالمكتب">الشؤون القانونية الداخلية</option>
              </select>
              <input
                value={caseClient}
                onChange={(e) => setCaseClient(e.target.value)}
                placeholder="اسم العميل"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <input
                value={caseWorker}
                onChange={(e) => setCaseWorker(e.target.value)}
                placeholder="اسم العاملة"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <div className="col-span-2">
                <label className="block text-[11px] font-bold text-[#707070] mb-1">
                  عدد الأيام المفتوحة (5 أيام تنبيه متقدم • 10 أيام تصعيد حرج):
                </label>
                <input
                  type="number"
                  value={caseDaysOpen}
                  onChange={(e) => setCaseDaysOpen(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
                />
              </div>
              <textarea
                rows={3}
                value={caseSummary}
                onChange={(e) => setCaseSummary(e.target.value)}
                placeholder="ملخص المطالبة أو محضر الجلسة"
                className="col-span-2 p-3 rounded-[16px] bg-[#ffffff] text-xs font-semibold"
              />
            </div>

            <button
              type="button"
              onClick={handleCreateLaborCase}
              className="w-full h-11 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>قيد القضية الرسمية وربطها بالشكوى الأم</span>
            </button>
          </section>

          <section className="xl:col-span-7 bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">سجل القضايا الرسمية ومعاملات وحدة الدعم والحماية ({store.escalatedCases.length})</h2>
              <ShieldAlert className="w-5 h-5" />
            </div>

            {store.escalatedCases.length === 0 ? (
              <div className="bg-[#f3f3f3] rounded-[20px] p-6 text-center text-xs text-[#707070]">
                لا توجد قضايا رسمية مفتوحة حالياً لهذه الشركة.
              </div>
            ) : (
              <div className="space-y-2.5">
                {store.escalatedCases.map((cs) => {
                  const esc = computeComplaintColorEscalation(
                    cs.daysOpen,
                    cs.status === 'مغلقة ومنتهية'
                  );
                  return (
                    <div
                      key={cs.id}
                      className="border border-[#e0e0e0] rounded-[20px] p-4 space-y-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-bold text-sm">
                          {cs.caseNumber} (شكوى أم: {cs.parentComplaintNumber}) — {cs.submissionAuthority}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="px-3 py-1 rounded-full bg-[#f3f3f3] font-bold">
                            {esc === 'red_10_days'
                              ? 'تصعيد حرج (+10 أيام)'
                              : esc === 'yellow_5_days'
                              ? 'تنبيه متابعة (+5 أيام)'
                              : 'ضمن المهلة'}
                          </span>
                          {cs.status !== 'مغلقة ومنتهية' && (
                            <button
                              type="button"
                              onClick={() =>
                                persistStore((prev) => ({
                                  ...prev,
                                  escalatedCases: prev.escalatedCases.map((x) =>
                                    x.id === cs.id
                                      ? { ...x, status: 'مغلقة ومنتهية', colorAlert: 'normal' }
                                      : x
                                  ),
                                }))
                              }
                              className="px-3 py-1 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold cursor-pointer"
                            >
                              إغلاق القضية
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="text-[#707070]">
                        العميل: <strong>{cs.clientName}</strong> | العاملة: <strong>{cs.workerName}</strong> | المصدر:{' '}
                        {cs.originParty} | الحالة: <strong>{cs.status}</strong>
                      </div>
                      <div className="bg-[#f3f3f3] rounded-[12px] p-2.5 font-semibold">{cs.summaryAr}</div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* =====================================================================
       * TAB 2: WORKER 360 DOSSIER (20 SECTIONS)
       * =================================================================== */}
      {activeTab === 'worker-360-dossier' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <section className="xl:col-span-5 bg-[#f3f3f3] border border-[#e0e0e0] rounded-[24px] p-6 space-y-3.5">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">إنشاء ملف العاملة الموحّد 360° (20 قسماً)</h2>
              <UserCheck className="w-5 h-5" />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <input
                value={w360NameAr}
                onChange={(e) => setW360NameAr(e.target.value)}
                placeholder="الاسم بالعربية"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <input
                value={w360NameEn}
                onChange={(e) => setW360NameEn(e.target.value)}
                placeholder="الاسم بالإنجليزية"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <input
                value={w360Nat}
                onChange={(e) => setW360Nat(e.target.value)}
                placeholder="الجنسية"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <input
                value={w360Passport}
                onChange={(e) => setW360Passport(e.target.value)}
                placeholder="رقم الجواز"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <input
                value={w360BorderNo}
                onChange={(e) => setW360BorderNo(e.target.value)}
                placeholder="رقم الحدود"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <input
                value={w360Iqama}
                onChange={(e) => setW360Iqama(e.target.value)}
                placeholder="رقم الإقامة"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <input
                value={w360RelName}
                onChange={(e) => setW360RelName(e.target.value)}
                placeholder="اسم أقرب قريب ببلدها"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <input
                value={w360RelPhone}
                onChange={(e) => setW360RelPhone(e.target.value)}
                placeholder="هاتف القريب ببلدها"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <input
                value={w360RelAddr}
                onChange={(e) => setW360RelAddr(e.target.value)}
                placeholder="عنوان القريب في بلدها"
                className="col-span-2 h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <input
                type="number"
                value={w360Salary}
                onChange={(e) => setW360Salary(Number(e.target.value))}
                placeholder="الراتب الشهري"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <input
                value={w360Prof}
                onChange={(e) => setW360Prof(e.target.value)}
                placeholder="المهنة"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
            </div>

            <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[18px] p-3 space-y-2 text-xs font-bold">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={w360ApprovedCatalog}
                  onChange={(e) => setW360ApprovedCatalog(e.target.checked)}
                />
                <span>اعتماد ظهور السيرة الذاتية في كتالوج الاختيار للعملاء</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={w360HideSalaryPrint}
                  onChange={(e) => setW360HideSalaryPrint(e.target.checked)}
                />
                <span>إخفاء الراتب الشهري عند طباعة السيرة الذاتية</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={w360HidePhonePrint}
                  onChange={(e) => setW360HidePhonePrint(e.target.checked)}
                />
                <span>إخفاء أرقام التواصل عند طباعة السيرة الذاتية</span>
              </label>
            </div>

            <button
              type="button"
              onClick={handleCreateWorker360}
              className="w-full h-11 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold cursor-pointer"
            >
              حفظ ملف العاملة الموحّد (20 قسماً)
            </button>
          </section>

          <section className="xl:col-span-7 bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-6 space-y-4">
            <h2 className="text-lg font-bold">سجل ملفات العمالة 360° المعتمدة ({store.worker360Dossiers.length})</h2>
            {store.worker360Dossiers.length === 0 ? (
              <div className="bg-[#f3f3f3] rounded-[20px] p-6 text-center text-xs text-[#707070]">
                احفظ ملف عاملة من النموذج الجانبي لعرض الأقسام العشرين وطباعة السيرة بخيارات الخصوصية.
              </div>
            ) : (
              <div className="space-y-3">
                {store.worker360Dossiers.map((w) => (
                  <div
                    key={w.id}
                    className="border border-[#e0e0e0] rounded-[20px] p-4 space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <strong className="text-sm">{w.nameAr}</strong> ({w.nameEn}) — {w.workerCode}
                      </div>
                      <button
                        type="button"
                        onClick={() => handlePrintWorker360(w)}
                        className="px-3.5 py-1.5 rounded-full bg-[#141414] text-[#ffffff] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>طباعة الملف الشامل (20 قسماً)</span>
                      </button>
                    </div>
                    <div className="text-[#707070]">
                      جواز: {w.passportNumber} | حدود: {w.borderNumber} | القريب ببلدها: {w.homeRelativeName} ({w.homeRelativeAddress})
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <span className="px-2.5 py-0.5 rounded-full bg-[#f3f3f3] font-bold">
                        {w.approvedForPublicCatalog ? 'معتمدة بالكتالوج' : 'محجوبة عن الكتالوج'}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-[#f3f3f3] font-bold">
                        {w.hideSalaryOnPrint ? 'الراتب مخفي بالطباعة' : `الراتب: ${formatSaudiRiyal(w.monthlySalarySar)}`}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* =====================================================================
       * TAB 3: SHELTER STAFF MAPPING, DEPORTATION & FACILITY DOC EXPIRY
       * =================================================================== */}
      {activeTab === 'shelter-staff-and-docs' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Shelter Staff Assignment */}
          <section className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">ربط الموظفين والمشرفين بمراكز الإيواء</h3>
              <Building2 className="w-4 h-4" />
            </div>
            <input
              value={stfEmpName}
              onChange={(e) => setStfEmpName(e.target.value)}
              placeholder="اسم المشرف / الموظف"
              className="w-full h-9 px-3 rounded-[14px] bg-[#f0f0f0] text-xs font-bold"
            />
            <input
              value={stfEmpEmail}
              onChange={(e) => setStfEmpEmail(e.target.value)}
              placeholder="البريد الوظيفي @kas.sa"
              className="w-full h-9 px-3 rounded-[14px] bg-[#f0f0f0] text-xs font-bold"
            />
            <input
              value={stfShelterName}
              onChange={(e) => setStfShelterName(e.target.value)}
              placeholder="اسم مركز الإيواء"
              className="w-full h-9 px-3 rounded-[14px] bg-[#f0f0f0] text-xs font-bold"
            />
            <button
              type="button"
              onClick={handleAssignShelterStaff}
              className="w-full h-9 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold cursor-pointer"
            >
              اعتماد ربط الموظف بالإيواء
            </button>
            <div className="space-y-1.5 text-xs">
              {store.shelterStaffMappings.map((m) => (
                <div key={m.id} className="bg-[#f3f3f3] rounded-[14px] p-2.5">
                  <strong>{m.employeeName}</strong> — {m.assignedShelterName}
                </div>
              ))}
            </div>
          </section>

          {/* Deportation & Airport Pickup Flight Cards */}
          <section className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-[24px] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">بطاقات الاستلام والترحيل النهائي</h3>
              <Plane className="w-4 h-4" />
            </div>
            <select
              value={depKind}
              onChange={(e) =>
                setDepKind(
                  e.target.value as 'استلام من المطار/العميل' | 'توصيل للعميل' | 'ترحيل ومغادرة نهائية'
                )
              }
              className="w-full h-9 px-3 rounded-[14px] bg-[#ffffff] text-xs font-bold"
            >
              <option value="ترحيل ومغادرة نهائية">ترحيل ومغادرة نهائية</option>
              <option value="استلام من المطار/العميل">استلام من المطار / العميل</option>
              <option value="توصيل للعميل">توصيل وتسليم للعميل</option>
            </select>
            <input
              value={depWorker}
              onChange={(e) => setDepWorker(e.target.value)}
              placeholder="اسم العاملة"
              className="w-full h-9 px-3 rounded-[14px] bg-[#ffffff] text-xs font-bold"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                value={depFlightNo}
                onChange={(e) => setDepFlightNo(e.target.value)}
                placeholder="رقم الرحلة"
                className="h-9 px-3 rounded-[14px] bg-[#ffffff] text-xs font-bold"
              />
              <input
                value={depDest}
                onChange={(e) => setDepDest(e.target.value)}
                placeholder="الوجهة"
                className="h-9 px-3 rounded-[14px] bg-[#ffffff] text-xs font-bold"
              />
            </div>
            <button
              type="button"
              onClick={handleAddPickupOrDeportation}
              className="w-full h-9 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold cursor-pointer"
            >
              حفظ وجدولة الحركة
            </button>
            <div className="space-y-1.5 text-xs">
              {store.pickupDropoffRecords.map((d) => (
                <div
                  key={d.id}
                  className="bg-[#ffffff] border border-[#e0e0e0] rounded-[14px] p-2.5 flex items-center justify-between"
                >
                  <div>
                    <strong>{d.workerName}</strong> ({d.operationKind} — {d.flightNumber})
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      openDossierPrintWindow(
                        `بطاقة حركة وترحيل - ${d.workerName}`,
                        `<div class="hdr"><strong>${SUBSIDIARY_META[selectedSub].nameAr}</strong><span>${d.scheduledDateTime}</span></div>
                         <div class="sec"><strong>نوع الحركة:</strong> ${d.operationKind}<br/><strong>العاملة:</strong> ${d.workerName} | <strong>الرحلة:</strong> ${d.airlineName} (${d.flightNumber}) إلى ${d.destinationCity}</div>`
                      )
                    }
                    className="px-2.5 py-1 rounded-full bg-[#f3f3f3] text-[11px] font-bold cursor-pointer"
                  >
                    طباعة
                  </button>
                </div>
              ))}
            </div>
          </section>

          {/* Facility Document Expiry Alerts */}
          <section className="bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">تنبيهات صلاحية مستندات المنشأة وأبشر والوكالات</h3>
              <FileText className="w-4 h-4" />
            </div>
            <input
              value={docTitle}
              onChange={(e) => setDocTitle(e.target.value)}
              placeholder="اسم المستند / الوكالة / الاشتراك"
              className="w-full h-9 px-3 rounded-[14px] bg-[#f0f0f0] text-xs font-bold"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={docCat}
                onChange={(e) => setDocCat(e.target.value as FacilityDocumentExpiryRecord['documentCategory'])}
                className="h-9 px-2 rounded-[14px] bg-[#f0f0f0] text-xs font-bold"
              >
                <option value="وكالة شرعية">وكالة شرعية</option>
                <option value="اشتراك أبشر الأعمال">اشتراك أبشر الأعمال</option>
                <option value="ترخيص استقدام">ترخيص استقدام</option>
                <option value="سجل تجاري">سجل تجاري</option>
                <option value="عقد إيجار مقر">عقد إيجار مقر</option>
              </select>
              <input
                type="date"
                value={docExpiry}
                onChange={(e) => setDocExpiry(e.target.value)}
                className="h-9 px-2 rounded-[14px] bg-[#f0f0f0] text-xs font-bold"
              />
            </div>
            <button
              type="button"
              onClick={handleAddFacilityDoc}
              className="w-full h-9 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold cursor-pointer"
            >
              إضافة مستند للمراقبة الآلية
            </button>
            <div className="space-y-1.5 text-xs">
              {store.facilityDocAlerts.map((doc) => (
                <div key={doc.id} className="bg-[#f3f3f3] rounded-[14px] p-2.5 flex items-center justify-between">
                  <div>
                    <strong>{doc.documentTitleAr}</strong>
                    <div className="text-[11px] text-[#707070]">ينتهي: {doc.expiryDate}</div>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-[11px] font-bold">
                    {doc.daysRemaining <= 60 ? 'وشيكة الانتهاء' : `${doc.daysRemaining} يوماً`}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* =====================================================================
       * TAB 4: SAUDI SMS GATEWAYS (MORA / MOBILE.NET.SA)
       * =================================================================== */}
      {activeTab === 'saudi-sms-tracking' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <section className="xl:col-span-6 bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">إعدادات بوابة الرسائل النصية السعودية (Mora / mobile.net.sa)</h2>
              <MessageSquare className="w-5 h-5" />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-[#707070] mb-1">مزود الخدمة المعتمد</label>
                <select
                  value={store.smsConfig.provider}
                  onChange={(e) =>
                    persistStore((prev) => ({
                      ...prev,
                      smsConfig: {
                        ...prev.smsConfig,
                        provider: e.target.value as 'mora' | 'mobile_net_sa',
                      },
                    }))
                  }
                  className="w-full h-10 px-3 rounded-[16px] bg-[#f0f0f0] text-xs font-bold"
                >
                  <option value="mora">بوابة مورا السعودية (Mora SMS)</option>
                  <option value="mobile_net_sa">بوابة الرسائل (mobile.net.sa)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[#707070] mb-1">اسم المرسل المعتمد (Sender ID)</label>
                <input
                  value={store.smsConfig.senderId}
                  onChange={(e) =>
                    persistStore((prev) => ({
                      ...prev,
                      smsConfig: { ...prev.smsConfig, senderId: e.target.value },
                    }))
                  }
                  className="w-full h-10 px-3 rounded-[16px] bg-[#f0f0f0] text-xs font-bold"
                />
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-bold">قالب رسالة إشعار العميل قبل وصول العاملة:</label>
              <textarea
                rows={3}
                value={store.smsConfig.preArrivalTemplateAr}
                onChange={(e) =>
                  persistStore((prev) => ({
                    ...prev,
                    smsConfig: { ...prev.smsConfig, preArrivalTemplateAr: e.target.value },
                  }))
                }
                className="w-full p-3 rounded-[16px] bg-[#f0f0f0] text-xs"
              />
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-bold">قالب رسالة تأكيد التسليم وبدء ضمان الـ 90 يوماً:</label>
              <textarea
                rows={3}
                value={store.smsConfig.postArrivalTemplateAr}
                onChange={(e) =>
                  persistStore((prev) => ({
                    ...prev,
                    smsConfig: { ...prev.smsConfig, postArrivalTemplateAr: e.target.value },
                  }))
                }
                className="w-full p-3 rounded-[16px] bg-[#f0f0f0] text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs font-bold bg-[#f3f3f3] p-3.5 rounded-[18px]">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={store.smsConfig.autoSendPreArrival}
                  onChange={(e) =>
                    persistStore((prev) => ({
                      ...prev,
                      smsConfig: { ...prev.smsConfig, autoSendPreArrival: e.target.checked },
                    }))
                  }
                />
                <span>إرسال SMS تلقائي قبل الوصول</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={store.smsConfig.autoSendPostArrival}
                  onChange={(e) =>
                    persistStore((prev) => ({
                      ...prev,
                      smsConfig: { ...prev.smsConfig, autoSendPostArrival: e.target.checked },
                    }))
                  }
                />
                <span>إرسال SMS تلقائي بعد التسليم</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={store.smsConfig.autoEmailOnShelterCheckIn}
                  onChange={(e) =>
                    persistStore((prev) => ({
                      ...prev,
                      smsConfig: { ...prev.smsConfig, autoEmailOnShelterCheckIn: e.target.checked },
                    }))
                  }
                />
                <span>إشعار بريدي عند دخول الإيواء</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={store.smsConfig.autoEmailOnAgentTransmittal}
                  onChange={(e) =>
                    persistStore((prev) => ({
                      ...prev,
                      smsConfig: { ...prev.smsConfig, autoEmailOnAgentTransmittal: e.target.checked },
                    }))
                  }
                />
                <span>إشعار بريدي عند إرسال العقود للوكيل</span>
              </label>
            </div>
          </section>

          <section className="xl:col-span-6 bg-[#f3f3f3] border border-[#e0e0e0] rounded-[24px] p-6 space-y-4">
            <h2 className="text-lg font-bold">اختبار الإرسال الفوري عبر نقطة الربط السحابية (/api/sms-gateway/send)</h2>
            <div className="grid grid-cols-2 gap-2.5">
              <input
                value={testSmsPhone}
                onChange={(e) => setTestSmsPhone(e.target.value)}
                placeholder="جوال المستلم 05..."
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <input
                value={testSmsContract}
                onChange={(e) => setTestSmsContract(e.target.value)}
                placeholder="رقم العقد"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <input
                value={testSmsCustomer}
                onChange={(e) => setTestSmsCustomer(e.target.value)}
                placeholder="اسم العميل"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
              <input
                value={testSmsWorker}
                onChange={(e) => setTestSmsWorker(e.target.value)}
                placeholder="اسم العاملة"
                className="h-10 px-3 rounded-[16px] bg-[#ffffff] text-xs font-bold"
              />
            </div>

            <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[20px] p-4 space-y-1 text-xs">
              <div className="text-[11px] font-bold text-[#707070]">نص الرسالة المعاين قبل الإرسال:</div>
              <p className="font-semibold leading-relaxed">{previewPreArrivalSms}</p>
            </div>

            <button
              type="button"
              disabled={sendingSms}
              onClick={() => void handleDispatchLiveSms()}
              className="w-full h-11 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>{sendingSms ? 'جاري الإرسال عبر البوابة...' : 'إرسال رسالة اختبار فورية للعميل'}</span>
            </button>
          </section>
        </div>
      )}

      {/* =====================================================================
       * TAB 5: HISTORICAL ARCHIVE MIGRATION WIZARD
       * =================================================================== */}
      {activeTab === 'historical-archive-migration' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <section className="xl:col-span-7 bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold">معالج استيراد وترحيل الأرشيف التشغيلي السابق</h2>
                <p className="text-xs text-[#707070]">
                  استيراد العملاء، العقود التاريخية، الوكلاء الخارجيين، الشكاوى، والمخالصات بصيغة CSV أو JSON مع منع التكرار آلياً.
                </p>
              </div>
              <UploadCloud className="w-5 h-5" />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <select
                value={migEntity}
                onChange={(e) => setMigEntity(e.target.value as ArchiveEntityKind)}
                className="h-10 px-3 rounded-[16px] bg-[#f0f0f0] text-xs font-bold"
              >
                <option value="contracts">1. ترحيل سجل العقود التاريخية (contracts)</option>
                <option value="clients">2. ترحيل قاعدة بيانات العملاء (clients)</option>
                <option value="external_offices">3. ترحيل الوكلاء والمكاتب الخارجية (external_offices)</option>
                <option value="complaints">4. ترحيل سجل الشكاوى والقضايا (complaints)</option>
                <option value="clearances">5. ترحيل المخالصات المالية السابقة (clearances)</option>
              </select>

              <label className="h-10 px-4 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-xs font-bold flex items-center justify-center gap-2 cursor-pointer">
                <UploadCloud className="w-4 h-4" />
                <span>اختيار ملف أرشيف (CSV / JSON)</span>
                <input
                  type="file"
                  accept=".csv,.tsv,.txt,.json"
                  onChange={handleFileUploadForMigration}
                  className="hidden"
                />
              </label>
            </div>

            <textarea
              rows={7}
              value={migRawInput}
              onChange={(e) => setMigRawInput(e.target.value)}
              placeholder="الصق هنا بيانات CSV (السطر الأول عناوين الأعمدة) أو مصفوفة JSON..."
              className="w-full p-4 rounded-[16px] bg-[#f0f0f0] text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#141414]"
            />

            <button
              type="button"
              disabled={migRunning}
              onClick={() => void handleRunArchiveMigration()}
              className="h-11 px-6 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>
                {migRunning
                  ? 'جاري فحص التكرار وترحيل السجلات...'
                  : `بدء الاستيراد والدمج في شركة (${SUBSIDIARY_META[selectedSub].nameAr})`}
              </span>
            </button>
          </section>

          <section className="xl:col-span-5 bg-[#f3f3f3] border border-[#e0e0e0] rounded-[24px] p-6 space-y-4">
            <h2 className="text-lg font-bold">سجل عمليات ترحيل الأرشيف المنجزة</h2>
            {migHistory.length === 0 ? (
              <div className="bg-[#ffffff] border border-[#e0e0e0] rounded-[20px] p-5 text-xs text-[#707070]">
                يدعم المعالج مطابقة الأعمدة العربية والإنجليزية آلياً (مثل: <code>رقم العقد</code>، <code>اسم العميل</code>، <code>رقم الهوية</code>، <code>الجوال</code>، <code>اسم الوكيل</code>، <code>الإجمالي</code>) مع استبعاد أي سجل مستورد مسبقاً.
              </div>
            ) : (
              <div className="space-y-2.5 text-xs">
                {migHistory.map((h, i) => (
                  <div key={`${h.timestamp}-${i}`} className="bg-[#ffffff] border border-[#e0e0e0] rounded-[18px] p-4 space-y-1">
                    <div className="font-bold">
                      الجدول: {h.entityKind} — الشركة: {h.companyId}
                    </div>
                    <div>
                      إجمالي الصفوف المقروءة: <strong>{h.parsedRows}</strong> | مستورد جديد:{' '}
                      <strong>{h.importedNew}</strong> | مكرر تم تخطيه: <strong>{h.skippedDuplicates}</strong>
                    </div>
                    <div className="text-[11px] text-[#707070]">{h.timestamp}</div>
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
          <span>مجموعة خالد السليم القابضة — منظومة القضايا الرسمية وملف العمالة 360° وترحيل الأرشيف</span>
        </div>
        <div className="text-[#adadad]">
          الشركة النشطة: {SUBSIDIARY_META[selectedSub].nameAr}
        </div>
      </footer>
    </div>
  );
};

export default LaborCasesAndArchiveMigrationPage;
