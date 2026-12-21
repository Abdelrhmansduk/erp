/**
 * KAS Recruitment AI Voice & WhatsApp Gateway (Server-Side Runtime-Agnostic ESM)
 * -------------------------------------------------------------------------------
 * Shared across Cloudflare Edge Worker (`cloudflare/edge-worker.mjs`) and Vite Dev Server (`vite.config.ts`).
 * Primary Saudi Telephony Provider: Unifonic Voice / SIP + Meta WhatsApp Cloud API.
 *
 * Routes:
 *   1. `GET  /api/voice-agent/status`                 — Non-secret gateway readiness & CST window status
 *   2. `POST /api/voice-agent/unifonic/inbound`       — Unifonic inbound call IVR/speech greeting + Caller Lookup
 *   3. `POST /api/voice-agent/unifonic/gather`        — Unifonic speech/DTMF turn -> CV Match / Hold / Transfer / DNC
 *   4. `POST /api/voice-agent/unifonic/status`        — Unifonic call completion webhook -> `ai_voice_calls` audit log
 *   5. `POST /api/voice-agent/unifonic/outbound-dial` — CST & DNC-gated Unifonic Speed-to-Lead outbound dialer
 *   6. `POST /api/voice-agent/whatsapp/send-cards`    — PDPL-safe WhatsApp Cloud API CV cards sender
 *   7. `GET|POST /api/voice-agent/whatsapp/webhook`   — Meta WhatsApp verification & interactive hold/opt-out webhook
 */

const VOICE_ALLOWED_COMPANIES = new Set(['SAF', 'TOP', 'YAQ', 'DAR']);

const VOICE_COMPANY_NAMES_AR = {
  SAF: 'شركة السفير الماسي للاستقدام',
  TOP: 'شركة توباز للاستقدام',
  YAQ: 'شركة ياقوت نجد للتأجير والتشغيل',
  DAR: 'دار الرواد للإيواء ونقل الخدمات',
};

const VOICE_PDPL_DISCLOSURE_AR =
  'هلا بك، معك المساعد الذكي لقسم الاستقدام، ونفيدك بأن المكالمة مسجلة لضمان الجودة وفق نظام حماية البيانات الشخصية.';

const VOICE_ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';
const VOICE_EASTERN_ARABIC = '۰۱۲۳۴۵۶۷۸۹';

function voiceToAsciiDigits(input) {
  let out = '';
  for (const ch of String(input || '')) {
    const i1 = VOICE_ARABIC_INDIC.indexOf(ch);
    if (i1 !== -1) {
      out += String(i1);
      continue;
    }
    const i2 = VOICE_EASTERN_ARABIC.indexOf(ch);
    if (i2 !== -1) {
      out += String(i2);
      continue;
    }
    out += ch;
  }
  return out;
}

