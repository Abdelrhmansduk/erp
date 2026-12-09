import { describe, expect, it } from 'vitest';
import {
  DISCLOSURE_AR,
  VOICE_AGENT_TOOL_SCHEMAS,
  buildCompliantOutboundQueue,
  buildSoftHoldPatch,
  buildWhatsAppCardsMessage,
  detectOptOutIntent,
  evaluateOutboundWindow,
  extractRequirements,
  getNextQuestionAr,
  handleUtterance,
  hashPhone,
  isDncBlocked,
  lookupCaller,
  loadVoiceCenterData,
  maskVoicePhone,
  matchCvs,
  normalizeAr,
  normalizeSaudiMobile,
  persistCallOutcome,
  sanitizeForLog,
  startCall,
  type CallerRequirements,
  type MatchableCv,
} from '../recruitmentVoiceAgent';
import type { CrmLead } from '../crmMarketingEngine';

const FIXED_NOW = Date.parse('2026-11-30T08:00:00Z'); // Monday 11:00 Riyadh

const SAMPLE_CVS: MatchableCv[] = [
  {
    id: 'cv-saf-1',
    company_id: 'SAF',
    cv_code: 'CV-SAF-101',
    maid_name: 'Maria Santos Cruz',
    maid_name_ar: 'ماريا سانتوس',
    nationality: 'الفلبين',
    job: 'عاملة منزلية',
    type: 'استقدام',
    status: 'متاح',
    age: 31,
    salary: 1500,
    religion: 'مسلمة',
    experience_years: 5,
    skills: ['طبخ', 'رعاية أطفال', 'تنظيف'],
    arabic_stars: 4,
    english_stars: 5,
    external_office: 'Manila Star',
    passport_number: 'P9876543',
    created_at: '2026-11-25T10:00:00Z',
  },
  {
    id: 'cv-saf-2',
    company_id: 'SAF',
    cv_code: 'CV-SAF-102',
    maid_name: 'Ana Reyes',
    maid_name_ar: 'آنا رييس',
    nationality: 'الفلبين',
    job: 'عاملة منزلية',
    type: 'استقدام',
    status: 'متاح',
    age: 29,
    salary: 1500,
    religion: 'مسيحية',
    experience_years: 2,
    skills: ['تنظيف'],
    arabic_stars: 2,
    english_stars: 4,
    passport_number: 'P1122334',
    created_at: '2026-11-24T10:00:00Z',
  },
  {
    id: 'cv-saf-3',
    company_id: 'SAF',
    cv_code: 'CV-SAF-103',
    maid_name: 'Fatima Noor',
    maid_name_ar: 'فاطمة نور',
    nationality: 'الفلبين',
    job: 'عاملة منزلية',
    type: 'استقدام',
    status: 'متاح',
    age: 34,
    salary: 1600,
    religion: 'مسلمة',
    experience_years: 3,
    skills: ['طبخ', 'تنظيف'],
    arabic_stars: 3,
    created_at: '2026-11-23T10:00:00Z',
  },
  {
    id: 'cv-saf-4',
    company_id: 'SAF',
    cv_code: 'CV-SAF-104',
    maid_name: 'Grace Dela',
    nationality: 'الفلبين',
    job: 'عاملة منزلية',
    type: 'استقدام',
    status: 'متاح',
    age: 40,
    salary: 1500,
    religion: 'مسيحية',
    experience_years: 1,
    skills: [],
    created_at: '2026-11-20T10:00:00Z',
  },
  {
    id: 'cv-saf-held-active',
    company_id: 'SAF',
    cv_code: 'CV-SAF-HELD',
    maid_name: 'Held Worker',
    nationality: 'الفلبين',
    job: 'عاملة منزلية',
    type: 'استقدام',
    status: 'متاح',
    experience_years: 6,
    skills: ['طبخ', 'رعاية أطفال'],
    lease_expires_at: new Date(FIXED_NOW + 60 * 60 * 1000).toISOString(),
  },
  {
    id: 'cv-saf-held-expired',
    company_id: 'SAF',
    cv_code: 'CV-SAF-EXPIRED',
    maid_name: ' Siti Rahma',
    nationality: 'إندونيسيا',
    job: 'عاملة منزلية',
    type: 'استقدام',
    status: 'متاح',
    age: 32,
    salary: 1700,
    religion: 'مسلمة',
    experience_years: 5,
    skills: ['طبخ', 'رعاية أطفال'],
    arabic_stars: 5,
    lease_expires_at: new Date(FIXED_NOW - 10 * 60 * 1000).toISOString(),
  },
  {
    id: 'cv-saf-reserved-status',
    company_id: 'SAF',
    cv_code: 'CV-SAF-RSV',
    maid_name: 'Booked Worker',
    nationality: 'الفلبين',
    job: 'عاملة منزلية',
    type: 'استقدام',
    status: 'محجوز',
    experience_years: 7,
  },
  {
    id: 'cv-top-other-company',
    company_id: 'TOP',
    cv_code: 'CV-TOP-201',
    maid_name: 'Topaz Candidate',
    nationality: 'الفلبين',
    job: 'عاملة منزلية',
    type: 'استقدام',
    status: 'متاح',
    experience_years: 6,
  },
  {
    id: 'cv-kas-isolated',
    company_id: 'KAS',
    cv_code: 'CV-KAS-999',
    maid_name: 'Commercial Staff',
    nationality: 'الفلبين',
    job: 'عاملة منزلية',
    type: 'استقدام',
    status: 'متاح',
    experience_years: 8,
  },
  {
    id: 'cv-saf-driver',
    company_id: 'SAF',
    cv_code: 'CV-SAF-DRV1',
    maid_name: 'Rajesh Kumar',
    nationality: 'الهند',
    job: 'سائق خاص',
    type: 'استقدام',
    status: 'متاح',
    age: 35,
    salary: 1800,
    experience_years: 6,
    skills: ['قيادة'],
    arabic_stars: 4,
  },
];

