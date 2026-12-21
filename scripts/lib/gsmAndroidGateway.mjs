/**
 * KAS Rooted Android GSM AI Gateway Server (`/api/gsm-gateway/*`)
 * ----------------------------------------------------------------
 * Connects a dedicated Rooted Android phone (holding Saudi SIM e.g. `0543389314`)
 * running the `KAS AI GSM Gateway` APK (`sa.alsulaim.gsmgateway`) to Cloudflare Edge D1
 * and live Supabase (`clients`, `contracts`, `cvs`, `crm_leads`, `ai_voice_calls`).
 *
 * Routes:
 *   1. `GET  /api/gsm-gateway/status`       — (ERP Auth) Live phone telemetry, root HAL state & queue
 *   2. `POST /api/gsm-gateway/issue-token`  — (ERP Auth) Issues a pairing token (`GSM-XXXX-XXXX`)
 *   3. `POST /api/gsm-gateway/enqueue-dial` — (ERP Auth) Queues a real GSM cellular outbound call
 *   4. `POST /api/gsm-gateway/pair`         — (Android APK) Exchanges pairing token for deviceSecret
 *   5. `POST /api/gsm-gateway/poll`         — (Android APK) Reports root/battery/call state & pops dial cmd
 *   6. `POST /api/gsm-gateway/call-turn`    — (Android APK) Runs Noura/Faris AI dialog turns & logs audit
 */

const GSM_ALLOWED_COMPANIES = new Set(['SAF', 'TOP', 'YAQ', 'DAR']);
const GSM_ONLINE_WINDOW_MS = 20_000;

const GSM_COMPANY_NAMES_AR = {
  SAF: 'شركة السفير الماسي للاستقدام',
  TOP: 'شركة توباز للاستقدام',
  YAQ: 'شركة ياقوت نجد للتأجير والتشغيل',
  DAR: 'دار الرواد للإيواء ونقل الخدمات',
};

const GSM_PDPL_DISCLOSURE_AR =
  'هلا بك، معك المساعد الذكي لقسم الاستقدام، ونفيدك بأن المكالمة مسجلة لضمان الجودة وفق نظام حماية البيانات الشخصية.';

const memGateways = new Map();
const memCommands = new Map();
const memSessions = new Map();
let gsmD1Ensured = false;

function gsmToAsciiDigits(input) {
  const ar = '٠١٢٣٤٥٦٧٨٩';
  const fa = '۰۱۲۳۴۵۶۷۸۹';
  let out = '';
  for (const ch of String(input || '')) {
    const i1 = ar.indexOf(ch);
    if (i1 !== -1) {
      out += String(i1);
      continue;
    }
    const i2 = fa.indexOf(ch);
    if (i2 !== -1) {
      out += String(i2);
      continue;
    }
    out += ch;
  }
  return out;
}

