import { formatSaudiRiyal } from '../../utils/saudiRiyal';
import {
  buildPdplSafeCvAdCard,
  evaluateLeadSlaAndRotting,
  filterRecordsByCompanyIsolation,
  resolveAutoAssignedSalesRep,
  type CrmLead,
  type LeadStage,
} from '../crmMarketingEngine';
import { realErpDataStore } from '../realErpDataStore';
import { hashPhone, maskVoicePhone, normalizeSaudiMobile } from './arabicNormalize';
import {
  MAX_OUTBOUND_ATTEMPTS,
  evaluateOutboundWindow,
  isDncBlocked,
  sanitizeForLog,
} from './complianceGuard';
import { buildSoftHoldPatch } from './cvSmartMatchingEngine';
import type {
  AgentAction,
  AiCallCvMatchRecord,
  AiCvWaitlistRecord,
  AiVoiceCallRecord,
  AiVoiceDncRecord,
  CvMatchResult,
  MatchableCv,
  VoiceCallSession,
} from './types';

export interface OutboundDialCandidate {
  leadId: string;
  leadNo: string;
  companyId: string;
  displayName: string;
  phone: string;
  phoneMasked: string;
  priority: 'speed_to_lead' | 'rotting_reactivation';
  reasonAr: string;
  preferredNationality?: string;
}

export interface VoiceCenterKpis {
  totalCalls: number;
  inboundCalls: number;
  outboundCalls: number;
  matchRatePct: number;
  softHoldsCount: number;
  transfersCount: number;
  optOutsCount: number;
  waitlistCount: number;
  avgDurationSec: number;
}

export interface VoiceCenterWorkspaceData {
  calls: AiVoiceCallRecord[];
  matches: AiCallCvMatchRecord[];
  waitlist: AiCvWaitlistRecord[];
  dncList: AiVoiceDncRecord[];
  dncHashSet: Set<string>;
  outboundCandidates: OutboundDialCandidate[];
  kpis: VoiceCenterKpis;
}

/**
 * Generates a PDPL-safe WhatsApp message body for the top matched CVs.
 * Never exposes passport numbers, national IDs, or personal worker phone numbers.
 */
export function buildWhatsAppCardsMessage(
  matches: CvMatchResult[],
  companyId = 'SAF'
): string {
  if (matches.length === 0) {
    return 'مرحباً بكم، يسعدنا خدمتكم في قسم الاستقدام عبر منصة مساند بضمان 90 يوماً.';
  }

  const cardsText = matches.map((m, idx) => {
    const safeCard = buildPdplSafeCvAdCard({
      cv_code: m.cv.cv_code ?? m.cv.id,
      id: m.cv.id,
      name: m.cv.maid_name_ar || m.cv.maid_name,
      nationality: m.cv.nationality,
      profession: m.cv.job,
      experience_years: m.cv.experience_years ?? undefined,
      passport_number: m.cv.passport_number ?? undefined,
      company_id: companyId,
    });
    const salaryLine =
      typeof m.cv.salary === 'number' && m.cv.salary > 0
        ? ` • الراتب: ${formatSaudiRiyal(m.cv.salary)}`
        : '';
    return `${idx + 1}) ${safeCard.displayFirstNameOnly} — ${safeCard.professionAr} (${safeCard.nationalityAr}) • ${safeCard.experienceLabel}${salaryLine} • نسبة التطابق ${m.score}%\nرابط الحجز: ${safeCard.bookingUtmUrl}`;
  });

  return [
    'حياكم الله، هذه ترشيحات السير الذاتية المعتمدة عبر مساند (ضمان 90 يوماً):',
    ...cardsText,
    'لتثبيت الحجز المبدئي لمدة ساعتين، أرسل رقم الخيار أو كود السيرة الذاتية.',
  ].join('\n\n');
}