describe('Recruitment AI Voice Agent — Normalization & Phone Hashing', () => {
  it('normalizes Arabic text, tashkeel, alef/ta-marbuta, and Eastern/Arabic-Indic digits', () => {
    expect(normalizeAr('أَبْغَى شَغَّالَة فلبينيّة خِبْرَة ٤ سَنَوَات')).toBe(
      'ابغي شغاله فلبينيه خبره 4 سنوات'
    );
  });

  it('normalizes all valid Saudi mobile formats to +9665XXXXXXXX and rejects invalid numbers', () => {
    expect(normalizeSaudiMobile('0551234567')).toBe('+966551234567');
    expect(normalizeSaudiMobile('551234567')).toBe('+966551234567');
    expect(normalizeSaudiMobile('966 55 123 4567')).toBe('+966551234567');
    expect(normalizeSaudiMobile('+966-55-123-4567')).toBe('+966551234567');
    expect(normalizeSaudiMobile('00966551234567')).toBe('+966551234567');
    expect(normalizeSaudiMobile('٠٥٥١٢٣٤٥٦٧')).toBe('+966551234567');
    expect(normalizeSaudiMobile('0112345678')).toBeNull();
    expect(normalizeSaudiMobile('12345')).toBeNull();
  });

  it('masks caller phone and produces identical 64-char SHA-256 hashes across formats', async () => {
    expect(maskVoicePhone('0551234789')).toBe('+9665•••••789');
    const h1 = await hashPhone('0551234789');
    const h2 = await hashPhone('+966 55 123 4789');
    expect(h1).toHaveLength(64);
    expect(h1).toBe(h2);
  });
});