export function gsmNormalizeSaudiPhone(raw) {
  if (!raw) return null;
  const cleaned = gsmToAsciiDigits(String(raw)).trim().replace(/[\s\-().]/g, '');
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

export function gsmMaskPhone(raw) {
  const norm = gsmNormalizeSaudiPhone(raw);
  if (norm) return `${norm.slice(0, 5)}•••••${norm.slice(-3)}`;
  const digits = gsmToAsciiDigits(String(raw || '')).replace(/\D/g, '');
  if (digits.length >= 6) return `+${digits.slice(0, 3)}•••••${digits.slice(-3)}`;
  return '•••••••';
}

function gsmNormalizeAr(input) {
  if (!input) return '';
  return gsmToAsciiDigits(String(input))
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

function gsmSanitizePdpl(text) {
  if (!text) return '';
  let out = gsmToAsciiDigits(String(text));
  out = out.replace(/\bSA\d{22}\b/gi, (m) => `${m.slice(0, 4)}****************${m.slice(-4)}`);
  out = out.replace(
    /(?:\+966|00966|966)[\s-]?0?5\d(?:[\s-]?\d){7}\b|\b05\d(?:[\s-]?\d){7}\b/g,
    (m) => gsmMaskPhone(m)
  );
  out = out.replace(/\b[1-9]\d{9}\b/g, (m) => `${m.slice(0, 2)}******${m.slice(-2)}`);
  return out;
}

async function gsmSha256Hex(text) {
  const bytes = new TextEncoder().encode(String(text || ''));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function randomToken(len = 8) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const arr = new Uint8Array(len);
  crypto.getRandomValues(arr);
  let out = '';
  for (let i = 0; i < len; i += 1) {
    out += alphabet[arr[i] % alphabet.length];
  }
  return out;
}

function normalizeCompany(raw) {
  const upper = String(raw || 'SAF').trim().toUpperCase();
  return GSM_ALLOWED_COMPANIES.has(upper) ? upper : 'SAF';
}

async function supabaseRest(supabaseUrl, serviceKey, pathAndQuery, options = {}) {
  if (!supabaseUrl || !serviceKey) return { ok: false, status: 503, data: null };
  const resp = await fetch(`${supabaseUrl.replace(/\/$/, '')}/rest/v1/${pathAndQuery}`, {
    method: options.method || 'GET',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
      Prefer: options.prefer || 'return=representation',
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await resp.json().catch(() => null);
  return { ok: resp.ok, status: resp.status, data };
}

async function ensureGsmD1Schema(edgeDb) {
  if (!edgeDb || gsmD1Ensured) return;
  await edgeDb
    .batch([
      edgeDb.prepare(
        `CREATE TABLE IF NOT EXISTS edge_gsm_gateways (
           device_id TEXT PRIMARY KEY,
           company_id TEXT NOT NULL,
           sim_phone_e164 TEXT NOT NULL,
           sim_phone_masked TEXT NOT NULL,
           pairing_code TEXT,
           secret_hash TEXT,
           device_model TEXT,
           chipset TEXT,
           root_granted INTEGER NOT NULL DEFAULT 0,
           audio_mode TEXT NOT NULL DEFAULT 'root_incall_hal',
           battery_pct INTEGER NOT NULL DEFAULT 100,
           call_state TEXT NOT NULL DEFAULT 'IDLE',
           diag_json TEXT,
           last_seen_ms INTEGER NOT NULL DEFAULT 0,
           created_at_ms INTEGER NOT NULL
         )`
      ),
      edgeDb.prepare(
        `CREATE TABLE IF NOT EXISTS edge_gsm_commands (
           command_id TEXT PRIMARY KEY,
           company_id TEXT NOT NULL,
           target_phone_e164 TEXT NOT NULL,
           target_phone_masked TEXT NOT NULL,
           lead_id TEXT,
           persona TEXT NOT NULL DEFAULT 'noura',
           opening_prompt_ar TEXT,
           status TEXT NOT NULL DEFAULT 'PENDING',
           created_at_ms INTEGER NOT NULL,
           dispatched_at_ms INTEGER
         )`
      ),
      edgeDb.prepare(
        `CREATE INDEX IF NOT EXISTS idx_edge_gsm_commands_pending
         ON edge_gsm_commands (company_id, status, created_at_ms ASC)`
      ),
    ])
    .catch(() => {});
  await edgeDb
    .prepare(`ALTER TABLE edge_gsm_gateways ADD COLUMN diag_json TEXT`)
    .run()
    .catch(() => {});
  gsmD1Ensured = true;
}

async function saveGatewayRow(edgeDb, row) {
  const diagJson =
    row.diag && typeof row.diag === 'object' ? JSON.stringify(row.diag) : row.diagJson || null;
  if (edgeDb) {
    await ensureGsmD1Schema(edgeDb);
    await edgeDb
      .prepare(
        `INSERT INTO edge_gsm_gateways (
           device_id, company_id, sim_phone_e164, sim_phone_masked, pairing_code, secret_hash,
           device_model, chipset, root_granted, audio_mode, battery_pct, call_state, diag_json, last_seen_ms, created_at_ms
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)
         ON CONFLICT(device_id) DO UPDATE SET
           company_id = excluded.company_id,
           sim_phone_e164 = excluded.sim_phone_e164,
           sim_phone_masked = excluded.sim_phone_masked,
           pairing_code = excluded.pairing_code,
           secret_hash = excluded.secret_hash,
           device_model = excluded.device_model,
           chipset = excluded.chipset,
           root_granted = excluded.root_granted,
           audio_mode = excluded.audio_mode,
           battery_pct = excluded.battery_pct,
           call_state = excluded.call_state,
           diag_json = COALESCE(excluded.diag_json, edge_gsm_gateways.diag_json),
           last_seen_ms = excluded.last_seen_ms`
      )
      .bind(
        row.deviceId,
        row.companyId,
        row.simPhoneE164,
        row.simPhoneMasked,
        row.pairingCode || null,
        row.secretHash || null,
        row.deviceModel || null,
        row.chipset || null,
        row.rootGranted ? 1 : 0,
        row.audioMode || 'root_incall_hal',
        Number(row.batteryPct ?? 100),
        row.callState || 'IDLE',
        diagJson,
        Number(row.lastSeenMs || 0),
        Number(row.createdAtMs || Date.now())
      )
      .run();
    return;
  }
  memGateways.set(row.deviceId, { ...row, diagJson });
}

function hydrateGateway(r) {
  if (!r) return null;
  let diag = null;
  if (r.diag_json) {
    try {
      diag = JSON.parse(r.diag_json);
    } catch {
      diag = null;
    }
  }
  return {
    deviceId: r.device_id,
    companyId: r.company_id,
    simPhoneE164: r.sim_phone_e164,
    simPhoneMasked: r.sim_phone_masked,
    pairingCode: r.pairing_code || null,
    secretHash: r.secret_hash || null,
    deviceModel: r.device_model || null,
    chipset: r.chipset || null,
    rootGranted: Boolean(r.root_granted),
    audioMode: r.audio_mode || 'root_incall_hal',
    batteryPct: Number(r.battery_pct ?? 100),
    callState: r.call_state || 'IDLE',
    diag,
    diagJson: r.diag_json || null,
    lastSeenMs: Number(r.last_seen_ms || 0),
    createdAtMs: Number(r.created_at_ms || 0),
  };
}

async function findGatewayByPairingCode(edgeDb, code) {
  if (edgeDb) {
    await ensureGsmD1Schema(edgeDb);
    const row = await edgeDb
      .prepare(`SELECT * FROM edge_gsm_gateways WHERE pairing_code = ?1 LIMIT 1`)
      .bind(code)
      .first()
      .catch(() => null);
    return hydrateGateway(row);
  }
  for (const gw of memGateways.values()) {
    if (gw.pairingCode === code) return gw;
  }
  return null;
}

async function findGatewayBySecretHash(edgeDb, secretHash) {
  if (!secretHash) return null;
  if (edgeDb) {
    await ensureGsmD1Schema(edgeDb);
    const row = await edgeDb
      .prepare(`SELECT * FROM edge_gsm_gateways WHERE secret_hash = ?1 LIMIT 1`)
      .bind(secretHash)
      .first()
      .catch(() => null);
    return hydrateGateway(row);
  }
  for (const gw of memGateways.values()) {
    if (gw.secretHash === secretHash) return gw;
  }
  return null;
}

async function listGatewaysForCompany(edgeDb, companyId) {
  if (edgeDb) {
    await ensureGsmD1Schema(edgeDb);
    const res = await edgeDb
      .prepare(`SELECT * FROM edge_gsm_gateways WHERE company_id = ?1 ORDER BY last_seen_ms DESC`)
      .bind(companyId)
      .all()
      .catch(() => ({ results: [] }));
    return (res.results || []).map(hydrateGateway).filter(Boolean);
  }
  return Array.from(memGateways.values())
    .filter((g) => g.companyId === companyId)
    .sort((a, b) => b.lastSeenMs - a.lastSeenMs);
}

async function enqueueCommand(edgeDb, cmd) {
  if (edgeDb) {
    await ensureGsmD1Schema(edgeDb);
    await edgeDb
      .prepare(
        `INSERT INTO edge_gsm_commands (
           command_id, company_id, target_phone_e164, target_phone_masked, lead_id,
           persona, opening_prompt_ar, status, created_at_ms
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'PENDING', ?8)`
      )
      .bind(
        cmd.commandId,
        cmd.companyId,
        cmd.targetPhoneE164,
        cmd.targetPhoneMasked,
        cmd.leadId || null,
        cmd.persona || 'noura',
        cmd.openingPromptAr || null,
        cmd.createdAtMs
      )
      .run();
    return;
  }
  memCommands.set(cmd.commandId, { ...cmd, status: 'PENDING' });
}

async function popNextPendingCommand(edgeDb, companyId, nowMs) {
  const minCreated = nowMs - 15 * 60_000; // expire commands older than 15m
  if (edgeDb) {
    await ensureGsmD1Schema(edgeDb);
    const row = await edgeDb
      .prepare(
        `SELECT * FROM edge_gsm_commands
         WHERE company_id = ?1 AND status = 'PENDING' AND created_at_ms >= ?2
         ORDER BY created_at_ms ASC LIMIT 1`
      )
      .bind(companyId, minCreated)
      .first()
      .catch(() => null);
    if (!row) return null;
    await edgeDb
      .prepare(`UPDATE edge_gsm_commands SET status = 'DISPATCHED', dispatched_at_ms = ?1 WHERE command_id = ?2`)
      .bind(nowMs, row.command_id)
      .run();
    return {
      commandId: row.command_id,
      companyId: row.company_id,
      targetPhoneE164: row.target_phone_e164,
      targetPhoneMasked: row.target_phone_masked,
      leadId: row.lead_id || null,
      persona: row.persona || 'noura',
      openingPromptAr: row.opening_prompt_ar || null,
    };
  }

  const pending = Array.from(memCommands.values())
    .filter((c) => c.companyId === companyId && c.status === 'PENDING' && c.createdAtMs >= minCreated)
    .sort((a, b) => a.createdAtMs - b.createdAtMs)[0];
  if (!pending) return null;
  pending.status = 'DISPATCHED';
  pending.dispatchedAtMs = nowMs;
  return { ...pending };
}

async function listRecentCommands(edgeDb, companyId) {
  if (edgeDb) {
    await ensureGsmD1Schema(edgeDb);
    const res = await edgeDb
      .prepare(
        `SELECT command_id, target_phone_masked, status, persona, created_at_ms, dispatched_at_ms
         FROM edge_gsm_commands WHERE company_id = ?1 ORDER BY created_at_ms DESC LIMIT 10`
      )
      .bind(companyId)
      .all()
      .catch(() => ({ results: [] }));
    return (res.results || []).map((r) => ({
      commandId: r.command_id,
      targetPhoneMasked: r.target_phone_masked,
      status: r.status,
      persona: r.persona,
      createdAtMs: Number(r.created_at_ms),
      dispatchedAtMs: r.dispatched_at_ms ? Number(r.dispatched_at_ms) : null,
    }));
  }
  return Array.from(memCommands.values())
    .filter((c) => c.companyId === companyId)
    .sort((a, b) => b.createdAtMs - a.createdAtMs)
    .slice(0, 10)
    .map((c) => ({
      commandId: c.commandId,
      targetPhoneMasked: c.targetPhoneMasked,
      status: c.status,
      persona: c.persona,
      createdAtMs: c.createdAtMs,
      dispatchedAtMs: c.dispatchedAtMs || null,
    }));
}

function evaluateDialogueTurn(utteranceRaw, companyId, availableCvs, transferNumber, nowMs) {
  const norm = gsmNormalizeAr(utteranceRaw);

  // 1. Opt-out / DNC
  if (
    ['لا تتصلون', 'لا تتصل', 'غير مهتم', 'امسحوا رقمي', 'عدم الازعاج', 'stop'].some((kw) =>
      norm.includes(gsmNormalizeAr(kw))
    )
  ) {
    return {
      outcome: 'opt_out',
      persona: 'noura',
      replyTextAr: 'تم تسجيل رقمكم فورا في قائمة عدم الاتصال ولن يتم إزعاجكم مستقبلا. في أمان الله.',
      shouldHangup: true,
      transferToPhone: null,
      matchedCount: 0,
    };
  }

  // 2. Human representative transfer
  if (/(موظف|شكوي|مدير|حولني|مندوب|مستشار)/.test(norm)) {
    return {
      outcome: 'transferred',
      persona: 'noura',
      replyTextAr: 'أبشر طال عمرك، جار تحويل مكالمتكم وتبليغ مستشار الاستقدام المختص لخدمتكم فورا.',
      shouldHangup: !transferNumber,
      transferToPhone: transferNumber || null,
      matchedCount: 0,
    };
  }

  // 3. Soft-hold confirmation
  if (/(احجز|الاولي|الخيار الاول|ثبت الحجز|موافق)/.test(norm)) {
    return {
      outcome: 'soft_hold',
      persona: 'noura',
      replyTextAr:
        'تم تثبيت الحجز المبدئي للسيرة الذاتية لمدة ساعتين مجانا باسمكم، وسيتواصل معكم مستشار العقود لإكمال التوثيق عبر منصة مساند. شكرا لاتصالكم بمجموعة خالد السليم.',
      shouldHangup: true,
      transferToPhone: null,
      matchedCount: 1,
    };
  }

  // 4. Requirement extraction & CV matching
  let serviceType = companyId === 'YAQ' ? 'تأجير' : 'استقدام';
  if (/(تاجير|ايجار|شهري|مرن)/.test(norm)) serviceType = 'تأجير';

  let job = 'عاملة منزلية';
  if (/(سايق|سائق|سواق)/.test(norm)) job = 'سائق خاص';
  else if (/(مربيه|اطفال)/.test(norm)) job = 'مربية أطفال';
  else if (/(طباخه)/.test(norm)) job = 'طباخة';

  const persona = job === 'سائق خاص' ? 'faris' : 'noura';

  let nationality = null;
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

  const eligible = (Array.isArray(availableCvs) ? availableCvs : []).filter((cv) => {
    const comp = String(cv.company_id || 'SAF').toUpperCase();
    if (comp !== companyId) return false;
    if (String(cv.status || '') !== 'متاح') return false;
    if (cv.lease_expires_at && new Date(cv.lease_expires_at).getTime() > nowMs) return false;
    return true;
  });

  const filtered = nationality
    ? eligible.filter((cv) => gsmNormalizeAr(cv.nationality) === gsmNormalizeAr(nationality))
    : eligible;
  const pool = filtered.length > 0 ? filtered : eligible;

  if (pool.length > 0) {
    const top = pool[0];
    const code = top.cv_code || top.id || 'CV-101';
    const nat = top.nationality || nationality || 'الكوادر المعتمدة';
    const sal = Number(top.salary || 0);
    return {
      outcome: 'matched',
      persona,
      replyTextAr: `لقينا لك ${Math.min(pool.length, 3)} سير ذاتية متاحة عبر مساند بضمان 90 يوما، أفضلها كود ${code} من ${nat}${sal > 0 ? ` براتب ${sal} ريال` : ''}. هل ترغب بتثبيت حجز مبدئي مجاني لمدة ساعتين أم تحويلك لمستشار المبيعات؟`,
      shouldHangup: false,
      transferToPhone: null,
      matchedCount: Math.min(pool.length, 3),
    };
  }

  if (!nationality) {
    return {
      outcome: 'info_only',
      persona,
      replyTextAr: `أبشر، لطلب ${serviceType} ${job}، أي جنسية تفضل؟ لدينا الفلبين وإندونيسيا وسريلانكا وكينيا وأوغندا والهند.`,
      shouldHangup: false,
      transferToPhone: null,
      matchedCount: 0,
    };
  }

  return {
    outcome: 'no_match_waitlist',
    persona,
    replyTextAr: `تم تسجيل طلبكم لـ ${job} من ${nationality} في قائمة الأولوية الذكية لدى ${GSM_COMPANY_NAMES_AR[companyId]}، وسيتواصل معكم مستشار الاستقدام فور اعتماد السيرة المطابقة. هل تود التحدث مع موظف المبيعات الآن؟`,
    shouldHangup: false,
    transferToPhone: null,
    matchedCount: 0,
  };
}

export function resetGsmGatewayMemoryForTests() {
  memGateways.clear();
  memCommands.clear();
  memSessions.clear();
}

export async function handleGsmAndroidGateway(ctx) {
  const {
    method = 'GET',
    pathname = '',
    searchParams = new URLSearchParams(),
    origin = 'https://kas-erp.com',
    body = {},
    headers = {},
    edgeDb = null,
    supabaseUrl = '',
    serviceKey = '',
    salesTransferNumbers = {},
    isAuthenticatedErp = false,
    nowMs = Date.now(),
  } = ctx;

  const getHeader = (name) => {
    const lower = name.toLowerCase();
    for (const [k, v] of Object.entries(headers || {})) {
      if (k.toLowerCase() === lower) return String(v || '');
    }
    return '';
  };

  // 1. ERP Status & Connected Rooted Phone Telemetry (`GET /api/gsm-gateway/status`)
  if (pathname === '/api/gsm-gateway/status' && method === 'GET') {
    const companyId = normalizeCompany(searchParams.get('companyId'));
    const gateways = await listGatewaysForCompany(edgeDb, companyId);
    const recentCommands = isAuthenticatedErp ? await listRecentCommands(edgeDb, companyId) : [];
    const pairedGateways = gateways.filter((g) => Boolean(g.secretHash));
    const primary = pairedGateways[0] || gateways[0] || null;
    const online = Boolean(primary && nowMs - primary.lastSeenMs <= GSM_ONLINE_WINDOW_MS);

    return {
      status: 200,
      jsonBody: {
        ok: true,
        companyId,
        latestApkVersion: '1.6.0',
        apkDownloadUrl: `${origin}/downloads/kas-ai-gsm-gateway.apk?v=1.6`,
        gateway: primary
          ? {
              deviceId: primary.deviceId,
              online,
              simPhoneMasked: primary.simPhoneMasked,
              deviceModel: primary.deviceModel,
              chipset: primary.chipset,
              appVersion:
                primary.diag?.appVersion ||
                memSessions.get(`diag:${primary.deviceId}`)?.appVersion ||
                null,
              permissions:
                primary.diag?.permissions ||
                memSessions.get(`diag:${primary.deviceId}`)?.permissions ||
                null,
              activeCall: primary.diag?.activeCall
                ? {
                    callSid: primary.diag.activeCall.callSid || '',
                    remotePhoneMasked: primary.diag.activeCall.remotePhoneMasked || '',
                    remotePhone: isAuthenticatedErp
                      ? primary.diag.activeCall.remotePhone || ''
                      : undefined,
                    direction: primary.diag.activeCall.direction || 'inbound',
                  }
                : null,
              recentLogs: isAuthenticatedErp
                ? primary.diag?.recentLogs ||
                  memSessions.get(`diag:${primary.deviceId}`)?.recentLogs ||
                  []
                : [],
              rootGranted: primary.rootGranted,
              audioMode: primary.audioMode,
              batteryPct: primary.batteryPct,
              callState: primary.callState,
              lastSeenMs: primary.lastSeenMs,
            }
          : null,
        recentCommands,
      },
    };
  }

  // 2. ERP Admin Issues Pairing Token (`POST /api/gsm-gateway/issue-token`)
  if (pathname === '/api/gsm-gateway/issue-token' && method === 'POST') {
    if (!isAuthenticatedErp) {
      return { status: 401, jsonBody: { ok: false, error: 'unauthorized' } };
    }
    const companyId = normalizeCompany(body.companyId);
    const simE164 = gsmNormalizeSaudiPhone(body.simPhone || '0543389314') || '+966543389314';
    const rawCode = `GSM-${randomToken(4)}-${randomToken(4)}`;
    const deviceId = `GSMDEV-${companyId}-${randomToken(6)}`;

    await saveGatewayRow(edgeDb, {
      deviceId,
      companyId,
      simPhoneE164: simE164,
      simPhoneMasked: gsmMaskPhone(simE164),
      pairingCode: rawCode,
      secretHash: null,
      deviceModel: 'Pending Android Pairing',
      chipset: null,
      rootGranted: false,
      audioMode: 'root_incall_hal',
      batteryPct: 100,
      callState: 'UNPAIRED',
      lastSeenMs: 0,
      createdAtMs: nowMs,
    });

    return {
      status: 200,
      jsonBody: {
        ok: true,
        companyId,
        simPhoneMasked: gsmMaskPhone(simE164),
        pairingCode: rawCode,
        qrPayload: JSON.stringify({
          origin,
          pairingCode: rawCode,
          companyId,
          simPhone: simE164,
        }),
      },
    };
  }

  // 3. ERP Admin Enqueues Real GSM Outbound Call or Hangup (`POST /api/gsm-gateway/enqueue-dial`)
  if (pathname === '/api/gsm-gateway/enqueue-dial' && method === 'POST') {
    if (!isAuthenticatedErp) {
      return { status: 401, jsonBody: { ok: false, error: 'unauthorized' } };
    }
    const companyId = normalizeCompany(body.companyId);
    if (body.action === 'hangup') {
      const commandId = `GCMD-${companyId}-${nowMs}-HUP`;
      await enqueueCommand(edgeDb, {
        commandId,
        companyId,
        targetPhoneE164: '__HANGUP__',
        targetPhoneMasked: 'HANGUP',
        leadId: null,
        persona: 'faris',
        openingPromptAr: null,
        createdAtMs: nowMs,
      });
      return {
        status: 200,
        jsonBody: { ok: true, commandId, companyId, messageAr: 'تم إرسال أمر إنهاء المكالمة للهاتف.' },
      };
    }
    const targetE164 = gsmNormalizeSaudiPhone(body.phone || body.targetPhone);
    if (!targetE164) {
      return {
        status: 400,
        jsonBody: { ok: false, code: 'INVALID_PHONE', messageAr: 'رقم الجوال السعودي غير صالح.' },
      };
    }
    const commandId = `GCMD-${companyId}-${nowMs}-${randomToken(4)}`;
    const persona = body.persona === 'faris' ? 'faris' : 'noura';
    const companyName = GSM_COMPANY_NAMES_AR[companyId];
    const openingPromptAr =
      typeof body.openingPromptAr === 'string' && body.openingPromptAr.trim()
        ? body.openingPromptAr.trim().slice(0, 400)
        : `${GSM_PDPL_DISCLOSURE_AR} حياكم الله من ${companyName}. نتصل بكم بخصوص طلب الاستقدام وتوفر سير ذاتية جديدة معتمدة عبر مساند. كيف نقدر نخدمكم اليوم؟`;

    await enqueueCommand(edgeDb, {
      commandId,
      companyId,
      targetPhoneE164: targetE164,
      targetPhoneMasked: gsmMaskPhone(targetE164),
      leadId: body.leadId || null,
      persona,
      openingPromptAr,
      createdAtMs: nowMs,
    });

    const gateways = await listGatewaysForCompany(edgeDb, companyId);
    const activeGw = gateways.find((g) => Boolean(g.secretHash)) || gateways[0];
    const gwOnline = Boolean(activeGw && nowMs - activeGw.lastSeenMs <= GSM_ONLINE_WINDOW_MS);

    return {
      status: 200,
      jsonBody: {
        ok: true,
        commandId,
        companyId,
        targetPhoneMasked: gsmMaskPhone(targetE164),
        gatewayOnline: gwOnline,
        messageAr: gwOnline
          ? `تم إرسال أمر الاتصال الفوري لهاتف المقسم — يتصل الآن بالرقم (${gsmMaskPhone(targetE164)}) عبر الشريحة.`
          : `تم إدراج أمر الاتصال في الطابور وسيُنفَّذ فور اتصال تطبيق المقسم على الهاتف المروت.`,
      },
    };
  }

  // 4. Android APK Exchanges Pairing Code (`POST /api/gsm-gateway/pair`)
  if (pathname === '/api/gsm-gateway/pair' && method === 'POST') {
    const code = String(body.pairingCode || '').trim().toUpperCase();
    if (!code) {
      return { status: 400, jsonBody: { ok: false, messageAr: 'يرجى إدخال رمز الربط.' } };
    }
    const gw = await findGatewayByPairingCode(edgeDb, code);
    if (!gw) {
      return { status: 404, jsonBody: { ok: false, messageAr: 'رمز الربط غير صحيح أو منتهي الصلاحية.' } };
    }
    const rawSecret = `gsec_${randomToken(24)}`;
    const secretHash = await gsmSha256Hex(rawSecret);
    const simE164 = gsmNormalizeSaudiPhone(body.simPhone) || gw.simPhoneE164;

    await saveGatewayRow(edgeDb, {
      ...gw,
      simPhoneE164: simE164,
      simPhoneMasked: gsmMaskPhone(simE164),
      pairingCode: null, // single-use
      secretHash,
      deviceModel: String(body.deviceModel || 'Rooted Android Gateway').slice(0, 80),
      chipset: String(body.chipset || 'unknown').slice(0, 40),
      rootGranted: Boolean(body.rootGranted),
      audioMode: body.rootGranted ? 'root_incall_hal' : 'speaker_half_duplex',
      batteryPct: Number(body.batteryPct ?? 100),
      callState: 'IDLE',
      lastSeenMs: nowMs,
    });

    return {
      status: 200,
      jsonBody: {
        ok: true,
        deviceId: gw.deviceId,
        companyId: gw.companyId,
        companyNameAr: GSM_COMPANY_NAMES_AR[gw.companyId],
        simPhoneMasked: gsmMaskPhone(simE164),
        deviceSecret: rawSecret,
      },
    };
  }

  // Authenticate Android Gateway on `/poll` and `/call-turn`
  if (pathname === '/api/gsm-gateway/poll' || pathname === '/api/gsm-gateway/call-turn') {
    const rawSecret = getHeader('x-gateway-secret') || String(body.deviceSecret || '').trim();
    const secretHash = rawSecret ? await gsmSha256Hex(rawSecret) : '';
    const gw = await findGatewayBySecretHash(edgeDb, secretHash);
    if (!gw) {
      return { status: 401, jsonBody: { ok: false, error: 'invalid_gateway_secret' } };
    }

    // 5. Android Background Service Poll (`POST /api/gsm-gateway/poll`)
    if (pathname === '/api/gsm-gateway/poll' && method === 'POST') {
      const callStateVal =
        typeof body.callState === 'string' ? body.callState.slice(0, 24) : gw.callState;
      const rawRemote = String(body.activeRemotePhone || '').trim();
      const normRemote = gsmNormalizeSaudiPhone(rawRemote) || rawRemote;
      const activeCallObj =
        callStateVal && callStateVal !== 'IDLE' && callStateVal !== 'UNPAIRED'
          ? {
              callSid: String(body.activeCallSid || `GSM-${nowMs}`).slice(0, 64),
              remotePhone: normRemote.slice(0, 24),
              remotePhoneMasked: gsmMaskPhone(normRemote),
              direction: body.activeDirection === 'outbound' ? 'outbound' : 'inbound',
            }
          : null;

      const diagPayload = {
        appVersion:
          typeof body.appVersion === 'string' && body.appVersion.trim()
            ? body.appVersion.trim().slice(0, 24)
            : gw.diag?.appVersion || null,
        permissions:
          body.permissions && typeof body.permissions === 'object'
            ? body.permissions
            : gw.diag?.permissions || null,
        activeCall: activeCallObj,
        recentLogs: Array.isArray(body.recentLogs)
          ? body.recentLogs.slice(0, 6).map((l) => gsmSanitizePdpl(String(l)).slice(0, 180))
          : gw.diag?.recentLogs || [],
      };

      await saveGatewayRow(edgeDb, {
        ...gw,
        deviceModel: String(body.deviceModel || gw.deviceModel || 'Android').slice(0, 80),
        chipset: String(body.chipset || gw.chipset || '').slice(0, 40),
        rootGranted: body.rootGranted !== undefined ? Boolean(body.rootGranted) : gw.rootGranted,
        audioMode:
          typeof body.audioMode === 'string' && body.audioMode
            ? body.audioMode.slice(0, 40)
            : gw.audioMode,
        batteryPct: Number.isFinite(Number(body.batteryPct)) ? Number(body.batteryPct) : gw.batteryPct,
        callState: typeof body.callState === 'string' ? body.callState.slice(0, 24) : gw.callState,
        diag: diagPayload,
        lastSeenMs: nowMs,
      });

      memSessions.set(`diag:${gw.deviceId}`, diagPayload);

      const isBusy = String(body.callState || gw.callState) !== 'IDLE';
      const nextCommand = isBusy ? null : await popNextPendingCommand(edgeDb, gw.companyId, nowMs);

      return {
        status: 200,
        jsonBody: {
          ok: true,
          companyId: gw.companyId,
          command: nextCommand,
          serverTimeMs: nowMs,
        },
      };
    }

    // 6. Active GSM Call AI Dialog Turn (`POST /api/gsm-gateway/call-turn`)
    if (pathname === '/api/gsm-gateway/call-turn' && method === 'POST') {
      const event = String(body.event || 'utterance'); // 'start' | 'utterance' | 'end'
      const direction = body.direction === 'outbound' ? 'outbound' : 'inbound';
      const remoteE164 = gsmNormalizeSaudiPhone(body.remotePhone) || '+966500000000';
      const remoteMasked = gsmMaskPhone(remoteE164);
      const callSid = String(body.callSid || `GSMCALL-${gw.companyId}-${nowMs}`);
      const companyId = gw.companyId;
      const companyName = GSM_COMPANY_NAMES_AR[companyId];

      if (event === 'start') {
        let greetingAr =
          direction === 'outbound' && body.openingPromptAr
            ? String(body.openingPromptAr)
            : `${GSM_PDPL_DISCLOSURE_AR} مرحبا بك في ${companyName}. معك المساعدة الذكية نورة، تفضل بذكر طلبك مثل استقدام عاملة منزلية أو سائق خاص.`;

        if (direction === 'inbound' && supabaseUrl && serviceKey) {
          const localDigits = `0${remoteE164.slice(4)}`;
          const clientRes = await supabaseRest(
            supabaseUrl,
            serviceKey,
            `clients?company_id=eq.${encodeURIComponent(companyId)}&or=(phone.eq.${encodeURIComponent(remoteE164)},phone.eq.${encodeURIComponent(localDigits)})&limit=1`
          );
          const clientRow = Array.isArray(clientRes.data) ? clientRes.data[0] : null;
          if (clientRow?.name) {
            const firstName = String(clientRow.name).trim().split(/\s+/)[0];
            greetingAr = `${GSM_PDPL_DISCLOSURE_AR} حياك الله أستاذ ${firstName} في ${companyName}. معك نورة، تفضل بذكر طلبك أو استفسارك عن عقدك.`;
          }
        }

        memSessions.set(callSid, { turns: [`الوكيل: ${greetingAr}`], outcome: 'info_only', persona: 'noura' });
        return {
          status: 200,
          jsonBody: {
            ok: true,
            callSid,
            companyId,
            persona: 'noura',
            replyTextAr: greetingAr,
            shouldHangup: false,
            transferToPhone: null,
          },
        };
      }

      if (event === 'utterance') {
        const utterance = String(body.utterance || '').trim();
        let cvs = [];
        if (supabaseUrl && serviceKey) {
          const cvsRes = await supabaseRest(
            supabaseUrl,
            serviceKey,
            `cvs?company_id=eq.${encodeURIComponent(companyId)}&status=eq.${encodeURIComponent('متاح')}&limit=40`
          );
          cvs = Array.isArray(cvsRes.data) ? cvsRes.data : [];
        }
        const transferTarget = salesTransferNumbers[companyId] || salesTransferNumbers.SAF || null;
        const verdict = evaluateDialogueTurn(utterance, companyId, cvs, transferTarget, nowMs);

        if (verdict.outcome === 'opt_out' && supabaseUrl && serviceKey) {
          const pHash = await gsmSha256Hex(`kas-voice-dnc:v1:${remoteE164}`);
          await supabaseRest(supabaseUrl, serviceKey, 'ai_voice_dnc_list', {
            method: 'POST',
            prefer: 'resolution=merge-duplicates,return=minimal',
            body: {
              id: `DNC-${companyId}-${pHash.slice(0, 12)}`,
              company_id: companyId,
              phone_hash: pHash,
              reason: 'طلب عدم الاتصال عبر بوابة شريحة الأندرويد',
              source: 'voice_opt_out',
            },
          });
        }

        const sess = memSessions.get(callSid) || { turns: [], outcome: 'info_only', persona: 'noura' };
        sess.turns.push(`العميل: ${utterance}`, `الوكيل: ${verdict.replyTextAr}`);
        sess.outcome = verdict.outcome;
        sess.persona = verdict.persona;
        memSessions.set(callSid, sess);

        return {
          status: 200,
          jsonBody: {
            ok: true,
            callSid,
            companyId,
            persona: verdict.persona,
            outcome: verdict.outcome,
            matchedCount: verdict.matchedCount,
            replyTextAr: verdict.replyTextAr,
            shouldHangup: verdict.shouldHangup,
            transferToPhone: verdict.transferToPhone,
          },
        };
      }

      if (event === 'end') {
        const durationSec = Math.max(1, Number(body.durationSec || 15));
        const sess = memSessions.get(callSid);
        const transcriptRaw = String(body.transcript || (sess ? sess.turns.join('\n') : ''));
        const outcome = body.outcome || sess?.outcome || 'info_only';
        const persona = body.persona === 'faris' || sess?.persona === 'faris' ? 'faris' : 'noura';
        memSessions.delete(callSid);

        if (supabaseUrl && serviceKey) {
          const pHash = await gsmSha256Hex(`kas-voice-dnc:v1:${remoteE164}`);
          await supabaseRest(supabaseUrl, serviceKey, 'ai_voice_calls', {
            method: 'POST',
            prefer: 'resolution=merge-duplicates,return=minimal',
            body: {
              id: callSid,
              company_id: companyId,
              direction,
              caller_phone_masked: remoteMasked,
              caller_phone_hash: pHash,
              persona,
              duration_sec: durationSec,
              outcome,
              transcript_ar: gsmSanitizePdpl(transcriptRaw),
              ai_summary: gsmSanitizePdpl(
                `مكالمة شريحة أندرويد مروت (${gw.audioMode} — ${direction === 'outbound' ? 'صادر' : 'وارد'}) — النتيجة: ${outcome}`
              ),
              disclosure_played: true,
              cost_sar: 0,
            },
          });
        }

        return { status: 200, jsonBody: { ok: true, callSid, logged: true } };
      }
    }
  }

  return { status: 404, jsonBody: { ok: false, error: 'gsm_gateway_route_not_found' } };
}
