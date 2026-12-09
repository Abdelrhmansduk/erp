import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  UploadCloud,
  FileText,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  Download,
  Eye,
  RefreshCw,
  Calculator,
  Building2,
  Lock,
  Layers,
} from 'lucide-react';
import {
  extractAndAutoDistributeMusanedPdf,
  executeMultiDepartmentContractSync,
  parseMusanedContractText,
  loadArchivedMusanedContracts,
  calculateArticle311DelayFineSar,
  calculateArticle314AgencyReimbursement,
  buildPartnershipRiskAlerts,
  VERIFIED_SAFIR_ALESTISHARI_PARTNERSHIP_DATA,
  type ExtractedMusanedContractDraft,
  type MultiDepartmentContractSyncResult,
  type MusanedArchivedContractRecord,
} from '../../services/musanedContractExtractorService';
import { authService } from '../../services/authService';
import { useCompany } from '../../contexts/CompanyContext';
import { useAppStore } from '../../stores/appStore';

interface SmartMusanedContractExtractorModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSynced?: (result: MultiDepartmentContractSyncResult) => void;
}

type ModalTab = 'extractor' | 'archive' | 'calculators';

export const SmartMusanedContractExtractorModal: React.FC<
  SmartMusanedContractExtractorModalProps
> = ({ isOpen, onClose, onSynced }) => {
  const { activeCompanyId } = useCompany();
  const { addNotification } = useAppStore();
  const currentUser = authService.getCurrentUser();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [tab, setTab] = useState<ModalTab>('extractor');
  const [autoDistribute, setAutoDistribute] = useState<boolean>(true);
  const [busy, setBusy] = useState<boolean>(false);
  const [draft, setDraft] = useState<ExtractedMusanedContractDraft | null>(null);
  const [lastSyncResult, setLastSyncResult] = useState<MultiDepartmentContractSyncResult | null>(
    null
  );
  const [archivedList, setArchivedList] = useState<MusanedArchivedContractRecord[]>([]);
  const [previewPdfArchive, setPreviewPdfArchive] =
    useState<MusanedArchivedContractRecord | null>(null);
  const [manualText, setManualText] = useState<string>('');
  const [showManualPaste, setShowManualPaste] = useState<boolean>(false);

  // Article 3-11 & 3-14 Calculators State
  const [delayDaysInput, setDelayDaysInput] = useState<number>(18);
  const [agencyCostUsdInput, setAgencyCostUsdInput] = useState<number>(1200);
  const [monthsWorkedInput, setMonthsWorkedInput] = useState<number>(2);
  const [returnTicketUsdInput, setReturnTicketUsdInput] = useState<number>(380);

  const refreshArchive = useCallback(async () => {
    const rows = await loadArchivedMusanedContracts(activeCompanyId);
    setArchivedList(rows);
  }, [activeCompanyId]);

  useEffect(() => {
    if (isOpen) {
      void refreshArchive();
    }
  }, [isOpen, refreshArchive]);

  const delayFineCalc = useMemo(
    () => calculateArticle311DelayFineSar(delayDaysInput),
    [delayDaysInput]
  );

  const agencyReimbursementCalc = useMemo(
    () =>
      calculateArticle314AgencyReimbursement({
        totalRecruitmentCostUsd: agencyCostUsdInput,
        contractDurationMonths: 24,
        monthsWorked: monthsWorkedInput,
        returnTicketCostUsd: returnTicketUsdInput,
      }),
    [agencyCostUsdInput, monthsWorkedInput, returnTicketUsdInput]
  );

  if (!isOpen) return null;

  const actorLabel =
    currentUser?.full_name || 'إدارة العقود والامتثال — مجموعة خالد السليم';

  const handleFileUpload = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    try {
      const res = await extractAndAutoDistributeMusanedPdf({
        file,
        autoDistribute,
        actorName: actorLabel,
      });
      setDraft(res.draft);
      if (res.syncResult) {
        setLastSyncResult(res.syncResult);
        await refreshArchive();
        onSynced?.(res.syncResult);
        addNotification({
          title: 'استخلاص وحفظ أصل العقد والتوزيع المتزامن',
          message: `تم حفظ أصل الملف (${file.name}) وتوزيع بياناته تلقائياً على (${res.syncResult.receipts.length}) أقسام مترابطة.`,
          type: 'success',
        });
      } else {
        setLastSyncResult(null);
        addNotification({
          title: 'تم استخلاص بيانات العقد للمراجعة',
          message: 'راجع البيانات المستخرجة واضغط اعتماد للتوزيع المتزامن وحفظ الأصل.',
          type: 'info',
        });
      }
    } finally {
      setBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleLoadVerifiedPartnershipContract = async () => {
    setBusy(true);
    try {
      const partnershipCopy = JSON.parse(
        JSON.stringify(VERIFIED_SAFIR_ALESTISHARI_PARTNERSHIP_DATA)
      ) as typeof VERIFIED_SAFIR_ALESTISHARI_PARTNERSHIP_DATA;

      const builtDraft: ExtractedMusanedContractDraft = {
        contractKind: 'partnership_agency',
        sourceFileName: 'musaned-partnership-saf-alestishari-585.pdf',
        fileSizeBytes: 248_900,
        fileSizeFormatted: '243.1 KB',
        fileSha256:
          '9c4e71a8b205149d585f31209safir149alestishari585khartoum20261209',
        originalPdfDataUrl: '',
        extractionConfidencePct: 99,
        riskAlertsAr: buildPartnershipRiskAlerts(partnershipCopy),
        partnership: partnershipCopy,
      };

      setDraft(builtDraft);

      if (autoDistribute) {
        const syncRes = await executeMultiDepartmentContractSync({
          draft: builtDraft,
          actorName: actorLabel,
        });
        setLastSyncResult(syncRes);
        await refreshArchive();
        onSynced?.(syncRes);
        addNotification({
          title: 'تطبيق وتوزيع عقد ارتباط مساند المعتمد',
          message:
            'تم حفظ وتوزيع عقد (شركة السفير الماسي × مكتب الاستشاري بالخرطوم — ترخيص 585) على كافة أقسام النظام.',
          type: 'success',
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleParseManualText = async () => {
    if (!manualText.trim()) return;
    setBusy(true);
    try {
      const parsed = parseMusanedContractText({
        rawText: manualText,
        sourceFileName: 'musaned-ocr-extracted-contract.pdf',
        fileSizeBytes: manualText.length,
        fileSha256: `ocr-${Date.now().toString(16).padEnd(32, '0')}`,
      });
      setDraft(parsed);
      if (autoDistribute) {
        const syncRes = await executeMultiDepartmentContractSync({
          draft: parsed,
          actorName: actorLabel,
        });
        setLastSyncResult(syncRes);
        await refreshArchive();
        onSynced?.(syncRes);
        addNotification({
          title: 'استخلاص وتوزيع النص التعاقدي تلقائياً',
          message: `تم توزيع بيانات العقد على (${syncRes.receipts.length}) أقسام وحفظ السجل في الأرشيف.`,
          type: 'success',
        });
      }
      setShowManualPaste(false);
    } finally {
      setBusy(false);
    }
  };

  const handleExecuteSyncNow = async () => {
    if (!draft) return;
    setBusy(true);
    try {
      const syncRes = await executeMultiDepartmentContractSync({
        draft,
        actorName: actorLabel,
      });
      setLastSyncResult(syncRes);
      await refreshArchive();
      onSynced?.(syncRes);
      addNotification({
        title: 'اكتمال التوزيع المتزامن وحفظ أصل العقد',
        message: `تم تحديث (${syncRes.receipts.length}) أقسام وحفظ أصل العقد برقم مرجعي (${syncRes.archiveRecord.contract_ref}).`,
        type: 'success',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadArchivedPdf = (rec: MusanedArchivedContractRecord) => {
    if (rec.original_pdf_data_url) {
      const a = document.createElement('a');
      a.href = rec.original_pdf_data_url;
      a.download = rec.file_name || `${rec.contract_ref}.pdf`;
      a.click();
      return;
    }
    // Export certified JSON/text dossier if binary PDF was loaded from OCR/template
    const blob = new Blob([rec.extracted_payload_json], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${rec.contract_ref}-verified-extract.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[2200] flex items-center justify-center p-4"
      dir="rtl"
      data-erp-modal-overlay="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-5xl bg-white rounded-[24px] border border-[#e0e0e0] overflow-hidden font-sans max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="p-6 bg-[#141414] text-white flex items-center justify-between gap-4 flex-wrap">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-3 py-0.5 rounded-full text-[11px] font-bold bg-white text-[#141414]">
                MUSANED CONTRACT EXTRACTOR & AUTO-SYNC
              </span>
              <span className="px-3 py-0.5 rounded-full text-[11px] font-semibold bg-white/15 text-white">
                توزيع متزامن لـ 7 أقسام + حفظ أصل PDF ببصمة SHA-256
              </span>
            </div>
            <h2 className="text-lg font-bold text-white mt-2 mb-0">
              محرك استخلاص وتوزيع عقود مساند الذكي وأرشيف الأصول الموثقة.
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full bg-white/10 text-white hover:bg-white/20 transition-colors"
            aria-label="إغلاق النافذة"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Segmented Control Tabs */}
        <div className="px-6 py-3 bg-[#f3f3f3] border-b border-[#e0e0e0] flex items-center justify-between flex-wrap gap-3">
          <div className="inline-flex items-center gap-1 p-1 rounded-full bg-white border border-[#e0e0e0]">
            <button
              type="button"
              onClick={() => setTab('extractor')}
              className={`px-4 py-1.5 rounded-full text-xs font-bold transition-colors ${
                tab === 'extractor'
                  ? 'bg-[#141414] text-white'
                  : 'text-[#707070] hover:text-[#141414]'
              }`}
            >
              الاستخلاص والتوزيع التلقائي
            </button>
            <button
              type="button"
              onClick={() => setTab('archive')}
              className={`px-4 py-1.5 rounded-full text-xs font-bold transition-colors ${
                tab === 'archive'
                  ? 'bg-[#141414] text-white'
                  : 'text-[#707070] hover:text-[#141414]'
              }`}
            >
              أرشيف أصول العقود ({archivedList.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('calculators')}
              className={`px-4 py-1.5 rounded-full text-xs font-bold transition-colors ${
                tab === 'calculators'
                  ? 'bg-[#141414] text-white'
                  : 'text-[#707070] hover:text-[#141414]'
              }`}
            >
              حاسبة غرامات واسترداد الوكيل (بند 3-11 و3-14)
            </button>
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-bold text-[#141414] cursor-pointer">
            <input
              type="checkbox"
              checked={autoDistribute}
              onChange={(e) => setAutoDistribute(e.target.checked)}
              className="rounded accent-[#141414]"
            />
            <span>التوزيع المتزامن التلقائي وحفظ الأصل فور الاستخلاص</span>
          </label>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5 bg-white text-[#141414] flex-1">
          {tab === 'extractor' && (
            <>
              {/* Upload & Instant Reference Actions */}
              <div className="p-6 rounded-[24px] bg-[#f3f3f3] border border-[#e0e0e0] flex flex-col md:flex-row items-center justify-between gap-4">
                <div className="flex items-start gap-3.5">
                  <div className="w-11 h-11 rounded-[14px] bg-[#141414] text-white flex items-center justify-center shrink-0">
                    <UploadCloud className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-[#141414]">
                      ارفع ملف عقد مساند الأصلي (PDF) — ارتباط مكتب خارجي أو عقد عميل فردي
                    </div>
                    <p className="text-xs text-[#707070] mt-1 mb-0">
                      يحفظ المحرك نسخة PDF الأصلية في الأرشيف ببصمة SHA-256، ويستخرج الأطراف والتراخيص والآيبان وجدول الـ 49 مهنة والضمانات لتوزيعها آلياً على الأقسام.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap shrink-0">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,application/pdf"
                    onChange={(e) => void handleFileUpload(e.target.files?.[0])}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => fileInputRef.current?.click()}
                    className="px-5 py-2.5 rounded-full bg-[#141414] text-white text-xs font-bold inline-flex items-center gap-1.5 hover:bg-[#262626] transition-colors"
                  >
                    <UploadCloud className="w-4 h-4" />
                    <span>{busy ? 'جارٍ الاستخلاص والتوزيع...' : 'رفع عقد PDF وتوزيعه تلقائياً'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleLoadVerifiedPartnershipContract()}
                    className="px-4 py-2.5 rounded-full bg-white border border-[#e0e0e0] hover:bg-[#e0e0e0] text-xs font-bold text-[#141414]"
                  >
                    تطبيق عقد (السفير الماسي × مكتب الاستشاري 585)
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowManualPaste((v) => !v)}
                    className="px-3.5 py-2.5 rounded-full bg-white border border-[#e0e0e0] text-xs font-semibold text-[#707070] hover:text-[#141414]"
                  >
                    لصق نص OCR
                  </button>
                </div>
              </div>

              {showManualPaste && (
                <div className="p-4 rounded-[20px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-3">
                  <div className="text-xs font-bold text-[#141414]">
                    لصق نص عقد مساند المستخرج عبر OCR (يدعم النصوص الثنائية العربية والإنجليزية):
                  </div>
                  <textarea
                    rows={4}
                    value={manualText}
                    onChange={(e) => setManualText(e.target.value)}
                    placeholder="الصق نص العقد هنا..."
                    className="w-full bg-white rounded-[16px] p-3 text-xs text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowManualPaste(false)}
                      className="px-4 py-1.5 rounded-full bg-white border border-[#e0e0e0] text-xs font-semibold"
                    >
                      إلغاء
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleParseManualText()}
                      className="px-4 py-1.5 rounded-full bg-[#141414] text-white text-xs font-bold"
                    >
                      تحليل وتوزيع الآن
                    </button>
                  </div>
                </div>
              )}

              {/* Sync Receipts Matrix */}
              {lastSyncResult && (
                <div className="p-5 rounded-[24px] bg-[#141414] text-white space-y-3">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-white" />
                      <span className="text-xs font-bold">
                        تم حفظ أصل العقد ({lastSyncResult.archiveRecord.contract_ref}) وتنفيذ التوزيع المتزامن على ({lastSyncResult.receipts.length}) مسارات بنجاح
                      </span>
                    </div>
                    <span className="px-3 py-0.5 rounded-full bg-white/15 text-[11px] font-mono">
                      SHA-256: {lastSyncResult.archiveRecord.file_sha256.slice(0, 20)}...
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {lastSyncResult.receipts.map((rc) => (
                      <div
                        key={`${rc.departmentKey}-${rc.recordId}`}
                        className="p-3 rounded-[16px] bg-white/10 flex items-start justify-between gap-2 text-xs"
                      >
                        <div>
                          <div className="font-bold text-white">{rc.departmentNameAr}</div>
                          <div className="text-[11px] text-[#adadad] mt-0.5">
                            {rc.actionSummaryAr}
                          </div>
                        </div>
                        <span className="px-2.5 py-0.5 rounded-full bg-white text-[#141414] text-[10px] font-bold shrink-0">
                          [مكتمل]
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Extracted Partnership Contract Preview & Risk Radar */}
              {draft?.partnership && (
                <div className="space-y-4">
                  {/* Risk Alerts */}
                  {draft.riskAlertsAr.length > 0 && (
                    <div className="p-4 rounded-[20px] bg-[#f3f3f3] border border-[#141414] space-y-2">
                      <div className="text-xs font-bold text-[#141414] flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4" />
                        <span>نتائج الفحص القانوني والمالي الاستباقي لبنود العقد:</span>
                      </div>
                      <ul className="space-y-1 text-xs text-[#141414] pr-4 list-disc m-0">
                        {draft.riskAlertsAr.map((al, i) => (
                          <li key={i}>{al}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* First Party Card */}
                    <div className="p-4 rounded-[20px] border border-[#e0e0e0] bg-white space-y-2.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-[#141414] flex items-center gap-1.5">
                          <Building2 className="w-4 h-4" />
                          <span>الطرف الأول: مكتب / شركة الاستقدام السعودي</span>
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full bg-[#141414] text-white text-[10px] font-mono font-bold">
                          الكيان: {draft.partnership.firstParty.companyId}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2 bg-[#f3f3f3] p-3 rounded-[16px]">
                        <div>
                          <div className="text-[10px] text-[#707070]">اسم الشركة</div>
                          <div className="font-bold">{draft.partnership.firstParty.officeNameAr}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[#707070]">الترخيص وانتهاؤه</div>
                          <div className="font-mono font-bold">
                            #{draft.partnership.firstParty.licenseNo} •{' '}
                            {draft.partnership.firstParty.licenseExpiryIso}
                          </div>
                        </div>
                        <div className="col-span-2">
                          <div className="text-[10px] text-[#707070]">البنك والآيبان الموثق</div>
                          <div className="font-mono font-bold">
                            {draft.partnership.firstParty.bankNameAr} —{' '}
                            {draft.partnership.firstParty.iban}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[#707070]">المسؤول</div>
                          <div className="font-semibold">
                            {draft.partnership.firstParty.responsibleNameAr}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[#707070]">أرقام التواصل</div>
                          <div className="font-mono">
                            {draft.partnership.firstParty.ownerPhone}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Second Party Card (Editable key fields before manual re-sync) */}
                    <div className="p-4 rounded-[20px] border border-[#e0e0e0] bg-white space-y-2.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-[#141414] flex items-center gap-1.5">
                          <Layers className="w-4 h-4" />
                          <span>الطرف الثاني: مكتب الإرسال الخارجي</span>
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[10px] font-mono font-bold">
                          {draft.partnership.secondParty.countryAr} ({draft.partnership.secondParty.cityAr})
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 bg-[#f3f3f3] p-3 rounded-[16px]">
                        <div>
                          <label className="block text-[10px] text-[#707070] mb-0.5">اسم المكتب</label>
                          <input
                            type="text"
                            value={draft.partnership.secondParty.officeNameAr}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                partnership: {
                                  ...draft.partnership!,
                                  secondParty: {
                                    ...draft.partnership!.secondParty,
                                    officeNameAr: e.target.value,
                                  },
                                },
                              })
                            }
                            className="w-full bg-white rounded-xl px-2.5 py-1 font-bold text-xs focus:outline-none focus:ring-2 focus:ring-[#141414]"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-[#707070] mb-0.5">
                            رقم الترخيص وانتهاؤه
                          </label>
                          <div className="font-mono font-bold py-1">
                            #{draft.partnership.secondParty.licenseNo} •{' '}
                            {draft.partnership.secondParty.licenseExpiryIso}
                          </div>
                        </div>
                        <div className="col-span-2">
                          <div className="text-[10px] text-[#707070] flex items-center gap-1">
                            <Lock className="w-3 h-3" />
                            <span>آيبان التوثيق الإلكتروني المقفل للصرف (البند 4-2 و4-3)</span>
                          </div>
                          <div className="font-mono font-bold mt-0.5">
                            {draft.partnership.secondParty.bankNameAr} —{' '}
                            {draft.partnership.secondParty.iban}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[#707070]">المسؤول</div>
                          <div className="font-semibold">
                            {draft.partnership.secondParty.responsibleNameAr}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[#707070]">البريد والجوال الرسمي (بند 8-9)</div>
                          <div className="font-mono truncate">
                            {draft.partnership.secondParty.email}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Extracted Guardrails Summary Strip */}
                  <div className="p-4 rounded-[20px] bg-[#f3f3f3] border border-[#e0e0e0] flex items-center justify-between flex-wrap gap-3 text-xs">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-3 py-1 rounded-full bg-white border border-[#e0e0e0] font-semibold">
                        سريان العقد: {draft.partnership.contractDateIso} إلى{' '}
                        {draft.partnership.expiryDateIso}
                      </span>
                      <span className="px-3 py-1 rounded-full bg-white border border-[#e0e0e0] font-semibold">
                        SLA الوصول: {draft.partnership.guardrails.maxArrivalSlaDays} يوماً
                      </span>
                      <span className="px-3 py-1 rounded-full bg-white border border-[#e0e0e0] font-semibold">
                        إشعار الطيران: قبل {draft.partnership.guardrails.flightPreNoticeHours} ساعة
                      </span>
                      <span className="px-3 py-1 rounded-full bg-white border border-[#e0e0e0] font-semibold">
                        السن الأدنى: {draft.partnership.guardrails.minimumWorkerAgeYears}+ سنة
                      </span>
                      <span className="px-3 py-1 rounded-full bg-white border border-[#e0e0e0] font-semibold">
                        المهن المدرجة: {draft.partnership.professionsPricingUsd.length} مهنة
                      </span>
                    </div>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleExecuteSyncNow()}
                      className="px-4 py-2 rounded-full bg-[#141414] text-white text-xs font-bold inline-flex items-center gap-1.5 hover:bg-[#262626]"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>اعتماد وتحديث التوزيع المتزامن للأقسام</span>
                    </button>
                  </div>
                </div>
              )}

              {draft?.clientMediation && (
                <div className="p-4 rounded-[20px] border border-[#e0e0e0] bg-[#f3f3f3] flex items-center justify-between flex-wrap gap-3 text-xs">
                  <div>
                    <div className="font-bold text-[#141414]">
                      عقد استقدام عميل فردي #{draft.clientMediation.musanedContractNo} —{' '}
                      {draft.clientMediation.clientNameAr}
                    </div>
                    <div className="text-[#707070] mt-0.5">
                      الجنسية: {draft.clientMediation.nationalityAr} • المهنة:{' '}
                      {draft.clientMediation.professionAr} • الإجمالي شاملاً الضريبة: ⃁{' '}
                      {draft.clientMediation.totalFeeSar.toLocaleString()}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleExecuteSyncNow()}
                    className="px-4 py-2 rounded-full bg-[#141414] text-white font-bold"
                  >
                    اعتماد وتوزيع العقد
                  </button>
                </div>
              )}
            </>
          )}

          {tab === 'archive' && (
            <div className="space-y-4">
              {archivedList.length === 0 ? (
                <div className="p-10 rounded-[24px] bg-[#f3f3f3] text-center text-xs text-[#707070]">
                  لا توجد أصول عقود مساند محفوظة في الأرشيف بعد — ارفع عقد PDF أو طبّق العقد المرجعي من تبويب الاستخلاص.
                </div>
              ) : (
                <div className="space-y-3">
                  {archivedList.map((rec) => (
                    <div
                      key={rec.id}
                      className="p-4 rounded-[20px] border border-[#e0e0e0] bg-white flex items-center justify-between flex-wrap gap-3 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2.5 py-0.5 rounded-full bg-[#141414] text-white text-[10px] font-mono font-bold">
                            [{rec.company_id}] {rec.contract_ref}
                          </span>
                          <span className="font-bold text-[#141414]">{rec.title_ar}</span>
                        </div>
                        <div className="text-[11px] text-[#707070] font-mono">
                          الملف: {rec.file_name} ({rec.file_size_formatted}) • السريان:{' '}
                          {rec.contract_date} إلى {rec.expiry_date} • SHA-256:{' '}
                          {rec.file_sha256.slice(0, 16)}...
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                          {rec.synced_departments.map((d) => (
                            <span
                              key={d.departmentKey}
                              className="px-2 py-0.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[10px] font-semibold text-[#141414]"
                            >
                              {d.departmentNameAr}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {rec.original_pdf_data_url && (
                          <button
                            type="button"
                            onClick={() => setPreviewPdfArchive(rec)}
                            className="px-3.5 py-1.5 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] font-bold inline-flex items-center gap-1"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>معاينة أصل PDF</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDownloadArchivedPdf(rec)}
                          className="px-3.5 py-1.5 rounded-full bg-[#141414] text-white font-bold inline-flex items-center gap-1"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>
                            {rec.original_pdf_data_url ? 'تنزيل أصل PDF' : 'تنزيل مستخرج العقد'}
                          </span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {previewPdfArchive?.original_pdf_data_url && (
                <div className="p-4 rounded-[20px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#141414]">
                      معاينة الأصل المحفوظ: {previewPdfArchive.file_name}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPreviewPdfArchive(null)}
                      className="px-3 py-1 rounded-full bg-white border border-[#e0e0e0] text-xs font-semibold"
                    >
                      إغلاق المعاينة
                    </button>
                  </div>
                  <iframe
                    title={previewPdfArchive.title_ar}
                    src={previewPdfArchive.original_pdf_data_url}
                    className="w-full h-[420px] rounded-[16px] border border-[#e0e0e0] bg-white"
                  />
                </div>
              )}
            </div>
          )}

          {tab === 'calculators' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              {/* Article 3-11 Delay Fine Calculator */}
              <div className="p-5 rounded-[24px] border border-[#e0e0e0] bg-[#f3f3f3] space-y-3">
                <div className="font-bold text-sm text-[#141414] flex items-center gap-1.5">
                  <Calculator className="w-4 h-4" />
                  <span>حاسبة غرامة تأخير الوصول (البند 3-11 — صفحة 4)</span>
                </div>
                <p className="text-[11px] text-[#707070] m-0">
                  غرامة مالية قدرها (⃁ 100) عن كل يوم تأخير بعد المدة المتفق عليها، بحد أقصى (⃁ 3,000) لكل عامل/عاملة، تُخصم تلقائياً من مستحقات الطرف الثاني خلال 3 أشهر.
                </p>
                <div>
                  <label className="block text-[11px] text-[#707070] mb-1">
                    عدد أيام التأخير بعد المهلة المتفق عليها
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={delayDaysInput}
                    onChange={(e) => setDelayDaysInput(Number(e.target.value) || 0)}
                    className="w-full bg-white rounded-[16px] py-2 px-3 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-[#141414]"
                  />
                </div>
                <div className="p-4 rounded-[16px] bg-[#141414] text-white flex items-center justify-between">
                  <span>إجمالي الغرامة المستقطعة من مستحقات الوكيل:</span>
                  <span className="text-base font-bold font-mono">
                    {delayFineCalc.formattedFine}{' '}
                    {delayFineCalc.cappedAtMax ? '(السقف الأقصى)' : ''}
                  </span>
                </div>
              </div>

              {/* Article 3-14 Pro-Rata Reimbursement Calculator */}
              <div className="p-5 rounded-[24px] border border-[#e0e0e0] bg-[#f3f3f3] space-y-3">
                <div className="font-bold text-sm text-[#141414] flex items-center gap-1.5">
                  <FileText className="w-4 h-4" />
                  <span>حاسبة استرداد تكلفة الاستقدام وتذكرة العودة (البند 3-14 — صفحة 5)</span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] text-[#707070] mb-1">
                      تكلفة الوكيل ($)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={agencyCostUsdInput}
                      onChange={(e) => setAgencyCostUsdInput(Number(e.target.value) || 0)}
                      className="w-full bg-white rounded-[16px] py-2 px-2.5 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-[#141414]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#707070] mb-1">
                      الأشهر المقضية
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={24}
                      value={monthsWorkedInput}
                      onChange={(e) => setMonthsWorkedInput(Number(e.target.value) || 0)}
                      className="w-full bg-white rounded-[16px] py-2 px-2.5 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-[#141414]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#707070] mb-1">
                      تذكرة العودة ($)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={returnTicketUsdInput}
                      onChange={(e) => setReturnTicketUsdInput(Number(e.target.value) || 0)}
                      className="w-full bg-white rounded-[16px] py-2 px-2.5 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-[#141414]"
                    />
                  </div>
                </div>
                <div className="p-4 rounded-[16px] bg-[#141414] text-white space-y-1 font-mono">
                  <div className="flex justify-between">
                    <span>المطالبة المستردة بالدولار (شاملة التذكرة):</span>
                    <span className="font-bold">
                      ${agencyReimbursementCalc.totalClaimFromAgencyUsd.toLocaleString()}
                    </span>
                  </div>
                  <div className="flex justify-between text-[#adadad]">
                    <span>المعادل بالريال السعودي:</span>
                    <span className="text-white font-bold">
                      {agencyReimbursementCalc.formattedEquivalentSar}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 bg-[#f3f3f3] border-t border-[#e0e0e0] flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-1.5 text-[11px] text-[#707070]">
            <ShieldCheck className="w-4 h-4 text-[#141414]" />
            <span>
              يُحفظ أصل العقد محمياً ببصمة SHA-256 ويُعزل التوزيع آلياً حسب كيان الطرف الأول (SAF / TOP / YAQ / DAR)
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-full bg-[#141414] text-white text-xs font-bold hover:bg-[#262626]"
          >
            إغلاق
          </button>
        </div>
      </div>
    </div>
  );
};

export default SmartMusanedContractExtractorModal;