describe('Recruitment AI Voice Agent — Dialect Requirement Extractor', () => {
  it('extracts colloquial Saudi recruitment slots with Arabic-Indic digits', () => {
    const base: CallerRequirements = { companyId: 'SAF', skills: [] };
    const req = extractRequirements(
      'أبي شغالة فلبينية مسلمة تعرف تطبخ وتتكلم عربي خبرة ٤ سنوات وعمر بين ٢٨ و ٣٦ وعندي تأشيرة جاهزة',
      base
    );
    expect(req.job).toBe('عاملة منزلية');
    expect(req.nationality).toBe('الفلبين');
    expect(req.religion).toBe('مسلمة');
    expect(req.skills).toContain('طبخ');
    expect(req.minExperienceYears).toBe(4);
    expect(req.needsArabic).toBe(true);
    expect(req.ageRange).toEqual([28, 36]);
    expect(req.hasVisa).toBe(true);
  });

  it('merges multi-turn utterances without erasing earlier captured slots', () => {
    let req: CallerRequirements = { companyId: 'SAF', skills: [] };
    req = extractRequirements('أبي استقدام مربية أطفال', req);
    req = extractRequirements('تكون من سريلانكا وما عندي تأشيرة', req);
    expect(req.serviceType).toBe('استقدام');
    expect(req.job).toBe('مربية أطفال');
    expect(req.nationality).toBe('سريلانكا');
    expect(req.hasVisa).toBe(false);
    expect(getNextQuestionAr(req, 2)).toBeNull();
  });
});

describe('Recruitment AI Voice Agent — Smart CV Matcher & Isolation', () => {
  it('excludes other companies, KAS commercial records, non-متاح CVs, and active soft-holds while allowing expired holds', () => {
    const outcome = matchCvs(
      {
        companyId: 'SAF',
        serviceType: 'استقدام',
        job: 'عاملة منزلية',
        skills: ['طبخ'],
      },
      SAMPLE_CVS,
      { now: FIXED_NOW, limit: 10 }
    );
    const matchedIds = outcome.top.map((m) => m.cv.id);
    expect(matchedIds).not.toContain('cv-top-other-company');
    expect(matchedIds).not.toContain('cv-kas-isolated');
    expect(matchedIds).not.toContain('cv-saf-reserved-status');
    expect(matchedIds).not.toContain('cv-saf-held-active');
    expect(matchedIds).toContain('cv-saf-held-expired');
  });

  it('excludes KAS commercial records even when companyId is "all"', () => {
    const outcome = matchCvs(
      { companyId: 'all', serviceType: 'استقدام', job: 'عاملة منزلية', skills: [] },
      SAMPLE_CVS,
      { now: FIXED_NOW, limit: 20 }
    );
    expect(outcome.top.map((m) => m.cv.id)).not.toContain('cv-kas-isolated');
  });

  it('ranks candidates accurately by weighted score and enforces default top-3 limit', () => {
    const outcome = matchCvs(
      {
        companyId: 'SAF',
        serviceType: 'استقدام',
        job: 'عاملة منزلية',
        nationality: 'الفلبين',
        religion: 'مسلمة',
        skills: ['طبخ', 'رعاية أطفال'],
        minExperienceYears: 4,
        needsArabic: true,
        ageRange: [28, 35],
      },
      SAMPLE_CVS,
      { now: FIXED_NOW, officeRatings: { 'Manila Star': 5 } }
    );
    expect(outcome.top).toHaveLength(3);
    expect(outcome.top[0].cv.id).toBe('cv-saf-1');
    expect(outcome.top[0].score).toBeGreaterThanOrEqual(90);
    expect(outcome.top[0].score).toBeGreaterThan(outcome.top[1].score);
    expect(outcome.alternatives).toHaveLength(0);
  });

  it('provides relaxed-nationality alternatives when top match score is below 80', () => {
    const outcome = matchCvs(
      {
        companyId: 'SAF',
        serviceType: 'استقدام',
        job: 'عاملة منزلية',
        nationality: 'كينيا', // 0 strict matches in SAF
        skills: ['طبخ'],
      },
      SAMPLE_CVS,
      { now: FIXED_NOW }
    );
    expect(outcome.top).toHaveLength(0);
    expect(outcome.alternatives.length).toBeGreaterThan(0);
    expect(outcome.alternatives[0].relaxedFilters).toContain('nationality');
    expect(outcome.suggestWaitlist).toBe(false);
  });

  it('sets suggestWaitlist=true when neither strict nor relaxed alternatives exist', () => {
    const outcome = matchCvs(
      {
        companyId: 'SAF',
        serviceType: 'توسط',
        job: 'طباخة',
        nationality: 'أوغندا',
        skills: [],
      },
      SAMPLE_CVS,
      { now: FIXED_NOW }
    );
    expect(outcome.top).toHaveLength(0);
    expect(outcome.alternatives).toHaveLength(0);
    expect(outcome.suggestWaitlist).toBe(true);
  });

  it('builds atomic 2-hour soft-hold patch without mutating CV status', () => {
    const patch = buildSoftHoldPatch('cv-saf-1', 'نورة AI', 2, FIXED_NOW);
    expect(patch.reservation_state).toBe('ai_soft_hold');
    expect(patch.lease_locked_by).toBe('نورة AI');
    expect(new Date(patch.lease_expires_at).getTime()).toBe(FIXED_NOW + 2 * 3600 * 1000);
    expect('status' in patch).toBe(false);
  });
});

