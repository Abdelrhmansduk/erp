import { formatSaudiRiyal } from '../../utils/saudiRiyal';
import { resolveAutoAssignedSalesRep } from '../crmMarketingEngine';
import { maskVoicePhone, normalizeAr, normalizeSaudiMobile } from './arabicNormalize';
import { lookupCaller, type CallerLookupDataSources } from './callerLookup';
import { DISCLOSURE_AR, detectOptOutIntent } from './complianceGuard';
import { matchCvs, type MatchCvsOptions } from './cvSmartMatchingEngine';
import { extractRequirements, getNextQuestionAr } from './requirementExtractor';
import type {
  AgentAction,
  CvMatchResult,
  MatchableCv,
  VoiceCallDirection,
  VoiceCallSession,
} from './types';

const COMPANY_GREETING_NAME_AR: Record<string, string> = {
  SAF: 'شركة السفير الماسي للاستقدام',
  TOP: 'شركة توباز للاستقدام',
  YAQ: 'شركة ياقوت نجد للتأجير والتشغيل',
  DAR: 'دار الرواد للإيواء ونقل الخدمات',
};

export interface StartCallParams {
  companyId: string;
  callerPhone: string;
  direction?: VoiceCallDirection;
  campaignHintAr?: string;
  data: CallerLookupDataSources;
  now?: number;
}

export interface StartCallOutcome {
  session: VoiceCallSession;
  greetingAr: string;
}

export interface HandleUtteranceOutcome {
  session: VoiceCallSession;
  replyAr: string;
  actions: AgentAction[];
}

function resolveCompanyDisplayAr(companyId: string): string {
  const norm = (companyId || 'SAF').trim().toUpperCase();
  return COMPANY_GREETING_NAME_AR[norm] || COMPANY_GREETING_NAME_AR.SAF;
}

function detectHumanTransferIntent(normText: string): string | null {
  if (/(شكوي|مشكله|تظلم|مرتجع|استرجاع)/.test(normText)) {
    return 'طلب معالجة شكوى أو حالة تعاقدية خاصة';
  }
  if (/(حولني|موظف|بشري|مدير|مندوب مبيعات|اكلم احد|تفاوض)/.test(normText)) {
    return 'طلب التحدث المباشر مع مستشار المبيعات';
  }
  return null;
}

function detectContractStatusIntent(normText: string): boolean {
  return /(وين وصلت|حاله العقد|حاله الطلب|متي توصل|متي وصول|وش صار علي عقدي|متابعه عقد)/.test(
    normText
  );
}

function resolveHoldSelectionIndex(
  normText: string,
  matches: CvMatchResult[]
): CvMatchResult | null {
  if (matches.length === 0) return null;

  // Check explicit CV code mention first
  for (const m of matches) {
    const code = normalizeAr(m.cv.cv_code || m.cv.id);
    if (code && normText.includes(code)) {
      return m;
    }
  }

  if (!/(احجز|ثبت|ابي|ابغي|اخترت|اختار|اريد)/.test(normText)) {
    return null;
  }

  if (/(الاولي|الاول|رقم 1|\b1\b)/.test(normText)) {
    return matches[0] ?? null;
  }
  if (/(الثانيه|الثاني|رقم 2|\b2\b)/.test(normText)) {
    return matches[1] ?? null;
  }
  if (/(الثالثه|الثالث|رقم 3|\b3\b)/.test(normText)) {
    return matches[2] ?? null;
  }
  if (matches.length === 1) {
    return matches[0];
  }
  return null;
}

function formatSpokenMatchesSummary(
  matches: CvMatchResult[],
  isRelaxedAlternative: boolean
): string {
  const ordinals = ['الأولى', 'الثانية', 'الثالثة'];
  const lines = matches.map((m, idx) => {
    const label = ordinals[idx] || `رقم ${idx + 1}`;
    const code = m.cv.cv_code || m.cv.id;
    const nat = m.cv.nationality || 'معتمدة';
    const agePart = typeof m.cv.age === 'number' ? `، العمر ${m.cv.age} سنة` : '';
    const expPart =
      typeof m.cv.experience_years === 'number' && m.cv.experience_years > 0
        ? `، خبرة ${m.cv.experience_years} سنوات`
        : '';
    const salaryPart =
      typeof m.cv.salary === 'number' && m.cv.salary > 0
        ? `، الراتب الشهري ${formatSaudiRiyal(m.cv.salary)}`
        : '';
    return `${label}: كود ${code} من ${nat}${agePart}${expPart}${salaryPart} (تطابق ${m.score}%)`;
  });

  const intro = isRelaxedAlternative
    ? 'ما تتوفر حالياً نفس الجنسية المطلوبة بالضبط، لكن لقيت لك بدائل ممتازة متاحة فوراً بضمان مساند 90 يوماً: '
    : `لقيت لك ${matches.length} سير ذاتية مطابقة ومعتمدة عبر مساند بضمان 90 يوماً: `;

  return `${intro}${lines.join(' — ')}. أرسلت لك بطاقات السير الذاتية على الواتساب، قل لي "احجز الأولى" أو "الثانية" لتثبيتها لك مجاناً لمدة ساعتين.`;
}