export function voiceNormalizeAr(input) {
  if (!input) return '';
  return voiceToAsciiDigits(String(input))
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function voiceNormalizeSaudiMobile(raw) {
  if (!raw) return null;
  const cleaned = voiceToAsciiDigits(String(raw)).trim().replace(/[\s\-().]/g, '');
  let digits = cleaned;
  if (digits.startsWith('+')) digits = digits.slice(1);
  else if (digits.startsWith('00')) digits = digits.slice(2);
  if (!/^\d+$/.test(digits)) return null;
  if (digits.startsWith('96605') && digits.length === 13) digits = `966${digits.slice(4)}`;
  if (digits.startsWith('9665') && digits.length === 12) return `+${digits}`;
  if (digits.startsWith('05') && digits.length === 10) return `+966${digits.slice(1)}`;
  if (digits.startsWith('5') && digits.length === 9) return `+966${digits}`;
  return null;
}

export function voiceMaskPhone(raw) {
  const norm = voiceNormalizeSaudiMobile(raw);
  if (norm) return `${norm.slice(0, 5)}•••••${norm.slice(-3)}`;
  const digits = voiceToAsciiDigits(String(raw || '')).replace(/\D/g, '');
  if (digits.length >= 6) return `+${digits.slice(0, 3)}•••••${digits.slice(-3)}`;
  return '•••••••';
}

export async function voiceHashPhone(raw) {
  const canonical = voiceNormalizeSaudiMobile(raw) || voiceToAsciiDigits(String(raw || '')).trim();
  const payload = `kas-voice-dnc:v1:${canonical}`;
  const bytes = new TextEncoder().encode(payload);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function voiceSanitizeTextForPdpl(text) {
  if (!text) return '';
  let out = voiceToAsciiDigits(String(text));
  out = out.replace(/\bSA\d{22}\b/gi, (m) => `${m.slice(0, 4)}****************${m.slice(-4)}`);
  out = out.replace(
    /(?:\+966|00966|966)[\s-]?0?5\d(?:[\s-]?\d){7}\b|\b05\d(?:[\s-]?\d){7}\b/g,
    (m) => voiceMaskPhone(m)
  );
  out = out.replace(/\b[1-9]\d{9}\b/g, (m) => `${m.slice(0, 2)}******${m.slice(-2)}`);
  out = out.replace(/\b(?!CV)[A-Z]{1,2}\d{6,8}\b/gi, (m) => `${m.slice(0, 1)}*****${m.slice(-2)}`);
  return out;
}

export function evaluateCstOutboundWindowServer(nowMs = Date.now()) {
  const riyadh = new Date(Number(nowMs) + 3 * 3600 * 1000);
  const day = riyadh.getUTCDay(); // 5 = Friday
  const hour = riyadh.getUTCHours();
  if (day === 5) {
    return {
      allowed: false,
      riyadhDayOfWeek: day,
      riyadhHour: hour,
      reasonAr: 'الاتصال التسويقي الصادر موقوف يوم الجمعة التزاماً بضوابط هيئة الاتصالات (CST).',
    };
  }
  if (hour < 9 || hour >= 21) {
    return {
      allowed: false,
      riyadhDayOfWeek: day,
      riyadhHour: hour,
      reasonAr: 'الاتصال الصادر مسموح فقط بين 09:00 ص و09:00 م بتوقيت الرياض (CST).',
    };
  }
  return {
    allowed: true,
    riyadhDayOfWeek: day,
    riyadhHour: hour,
    reasonAr: 'ضمن نافذة الاتصال المعتمدة (السبت–الخميس 09:00 ص – 09:00 م).',
  };
}

function timingSafeEqualHex(a, b) {
  const cleanA = String(a || '').trim().toLowerCase().replace(/^sha256=/, '');
  const cleanB = String(b || '').trim().toLowerCase().replace(/^sha256=/, '');
  if (!cleanA || cleanA.length !== cleanB.length) return false;
  let diff = 0;
  for (let i = 0; i < cleanA.length; i += 1) {
    diff |= cleanA.charCodeAt(i) ^ cleanB.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Computes HMAC-SHA256 hex digest and verifies against header signature in constant time.
 */
export async function verifyVoiceWebhookHmac(rawBody, secret, providedSignature) {
  const cleanSecret = String(secret || '').trim();
  const cleanSig = String(providedSignature || '').trim();
  if (!cleanSecret) return false;
  if (!cleanSig) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(cleanSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign('HMAC', key, enc.encode(String(rawBody || '')));
  const expectedHex = Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return timingSafeEqualHex(expectedHex, cleanSig);
}

export function resolveVoiceCompanyFromDid(didOrHint, callerIdsByCompany = {}) {
  const hintUpper = String(didOrHint || '').trim().toUpperCase();
  if (VOICE_ALLOWED_COMPANIES.has(hintUpper)) return hintUpper;

  const normDid = voiceToAsciiDigits(String(didOrHint || '')).replace(/\D/g, '');
  if (normDid) {
    for (const [comp, configuredDid] of Object.entries(callerIdsByCompany)) {
      const normConf = voiceToAsciiDigits(String(configuredDid || '')).replace(/\D/g, '');
      if (normConf && (normDid === normConf || normDid.endsWith(normConf.slice(-8)))) {
        if (VOICE_ALLOWED_COMPANIES.has(comp.toUpperCase())) {
          return comp.toUpperCase();
        }
      }
    }
  }
  return 'SAF';
}

async function supabaseRestRequest(supabaseUrl, serviceKey, pathAndQuery, options = {}) {
  if (!supabaseUrl || !serviceKey) {
    return { ok: false, status: 503, data: null };
  }
  const resp = await fetch(`${supabaseUrl.replace(/\/$/, '')}/rest/v1/${pathAndQuery}`, {
    method: options.method || 'GET',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
      Prefer: options.prefer || 'return=representation',
      ...(options.headers || {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await resp.json().catch(() => null);
  return { ok: resp.ok, status: resp.status, data };
}

function detectVoiceOptOut(text, digits) {
  if (String(digits || '').trim() === '0') return true;
  const norm = voiceNormalizeAr(text);
  if (!norm) return false;
  return [
    'لا تتصلون',
    'لا تتصل',
    'غير مهتم',
    'امسحوا رقمي',
    'شيلوا رقمي',
    'عدم الازعاج',
    'stop',
    'unsubscribe',
  ].some((kw) => norm.includes(voiceNormalizeAr(kw)));
}

function parseGatherRequirements(speechText, digits, companyId) {
  const d = String(digits || '').trim();
  const norm = voiceNormalizeAr(speechText);
  let serviceType = companyId === 'YAQ' ? 'تأجير' : 'استقدام';
  let job = 'عاملة منزلية';
  let nationality = undefined;

  if (d === '2' || /(تاجير|ايجار|شهري|مرنه)/.test(norm)) serviceType = 'تأجير';
  if (d === '3' || /(سايق|سائق|سواق)/.test(norm)) job = 'سائق خاص';
  else if (/(مربيه|اطفال)/.test(norm)) job = 'مربية أطفال';
  else if (/(طباخه)/.test(norm)) job = 'طباخة';
  else if (/(مسنين|كبار السن)/.test(norm)) job = 'رعاية كبار السن';

  const natMap = [
    ['الفلبين', ['الفلبين', 'فلبين', 'فلبينيه']],
    ['إندونيسيا', ['اندونيسيا', 'اندونيسيه']],
    ['سريلانكا', ['سريلانكا', 'سيرلانكا', 'سريلانكيه']],
    ['الهند', ['الهند', 'هنديه', 'هندي']],
    ['كينيا', ['كينيا', 'كينيه']],
    ['أوغندا', ['اوغندا', 'اوغنديه']],
  ];
  for (const [canon, kws] of natMap) {
    if (kws.some((k) => norm.includes(k))) {
      nationality = canon;
      break;
    }
  }

  return { companyId, serviceType, job, nationality };
}

function scoreAndSelectTopCvs(rows, req, nowMs = Date.now()) {
  const list = Array.isArray(rows) ? rows : [];
  const eligible = list.filter((cv) => {
    const comp = String(cv.company_id || 'SAF').toUpperCase();
    if (comp === 'KAS' || comp !== req.companyId) return false;
    if (String(cv.status || '') !== 'متاح') return false;
    if (cv.lease_expires_at && new Date(cv.lease_expires_at).getTime() > nowMs) return false;
    if (req.serviceType && cv.type && voiceNormalizeAr(cv.type) !== voiceNormalizeAr(req.serviceType)) {
      return false;
    }
    if (req.job && cv.job) {
      const a = voiceNormalizeAr(cv.job);
      const b = voiceNormalizeAr(req.job);
      if (!a.includes(b) && !b.includes(a)) return false;
    }
    return true;
  });

  const strict = req.nationality
    ? eligible.filter((cv) => voiceNormalizeAr(cv.nationality) === voiceNormalizeAr(req.nationality))
    : eligible;
  const pool = strict.length > 0 ? strict : eligible;

  return pool
    .map((cv) => {
      const expPts = Math.min(Number(cv.experience_years || 0) / 5, 1) * 40;
      const skillPts = Array.isArray(cv.skills) && cv.skills.length > 0 ? 35 : 20;
      const basePts = strict.length > 0 ? 25 : 15;
      return {
        cv,
        score: Math.min(100, Math.round(expPts + skillPts + basePts)),
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
}

export function formatPdplSafeWhatsAppText(matches, companyId = 'SAF') {
  const companyName = VOICE_COMPANY_NAMES_AR[companyId] || VOICE_COMPANY_NAMES_AR.SAF;
  if (!Array.isArray(matches) || matches.length === 0) {
    return `حياكم الله في ${companyName}، تم تسجيل طلبكم في قائمة الأولوية الذكية وسنوافيكم فور وصول سيرة مطابقة عبر منصة مساند.`;
  }
  const lines = matches.map((m, idx) => {
    const code = String(m.cv.cv_code || m.cv.id || `CV-${idx + 1}`).trim();
    const firstName = String(m.cv.maid_name_ar || m.cv.maid_name || 'مرشحة')
      .trim()
      .split(/\s+/)[0]
      .replace(/\d+/g, '');
    const nat = String(m.cv.nationality || 'معتمدة');
    const job = String(m.cv.job || 'عاملة منزلية');
    const exp = Number(m.cv.experience_years || 0);
    const sal = Number(m.cv.salary || 0);
    const salStr = sal > 0 ? ` • الراتب: \u20C1 ${sal.toLocaleString('en-US')}` : '';
    return `${idx + 1}) ${firstName} (كود #${code}) — ${job} (${nat})${exp > 0 ? ` • خبرة ${exp} سنوات` : ''}${salStr} • تطابق ${m.score}%`;
  });
  return voiceSanitizeTextForPdpl(
    [
      `حياكم الله من ${companyName} — ترشيحات السير الذاتية الموثقة عبر مساند (ضمان 90 يوماً):`,
      ...lines,
      'لتثبيت حجز مبدئي مجاني لمدة ساعتين، أرسل رقم الخيار (1 أو 2 أو 3). ولإيقاف الرسائل أرسل "إلغاء".',
    ].join('\n\n')
  );
}

async function dispatchWhatsAppCloudMessage({
  accessToken,
  phoneNumberId,
  toPhoneE164,
  messageText,
  fetchImpl = fetch,
}) {
  if (!accessToken || !phoneNumberId) {
    return { ok: false, status: 503, code: 'WHATSAPP_NOT_CONFIGURED' };
  }
  const recipientDigits = String(toPhoneE164 || '').replace(/^\+/, '');
  const safeText = voiceSanitizeTextForPdpl(messageText);

  const resp = await fetchImpl(
    `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: recipientDigits,
        type: 'text',
        text: { preview_url: false, body: safeText },
      }),
    }
  );
  const data = await resp.json().catch(() => ({}));
  return {
    ok: resp.ok,
    status: resp.status,
    messageId: data?.messages?.[0]?.id || null,
    error: resp.ok ? null : data?.error?.message || `HTTP ${resp.status}`,
  };
}

/**
 * Main runtime-agnostic handler for `/api/voice-agent/*`.
 */
export async function handleRecruitmentVoiceGateway(ctx) {
  const {
    method = 'GET',
    pathname = '',
    searchParams = new URLSearchParams(),
    origin = 'https://kas-erp.com',
    rawBody = '',
    body = {},
    headers = {},
    supabaseUrl = '',
    serviceKey = '',
    unifonicAppSid = '',
    unifonicVoiceSecret = '',
    callerIds = {},
    salesTransferNumbers = {},
    whatsappAccessToken = '',
    whatsappPhoneNumberId = '',
    whatsappVerifyToken = '',
    whatsappAppSecret = '',
    requireWebhookSecrets = false,
    nowMs = Date.now(),
    fetchImpl = fetch,
  } = ctx;

  const getHeader = (name) => {
    const lower = name.toLowerCase();
    for (const [k, v] of Object.entries(headers || {})) {
      if (k.toLowerCase() === lower) return String(v || '');
    }
    return '';
  };

  // 1. Gateway Status & CST Readiness
  if (pathname === '/api/voice-agent/status' && method === 'GET') {
    const cstWindow = evaluateCstOutboundWindowServer(nowMs);
    return {
      status: 200,
      jsonBody: {
        ok: true,
        provider: 'unifonic_voice',
        unifonicConfigured: Boolean(unifonicAppSid),
        webhookSignatureProtected: Boolean(unifonicVoiceSecret),
        whatsappCloudConfigured: Boolean(whatsappAccessToken && whatsappPhoneNumberId),
        cstOutboundWindow: cstWindow,
        companyCallerIdsConfigured: {
          SAF: Boolean(callerIds.SAF),
          TOP: Boolean(callerIds.TOP),
          YAQ: Boolean(callerIds.YAQ),
          DAR: Boolean(callerIds.DAR),
        },
        companyTransferNumbersConfigured: {
          SAF: Boolean(salesTransferNumbers.SAF),
          TOP: Boolean(salesTransferNumbers.TOP),
          YAQ: Boolean(salesTransferNumbers.YAQ),
          DAR: Boolean(salesTransferNumbers.DAR),
        },
        endpoints: {
          inboundWebhook: `${origin}/api/voice-agent/unifonic/inbound`,
          gatherWebhook: `${origin}/api/voice-agent/unifonic/gather`,
          statusWebhook: `${origin}/api/voice-agent/unifonic/status`,
          outboundDial: `${origin}/api/voice-agent/unifonic/outbound-dial`,
          testCallFlow: `${origin}/api/voice-agent/test-call-flow`,
          whatsappSendCards: `${origin}/api/voice-agent/whatsapp/send-cards`,
          whatsappWebhook: `${origin}/api/voice-agent/whatsapp/webhook`,
        },
      },
    };
  }

  // Verify Unifonic HMAC signature on Unifonic webhook callbacks (fail closed when secret is expected/required)
  if (
    pathname.startsWith('/api/voice-agent/unifonic/') &&
    pathname !== '/api/voice-agent/unifonic/outbound-dial'
  ) {
    if (method !== 'POST') {
      return { status: 405, jsonBody: { ok: false, error: 'method_not_allowed' } };
    }
    const hasExplicitUnifonicSecretProp =
      Boolean(ctx) && Object.prototype.hasOwnProperty.call(ctx, 'unifonicVoiceSecret');
    if (
      requireWebhookSecrets ||
      unifonicVoiceSecret ||
      unifonicAppSid ||
      hasExplicitUnifonicSecretProp
    ) {
      const sig =
        getHeader('x-unifonic-signature') ||
        getHeader('x-kas-voice-signature') ||
        getHeader('x-signature');
      const valid = await verifyVoiceWebhookHmac(rawBody, unifonicVoiceSecret, sig);
      if (!valid) {
        return { status: 401, jsonBody: { ok: false, error: 'invalid_webhook_signature' } };
      }
    }
  }

  // 2. Unifonic Inbound Call Webhook (/api/voice-agent/unifonic/inbound)
  if (pathname === '/api/voice-agent/unifonic/inbound' && method === 'POST') {
    const callerRaw = body.from || body.caller || body.callerId || '';
    const didRaw = body.to || body.recipient || body.did || body.companyId || '';
    const callSid = String(body.callSid || body.callId || `UCALL-${nowMs}`);
    const companyId = resolveVoiceCompanyFromDid(didRaw, callerIds);
    const companyNameAr = VOICE_COMPANY_NAMES_AR[companyId] || VOICE_COMPANY_NAMES_AR.SAF;
    const callerE164 = voiceNormalizeSaudiMobile(callerRaw);

    let greetingPrompt = `${VOICE_PDPL_DISCLOSURE_AR} مرحباً بك في ${companyNameAr}. تفضل بذكر طلبك مباشرة مثل استقدام عاملة منزلية أو مربية أو سائق خاص، أو اضغط ١ للاستقدام، ٢ لباقات التأجير، ٤ لمتابعة عقدك، ٩ للتحدث مع مستشار المبيعات، أو ٠ لإيقاف التواصل.`;

    if (callerE164 && supabaseUrl && serviceKey) {
      const localDigits = `0${callerE164.slice(4)}`;
      const clientRes = await supabaseRestRequest(
        supabaseUrl,
        serviceKey,
        `clients?company_id=eq.${encodeURIComponent(companyId)}&or=(phone.eq.${encodeURIComponent(callerE164)},phone.eq.${encodeURIComponent(localDigits)})&limit=1`
      );
      const clientRow = Array.isArray(clientRes.data) ? clientRes.data[0] : null;
      if (clientRow?.name) {
        const firstName = String(clientRow.name).trim().split(/\s+/)[0];
        greetingPrompt = `${VOICE_PDPL_DISCLOSURE_AR} حياك الله أستاذ ${firstName} في ${companyNameAr}. تفضل بذكر طلبك أو اضغط ٤ لمعرفة مرحلة عقدك الحالي، أو ١ لطلب استقدام جديد، أو ٩ للتحدث مع مستشار المبيعات.`;
      }
    }

    return {
      status: 200,
      jsonBody: {
        ok: true,
        provider: 'unifonic_voice',
        callSid,
        companyId,
        persona: 'noura',
        actions: [
          {
            action: 'gather',
            language: 'ar-SA',
            voice: 'ar-SA-ZariyahNeural',
            input: ['speech', 'dtmf'],
            maxDigits: 1,
            speechTimeout: 'auto',
            timeout: 7,
            prompt: greetingPrompt,
            webhookUrl: `${origin}/api/voice-agent/unifonic/gather?companyId=${companyId}&callSid=${encodeURIComponent(callSid)}`,
          },
        ],
      },
    };
  }

  // 3. Unifonic Speech / DTMF Gather Webhook (/api/voice-agent/unifonic/gather)
  if (pathname === '/api/voice-agent/unifonic/gather' && method === 'POST') {
    const companyId = resolveVoiceCompanyFromDid(
      searchParams.get('companyId') || body.companyId || body.to,
      callerIds
    );
    const callSid = String(searchParams.get('callSid') || body.callSid || body.callId || `UCALL-${nowMs}`);
    const callerRaw = body.from || body.caller || '';
    const callerE164 = voiceNormalizeSaudiMobile(callerRaw);
    const speechText = String(body.speechResult || body.transcript || body.utterance || '').trim();
    const digits = String(body.digits || body.dtmf || '').trim();

    // A) Opt-Out / DNC (Digit 0 or opt-out phrase)
    if (detectVoiceOptOut(speechText, digits)) {
      if (callerE164 && supabaseUrl && serviceKey) {
        const pHash = await voiceHashPhone(callerE164);
        await supabaseRestRequest(
          supabaseUrl,
          serviceKey,
          'ai_voice_dnc_list',
          {
            method: 'POST',
            prefer: 'resolution=merge-duplicates,return=minimal',
            body: {
              id: `DNC-${companyId}-${pHash.slice(0, 12)}`,
              company_id: companyId,
              phone_hash: pHash,
              reason: 'طلب عدم الاتصال عبر مكالمة Unifonic',
              source: 'voice_opt_out',
            },
          }
        );
      }
      return {
        status: 200,
        jsonBody: {
          ok: true,
          outcome: 'opt_out',
          actions: [
            {
              action: 'say',
              language: 'ar-SA',
              text: 'تم تسجيل رقمكم فوراً في قائمة عدم الاتصال ولن يتم إزعاجكم مستقبلاً. في أمان الله.',
            },
            { action: 'hangup' },
          ],
        },
      };
    }

    // B) Warm Transfer to Human Rep (Digit 9 or human/complaint phrase)
    const normSpeech = voiceNormalizeAr(speechText);
    if (digits === '9' || /(موظف|شكوي|مدير|حولني|مندوب)/.test(normSpeech)) {
      const targetPhone = salesTransferNumbers[companyId] || callerIds[companyId] || null;
      const transferActions = [
        {
          action: 'say',
          language: 'ar-SA',
          text: 'أبشر طال عمرك، جاري تحويل مكالمتكم مباشرة إلى مستشار الاستقدام المختص لخدمتكم فوراً.',
        },
      ];
      if (targetPhone) {
        transferActions.push({ action: 'bridge', to: targetPhone });
      }
      return {
        status: 200,
        jsonBody: {
          ok: true,
          outcome: 'transferred',
          companyId,
          actions: transferActions,
        },
      };
    }

    // C) Contract Status Check (Digit 4 or contract status phrase)
    if (digits === '4' || /(وين وصلت|حاله العقد|حاله الطلب)/.test(normSpeech)) {
      let stageReply =
        'لم نتمكن من العثور على عقد نشط مرتبط بهذا الرقم؛ يسعدنا تحويلكم لقسم المتابعة أو استقبال طلب جديد.';
      if (callerE164 && supabaseUrl && serviceKey) {
        const localDigits = `0${callerE164.slice(4)}`;
        const ctRes = await supabaseRestRequest(
          supabaseUrl,
          serviceKey,
          `contracts?company_id=eq.${encodeURIComponent(companyId)}&or=(client_phone.eq.${encodeURIComponent(callerE164)},client_phone.eq.${encodeURIComponent(localDigits)})&order=created_at.desc&limit=1`
        );
        const ct = Array.isArray(ctRes.data) ? ctRes.data[0] : null;
        if (ct?.stage) {
          stageReply = `عقدكم رقم ${ct.contract_number || ''} حالياً في مرحلة ${ct.stage} عبر منصة مساند وتحت متابعة فريق العمليات.`;
        }
      }
      return {
        status: 200,
        jsonBody: {
          ok: true,
          outcome: 'info_only',
          actions: [{ action: 'say', language: 'ar-SA', text: stageReply }, { action: 'hangup' }],
        },
      };
    }

    // D) Smart CV Matching + Optional Auto WhatsApp Card Dispatch
    const req = parseGatherRequirements(speechText, digits, companyId);
    const persona = req.job === 'سائق خاص' ? 'faris' : 'noura';
    const voiceId = persona === 'faris' ? 'ar-SA-HamedNeural' : 'ar-SA-ZariyahNeural';

    let topMatches = [];
    if (supabaseUrl && serviceKey) {
      const cvsRes = await supabaseRestRequest(
        supabaseUrl,
        serviceKey,
        `cvs?company_id=eq.${encodeURIComponent(companyId)}&status=eq.${encodeURIComponent('متاح')}&limit=50`
      );
      topMatches = scoreAndSelectTopCvs(cvsRes.data, req, nowMs);
    }

    let whatsappDispatched = false;
    if (topMatches.length > 0 && callerE164 && whatsappAccessToken && whatsappPhoneNumberId) {
      // Check DNC before sending WhatsApp
      let dncBlocked = false;
      if (supabaseUrl && serviceKey) {
        const pHash = await voiceHashPhone(callerE164);
        const dncRes = await supabaseRestRequest(
          supabaseUrl,
          serviceKey,
          `ai_voice_dnc_list?company_id=eq.${encodeURIComponent(companyId)}&phone_hash=eq.${encodeURIComponent(pHash)}&limit=1`
        );
        dncBlocked = Array.isArray(dncRes.data) && dncRes.data.length > 0;
      }
      if (!dncBlocked) {
        const waText = formatPdplSafeWhatsAppText(topMatches, companyId);
        const waOut = await dispatchWhatsAppCloudMessage({
          accessToken: whatsappAccessToken,
          phoneNumberId: whatsappPhoneNumberId,
          toPhoneE164: callerE164,
          messageText: waText,
          fetchImpl,
        });
        whatsappDispatched = waOut.ok;
      }
    }

    const spokenReply =
      topMatches.length > 0
        ? `لقينا لك ${topMatches.length} سير ذاتية معتمدة عبر مساند بضمان 90 يوماً، أبرزها كود ${topMatches[0].cv.cv_code || topMatches[0].cv.id} من ${topMatches[0].cv.nationality || 'الكوادر المعتمدة'} بنسبة تطابق ${topMatches[0].score} بالمئة.${whatsappDispatched ? ' أرسلنا لك البطاقات الآن على الواتساب لتثبيت الحجز المبدئي لمدة ساعتين.' : ' سيتواصل معك مستشار الاستقدام لإرسال البطاقات وتثبيت الحجز.'}`
        : 'تم تسجيل مواصفات طلبك في قائمة الأولوية الذكية وسنبلغك فور توفر سيرة ذاتية مطابقة تماماً.';

    return {
      status: 200,
      jsonBody: {
        ok: true,
        callSid,
        companyId,
        persona,
        outcome: topMatches.length > 0 ? 'matched' : 'no_match_waitlist',
        matchedCount: topMatches.length,
        whatsappDispatched,
        actions: [
          {
            action: 'say',
            language: 'ar-SA',
            voice: voiceId,
            text: spokenReply,
          },
          { action: 'hangup' },
        ],
      },
    };
  }

  // 4. Unifonic Call Completion Audit Logger (/api/voice-agent/unifonic/status)
  if (pathname === '/api/voice-agent/unifonic/status' && method === 'POST') {
    const companyId = resolveVoiceCompanyFromDid(body.companyId || body.to, callerIds);
    const callerRaw = body.from || body.caller || '';
    const callSid = String(body.callSid || body.callId || `UCALL-${nowMs}`);
    const durationSec = Math.max(0, Number(body.duration || body.durationSec || 0));
    const direction = body.direction === 'outbound' ? 'outbound' : 'inbound';
    const outcome = [
      'matched',
      'soft_hold',
      'transferred',
      'info_only',
      'opt_out',
      'no_match_waitlist',
      'abandoned',
    ].includes(body.outcome)
      ? body.outcome
      : 'info_only';

    const pHash = await voiceHashPhone(callerRaw);
    const maskedPhone = voiceMaskPhone(callerRaw);
    const cleanTranscript = voiceSanitizeTextForPdpl(body.transcript || '');
    const cleanSummary = voiceSanitizeTextForPdpl(
      body.summary || `مكالمة Unifonic (${direction}) — ${outcome}`
    );

    if (supabaseUrl && serviceKey) {
      await supabaseRestRequest(supabaseUrl, serviceKey, 'ai_voice_calls', {
        method: 'POST',
        prefer: 'resolution=merge-duplicates,return=minimal',
        body: {
          id: callSid,
          company_id: companyId,
          direction,
          caller_phone_masked: maskedPhone,
          caller_phone_hash: pHash,
          persona: body.persona === 'faris' ? 'faris' : 'noura',
          duration_sec: durationSec,
          outcome,
          transcript_ar: cleanTranscript,
          ai_summary: cleanSummary,
          disclosure_played: true,
          cost_sar: Number(((durationSec / 60) * 0.45).toFixed(2)),
        },
      });
    }

    return { status: 200, jsonBody: { ok: true, loggedCallId: callSid } };
  }

  // 5. Outbound Speed-to-Lead Dialer via Unifonic Voice API (/api/voice-agent/unifonic/outbound-dial)
  if (pathname === '/api/voice-agent/unifonic/outbound-dial' && method === 'POST') {
    const companyId = resolveVoiceCompanyFromDid(body.companyId, callerIds);
    const targetE164 = voiceNormalizeSaudiMobile(body.phone || body.to);
    if (!targetE164) {
      return {
        status: 400,
        jsonBody: { ok: false, code: 'INVALID_PHONE', messageAr: 'رقم الجوال السعودي غير صالح.' },
      };
    }

    // Enforce CST Outbound Window (Sat-Thu 09:00-20:59 Asia/Riyadh)
    const win = evaluateCstOutboundWindowServer(nowMs);
    if (!win.allowed) {
      return {
        status: 403,
        jsonBody: { ok: false, code: 'CST_WINDOW_BLOCKED', messageAr: win.reasonAr },
      };
    }

    const pHash = await voiceHashPhone(targetE164);

    // Enforce Supabase DNC & Max 2 Attempts
    if (supabaseUrl && serviceKey) {
      const [dncRes, attemptsRes] = await Promise.all([
        supabaseRestRequest(
          supabaseUrl,
          serviceKey,
          `ai_voice_dnc_list?company_id=eq.${encodeURIComponent(companyId)}&phone_hash=eq.${encodeURIComponent(pHash)}&limit=1`
        ),
        supabaseRestRequest(
          supabaseUrl,
          serviceKey,
          `ai_voice_calls?company_id=eq.${encodeURIComponent(companyId)}&direction=eq.outbound&caller_phone_hash=eq.${encodeURIComponent(pHash)}&select=id`
        ),
      ]);

      if (Array.isArray(dncRes.data) && dncRes.data.length > 0) {
        return {
          status: 403,
          jsonBody: {
            ok: false,
            code: 'DNC_BLOCKED',
            messageAr: 'الرقم مدرج في قائمة عدم الاتصال (DNC) ولا يجوز الاتصال به.',
          },
        };
      }
      if (Array.isArray(attemptsRes.data) && attemptsRes.data.length >= 2) {
        return {
          status: 429,
          jsonBody: {
            ok: false,
            code: 'MAX_ATTEMPTS_REACHED',
            messageAr: 'تم بلوغ الحد الأقصى لمحاولات الاتصال الصادر المسموحة (محاولتان) وفق ضوابط CST.',
          },
        };
      }
    }

    const fromCallerId = callerIds[companyId] || callerIds.SAF || '';
    if (!unifonicAppSid || !fromCallerId) {
      return {
        status: 503,
        jsonBody: {
          ok: false,
          code: 'UNIFONIC_NOT_CONFIGURED',
          messageAr:
            'بوابة Unifonic جاهزة برمجياً وبانتظار ضبط مفاتيح UNIFONIC_APP_SID ورقم المتصل للشركة في متغيرات البيئة السحابية.',
        },
      };
    }

    const unifonicResp = await fetchImpl('https://voice.unifonic.com/v1/calls', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${unifonicAppSid}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        recipient: targetE164.replace(/^\+/, ''),
        callerId: String(fromCallerId).replace(/^\+/, ''),
        callFlowUrl: `${origin}/api/voice-agent/unifonic/inbound`,
        statusCallbackUrl: `${origin}/api/voice-agent/unifonic/status`,
        metadata: {
          companyId,
          leadId: body.leadId || null,
          direction: 'outbound',
        },
      }),
    });

    const unifonicData = await unifonicResp.json().catch(() => ({}));
    if (!unifonicResp.ok) {
      return {
        status: 502,
        jsonBody: {
          ok: false,
          code: 'UNIFONIC_UPSTREAM_ERROR',
          messageAr: 'تعذر إطلاق المكالمة عبر مزود Unifonic Voice.',
          upstreamStatus: unifonicResp.status,
        },
      };
    }

    return {
      status: 200,
      jsonBody: {
        ok: true,
        provider: 'unifonic_voice',
        companyId,
        callSid: unifonicData.callSid || unifonicData.callId || `UOUT-${nowMs}`,
        callerPhoneMasked: voiceMaskPhone(targetE164),
      },
    };
  }

  // 5b. Authenticated E2E Inbound Reception + Outbound Dial Diagnostic (/api/voice-agent/test-call-flow)
  if (pathname === '/api/voice-agent/test-call-flow' && method === 'POST') {
    const companyId = resolveVoiceCompanyFromDid(body.companyId || 'SAF', callerIds);
    const companyNameAr = VOICE_COMPANY_NAMES_AR[companyId] || VOICE_COMPANY_NAMES_AR.SAF;
    const targetE164 = voiceNormalizeSaudiMobile(body.phone || '0543389314');
    if (!targetE164) {
      return {
        status: 400,
        jsonBody: { ok: false, code: 'INVALID_PHONE', messageAr: 'رقم الجوال السعودي غير صالح.' },
      };
    }

    const maskedPhone = voiceMaskPhone(targetE164);
    const pHash = await voiceHashPhone(targetE164);
    const localDigits = `0${targetE164.slice(4)}`;
    const sampleUtterance = String(
      body.utterance || 'أبي استقدام عاملة منزلية مسلمة من الفلبين تعرف تطبخ'
    ).trim();

    // Step A: Live Inbound Reception Lookup + Greeting + CV Match + Transfer Route Check
    let recognizedClientName = null;
    let activeContractStage = null;
    let dncBlocked = false;
    let priorOutboundAttempts = 0;
    let availableCvs = [];

    if (supabaseUrl && serviceKey) {
      const [clientRes, ctRes, dncRes, attemptsRes, cvsRes] = await Promise.all([
        supabaseRestRequest(
          supabaseUrl,
          serviceKey,
          `clients?company_id=eq.${encodeURIComponent(companyId)}&or=(phone.eq.${encodeURIComponent(targetE164)},phone.eq.${encodeURIComponent(localDigits)})&limit=1`
        ),
        supabaseRestRequest(
          supabaseUrl,
          serviceKey,
          `contracts?company_id=eq.${encodeURIComponent(companyId)}&or=(client_phone.eq.${encodeURIComponent(targetE164)},client_phone.eq.${encodeURIComponent(localDigits)})&order=created_at.desc&limit=1`
        ),
        supabaseRestRequest(
          supabaseUrl,
          serviceKey,
          `ai_voice_dnc_list?company_id=eq.${encodeURIComponent(companyId)}&phone_hash=eq.${encodeURIComponent(pHash)}&limit=1`
        ),
        supabaseRestRequest(
          supabaseUrl,
          serviceKey,
          `ai_voice_calls?company_id=eq.${encodeURIComponent(companyId)}&direction=eq.outbound&caller_phone_hash=eq.${encodeURIComponent(pHash)}&select=id`
        ),
        supabaseRestRequest(
          supabaseUrl,
          serviceKey,
          `cvs?company_id=eq.${encodeURIComponent(companyId)}&status=eq.${encodeURIComponent('متاح')}&limit=50`
        ),
      ]);

      const clientRow = Array.isArray(clientRes.data) ? clientRes.data[0] : null;
      if (clientRow?.name) {
        recognizedClientName = String(clientRow.name).trim().split(/\s+/)[0];
      }
      const ctRow = Array.isArray(ctRes.data) ? ctRes.data[0] : null;
      if (ctRow?.stage) {
        activeContractStage = String(ctRow.stage);
      }
      dncBlocked = Array.isArray(dncRes.data) && dncRes.data.length > 0;
      priorOutboundAttempts = Array.isArray(attemptsRes.data) ? attemptsRes.data.length : 0;
      availableCvs = Array.isArray(cvsRes.data) ? cvsRes.data : [];
    }

    const inboundGreetingAr = recognizedClientName
      ? `${VOICE_PDPL_DISCLOSURE_AR} حياك الله أستاذ ${recognizedClientName} في ${companyNameAr}. تفضل بذكر طلبك أو اضغط 4 لمعرفة مرحلة عقدك الحالي، أو 9 للتحدث مع مستشار المبيعات.`
      : `${VOICE_PDPL_DISCLOSURE_AR} مرحبا بك في ${companyNameAr}. تفضل بذكر طلبك مباشرة مثل استقدام عاملة منزلية أو سائق خاص، أو اضغط 1 للاستقدام، 2 للتأجير، أو 9 للتحدث مع مستشار المبيعات.`;

    const parsedReq = parseGatherRequirements(sampleUtterance, '', companyId);
    const persona = parsedReq.job === 'سائق خاص' ? 'faris' : 'noura';
    const topMatches = scoreAndSelectTopCvs(availableCvs, parsedReq, nowMs);
    const transferTarget = salesTransferNumbers[companyId] || salesTransferNumbers.SAF || '';

    const inboundReplyAr =
      topMatches.length > 0
        ? `لقينا لك ${topMatches.length} سير ذاتية معتمدة عبر مساند بضمان 90 يوما، أبرزها كود ${topMatches[0].cv.cv_code || topMatches[0].cv.id} بنسبة تطابق ${topMatches[0].score} بالمئة.`
        : 'تم استقبال المكالمة بنجاح وتسجيل مواصفات الطلب في قائمة الأولوية الذكية وتجهيز مسار التحويل الفوري للمستشار.';

    const inboundCallSid = `TEST-IN-${companyId}-${nowMs}`;
    const outboundCallSid = `TEST-OUT-${companyId}-${nowMs + 1}`;

    // Step B: Outbound Check + Optional Live Unifonic PSTN Trigger
    const cstWindow = evaluateCstOutboundWindowServer(nowMs);
    const fromCallerId = callerIds[companyId] || callerIds.SAF || '';
    let pstnDialAttempted = false;
    let pstnDialSucceeded = false;
    let pstnStatusCode = 'UNIFONIC_NOT_CONFIGURED';
    let pstnMessageAr =
      'الاستقبال والاتصال السحابي يعملان بالكامل داخل المنظومة؛ لإطلاق رنين هاتفي شبكي فعلي (GSM/PSTN) على الجوال، يلزم تزويد مفتاح UNIFONIC_APP_SID ورقم المتصل DID من حساب Unifonic Voice.';
    let liveUnifonicCallSid = null;

    if (!cstWindow.allowed) {
      pstnStatusCode = 'CST_WINDOW_BLOCKED';
      pstnMessageAr = cstWindow.reasonAr;
    } else if (dncBlocked) {
      pstnStatusCode = 'DNC_BLOCKED';
      pstnMessageAr = 'الرقم مدرج في قائمة عدم الاتصال (DNC).';
    } else if (unifonicAppSid && fromCallerId) {
      pstnDialAttempted = true;
      const unifonicResp = await fetchImpl('https://voice.unifonic.com/v1/calls', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${unifonicAppSid}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          recipient: targetE164.replace(/^\+/, ''),
          callerId: String(fromCallerId).replace(/^\+/, ''),
          callFlowUrl: `${origin}/api/voice-agent/unifonic/inbound`,
          statusCallbackUrl: `${origin}/api/voice-agent/unifonic/status`,
          metadata: {
            companyId,
            direction: 'outbound',
            testCall: true,
          },
        }),
      });
      const unifonicData = await unifonicResp.json().catch(() => ({}));
      if (unifonicResp.ok) {
        pstnDialSucceeded = true;
        pstnStatusCode = 'PSTN_RINGING';
        liveUnifonicCallSid = unifonicData.callSid || unifonicData.callId || outboundCallSid;
        pstnMessageAr = `تم إطلاق رنين هاتفي شبكي حي عبر Unifonic إلى ${maskedPhone} (رقم المكالمة: ${liveUnifonicCallSid}).`;
      } else {
        pstnStatusCode = 'UNIFONIC_UPSTREAM_ERROR';
        pstnMessageAr = `استجابت بوابة Unifonic برمز HTTP ${unifonicResp.status}. تحقق من صلاحية UNIFONIC_APP_SID ورقم المتصل.`;
      }
    }

    // Persist Inbound & Outbound diagnostic records in `ai_voice_calls` (unless explicitly disabled)
    let auditLogged = false;
    if (body.persistAudit !== false && supabaseUrl && serviceKey) {
      const inboundLog = await supabaseRestRequest(supabaseUrl, serviceKey, 'ai_voice_calls', {
        method: 'POST',
        prefer: 'resolution=merge-duplicates,return=minimal',
        body: {
          id: inboundCallSid,
          company_id: companyId,
          direction: 'inbound',
          caller_phone_masked: maskedPhone,
          caller_phone_hash: pHash,
          persona,
          duration_sec: 28,
          outcome: topMatches.length > 0 ? 'matched' : 'info_only',
          transcript_ar: voiceSanitizeTextForPdpl(`المتصل: ${sampleUtterance}\nالوكيل: ${inboundReplyAr}`),
          ai_summary: voiceSanitizeTextForPdpl(
            `اختبار استقبال مكالمة واردة (${companyId}) — إفصاح PDPL + مطابقة (${topMatches.length} نتائج) + جاهزية تحويل للمستشار`
          ),
          disclosure_played: true,
          cost_sar: 0,
        },
      });

      if (cstWindow.allowed && !dncBlocked) {
        await supabaseRestRequest(supabaseUrl, serviceKey, 'ai_voice_calls', {
          method: 'POST',
          prefer: 'resolution=merge-duplicates,return=minimal',
          body: {
            id: liveUnifonicCallSid || outboundCallSid,
            company_id: companyId,
            direction: 'outbound',
            caller_phone_masked: maskedPhone,
            caller_phone_hash: pHash,
            persona,
            duration_sec: pstnDialSucceeded ? 35 : 15,
            outcome: topMatches.length > 0 ? 'matched' : 'info_only',
            transcript_ar: voiceSanitizeTextForPdpl(`الوكيل (اتصال صادر): ${inboundGreetingAr}`),
            ai_summary: voiceSanitizeTextForPdpl(
              pstnDialSucceeded
                ? `اتصال صادر حي عبر Unifonic (${liveUnifonicCallSid})`
                : `اختبار مسار الاتصال الصادر السحابي (${companyId}) — فحص نافذة CST وقائمة DNC مكتمل`
            ),
            disclosure_played: true,
            cost_sar: 0,
          },
        });
      }
      auditLogged = inboundLog.ok;
    }

    return {
      status: 200,
      jsonBody: {
        ok: true,
        companyId,
        phoneMasked: maskedPhone,
        inboundTest: {
          ok: true,
          callSid: inboundCallSid,
          persona,
          recognizedClientName,
          activeContractStage,
          greetingAr: inboundGreetingAr,
          replyAr: inboundReplyAr,
          matchedCvsCount: topMatches.length,
          warmTransferConfigured: Boolean(transferTarget),
          warmTransferMasked: transferTarget ? voiceMaskPhone(transferTarget) : null,
        },
        outboundTest: {
          cstAllowed: cstWindow.allowed,
          cstReasonAr: cstWindow.reasonAr,
          dncBlocked,
          priorOutboundAttempts,
          pstnCarrierConfigured: Boolean(unifonicAppSid && fromCallerId),
          pstnDialAttempted,
          pstnDialSucceeded,
          pstnStatusCode,
          pstnMessageAr,
          callSid: liveUnifonicCallSid || outboundCallSid,
        },
        auditLogged,
      },
    };
  }

  // 6. WhatsApp Cloud API PDPL-Safe Cards Sender (/api/voice-agent/whatsapp/send-cards)
  if (pathname === '/api/voice-agent/whatsapp/send-cards' && method === 'POST') {
    const companyId = resolveVoiceCompanyFromDid(body.companyId, callerIds);
    const targetE164 = voiceNormalizeSaudiMobile(body.phone || body.to);
    if (!targetE164) {
      return {
        status: 400,
        jsonBody: { ok: false, code: 'INVALID_PHONE', messageAr: 'رقم جوال المستلم غير صالح.' },
      };
    }

    const pHash = await voiceHashPhone(targetE164);
    if (supabaseUrl && serviceKey) {
      const dncRes = await supabaseRestRequest(
        supabaseUrl,
        serviceKey,
        `ai_voice_dnc_list?company_id=eq.${encodeURIComponent(companyId)}&phone_hash=eq.${encodeURIComponent(pHash)}&limit=1`
      );
      if (Array.isArray(dncRes.data) && dncRes.data.length > 0) {
        return {
          status: 403,
          jsonBody: {
            ok: false,
            code: 'DNC_BLOCKED',
            messageAr: 'المستلم مدرج في قائمة عدم الإزعاج (PDPL Art. 25).',
          },
        };
      }
    }

    const messageText = body.messageText
      ? voiceSanitizeTextForPdpl(body.messageText)
      : formatPdplSafeWhatsAppText(body.matches || [], companyId);

    const waResult = await dispatchWhatsAppCloudMessage({
      accessToken: whatsappAccessToken,
      phoneNumberId: whatsappPhoneNumberId,
      toPhoneE164: targetE164,
      messageText,
      fetchImpl,
    });

    if (!waResult.ok) {
      const isUnconfigured = waResult.code === 'WHATSAPP_NOT_CONFIGURED';
      return {
        status: isUnconfigured ? 200 : waResult.status || 502,
        jsonBody: {
          ok: false,
          configured: !isUnconfigured,
          fallbackMode: 'wa_web',
          code: waResult.code || 'WHATSAPP_SEND_FAILED',
          messageAr: isUnconfigured
            ? 'لم يتم ضبط مفاتيح WhatsApp Cloud API بعد؛ يمكنك استخدام الإرسال الفوري عبر رابط واتساب المباشر.'
            : `تعذر الإرسال عبر WhatsApp Cloud API (${waResult.error || 'خطأ خارجي'}).`,
        },
      };
    }

    return {
      status: 200,
      jsonBody: {
        ok: true,
        provider: 'whatsapp_cloud_api',
        messageId: waResult.messageId,
        recipientMasked: voiceMaskPhone(targetE164),
      },
    };
  }

  // 7. Meta WhatsApp Cloud API Webhook Verification & Inbound Opt-Out (/api/voice-agent/whatsapp/webhook)
  if (pathname === '/api/voice-agent/whatsapp/webhook') {
    if (method === 'GET') {
      const mode = searchParams.get('hub.mode');
      const token = searchParams.get('hub.verify_token');
      const challenge = searchParams.get('hub.challenge') || '';
      if (mode === 'subscribe' && whatsappVerifyToken && token === whatsappVerifyToken) {
        return {
          status: 200,
          rawBody: challenge,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        };
      }
      return { status: 403, jsonBody: { ok: false, error: 'webhook_verification_failed' } };
    }

    if (method === 'POST') {
      const hasExplicitWhatsappSecretProp =
        Boolean(ctx) && Object.prototype.hasOwnProperty.call(ctx, 'whatsappAppSecret');
      if (
        requireWebhookSecrets ||
        whatsappAppSecret ||
        whatsappAccessToken ||
        whatsappVerifyToken ||
        hasExplicitWhatsappSecretProp
      ) {
        const sig = getHeader('x-hub-signature-256');
        const valid = await verifyVoiceWebhookHmac(rawBody, whatsappAppSecret, sig);
        if (!valid) {
          return { status: 401, jsonBody: { ok: false, error: 'invalid_whatsapp_signature' } };
        }
      }

      const msgEntry = body?.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
      const senderRaw = msgEntry?.from ? `+${String(msgEntry.from).replace(/^\+/, '')}` : '';
      const msgText = msgEntry?.text?.body || msgEntry?.button?.text || '';

      if (senderRaw && detectVoiceOptOut(msgText, '') && supabaseUrl && serviceKey) {
        const pHash = await voiceHashPhone(senderRaw);
        await supabaseRestRequest(supabaseUrl, serviceKey, 'ai_voice_dnc_list', {
          method: 'POST',
          prefer: 'resolution=merge-duplicates,return=minimal',
          body: {
            id: `DNC-SAF-${pHash.slice(0, 12)}`,
            company_id: 'SAF',
            phone_hash: pHash,
            reason: 'طلب إلغاء اشتراك عبر واتساب',
            source: 'consent_revoked',
          },
        });
        return { status: 200, jsonBody: { ok: true, action: 'dnc_registered' } };
      }

      return { status: 200, jsonBody: { ok: true, received: true } };
    }
  }

  return { status: 404, jsonBody: { ok: false, error: 'voice_agent_route_not_found' } };
}