describe('Recruitment AI Voice Agent — CST & Saudi PDPL Compliance Guard', () => {
  it('blocks outbound calls on Friday in Asia/Riyadh', () => {
    // 2026-11-27T09:00:00Z is Friday 12:00 Riyadh
    const verdict = evaluateOutboundWindow(new Date('2026-11-27T09:00:00Z'));
    expect(verdict.allowed).toBe(false);
    expect(verdict.riyadhDayOfWeek).toBe(5);
  });

  it('allows 09:00 Riyadh (06:00Z) and blocks 21:00 Riyadh (18:00Z) on working days', () => {
    const allowedAt9 = evaluateOutboundWindow(new Date('2026-11-30T06:00:00Z')); // Mon 09:00 Riyadh
    expect(allowedAt9.allowed).toBe(true);
    expect(allowedAt9.riyadhHour).toBe(9);

    const blockedAt21 = evaluateOutboundWindow(new Date('2026-11-30T18:00:00Z')); // Mon 21:00 Riyadh
    expect(blockedAt21.allowed).toBe(false);
    expect(blockedAt21.riyadhHour).toBe(21);
  });

  it('detects Arabic and English opt-out phrases and checks DNC hashes', async () => {
    expect(detectOptOutIntent('لو سمحت لا تتصلون علي مرة ثانية')).toBe(true);
    expect(detectOptOutIntent('غير مهتم امسحوا رقمي')).toBe(true);
    expect(detectOptOutIntent('STOP')).toBe(true);
    expect(detectOptOutIntent('أبغى عاملة منزلية')).toBe(false);

    const h = await hashPhone('0559998887');
    expect(isDncBlocked(h, new Set([h]))).toBe(true);
  });

  it('sanitizes National IDs, passports, IBANs, and phone numbers in logs while preserving CV codes', () => {
    const raw =
      'العميل هوية 1098765432 جوال 0551234567 طلب كود CV-SAF-101 جواز P9876543 وآيبان SA0380000000608010167519';
    const clean = sanitizeForLog(raw);
    expect(clean).not.toContain('1098765432');
    expect(clean).not.toContain('0551234567');
    expect(clean).not.toContain('P9876543');
    expect(clean).not.toContain('SA0380000000608010167519');
    expect(clean).toContain('CV-SAF-101');
  });
});