function summarizeSessionAr(session: VoiceCallSession): string {
  const parts: string[] = [
    session.direction === 'outbound' ? 'اتصال صادر ذكي' : 'استقبال مكالمة واردة',
  ];
  if (session.requirements.serviceType) parts.push(`الخدمة: ${session.requirements.serviceType}`);
  if (session.requirements.job) parts.push(`المهنة: ${session.requirements.job}`);
  if (session.requirements.nationality) parts.push(`الجنسية: ${session.requirements.nationality}`);
  if (session.latestMatches.length > 0) {
    parts.push(`ترشيح ${session.latestMatches.length} سير ذاتية`);
  }
  if (session.heldCvId) {
    parts.push('تم تثبيت حجز مبدئي ساعتين');
  }
  if (session.outcome === 'opt_out') {
    parts.push('طلب عدم اتصال (DNC)');
  }
  return parts.join(' • ');
}

/**
 * Persists call transcript (sanitized), CV match attributions, CRM lead/activity updates,
 * 2-hour CV soft-hold, waitlist entry, and DNC registration via `realErpDataStore`.
 */
export async function persistCallOutcome(
  session: VoiceCallSession,
  matches: CvMatchResult[],
  actions: AgentAction[]
): Promise<{ callRecord: AiVoiceCallRecord; leadId: string | null }> {
  const endedAtIso = session.endedAtIso || new Date().toISOString();
  const durationSec = Math.max(
    1,
    Math.round(
      (new Date(endedAtIso).getTime() - new Date(session.startedAtIso).getTime()) / 1000
    )
  );
  const phoneHash = await hashPhone(session.callerPhoneNormalized || session.callerPhoneRaw);

  const rawTranscript = session.turns
    .map((t) => `[${t.speaker === 'agent' ? (t.persona === 'faris' ? 'فارس' : 'نورة') : 'العميل'}]: ${t.text}`)
    .join('\n');
  const sanitizedTranscript = sanitizeForLog(rawTranscript);
  const aiSummary = sanitizeForLog(summarizeSessionAr(session));

  const hasOptOut = actions.some((a) => a.type === 'opt_out') || session.outcome === 'opt_out';
  const holdAction = actions.find(
    (a): a is Extract<AgentAction, { type: 'soft_hold' }> => a.type === 'soft_hold'
  );
  const effectiveHeldCvId = holdAction?.cvId || session.heldCvId;
  const sentWhatsApp = actions.some((a) => a.type === 'send_whatsapp_cards');
  const shouldWaitlist =
    actions.some((a) => a.type === 'add_waitlist') || session.outcome === 'no_match_waitlist';

  // 1. Upsert or create CRM Lead
  let resolvedLeadId: string | null = session.callerProfile.leadId ?? null;
  const existingLeads = await realErpDataStore.getRecords<CrmLead>('crm_leads', []);
  const normCaller = normalizeSaudiMobile(session.callerPhoneRaw);
  const matchedLead = existingLeads.find(
    (l) =>
      (resolvedLeadId && l.id === resolvedLeadId) ||
      (normCaller &&
        normalizeSaudiMobile(l.phone) === normCaller &&
        (l.company_id || 'SAF').toUpperCase() === session.companyId.toUpperCase())
  );

  const rep = resolveAutoAssignedSalesRep(session.companyId);
  const nextStage: LeadStage = hasOptOut
    ? 'lost'
    : effectiveHeldCvId
      ? 'reserved'
      : matches.length > 0 || session.outcome === 'transferred'
        ? 'qualified'
        : 'contacted';
  const stageProbMap: Record<LeadStage, number> = {
    new: 10,
    contacted: 25,
    qualified: 50,
    reserved: 75,
    payment_pending: 90,
    won: 100,
    lost: 0,
  };

  if (matchedLead) {
    resolvedLeadId = matchedLead.id;
    await realErpDataStore.updateRecord<CrmLead>('crm_leads', matchedLead.id, {
      stage: nextStage,
      probability_pct: stageProbMap[nextStage],
      preferred_nationality:
        session.requirements.nationality || matchedLead.preferred_nationality,
      first_response_at: matchedLead.first_response_at || endedAtIso,
      last_activity_at: endedAtIso,
      marketing_consent: hasOptOut ? false : matchedLead.marketing_consent,
      lost_reason: hasOptOut ? 'تراجع العميل' : matchedLead.lost_reason,
      notes: aiSummary,
    });
  } else if (normCaller) {
    resolvedLeadId = `LEAD-AI-${Date.now()}`;
    const newLead: CrmLead = {
      id: resolvedLeadId,
      company_id: session.companyId,
      lead_no: `LD-V-${String(Date.now()).slice(-5)}`,
      full_name: session.callerProfile.displayName || `متصل ${session.callerPhoneMasked}`,
      phone: normCaller,
      city: 'الرياض',
      client_type: 'شخص',
      service_interest: `${session.requirements.serviceType || 'استقدام'} - ${session.requirements.job || 'عاملة منزلية'}`,
      preferred_nationality: session.requirements.nationality || 'الفلبين',
      source_platform: 'google',
      campaign_id: undefined,
      utm_campaign: session.direction === 'outbound' ? 'ai_voice_outbound' : 'ai_voice_inbound',
      stage: nextStage,
      probability_pct: stageProbMap[nextStage],
      estimated_value_sar: session.requirements.serviceType === 'تأجير' ? 3200 : 16500,
      assigned_to_email: rep.email,
      assigned_to_name: rep.nameAr,
      captured_by_email: rep.email,
      sla_due_at: new Date(Date.now() + 15 * 60000).toISOString(),
      first_response_at: endedAtIso,
      last_activity_at: endedAtIso,
      converted_client_id: session.callerProfile.clientId ?? undefined,
      retargeting_bucket: hasOptOut ? 'converted_excluded' : 'hot_1_7d',
      marketing_consent: !hasOptOut,
      lost_reason: hasOptOut ? 'تراجع العميل' : undefined,
      notes: aiSummary,
      created_at: endedAtIso,
    };
    await realErpDataStore.addRecord<CrmLead>('crm_leads', newLead, []);
  }

  // 2. Log CRM Lead Activity
  if (resolvedLeadId) {
    await realErpDataStore.addRecord('crm_lead_activities', {
      id: `ACT-V-${Date.now()}`,
      company_id: session.companyId,
      lead_id: resolvedLeadId,
      client_id: session.callerProfile.clientId ?? null,
      activity_type: 'ai_voice_call',
      summary: aiSummary,
      created_by_email: rep.email,
      created_by_name: session.persona === 'faris' ? 'فارس (وكيل صوتي)' : 'نورة (وكيل صوتي)',
      created_at: endedAtIso,
    });
  }

  // 3. Persist AI Voice Call Record
  const callRecord: AiVoiceCallRecord = {
    id: session.id,
    company_id: session.companyId,
    direction: session.direction,
    caller_phone_masked: session.callerPhoneMasked,
    caller_phone_hash: phoneHash,
    client_id: session.callerProfile.clientId ?? null,
    lead_id: resolvedLeadId,
    persona: session.persona,
    started_at: session.startedAtIso,
    ended_at: endedAtIso,
    duration_sec: durationSec,
    outcome: session.outcome,
    sentiment_score: hasOptOut ? 25 : effectiveHeldCvId ? 95 : matches.length > 0 ? 85 : 70,
    extracted_requirements: session.requirements,
    transcript_ar: sanitizedTranscript,
    ai_summary: aiSummary,
    transferred_to_email: session.transferredToEmail ?? null,
    disclosure_played: session.disclosurePlayed,
    cost_sar: Number(((durationSec / 60) * 0.45).toFixed(2)),
    created_at: endedAtIso,
  };
  await realErpDataStore.addRecord<AiVoiceCallRecord>('ai_voice_calls', callRecord, []);

  // 4. Persist CV Match Attribution Rows
  for (const m of matches) {
    const matchRow: AiCallCvMatchRecord = {
      id: `VCM-${session.id}-${m.rank}`,
      company_id: session.companyId,
      call_id: session.id,
      cv_id: m.cv.id,
      cv_code: m.cv.cv_code ?? null,
      match_score: m.score,
      rank: m.rank,
      relaxed_filters: m.relaxedFilters,
      sent_via_whatsapp: sentWhatsApp,
      soft_held: effectiveHeldCvId === m.cv.id,
      converted_order_id: null,
      created_at: endedAtIso,
    };
    await realErpDataStore.addRecord<AiCallCvMatchRecord>('ai_call_cv_matches', matchRow, []);
  }

  // 5. Apply Atomic 2-Hour Soft Hold on Selected CV
  if (effectiveHeldCvId) {
    const holdLabel = `${session.persona === 'faris' ? 'فارس' : 'نورة'} AI (${session.callerPhoneMasked})`;
    const patch = buildSoftHoldPatch(effectiveHeldCvId, holdLabel, 2);
    await realErpDataStore.updateRecord<MatchableCv>('cvs', effectiveHeldCvId, patch);
  }

  // 6. Register DNC on Opt-Out
  if (hasOptOut) {
    const dncRow: AiVoiceDncRecord = {
      id: `DNC-${session.companyId}-${phoneHash.slice(0, 12)}`,
      company_id: session.companyId,
      phone_hash: phoneHash,
      reason: 'طلب عدم الاتصال أثناء المكالمة الصوتية',
      source: 'voice_opt_out',
      created_at: endedAtIso,
    };
    await realErpDataStore.addRecord<AiVoiceDncRecord>('ai_voice_dnc_list', dncRow, []);
  }

  // 7. Add Smart Back-in-Stock Waitlist Entry
  if (shouldWaitlist) {
    const waitRow: AiCvWaitlistRecord = {
      id: `WAIT-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      company_id: session.companyId,
      lead_id: resolvedLeadId,
      phone_masked: session.callerPhoneMasked,
      phone_hash: phoneHash,
      requirements: session.requirements,
      status: 'waiting',
      created_at: endedAtIso,
    };
    await realErpDataStore.addRecord<AiCvWaitlistRecord>('ai_cv_waitlist', waitRow, []);
  }

  return { callRecord, leadId: resolvedLeadId };
}

/**
 * Builds prioritized CST/PDPL-compliant outbound dial queue (Speed-to-Lead + Rotting Reactivation),
 * enforcing marketing consent, DNC hash exclusion, and `MAX_OUTBOUND_ATTEMPTS = 2`.
 */
export async function buildCompliantOutboundQueue(
  leads: CrmLead[],
  existingCalls: AiVoiceCallRecord[],
  dncHashes: Set<string>,
  nowMs: number = Date.now()
): Promise<{ allowedNow: boolean; windowReasonAr: string; queue: OutboundDialCandidate[] }> {
  const windowVerdict = evaluateOutboundWindow(nowMs);
  const outboundCountByHash = new Map<string, number>();
  for (const c of existingCalls) {
    if (c.direction === 'outbound' && c.caller_phone_hash) {
      outboundCountByHash.set(
        c.caller_phone_hash,
        (outboundCountByHash.get(c.caller_phone_hash) || 0) + 1
      );
    }
  }

  const queue: OutboundDialCandidate[] = [];
  for (const lead of leads) {
    if (!lead.marketing_consent) continue;
    if (lead.stage === 'won' || lead.stage === 'lost' || lead.stage === 'reserved') continue;
    const normPhone = normalizeSaudiMobile(lead.phone);
    if (!normPhone) continue;

    const pHash = await hashPhone(normPhone);
    if (isDncBlocked(pHash, dncHashes)) continue;
    if ((outboundCountByHash.get(pHash) || 0) >= MAX_OUTBOUND_ATTEMPTS) continue;

    const sla = evaluateLeadSlaAndRotting(lead, nowMs);
    if (lead.stage === 'new') {
      queue.push({
        leadId: lead.id,
        leadNo: lead.lead_no,
        companyId: lead.company_id,
        displayName: String(lead.full_name || '').split(/\s+/)[0] || 'عميل',
        phone: normPhone,
        phoneMasked: maskVoicePhone(normPhone),
        priority: 'speed_to_lead',
        reasonAr: 'فرصة جديدة (Speed-to-Lead < 60s)',
        preferredNationality: lead.preferred_nationality,
      });
    } else if (sla.isRotting) {
      queue.push({
        leadId: lead.id,
        leadNo: lead.lead_no,
        companyId: lead.company_id,
        displayName: String(lead.full_name || '').split(/\s+/)[0] || 'عميل',
        phone: normPhone,
        phoneMasked: maskVoicePhone(normPhone),
        priority: 'rotting_reactivation',
        reasonAr: `إعادة تنشيط فرصة خاملة (${Math.round(sla.idleHours)} ساعة)`,
        preferredNationality: lead.preferred_nationality,
      });
    }
  }

  queue.sort((a, b) => {
    if (a.priority === b.priority) return 0;
    return a.priority === 'speed_to_lead' ? -1 : 1;
  });

  return {
    allowedNow: windowVerdict.allowed,
    windowReasonAr: windowVerdict.reasonAr,
    queue: queue.slice(0, 15),
  };
}

/**
 * Loads scoped AI Voice Center calls, matches, waitlist, DNC registry, outbound queue, and KPIs.
 */
export async function loadVoiceCenterData(
  companyId: string
): Promise<VoiceCenterWorkspaceData> {
  const [allCalls, allMatches, allWaitlist, allDnc, allLeads] = await Promise.all([
    realErpDataStore.getRecords<AiVoiceCallRecord>('ai_voice_calls', []),
    realErpDataStore.getRecords<AiCallCvMatchRecord>('ai_call_cv_matches', []),
    realErpDataStore.getRecords<AiCvWaitlistRecord>('ai_cv_waitlist', []),
    realErpDataStore.getRecords<AiVoiceDncRecord>('ai_voice_dnc_list', []),
    realErpDataStore.getRecords<CrmLead>('crm_leads', []),
  ]);

  const calls = filterRecordsByCompanyIsolation(allCalls, companyId);
  const matches = filterRecordsByCompanyIsolation(allMatches, companyId);
  const waitlist = filterRecordsByCompanyIsolation(allWaitlist, companyId);
  const dncList = filterRecordsByCompanyIsolation(allDnc, companyId);
  const scopedLeads = filterRecordsByCompanyIsolation(allLeads, companyId);

  const dncHashSet = new Set(dncList.map((d) => d.phone_hash).filter(Boolean));
  const outbound = await buildCompliantOutboundQueue(scopedLeads, calls, dncHashSet);

  const totalCalls = calls.length;
  const inboundCalls = calls.filter((c) => c.direction === 'inbound').length;
  const outboundCalls = calls.filter((c) => c.direction === 'outbound').length;
  const matchedOrHeldCount = calls.filter(
    (c) => c.outcome === 'matched' || c.outcome === 'soft_hold'
  ).length;
  const softHoldsCount = calls.filter((c) => c.outcome === 'soft_hold').length;
  const transfersCount = calls.filter((c) => c.outcome === 'transferred').length;
  const optOutsCount = calls.filter((c) => c.outcome === 'opt_out').length;
  const waitlistCount = waitlist.filter((w) => w.status === 'waiting').length;
  const totalDuration = calls.reduce((acc, c) => acc + Number(c.duration_sec || 0), 0);

  return {
    calls,
    matches,
    waitlist,
    dncList,
    dncHashSet,
    outboundCandidates: outbound.queue,
    kpis: {
      totalCalls,
      inboundCalls,
      outboundCalls,
      matchRatePct: totalCalls > 0 ? Math.round((matchedOrHeldCount / totalCalls) * 100) : 0,
      softHoldsCount,
      transfersCount,
      optOutsCount,
      waitlistCount,
      avgDurationSec: totalCalls > 0 ? Math.round(totalDuration / totalCalls) : 0,
    },
  };
}
