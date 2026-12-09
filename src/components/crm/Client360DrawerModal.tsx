import React, { useCallback, useEffect, useState } from 'react';
import {
  X,
  FileText,
  Receipt,
  MessageSquare,
  Share2,
  Sparkles,
  Phone,
  ShieldCheck,
  Clock,
  Star,
  Plus,
  CheckCircle2,
} from 'lucide-react';
import {
  buildCustomer360Profile,
  submitCustomerCsatSurvey,
  createClient360SupportTicket,
  type Customer360Profile,
  type CrmCsatSurvey,
} from '../../services/crmMarketingEngine';
import { CorporateAvatar } from '../common/CorporateAvatar';

interface Client360DrawerModalProps {
  client: any | null;
  onClose: () => void;
}

const TRIGGER_STAGE_LABELS: Record<CrmCsatSurvey['trigger_stage'], string> = {
  delivery: 'عند التسليم والوصول',
  day_30: 'مراجعة اليوم 30 من الضمان',
  day_90: 'ختام ضمان الـ 90 يوماً',
  ticket_closed: 'بعد إغلاق تذكرة خدمة',
};

export const Client360DrawerModal: React.FC<Client360DrawerModalProps> = ({
  client,
  onClose,
}) => {
  const [profile, setProfile] = useState<Customer360Profile | null>(null);
  const [loading, setLoading] = useState(false);
  const [actionBanner, setActionBanner] = useState<string | null>(null);

  // CSAT / NPS Inline Form
  const [showCsatForm, setShowCsatForm] = useState(false);
  const [csatStage, setCsatStage] = useState<CrmCsatSurvey['trigger_stage']>('day_30');
  const [csatScore, setCsatScore] = useState<number>(5);
  const [npsScore, setNpsScore] = useState<number>(9);
  const [csatFeedback, setCsatFeedback] = useState('');
  const [submittingCsat, setSubmittingCsat] = useState(false);

  // After-Sales Support / 90-Day Guarantee Ticket Form
  const [showTicketForm, setShowTicketForm] = useState(false);
  const [ticketCategory, setTicketCategory] = useState<
    'تأخير وصول' | 'رفض عمل' | 'استرجاع وتسوية مالية' | 'شكوى إيواء' | 'جودة وسلوك'
  >('رفض عمل');
  const [ticketPriority, setTicketPriority] = useState<'عادي' | 'مهم' | 'عاجل طارئ'>('مهم');
  const [ticketContractRef, setTicketContractRef] = useState('');
  const [ticketDescription, setTicketDescription] = useState('');
  const [submittingTicket, setSubmittingTicket] = useState(false);

  const refreshProfile = useCallback(async () => {
    if (!client) {
      setProfile(null);
      return;
    }
    setLoading(true);
    try {
      const res = await buildCustomer360Profile(client);
      setProfile(res);
      if (res.guaranteeContracts.length > 0) {
        setTicketContractRef((prev) => prev || res.guaranteeContracts[0].contractNumber);
      }
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    setActionBanner(null);
    setShowCsatForm(false);
    setShowTicketForm(false);
    void refreshProfile();
  }, [refreshProfile]);

  if (!client) return null;

  const handleCsatSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSubmittingCsat(true);
    try {
      const res = await submitCustomerCsatSurvey({
        companyId: profile.companyId,
        clientId: profile.clientId,
        clientName: profile.name,
        clientPhone: profile.phone,
        contractRef: profile.guaranteeContracts[0]?.contractNumber,
        branch: profile.branch,
        triggerStage: csatStage,
        csatScore,
        npsScore,
        feedbackText: csatFeedback.trim() || undefined,
      });
      setCsatFeedback('');
      setShowCsatForm(false);
      await refreshProfile();
      if (res.proactiveTicketId) {
        setActionBanner(
          `تم تسجيل التقييم وفتح تذكرة متابعة استباقية عاجلة رقم (${res.proactiveTicketId}) لمعالجة ملاحظات العميل فوراً.`
        );
      } else if (res.googleReviewPrompted) {
        setActionBanner(
          'تم توثيق تقييم رضا مرتفع (VIP) — العميل مؤهل لطلب مراجعة عامة ومشاركة كود الإحالة.'
        );
      } else {
        setActionBanner('تم حفظ استبيان رضا العميل (CSAT / NPS) في السجل الموحد بنجاح.');
      }
    } finally {
      setSubmittingCsat(false);
    }
  };

  const handleTicketSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !ticketDescription.trim()) return;
    setSubmittingTicket(true);
    try {
      const created = await createClient360SupportTicket({
        companyId: profile.companyId,
        clientName: profile.name,
        clientPhone: profile.phone,
        branch: profile.branch,
        contractRef: ticketContractRef || profile.guaranteeContracts[0]?.contractNumber,
        category: ticketCategory,
        priority: ticketPriority,
        description: ticketDescription,
      });
      setTicketDescription('');
      setShowTicketForm(false);
      await refreshProfile();
      setActionBanner(
        `تم فتح تذكرة خدمة ما بعد البيع رقم (${String(created.ticket_no)}) وربطها بمؤقت SLA بنجاح.`
      );
    } finally {
      setSubmittingTicket(false);
    }
  };

  const referralWhatsAppHref = profile
    ? `https://wa.me/${profile.phone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
        `عميلنا المميز ${profile.name}، رمز الإحالة الخاص بك في مجموعة خالد السليم هو (${profile.referralCode}). شاركه مع معارفك ليحصلوا على خصم فوري وتحصل على مكافأة ولاء معتمدة!`
      )}`
    : '#';

  return (
    <div
      className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[2100] flex items-center justify-center p-4"
      dir="rtl"
      data-erp-modal-overlay="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl bg-white rounded-[24px] border border-[#e0e0e0] overflow-hidden font-sans max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="p-6 bg-[#141414] text-white flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <CorporateAvatar
              name={client.name}
              type={client.type === 'شركة' ? 'client-b2b' : 'client-vip'}
              size="md"
              status={client.status === 'محظور' ? undefined : 'verified'}
            />
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-3 py-0.5 rounded-full text-[11px] font-semibold bg-white text-[#141414]">
                  ملف العميل الشامل 360°
                </span>
                {profile && (
                  <span
                    className={`px-3 py-0.5 rounded-full text-[11px] font-bold ${
                      profile.vipTier === 'ماسي VIP'
                        ? 'bg-[#0066ff] text-white'
                        : 'bg-white/15 text-white'
                    }`}
                  >
                    {profile.vipTier}
                  </span>
                )}
              </div>
              <h3 className="text-lg font-bold text-white mt-1.5 mb-0">{client.name}</h3>
              <div className="text-xs text-[#adadad] font-mono mt-0.5">
                {client.phone} • الهوية: {profile?.maskedNationalId || 'مقنّعة PDPL'} • حساب محاسبي:{' '}
                {profile?.accountCode || client.account_code || '110201'}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full bg-white/10 text-white hover:bg-white/20 transition-colors"
            aria-label="إغلاق ملف العميل"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5 bg-white text-[#141414]">
          {loading || !profile ? (
            <div className="py-12 text-center text-xs text-[#707070]">
              جارٍ تجميع السجل الموحد للعقود والفواتير والمحادثات ومصدر الاستقطاب...
            </div>
          ) : (
            <>
              {/* 4 Summary Tiles */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="p-4 rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0]">
                  <div className="text-[11px] text-[#707070] font-semibold">إجمالي العقود المسجلة</div>
                  <div className="text-xl font-bold text-[#141414] mt-1 font-mono">
                    {profile.totalContractsCount}
                  </div>
                  <div className="text-[11px] text-[#707070] mt-0.5">استقدام وتأجير</div>
                </div>

                <div className="p-4 rounded-[16px] bg-[#141414] text-white">
                  <div className="text-[11px] text-[#adadad] font-semibold">القيمة الإجمالية المفوترة</div>
                  <div className="text-lg font-bold text-white mt-1 font-mono">
                    {profile.formattedTotalInvoiced}
                  </div>
                  <div className="text-[11px] text-[#adadad] mt-0.5">مربوط بـ ZATCA</div>
                </div>

                <div className="p-4 rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0]">
                  <div className="text-[11px] text-[#707070] font-semibold">تذاكر الشكاوى المفتوحة</div>
                  <div className="text-xl font-bold text-[#141414] mt-1 font-mono">
                    {profile.openComplaintsCount}
                  </div>
                  <div className="text-[11px] text-[#707070] mt-0.5">
                    {profile.avgCsatScore
                      ? `CSAT ${profile.avgCsatScore}/5 • NPS ${profile.avgNpsScore ?? '—'}/10`
                      : 'سجل سليم'}
                  </div>
                </div>

                <div className="p-4 rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0]">
                  <div className="text-[11px] text-[#707070] font-semibold">كود الإحالة والولاء</div>
                  <div className="text-base font-bold text-[#141414] mt-1 font-mono">
                    {profile.referralCode}
                  </div>
                  <a
                    href={referralWhatsAppHref}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#141414] underline mt-1"
                  >
                    <Share2 className="w-3 h-3" />
                    <span>إرسال الكود واتساب</span>
                  </a>
                </div>
              </div>

              {actionBanner && (
                <div className="p-3.5 rounded-[16px] bg-[#141414] text-white text-xs flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{actionBanner}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActionBanner(null)}
                    className="px-2.5 py-0.5 rounded-full bg-white/15 text-[11px]"
                  >
                    إخفاء
                  </button>
                </div>
              )}

              {/* Marketing Attribution & PDPL Consent Banner */}
              <div className="p-4 rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] flex items-center justify-between flex-wrap gap-3">
                <div className="flex items-center gap-2.5">
                  <Sparkles className="w-4 h-4 text-[#141414]" />
                  <div>
                    <div className="text-[11px] text-[#707070] font-semibold">
                      مصدر الاستقطاب التسويقي الأول (First-Touch Attribution)
                    </div>
                    <div className="text-xs font-bold text-[#141414] mt-0.5">
                      {profile.attributedCampaignName}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-3 py-1 rounded-full bg-white border border-[#e0e0e0] text-[11px] font-semibold text-[#141414]">
                    الموافقة التسويقية: {profile.marketingConsentStatus}
                  </span>
                  <span className="px-3 py-1 rounded-full bg-white border border-[#e0e0e0] text-[11px] font-semibold text-[#141414]">
                    الفرع: {profile.branch}
                  </span>
                </div>
              </div>

              {/* Musaned 90-Day Guarantee & Escrow Tracker + Quick After-Sales Actions */}
              <div className="p-4 rounded-[20px] border border-[#e0e0e0] bg-white space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <h4 className="text-xs font-bold text-[#141414] flex items-center gap-1.5 m-0">
                    <Clock className="w-4 h-4" />
                    <span>ضمان مساند النظامي (90 يوماً) واستبيانات الرضا وما بعد البيع</span>
                  </h4>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => {
                        setShowCsatForm((v) => !v);
                        setShowTicketForm(false);
                      }}
                      className="px-3 py-1 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[11px] font-bold text-[#141414] inline-flex items-center gap-1"
                    >
                      <Star className="w-3 h-3" />
                      <span>تسجيل تقييم CSAT/NPS</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowTicketForm((v) => !v);
                        setShowCsatForm(false);
                      }}
                      className="px-3 py-1 rounded-full bg-[#141414] text-white text-[11px] font-bold inline-flex items-center gap-1 hover:bg-[#262626]"
                    >
                      <Plus className="w-3 h-3" />
                      <span>فتح تذكرة ضمان / دعم</span>
                    </button>
                  </div>
                </div>

                {profile.guaranteeContracts.length === 0 ? (
                  <div className="p-3 rounded-[16px] bg-[#f3f3f3] text-xs text-[#707070]">
                    لا توجد عقود استقدام خاضعة لفترة الضمان (90 يوماً) حالياً لهذا العميل.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {profile.guaranteeContracts.map((gc) => (
                      <div
                        key={gc.contractId}
                        className="p-3 rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-2 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-bold text-[#141414]">
                            {gc.contractNumber}
                          </span>
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                              gc.escrowHoldActive
                                ? 'bg-[#141414] text-white'
                                : 'bg-white border border-[#e0e0e0] text-[#141414]'
                            }`}
                          >
                            {gc.guaranteeState}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#707070]">
                          {gc.workerName} • {gc.nationality} • المرحلة: {gc.stageLabel}
                        </div>
                        {gc.contractKind === 'recruitment' && (
                          <div className="space-y-1">
                            <div className="w-full h-1.5 rounded-full bg-[#e0e0e0] overflow-hidden">
                              <div
                                className="h-full bg-[#141414] rounded-full"
                                style={{ width: `${gc.progressPct}%` }}
                              />
                            </div>
                            <div className="flex items-center justify-between text-[10px] font-mono text-[#707070]">
                              <span>انقضى: {gc.daysElapsed} يوم</span>
                              <span>
                                المتبقي من الضمان: {gc.daysRemaining} يوم{' '}
                                {gc.escrowHoldActive ? '(مبلغ الضمان محجوز Escrow)' : '(مُحرّر)'}
                              </span>
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* Inline CSAT / NPS Form */}
                {showCsatForm && (
                  <form
                    onSubmit={handleCsatSubmit}
                    className="p-4 rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-3 text-xs"
                  >
                    <div className="font-bold text-[#141414]">
                      توثيق استبيان رضا العميل (يفتح تذكرة معالجة آلياً إذا كان التقييم 2 أو أقل)
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[11px] text-[#707070] mb-1">مرحلة القياس</label>
                        <select
                          value={csatStage}
                          onChange={(e) =>
                            setCsatStage(e.target.value as CrmCsatSurvey['trigger_stage'])
                          }
                          className="w-full bg-white rounded-[16px] py-2 px-3 text-xs text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
                        >
                          {(
                            Object.keys(TRIGGER_STAGE_LABELS) as Array<
                              CrmCsatSurvey['trigger_stage']
                            >
                          ).map((st) => (
                            <option key={st} value={st}>
                              {TRIGGER_STAGE_LABELS[st]}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] text-[#707070] mb-1">
                          الرضا العام CSAT (1 - 5)
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={5}
                          value={csatScore}
                          onChange={(e) => setCsatScore(Number(e.target.value) || 5)}
                          className="w-full bg-white rounded-[16px] py-2 px-3 font-mono text-xs text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-[#707070] mb-1">
                          صافي الترويج NPS (0 - 10)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={10}
                          value={npsScore}
                          onChange={(e) => setNpsScore(Number(e.target.value) || 0)}
                          className="w-full bg-white rounded-[16px] py-2 px-3 font-mono text-xs text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
                        />
                      </div>
                    </div>
                    <div>
                      <input
                        type="text"
                        placeholder="ملاحظات العميل حول الخدمة أو أداء العاملة (اختياري)..."
                        value={csatFeedback}
                        onChange={(e) => setCsatFeedback(e.target.value)}
                        className="w-full bg-white rounded-[16px] py-2 px-3 text-xs text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
                      />
                    </div>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowCsatForm(false)}
                        className="px-3.5 py-1.5 rounded-full bg-white border border-[#e0e0e0] font-semibold"
                      >
                        إلغاء
                      </button>
                      <button
                        type="submit"
                        disabled={submittingCsat}
                        className="px-4 py-1.5 rounded-full bg-[#141414] text-white font-bold"
                      >
                        {submittingCsat ? 'جارٍ الحفظ...' : 'حفظ التقييم'}
                      </button>
                    </div>
                  </form>
                )}

                {/* Inline Support / Guarantee Ticket Form */}
                {showTicketForm && (
                  <form
                    onSubmit={handleTicketSubmit}
                    className="p-4 rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-3 text-xs"
                  >
                    <div className="font-bold text-[#141414]">
                      فتح تذكرة ضمان وخدمة ما بعد البيع مرتبطة بجدول الشكاوى الموحد (SLA)
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[11px] text-[#707070] mb-1">تصنيف البلاغ</label>
                        <select
                          value={ticketCategory}
                          onChange={(e) =>
                            setTicketCategory(
                              e.target.value as
                                | 'تأخير وصول'
                                | 'رفض عمل'
                                | 'استرجاع وتسوية مالية'
                                | 'شكوى إيواء'
                                | 'جودة وسلوك'
                            )
                          }
                          className="w-full bg-white rounded-[16px] py-2 px-3 text-xs text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
                        >
                          <option value="رفض عمل">رفض عمل خلال الضمان</option>
                          <option value="تأخير وصول">تأخير وصول</option>
                          <option value="استرجاع وتسوية مالية">استرجاع وتسوية مالية</option>
                          <option value="شكوى إيواء">شكوى إيواء واستبدال</option>
                          <option value="جودة وسلوك">جودة وسلوك</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] text-[#707070] mb-1">الأولوية ومهلة SLA</label>
                        <select
                          value={ticketPriority}
                          onChange={(e) =>
                            setTicketPriority(e.target.value as 'عادي' | 'مهم' | 'عاجل طارئ')
                          }
                          className="w-full bg-white rounded-[16px] py-2 px-3 text-xs text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
                        >
                          <option value="عاجل طارئ">عاجل طارئ (SLA 4 ساعات)</option>
                          <option value="مهم">مهم (SLA 12 ساعة)</option>
                          <option value="عادي">عادي (SLA 24 ساعة)</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] text-[#707070] mb-1">مرجع العقد</label>
                        <input
                          type="text"
                          placeholder="مثال: RC-SAF-1042"
                          value={ticketContractRef}
                          onChange={(e) => setTicketContractRef(e.target.value)}
                          className="w-full bg-white rounded-[16px] py-2 px-3 font-mono text-xs text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
                        />
                      </div>
                    </div>
                    <div>
                      <input
                        type="text"
                        required
                        placeholder="وصف الطلب أو ملاحظة الضمان بالتفصيل..."
                        value={ticketDescription}
                        onChange={(e) => setTicketDescription(e.target.value)}
                        className="w-full bg-white rounded-[16px] py-2 px-3 text-xs text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
                      />
                    </div>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowTicketForm(false)}
                        className="px-3.5 py-1.5 rounded-full bg-white border border-[#e0e0e0] font-semibold"
                      >
                        إلغاء
                      </button>
                      <button
                        type="submit"
                        disabled={submittingTicket}
                        className="px-4 py-1.5 rounded-full bg-[#141414] text-white font-bold"
                      >
                        {submittingTicket ? 'جارٍ القيد...' : 'اعتماد وفتح التذكرة'}
                      </button>
                    </div>
                  </form>
                )}

                {profile.csatHistory.length > 0 && (
                  <div className="pt-1 flex items-center gap-2 flex-wrap">
                    <span className="text-[11px] font-semibold text-[#707070]">آخر تقييمات الرضا:</span>
                    {profile.csatHistory.slice(0, 3).map((sv) => (
                      <span
                        key={sv.id}
                        className="px-2.5 py-0.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[10px] font-mono text-[#141414]"
                      >
                        {TRIGGER_STAGE_LABELS[sv.trigger_stage]}: CSAT {sv.csat_score}/5 • NPS{' '}
                        {sv.nps_score}/10
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* 2-Column Unified History */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Contracts & Invoices */}
                <div className="p-4 rounded-[20px] border border-[#e0e0e0] bg-white space-y-3">
                  <h4 className="text-xs font-bold text-[#141414] flex items-center gap-1.5 m-0">
                    <FileText className="w-4 h-4" />
                    <span>العقود والفواتير الضريبية المرتبطة</span>
                  </h4>
                  {profile.recentContracts.length === 0 && profile.recentInvoices.length === 0 ? (
                    <div className="text-xs text-[#707070] py-4 text-center bg-[#f3f3f3] rounded-2xl">
                      لا توجد عقود مفصلة مسجلة حالياً — العميل جاهز لإصدار عرض سعر أو حجز سيرة.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {profile.recentContracts.map((c: any, idx: number) => (
                        <div
                          key={c.id || idx}
                          className="p-2.5 rounded-2xl bg-[#f3f3f3] flex items-center justify-between text-xs"
                        >
                          <div>
                            <div className="font-bold font-mono text-[#141414]">
                              {c.contract_number || c.contract_no || c.id}
                            </div>
                            <div className="text-[11px] text-[#707070]">
                              {c.maid_name || c.worker_name || 'عقد تشغيلي'} • {c.nationality || ''}
                            </div>
                          </div>
                          <span className="px-2.5 py-0.5 rounded-full bg-white border border-[#e0e0e0] text-[11px] font-bold">
                            {c.status || c.stage || 'ساري'}
                          </span>
                        </div>
                      ))}
                      {profile.recentInvoices.map((inv: any, idx: number) => (
                        <div
                          key={inv.id || idx}
                          className="p-2.5 rounded-2xl bg-[#f3f3f3] flex items-center justify-between text-xs"
                        >
                          <div className="flex items-center gap-1.5">
                            <Receipt className="w-3.5 h-3.5 text-[#141414]" />
                            <span className="font-mono font-bold">
                              {inv.invoice_number || inv.id}
                            </span>
                          </div>
                          <span className="font-mono font-bold">
                            ⃁ {Number(inv.total_amount || inv.total || 0).toLocaleString()}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Complaints & WhatsApp History */}
                <div className="p-4 rounded-[20px] border border-[#e0e0e0] bg-white space-y-3">
                  <h4 className="text-xs font-bold text-[#141414] flex items-center gap-1.5 m-0">
                    <MessageSquare className="w-4 h-4" />
                    <span>سجل التواصل وتذاكر خدمة العملاء (SLA)</span>
                  </h4>
                  {profile.recentComplaints.length === 0 && profile.recentChats.length === 0 ? (
                    <div className="text-xs text-[#707070] py-4 text-center bg-[#f3f3f3] rounded-2xl">
                      سجل خدمة العملاء خالٍ من الشكاوى المفتوحة.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {profile.recentComplaints.map((tk: any, idx: number) => (
                        <div
                          key={tk.id || idx}
                          className="p-2.5 rounded-2xl bg-[#f3f3f3] flex items-center justify-between text-xs"
                        >
                          <div>
                            <div className="font-bold text-[#141414]">
                              {tk.ticket_no || tk.id} — {tk.category || tk.complaint_type}
                            </div>
                            <div className="text-[11px] text-[#707070] line-clamp-1">
                              {tk.description || tk.details}
                            </div>
                          </div>
                          <span className="px-2.5 py-0.5 rounded-full bg-white border border-[#e0e0e0] text-[11px] font-bold">
                            {tk.status}
                          </span>
                        </div>
                      ))}
                      {profile.recentChats.map((ch: any, idx: number) => (
                        <div
                          key={ch.id || idx}
                          className="p-2.5 rounded-2xl bg-[#f3f3f3] flex items-center justify-between text-xs"
                        >
                          <div className="truncate max-w-[220px] text-[#141414]">
                            واتساب: {ch.last_message}
                          </div>
                          <span className="text-[11px] text-[#707070] font-mono">{ch.time}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 bg-[#f3f3f3] border-t border-[#e0e0e0] flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-1.5 text-[11px] text-[#707070]">
            <ShieldCheck className="w-4 h-4 text-[#141414]" />
            <span>البيانات الشخصية محمية ومقنّعة وفق المادة 11 والمادة 25 من نظام PDPL السعودي</span>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={`https://wa.me/${client.phone.replace(/[^0-9]/g, '')}`}
              target="_blank"
              rel="noreferrer"
              className="px-4 py-2 rounded-full bg-[#141414] text-white text-xs font-bold inline-flex items-center gap-1.5 hover:bg-[#262626] transition-colors"
            >
              <Phone className="w-3.5 h-3.5" />
              <span>مراسلة واتساب مباشرة</span>
            </a>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-full bg-white border border-[#e0e0e0] text-xs font-bold text-[#141414] hover:bg-[#e0e0e0] transition-colors"
            >
              إغلاق
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Client360DrawerModal;