describe('Recruitment AI Voice Agent — Inbound & Outbound Call Orchestrator', () => {
  const lookupSources = {
    clients: [
      { id: 'CL-1', company_id: 'SAF', name: 'عبدالله محمد العتيبي', phone: '0501112223' },
    ],
    contracts: [
      {
        id: 'CT-1',
        company_id: 'SAF',
        contract_number: 'MUS-2026-77',
        client_id: 'CL-1',
        client_phone: '0501112223',
        stage: 'تفييز',
      },
    ],
    leads: [
      {
        id: 'LD-1',
        company_id: 'SAF',
        full_name: 'سارة خالد القحطاني',
        phone: '+966554443332',
        stage: 'new',
        preferred_nationality: 'الفلبين',
        marketing_consent: true,
      },
    ],
  };

  it('identifies existing client with first-name only and answers contract stage inquiries', () => {
    const caller = lookupCaller('0501112223', 'SAF', lookupSources);
    expect(caller.kind).toBe('client');
    expect(caller.displayName).toBe('عبدالله');
    expect(caller.activeContractStage).toBe('تفييز');

    const { session, greetingAr } = startCall({
      companyId: 'SAF',
      callerPhone: '0501112223',
      direction: 'inbound',
      data: lookupSources,
      now: FIXED_NOW,
    });
    expect(greetingAr).toContain(DISCLOSURE_AR);
    expect(greetingAr).toContain('عبدالله');

    const turn = handleUtterance(session, 'وين وصلت معاملتي وحالة العقد؟', SAMPLE_CVS, {
      now: FIXED_NOW,
    });
    expect(turn.replyAr).toContain('تفييز');
    expect(turn.session.outcome).toBe('info_only');
  });

  it('runs inbound multi-turn matching, sends WhatsApp cards without passport PII, and soft-holds 2nd CV', () => {
    const { session: s0 } = startCall({
      companyId: 'SAF',
      callerPhone: '0567778889',
      direction: 'inbound',
      data: lookupSources,
      now: FIXED_NOW,
    });

    const t1 = handleUtterance(s0, 'أبي عاملة منزلية مسلمة من الفلبين تجيد الطبخ', SAMPLE_CVS, {
      now: FIXED_NOW,
    });
    expect(t1.actions.some((a) => a.type === 'send_whatsapp_cards')).toBe(true);
    expect(t1.session.latestMatches.length).toBeGreaterThanOrEqual(2);
    expect(t1.replyAr).toContain('⃁');

    const waMessage = buildWhatsAppCardsMessage(t1.session.latestMatches, 'SAF');
    expect(waMessage).not.toContain('P9876543');
    expect(waMessage).not.toContain('P1122334');
    expect(waMessage).toContain('CV-SAF-101');

    const secondCvId = t1.session.latestMatches[1].cv.id;
    const t2 = handleUtterance(t1.session, 'احجز الثانية لو سمحتي', SAMPLE_CVS, {
      now: FIXED_NOW,
    });
    expect(t2.session.outcome).toBe('soft_hold');
    expect(t2.actions).toContainEqual(
      expect.objectContaining({ type: 'soft_hold', cvId: secondCvId })
    );
  });

  it('switches persona to Faris when caller requests a private driver (سائق خاص)', () => {
    const { session: s0 } = startCall({
      companyId: 'SAF',
      callerPhone: '0560001112',
      data: lookupSources,
      now: FIXED_NOW,
    });
    expect(s0.persona).toBe('noura');

    const t1 = handleUtterance(s0, 'أحتاج استقدام سائق خاص من الهند', SAMPLE_CVS, {
      now: FIXED_NOW,
    });
    expect(t1.session.persona).toBe('faris');
    expect(t1.session.latestMatches[0]?.cv.id).toBe('cv-saf-driver');
  });

  it('handles outbound Speed-to-Lead greeting, opt-out termination, and outbound queue filtering', async () => {
    const { session: outSession, greetingAr } = startCall({
      companyId: 'SAF',
      callerPhone: '0554443332',
      direction: 'outbound',
      campaignHintAr: 'حملة سناب الفلبين',
      data: lookupSources,
      now: FIXED_NOW,
    });
    expect(greetingAr).toContain(DISCLOSURE_AR);
    expect(greetingAr).toContain('سارة');

    const optOutTurn = handleUtterance(outSession, 'غير مهتم لا تتصلون', SAMPLE_CVS, {
      now: FIXED_NOW,
    });
    expect(optOutTurn.session.outcome).toBe('opt_out');
    expect(optOutTurn.actions.some((a) => a.type === 'opt_out')).toBe(true);

    const blockedHash = await hashPhone('0554443332');
    const sampleLeads: CrmLead[] = [
      {
        id: 'LD-1',
        company_id: 'SAF',
        lead_no: 'LD-101',
        full_name: 'سارة خالد',
        phone: '0554443332',
        city: 'الرياض',
        client_type: 'شخص',
        service_interest: 'استقدام',
        preferred_nationality: 'الفلبين',
        source_platform: 'snapchat',
        stage: 'new',
        probability_pct: 10,
        estimated_value_sar: 16500,
        assigned_to_email: 'h.hassan.safir@kas.sa',
        assigned_to_name: 'حذيفه',
        captured_by_email: 'm.alkhader.marketing@kas.sa',
        sla_due_at: new Date(FIXED_NOW + 600000).toISOString(),
        last_activity_at: new Date(FIXED_NOW).toISOString(),
        retargeting_bucket: 'hot_1_7d',
        marketing_consent: true,
        notes: '',
        created_at: new Date(FIXED_NOW).toISOString(),
      },
      {
        id: 'LD-2',
        company_id: 'SAF',
        lead_no: 'LD-102',
        full_name: 'فهد السبيعي',
        phone: '0558887776',
        city: 'الرياض',
        client_type: 'شخص',
        service_interest: 'استقدام',
        preferred_nationality: 'إندونيسيا',
        source_platform: 'tiktok',
        stage: 'new',
        probability_pct: 10,
        estimated_value_sar: 16500,
        assigned_to_email: 'h.hassan.safir@kas.sa',
        assigned_to_name: 'حذيفه',
        captured_by_email: 'm.alkhader.marketing@kas.sa',
        sla_due_at: new Date(FIXED_NOW + 600000).toISOString(),
        last_activity_at: new Date(FIXED_NOW).toISOString(),
        retargeting_bucket: 'hot_1_7d',
        marketing_consent: true,
        notes: '',
        created_at: new Date(FIXED_NOW).toISOString(),
      },
    ];

    const queueRes = await buildCompliantOutboundQueue(
      sampleLeads,
      [],
      new Set([blockedHash]),
      FIXED_NOW
    );
    expect(queueRes.allowedNow).toBe(true);
    expect(queueRes.queue.map((q) => q.leadId)).toEqual(['LD-2']);
  });

  it('exposes 7 MCP-compatible tool schemas for realtime voice runtimes', () => {
    expect(VOICE_AGENT_TOOL_SCHEMAS).toHaveLength(7);
    expect(VOICE_AGENT_TOOL_SCHEMAS.map((t) => t.name)).toContain('match_cvs');
    expect(VOICE_AGENT_TOOL_SCHEMAS.map((t) => t.name)).toContain('soft_hold_cv');
  });

  it('warm-transfers complaint or human requests to the auto-assigned company sales rep', () => {
    const { session } = startCall({
      companyId: 'TOP',
      callerPhone: '0552221119',
      data: lookupSources,
      now: FIXED_NOW,
    });
    const turn = handleUtterance(session, 'عندي شكوى وأبغى أكلم موظف مسؤول', SAMPLE_CVS, {
      now: FIXED_NOW,
    });
    expect(turn.session.outcome).toBe('transferred');
    expect(turn.actions).toContainEqual(
      expect.objectContaining({
        type: 'transfer_human',
        assignedEmail: expect.stringContaining('@kas.sa'),
      })
    );
  });

  it('persists sanitized call outcome, CRM lead reservation, and loads scoped KPIs', async () => {
    const { session: s0 } = startCall({
      companyId: 'SAF',
      callerPhone: '0553334441',
      direction: 'inbound',
      data: lookupSources,
      now: FIXED_NOW,
    });
    const t1 = handleUtterance(s0, 'أبي استقدام عاملة منزلية من الفلبين مسلمة', SAMPLE_CVS, {
      now: FIXED_NOW,
    });
    const t2 = handleUtterance(t1.session, 'احجز الأولى', SAMPLE_CVS, { now: FIXED_NOW + 5000 });

    const persisted = await persistCallOutcome(
      { ...t2.session, endedAtIso: new Date(FIXED_NOW + 30000).toISOString() },
      t1.session.latestMatches,
      [...t1.actions, ...t2.actions]
    );

    expect(persisted.callRecord.outcome).toBe('soft_hold');
    expect(persisted.callRecord.caller_phone_masked).toBe('+9665•••••441');
    expect(persisted.leadId).toBeTruthy();

    const center = await loadVoiceCenterData('SAF');
    expect(center.kpis.totalCalls).toBeGreaterThanOrEqual(1);
    expect(center.kpis.softHoldsCount).toBeGreaterThanOrEqual(1);
  });
});