/**
 * Starts an inbound reception call or an outbound Speed-to-Lead / reactivation call.
 */
export function startCall(params: StartCallParams): StartCallOutcome {
  const nowMs = params.now ?? Date.now();
  const startedAtIso = new Date(nowMs).toISOString();
  const companyNorm =
    (params.companyId || 'SAF').toUpperCase() === 'ALL'
      ? 'SAF'
      : (params.companyId || 'SAF').toUpperCase();
  const direction: VoiceCallDirection = params.direction ?? 'inbound';
  const callerPhoneNormalized = normalizeSaudiMobile(params.callerPhone);
  const callerPhoneMasked = maskVoicePhone(params.callerPhone);
  const callerProfile = lookupCaller(params.callerPhone, companyNorm, params.data);
  const companyNameAr = resolveCompanyDisplayAr(companyNorm);

  let greetingBody = '';
  if (direction === 'outbound') {
    const nameGreeting = callerProfile.displayName ? `أستاذ ${callerProfile.displayName}، ` : '';
    const natHint = callerProfile.preferredNationality
      ? ` بخصوص طلبكم لاستقدام كادر من ${callerProfile.preferredNationality}`
      : params.campaignHintAr
        ? ` بخصوص تسجيلكم في ${params.campaignHintAr}`
        : ' لخدمتكم في اختيار السيرة الذاتية الأنسب';
    greetingBody = `${nameGreeting}نتواصل معك من ${companyNameAr}${natHint}. هل الوقت مناسب نرشح لك أفضل السير الذاتية المتاحة الآن؟`;
  } else if (callerProfile.kind === 'client') {
    const nameGreeting = callerProfile.displayName ? `حياك الله أستاذ ${callerProfile.displayName} ` : 'حياك الله ';
    const contractHint = callerProfile.activeContractStage
      ? `في ${companyNameAr}، نرى أن عقدكم الحالي في مرحلة "${callerProfile.activeContractStage}". هل تتصل لمتابعة العقد أو لطلب جديد؟`
      : `في ${companyNameAr}، كيف أقدر أخدمك اليوم؟`;
    greetingBody = `${nameGreeting}${contractHint}`;
  } else if (callerProfile.kind === 'lead') {
    const nameGreeting = callerProfile.displayName ? `أهلاً بك أستاذ ${callerProfile.displayName} ` : 'أهلاً بك ';
    const natHint = callerProfile.preferredNationality
      ? `، شفنا اهتمامك السابق بجنسية ${callerProfile.preferredNationality}. تحب نعرض لك المتاح حالياً؟`
      : '، كيف نقدر نخدمك في الاستقدام أو الباقات المرنة؟';
    greetingBody = `${nameGreeting}في ${companyNameAr}${natHint}`;
  } else {
    greetingBody = `مرحباً بك في ${companyNameAr}. تفضل طال عمرك، كيف أقدر أخدمك في الاستقدام أو التأجير أو نقل الخدمات؟`;
  }

  const greetingAr = `${DISCLOSURE_AR} ${greetingBody}`;

  const session: VoiceCallSession = {
    id: `VCALL-${nowMs}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    companyId: companyNorm,
    direction,
    callerPhoneRaw: params.callerPhone,
    callerPhoneNormalized,
    callerPhoneMasked,
    persona: 'noura',
    startedAtIso,
    disclosurePlayed: true,
    callerProfile,
    requirements: {
      companyId: companyNorm,
      nationality: callerProfile.preferredNationality,
      serviceType: companyNorm === 'YAQ' ? 'تأجير' : undefined,
      skills: [],
    },
    askedQuestionsCount: 0,
    turns: [
      {
        speaker: 'agent',
        text: greetingAr,
        timestampIso: startedAtIso,
        persona: 'noura',
      },
    ],
    latestMatches: [],
    outcome: 'info_only',
  };

  return { session, greetingAr };
}

/**
 * Processes a caller utterance deterministically across inbound & outbound flows.
 */
export function handleUtterance(
  session: VoiceCallSession,
  text: string,
  cvs: MatchableCv[],
  opts: MatchCvsOptions = {}
): HandleUtteranceOutcome {
  const nowMs = opts.now ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const normText = normalizeAr(text);

  const callerTurn = {
    speaker: 'caller' as const,
    text: String(text || '').trim(),
    timestampIso: nowIso,
  };

  // 1. Immediate CST / PDPL Opt-Out Guard
  if (detectOptOutIntent(text)) {
    const replyAr =
      'حاضر وتحت أمرك، تم تسجيل رقمكم فوراً في قائمة عدم الاتصال ولن يتم إزعاجكم مستقبلاً. يومك سعيد.';
    const updated: VoiceCallSession = {
      ...session,
      endedAtIso: nowIso,
      outcome: 'opt_out',
      turns: [
        ...session.turns,
        callerTurn,
        { speaker: 'agent', text: replyAr, timestampIso: nowIso, persona: session.persona },
      ],
    };
    return {
      session: updated,
      replyAr,
      actions: [{ type: 'opt_out' }, { type: 'end_call' }],
    };
  }

  // 2. Human Warm Transfer / Complaint Escalation
  const transferReason = detectHumanTransferIntent(normText);
  if (transferReason) {
    const rep = resolveAutoAssignedSalesRep(session.companyId);
    const replyAr = `أبشر ولا يهمك، بحولك الآن تحويلاً مباشراً إلى الزميل ${rep.nameAr} مع ملخص كامل لطلبك عشان يخدمك فوراً بدون ما تعيد التفاصيل.`;
    const updated: VoiceCallSession = {
      ...session,
      transferredToEmail: rep.email,
      outcome: 'transferred',
      turns: [
        ...session.turns,
        callerTurn,
        { speaker: 'agent', text: replyAr, timestampIso: nowIso, persona: session.persona },
      ],
    };
    return {
      session: updated,
      replyAr,
      actions: [
        {
          type: 'transfer_human',
          reasonAr: transferReason,
          assignedEmail: rep.email,
          assignedNameAr: rep.nameAr,
        },
        { type: 'create_or_update_lead' },
      ],
    };
  }

  // 3. Active Contract Status Inquiry for Known Clients
  if (detectContractStatusIntent(normText) && session.callerProfile.kind === 'client') {
    const replyAr = session.callerProfile.activeContractStage
      ? `عقدكم${session.callerProfile.activeContractNumber ? ` رقم ${session.callerProfile.activeContractNumber}` : ''} حالياً في مرحلة "${session.callerProfile.activeContractStage}" عبر منصة مساند، وتحت متابعة قسم العمليات. تحب أخدمك بطلب إضافي أو أحولك لموظف المتابعة؟`
      : 'سجلكم نشط لدينا، وللتحقق التفصيلي من رقم العقد سأربطك بمختص المتابعة أو تقدر تزودني بالمواصفات لو حاب تطلب عقداً جديداً.';
    const updated: VoiceCallSession = {
      ...session,
      outcome: 'info_only',
      turns: [
        ...session.turns,
        callerTurn,
        { speaker: 'agent', text: replyAr, timestampIso: nowIso, persona: session.persona },
      ],
    };
    return {
      session: updated,
      replyAr,
      actions: [],
    };
  }

  // 4. Soft-Hold Selection on Previously Presented Matches
  const chosenMatch = resolveHoldSelectionIndex(normText, session.latestMatches);
  if (chosenMatch) {
    const code = chosenMatch.cv.cv_code || chosenMatch.cv.id;
    const visaNote =
      session.requirements.hasVisa === false
        ? ' كما سنرسل لك خطوات إصدار تأشيرة مساند على الواتساب.'
        : ' وسيتواصل معك مستشار التعاقد لإتمام إجراءات مساند.';
    const replyAr = `تم طال عمرك تثبيت حجز مبدئي مجاني للسيرة الذاتية كود ${code} لمدة ساعتين باسمكم${visaNote}`;
    const updated: VoiceCallSession = {
      ...session,
      heldCvId: chosenMatch.cv.id,
      outcome: 'soft_hold',
      turns: [
        ...session.turns,
        callerTurn,
        { speaker: 'agent', text: replyAr, timestampIso: nowIso, persona: session.persona },
      ],
    };
    return {
      session: updated,
      replyAr,
      actions: [
        {
          type: 'soft_hold',
          cvId: chosenMatch.cv.id,
          cvCode: chosenMatch.cv.cv_code ?? undefined,
        },
        { type: 'create_or_update_lead' },
      ],
    };
  }

  // 5. Extract & Merge Caller Requirements
  let nextReq = extractRequirements(text, session.requirements);

  // Switch persona to Faris automatically for private driver requests
  const nextPersona = nextReq.job === 'سائق خاص' ? 'faris' : session.persona;

  // If caller provided both job and nationality directly without naming serviceType, default to 'استقدام'
  if (!nextReq.serviceType && nextReq.job && nextReq.nationality) {
    nextReq = { ...nextReq, serviceType: 'استقدام' };
  }

  const nextQuestion = getNextQuestionAr(nextReq, session.askedQuestionsCount);
  if (nextQuestion) {
    const updated: VoiceCallSession = {
      ...session,
      persona: nextPersona,
      requirements: nextReq,
      askedQuestionsCount: session.askedQuestionsCount + 1,
      turns: [
        ...session.turns,
        callerTurn,
        { speaker: 'agent', text: nextQuestion, timestampIso: nowIso, persona: nextPersona },
      ],
    };
    return {
      session: updated,
      replyAr: nextQuestion,
      actions: [],
    };
  }

  // 6. Run Weighted Smart CV Matcher
  const matchOutcome = matchCvs(nextReq, cvs, { ...opts, now: nowMs });

  if (matchOutcome.top.length > 0) {
    const replyAr = formatSpokenMatchesSummary(matchOutcome.top, false);
    const cvIds = matchOutcome.top.map((m) => m.cv.id);
    const actions: AgentAction[] = [
      { type: 'send_whatsapp_cards', cvIds },
      { type: 'create_or_update_lead' },
    ];
    const updated: VoiceCallSession = {
      ...session,
      persona: nextPersona,
      requirements: nextReq,
      latestMatches: matchOutcome.top,
      outcome: 'matched',
      turns: [
        ...session.turns,
        callerTurn,
        { speaker: 'agent', text: replyAr, timestampIso: nowIso, persona: nextPersona },
      ],
    };
    return { session: updated, replyAr, actions };
  }

  if (matchOutcome.alternatives.length > 0) {
    const crossSellSuffix =
      nextReq.serviceType === 'استقدام'
        ? ' كما يتوفر لدينا خيار باقات التأجير الفوري إذا كنتم مستعجلين.'
        : '';
    const replyAr = `${formatSpokenMatchesSummary(matchOutcome.alternatives, true)}${crossSellSuffix}`;
    const cvIds = matchOutcome.alternatives.map((m) => m.cv.id);
    const actions: AgentAction[] = [
      { type: 'send_whatsapp_cards', cvIds },
      { type: 'create_or_update_lead' },
    ];
    const updated: VoiceCallSession = {
      ...session,
      persona: nextPersona,
      requirements: nextReq,
      latestMatches: matchOutcome.alternatives,
      outcome: 'matched',
      turns: [
        ...session.turns,
        callerTurn,
        { speaker: 'agent', text: replyAr, timestampIso: nowIso, persona: nextPersona },
      ],
    };
    return { session: updated, replyAr, actions };
  }

  // 7. No Match -> Rental Cross-Sell + Smart Back-in-Stock Waitlist
  const crossSellText =
    nextReq.serviceType === 'استقدام'
      ? ' وإذا تحب حلاً فورياً بدون انتظار الاستقدام، نقدر نوفر لك باقة تأجير مرنة جاهزة للتسليم.'
      : '';
  const replyAr = `حالياً كل السير الذاتية المطابقة تماماً لطلبك محجوزة، سجلناك في قائمة الأولوية الذكية عشان نتصل فيك فور وصول دفعة جديدة مطابقة.${crossSellText}`;
  const updated: VoiceCallSession = {
    ...session,
    persona: nextPersona,
    requirements: nextReq,
    latestMatches: [],
    outcome: 'no_match_waitlist',
    turns: [
      ...session.turns,
      callerTurn,
      { speaker: 'agent', text: replyAr, timestampIso: nowIso, persona: nextPersona },
    ],
  };
  return {
    session: updated,
    replyAr,
    actions: [{ type: 'add_waitlist' }, { type: 'create_or_update_lead' }],
  };
}
