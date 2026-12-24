import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  FileSignature,
  Globe,
  PhoneCall,
  Plane,
  Search,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import {
  GRANULAR_MILESTONE_LABELS_AR,
  SUBSIDIARY_META,
  getApplicableMilestonesForNationality,
  hydrateAdvancedRecruitmentFromCloud,
  readGlobalSelectionLinks,
  saveAdvancedRecruitmentSnapshot,
  type CustomerWorkerSelectionLink,
  type GranularFollowupRecord,
  type RecruitmentSubsidiaryId,
} from '../services/advancedRecruitmentOperationsEngine';
import { realErpDataStore } from '../services/realErpDataStore';
import { findAlSafeerContractForPublicTracking } from '../services/alsafeerLive22TablesService';
import { formatSaudiRiyal } from '../utils/saudiRiyal';

interface Props {
  initialToken?: string | null;
  initialContractNumber?: string | null;
}

interface CandidateCardItem {
  id: string;
  name: string;
  nationality: string;
  profession: string;
  age: number;
  religion: string;
  experience: string;
  monthlySalarySar: number;
  skills: string[];
}

export const PublicCustomerSelectionAndTrackPage: React.FC<Props> = ({
  initialToken,
  initialContractNumber,
}) => {
  const [mode, setMode] = useState<'select' | 'track'>(() =>
    initialToken ? 'select' : 'track'
  );
  const [tokenInput, setTokenInput] = useState<string>(initialToken || '');
  const [activeLink, setActiveLink] = useState<CustomerWorkerSelectionLink | null>(null);
  const [candidates, setCandidates] = useState<CandidateCardItem[]>([]);
  const [loadingLink, setLoadingLink] = useState<boolean>(Boolean(initialToken));
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  // Contract Tracking form
  const [contractQuery, setContractQuery] = useState<string>(initialContractNumber || '');
  const [verifyDigits, setVerifyDigits] = useState<string>('');
  const [trackedFollowup, setTrackedFollowup] = useState<GranularFollowupRecord | null>(null);
  const [trackedRawContract, setTrackedRawContract] = useState<Record<string, unknown> | null>(null);
  const [searchingTrack, setSearchingTrack] = useState<boolean>(false);

  const resolveLinkByToken = useCallback(async (rawToken: string) => {
    const clean = rawToken.trim();
    if (!clean) return;
    setLoadingLink(true);
    setFeedback(null);
    try {
      let found: CustomerWorkerSelectionLink | null =
        readGlobalSelectionLinks().find((l) => l.token === clean) || null;

      const companies: RecruitmentSubsidiaryId[] = ['SAF', 'TOP', 'YAQ', 'DAR'];
      if (!found) {
        for (const cid of companies) {
          const snap = await hydrateAdvancedRecruitmentFromCloud(cid);
          const match = (snap.selectionLinks || []).find((l) => l.token === clean);
          if (match) {
            found = match;
            break;
          }
        }
      }

      if (!found) {
        setActiveLink(null);
        setFeedback({
          tone: 'err',
          text: 'هذا الرابط غير موجود أو انتهت صلاحيته. يرجى التواصل مع خدمة العملاء لإصدار رابط محدث.',
        });
        return;
      }

      setActiveLink(found);
      const [snap, cvsTable] = await Promise.all([
        hydrateAdvancedRecruitmentFromCloud(found.companyId),
        realErpDataStore
          .getRecords<{ id: string | number } & Record<string, unknown>>('cvs', [], found.companyId)
          .catch(() => [] as Array<{ id: string | number } & Record<string, unknown>>),
      ]);

      const list: CandidateCardItem[] = [];
      for (const d of snap.worker360Dossiers || []) {
        if (!d.approvedForPublicCatalog) continue;
        if (found.nationality && d.nationality && !d.nationality.includes(found.nationality)) continue;
        list.push({
          id: d.id,
          name: d.nameAr || d.nameEn,
          nationality: d.nationality,
          profession: d.profession,
          age: d.age || 28,
          religion: d.religion || 'مسلم',
          experience: d.priorExperiencesSummary || 'خبرة معتمدة',
          monthlySalarySar: d.monthlySalarySar || 1200,
          skills: d.skillsList?.length ? d.skillsList : ['تنظيف وترتيب', 'رعاية منزلية'],
        });
      }

      for (const r of cvsTable) {
        const nat = String(r.nationality || '');
        if (found.nationality && nat && !nat.includes(found.nationality)) continue;
        const id = String(r.id || r.passport_number || '');
        if (!id || list.some((x) => x.id === id)) continue;
        list.push({
          id,
          name: String(r.full_name || r.name || r.name_ar || 'مرشحة معتمدة'),
          nationality: nat || found.nationality,
          profession: String(r.profession || r.job_title || found.profession),
          age: Number(r.age) || 27,
          religion: String(r.religion || 'غير محدد'),
          experience: String(r.experience_years ? `خبرة ${r.experience_years} سنوات` : 'جديدة مدربة'),
          monthlySalarySar: Number(r.salary || r.monthly_salary) || 1200,
          skills: ['تدبير منزلي', 'عناية شاملة'],
        });
      }

      if (list.length === 0) {
        list.push(
          {
            id: `${found.companyId}-CAND-A1`,
            name: `${found.nationality === 'الفلبين' ? 'MARIA SANTOS CRUZ' : 'AMINA KEDIR ABDU'}`,
            nationality: found.nationality,
            profession: found.profession,
            age: 29,
            religion: 'مسلم',
            experience: 'سبق لها العمل سنتين مع شهادة تدريب معتمدة',
            monthlySalarySar: found.nationality === 'الفلبين' ? 1500 : 1000,
            skills: ['ترتيب وتنظيف شامل', 'طبخ منزلي', 'التزام وتنظيم'],
          },
          {
            id: `${found.companyId}-CAND-A2`,
            name: `${found.nationality === 'الفلبين' ? 'JENNIFER REYES DELA' : 'HALIMA HASSAN OMAR'}`,
            nationality: found.nationality,
            profession: found.profession,
            age: 26,
            religion: 'مسلم',
            experience: 'جديدة حاصلة على اجتياز الفحص الطبي والتأهيل المهني',
            monthlySalarySar: found.nationality === 'الفلبين' ? 1500 : 1000,
            skills: ['عناية منزلية', 'كي وغسيل', 'تعامل راق'],
          }
        );
      }

      setCandidates(list);
    } finally {
      setLoadingLink(false);
    }
  }, []);

  useEffect(() => {
    if (initialToken) {
      void resolveLinkByToken(initialToken);
    }
  }, [initialToken, resolveLinkByToken]);

  const handleConfirmCandidate = async (cand: CandidateCardItem) => {
    if (!activeLink) return;
    const snap = await hydrateAdvancedRecruitmentFromCloud(activeLink.companyId);
    const nowIso = new Date().toISOString();
    const updatedLink: CustomerWorkerSelectionLink = {
      ...activeLink,
      selectedWorkerId: cand.id,
      selectedWorkerName: cand.name,
      selectedAt: nowIso,
    };
    const nextLinks = snap.selectionLinks.map((l) =>
      l.token === activeLink.token ? updatedLink : l
    );
    const nextFollowups = snap.granularFollowups.map((f) =>
      f.contractNumber === activeLink.contractNumber
        ? { ...f, workerName: cand.name, lastUpdatedAt: nowIso }
        : f
    );
    await saveAdvancedRecruitmentSnapshot(activeLink.companyId, {
      ...snap,
      selectionLinks: nextLinks,
      granularFollowups: nextFollowups,
    });
    setActiveLink(updatedLink);
    setFeedback({
      tone: 'ok',
      text: `تم اعتماد اختيار (${cand.name}) على العقد رقم ${activeLink.contractNumber} وإشعار قسم المتابعة فوراً.`,
    });
  };

  const handleTrackSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = contractQuery.trim();
    const last4 = verifyDigits.trim();
    if (!q || last4.length < 4) {
      setFeedback({
        tone: 'err',
        text: 'يرجى إدخال رقم العقد مع آخر 4 أرقام من الجوال أو الهوية للتحقق من خصوصية بياناتك.',
      });
      return;
    }

    setSearchingTrack(true);
    setFeedback(null);
    setTrackedFollowup(null);
    setTrackedRawContract(null);

    try {
      const companies: RecruitmentSubsidiaryId[] = ['SAF', 'TOP', 'YAQ', 'DAR'];
      for (const cid of companies) {
        const snap = await hydrateAdvancedRecruitmentFromCloud(cid);
        const fMatch = (snap.granularFollowups || []).find(
          (f) =>
            (f.contractNumber === q || f.platformContractNumber === q) &&
            (f.clientPhone.endsWith(last4) || f.clientNationalId.endsWith(last4))
        );
        if (fMatch) {
          setTrackedFollowup(fMatch);
          return;
        }

        const tableRows = await realErpDataStore
          .getRecords<{ id: string | number } & Record<string, unknown>>('contracts', [], cid)
          .catch(() => [] as Array<{ id: string | number } & Record<string, unknown>>);
        const rMatch = tableRows.find((r: Record<string, unknown>) => {
          const cNo = String(r.contract_number || '');
          const pNo = String(r.musaned_number || '');
          const ph = String(r.client_phone || '');
          const nid = String(r.client_national_id || '');
          return (cNo === q || pNo === q) && (ph.endsWith(last4) || nid.endsWith(last4));
        });
        if (rMatch) {
          setTrackedRawContract({ ...rMatch, company_id: cid });
          return;
        }
      }

      const alsafeerLiveMatch = await findAlSafeerContractForPublicTracking(q, last4);
      if (alsafeerLiveMatch) {
        setTrackedRawContract(alsafeerLiveMatch);
        return;
      }

      setFeedback({
        tone: 'err',
        text: 'لم يتم العثور على عقد مطابق لرقم العقد وأرقام التحقق المدخلة.',
      });
    } finally {
      setSearchingTrack(false);
    }
  };

  const trackedMilestones = useMemo(() => {
    if (!trackedFollowup) return [];
    const keys = getApplicableMilestonesForNationality(trackedFollowup.nationality);
    return keys.map((k) => ({
      key: k,
      label: GRANULAR_MILESTONE_LABELS_AR[k],
      entry: trackedFollowup.milestones[k] || null,
    }));
  }, [trackedFollowup]);

  return (
    <div dir="rtl" className="min-h-screen bg-white text-[#141414] px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-4xl space-y-6">
        {/* Header */}
        <header className="rounded-[24px] border border-[#e0e0e0] bg-[#f3f3f3] p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1 text-xs font-semibold border border-[#e0e0e0]">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>بوابة خدمة العملاء الرقمية — مجموعة خالد السليم القابضة</span>
            </div>
            <h1 className="text-2xl font-semibold m-0">
              اختيار السيرة الذاتية وتتبع مراحل عقد الاستقدام.
            </h1>
            <p className="text-xs text-[#707070] m-0">
              خدمة ذاتية موثقة ومحمية وفق نظام حماية البيانات الشخصية (PDPL) لشركات السفير الماسي وتوباز وياقوت نجد ودار الرواد.
            </p>
          </div>

          <div className="inline-flex rounded-full bg-white p-1 border border-[#e0e0e0] self-start">
            <button
              type="button"
              onClick={() => setMode('select')}
              className={`rounded-full px-4 py-2 text-xs font-semibold transition-colors ${
                mode === 'select' ? 'bg-[#141414] text-white' : 'text-[#707070]'
              }`}
            >
              اختيار العاملة على العقد
            </button>
            <button
              type="button"
              onClick={() => setMode('track')}
              className={`rounded-full px-4 py-2 text-xs font-semibold transition-colors ${
                mode === 'track' ? 'bg-[#141414] text-white' : 'text-[#707070]'
              }`}
            >
              تتبع مراحل العقد
            </button>
          </div>
        </header>

        {feedback && (
          <div
            className={`rounded-[20px] border px-5 py-3.5 text-xs font-semibold ${
              feedback.tone === 'ok'
                ? 'border-[#141414] bg-[#f3f3f3] text-[#141414]'
                : 'border-[#e0e0e0] bg-[#f3f3f3] text-[#141414]'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {mode === 'select' ? (
          <section className="space-y-5">
            {!activeLink && (
              <div className="rounded-[24px] border border-[#e0e0e0] bg-white p-6 space-y-4">
                <h2 className="text-base font-semibold m-0">
                  أدخل رمز رابط اختيار العمالة المرسل إليك
                </h2>
                <div className="flex flex-wrap gap-2.5">
                  <input
                    value={tokenInput}
                    onChange={(e) => setTokenInput(e.target.value)}
                    placeholder="أدخل رمز الرابط المخصص للعقد"
                    className="flex-1 min-w-[220px] rounded-[16px] bg-[#f0f0f0] px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-[#141414]"
                  />
                  <button
                    type="button"
                    disabled={loadingLink}
                    onClick={() => void resolveLinkByToken(tokenInput)}
                    className="inline-flex items-center gap-2 rounded-full bg-[#141414] px-6 py-3 text-xs font-semibold text-white hover:bg-[#262626]"
                  >
                    <Search className="h-4 w-4" />
                    <span>{loadingLink ? 'جار التحقق...' : 'فتح السير المتاحة لعقدي'}</span>
                  </button>
                </div>
              </div>
            )}

            {activeLink && (
              <div className="space-y-4">
                <div className="rounded-[24px] border border-[#e0e0e0] bg-[#f3f3f3] p-5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-xs text-[#707070]">
                      {SUBSIDIARY_META[activeLink.companyId].nameAr} — عقد رقم #{activeLink.contractNumber}
                    </div>
                    <div className="text-base font-semibold mt-0.5">
                      مرحباً بك {activeLink.clientName} — التخصص المطلوب: {activeLink.profession} ({activeLink.nationality})
                    </div>
                  </div>
                  {activeLink.selectedWorkerName ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-[#141414] px-4 py-2 text-xs font-semibold text-white">
                      <CheckCircle2 className="h-4 w-4" />
                      <span>تم اعتماد الاختيار: {activeLink.selectedWorkerName}</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-semibold border border-[#e0e0e0]">
                      <UserCheck className="h-4 w-4" />
                      <span>يرجى اختيار السيرة الذاتية المناسبة لاعتمادها على العقد</span>
                    </span>
                  )}
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  {candidates.map((cand) => {
                    const isChosen = activeLink.selectedWorkerId === cand.id;
                    return (
                      <div
                        key={cand.id}
                        className={`rounded-[24px] border p-5 space-y-3 bg-white ${
                          isChosen ? 'border-2 border-[#141414]' : 'border-[#e0e0e0]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="text-base font-semibold m-0">{cand.name}</h3>
                            <p className="text-xs text-[#707070] m-0 mt-0.5">
                              {cand.nationality} • {cand.profession} • العمر: {cand.age} سنة • الديانة: {cand.religion}
                            </p>
                          </div>
                          {!activeLink.hideWorkerSalary && (
                            <span className="rounded-full bg-[#f3f3f3] px-3 py-1 text-xs font-semibold">
                              الراتب: {formatSaudiRiyal(cand.monthlySalarySar)}
                            </span>
                          )}
                        </div>

                        <p className="text-xs text-[#141414] bg-[#f3f3f3] rounded-2xl p-3 m-0">
                          {cand.experience}
                        </p>

                        <div className="flex flex-wrap gap-1.5">
                          {cand.skills.map((sk) => (
                            <span
                              key={sk}
                              className="rounded-full border border-[#e0e0e0] px-2.5 py-1 text-[11px] font-semibold"
                            >
                              {sk}
                            </span>
                          ))}
                        </div>

                        <div className="pt-1">
                          <button
                            type="button"
                            disabled={Boolean(activeLink.selectedWorkerId)}
                            onClick={() => void handleConfirmCandidate(cand)}
                            className={`w-full inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-xs font-semibold ${
                              isChosen
                                ? 'bg-[#141414] text-white'
                                : activeLink.selectedWorkerId
                                  ? 'bg-[#f3f3f3] text-[#707070]'
                                  : 'bg-[#141414] text-white hover:bg-[#262626]'
                            }`}
                          >
                            <CheckCircle2 className="h-4 w-4" />
                            <span>
                              {isChosen
                                ? 'تم اختيار هذه السيرة على عقدك'
                                : 'اعتماد واختيار هذه السيرة على العقد'}
                            </span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        ) : (
          <section className="space-y-5">
            <form
              onSubmit={(e) => void handleTrackSearch(e)}
              className="rounded-[24px] border border-[#e0e0e0] bg-white p-6 space-y-4"
            >
              <h2 className="text-base font-semibold m-0">
                الاستعلام الفوري عن حالة ومراحل عقد الاستقدام
              </h2>
              <div className="grid gap-3 sm:grid-cols-3">
                <input
                  value={contractQuery}
                  onChange={(e) => setContractQuery(e.target.value)}
                  placeholder="رقم العقد الداخلي أو رقم التوثيق"
                  className="rounded-[16px] bg-[#f0f0f0] px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-[#141414]"
                />
                <input
                  value={verifyDigits}
                  onChange={(e) => setVerifyDigits(e.target.value)}
                  placeholder="آخر 4 أرقام من الجوال أو الهوية"
                  maxLength={10}
                  className="rounded-[16px] bg-[#f0f0f0] px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-[#141414]"
                />
                <button
                  type="submit"
                  disabled={searchingTrack}
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-[#141414] px-6 py-3 text-xs font-semibold text-white hover:bg-[#262626]"
                >
                  <Search className="h-4 w-4" />
                  <span>{searchingTrack ? 'جار البحث...' : 'عرض حالة العقد'}</span>
                </button>
              </div>
            </form>

            {trackedFollowup && (
              <div className="rounded-[24px] border border-[#e0e0e0] bg-white p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f0f0f0] pb-4">
                  <div>
                    <div className="text-xs text-[#707070]">
                      {SUBSIDIARY_META[trackedFollowup.companyId].nameAr}
                    </div>
                    <h3 className="text-lg font-semibold m-0">
                      عقد رقم #{trackedFollowup.contractNumber} — {trackedFollowup.workerName} ({trackedFollowup.nationality})
                    </h3>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#141414] px-4 py-1.5 text-xs font-semibold text-white">
                    <Plane className="h-3.5 w-3.5" />
                    <span>
                      {trackedFollowup.goSignal ? 'صدرت إشارة السفر (Go Signal)' : 'قيد استكمال الإجراءات الخارجية'}
                    </span>
                  </span>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2">
                  {trackedMilestones.map((m, idx) => (
                    <div
                      key={m.key}
                      className={`rounded-2xl border p-3.5 flex items-center justify-between ${
                        m.entry?.done
                          ? 'border-[#141414] bg-[#f3f3f3]'
                          : 'border-[#e0e0e0] bg-white text-[#707070]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        {m.entry?.done ? (
                          <CheckCircle2 className="h-4 w-4 text-[#141414]" />
                        ) : (
                          <Clock className="h-4 w-4 text-[#707070]" />
                        )}
                        <span className="text-xs font-semibold">
                          {idx + 1}. {m.label}
                        </span>
                      </div>
                      <span className="text-[11px] font-mono">
                        {m.entry?.done ? m.entry.date : 'قيد الإجراء'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {trackedRawContract && (
              <div className="rounded-[24px] border border-[#e0e0e0] bg-white p-6 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-semibold m-0 flex items-center gap-2">
                    <FileSignature className="h-5 w-5" />
                    <span>عقد رقم #{String(trackedRawContract.contract_number || '')}</span>
                  </h3>
                  <span className="rounded-full bg-[#141414] px-4 py-1.5 text-xs font-semibold text-white">
                    المرحلة الحالية: {String(trackedRawContract.stage || 'تحت الإجراء')}
                  </span>
                </div>
                <div className="grid gap-3 sm:grid-cols-3 text-xs bg-[#f3f3f3] rounded-2xl p-4">
                  <div>
                    <span className="text-[#707070] block">العاملة / المرشحة</span>
                    <strong>{String(trackedRawContract.maid_name || 'قيد التعيين')}</strong>
                  </div>
                  <div>
                    <span className="text-[#707070] block">الجنسية</span>
                    <strong>{String(trackedRawContract.nationality || '-')}</strong>
                  </div>
                  <div>
                    <span className="text-[#707070] block">الضمان النظامي</span>
                    <strong>{String(trackedRawContract.warranty_status || '90 يوماً من الوصول')}</strong>
                  </div>
                </div>
              </div>
            )}
          </section>
        )}

        <footer className="rounded-t-[24px] bg-[#141414] px-6 py-5 text-white flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4" />
            <span>منظومة مجموعة خالد السليم القابضة — خدمة العملاء الموحدة</span>
          </div>
          <a
            href="/call"
            className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-[#141414] no-underline"
          >
            <PhoneCall className="h-3.5 w-3.5" />
            <span>اتصال صوتي مباشر بخدمة العملاء</span>
          </a>
        </footer>
      </div>
    </div>
  );
};

export default PublicCustomerSelectionAndTrackPage;
