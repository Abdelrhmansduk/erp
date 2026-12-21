/**
 * Free Browser-to-Mobile WebRTC Softphone Signaling Gateway
 * ---------------------------------------------------------
 * Enables 100% free, zero-subscription, real-time two-way voice calling and receiving
 * between the ERP desktop (`kas-erp.com`) and any Saudi mobile phone (`0543389314`)
 * using standard WebRTC (`RTCPeerConnection` + free Cloudflare/Google STUN servers)
 * and strongly-consistent Cloudflare D1 (`EDGE_DB`) signaling (with in-memory fallback for dev/tests).
 *
 * Routes:
 *   - `GET  /api/webrtc-phone/inbox`    — Polls incoming calls & registers presence (`role=phone|erp`)
 *   - `POST /api/webrtc-phone/ring`     — Starts an inbound (phone -> ERP) or outbound (ERP -> phone) call
 *   - `POST /api/webrtc-phone/answer`   — Attaches WebRTC SDP Answer and connects the call
 *   - `POST /api/webrtc-phone/ice`      — Appends trickle ICE candidates (optional supplement to gathered SDP)
 *   - `GET  /api/webrtc-phone/session`  — Polls active call state (`ringing | connected | ended`) + SDP/ICE
 *   - `POST /api/webrtc-phone/hangup`   — Ends or declines a call and logs PDPL-masked record to `ai_voice_calls`
 */

const WEBRTC_ALLOWED_COMPANIES = new Set(['SAF', 'TOP', 'YAQ', 'DAR', 'KAS', 'HOLDING']);
const RING_TIMEOUT_MS = 75_000;
const PRESENCE_TTL_MS = 25_000;

const memoryCalls = new Map();
const memoryPresence = new Map();
let d1SchemaEnsured = false;

function webrtcToAsciiDigits(input) {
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

export function webrtcNormalizeSaudiPhone(raw) {
  if (!raw) return null;
  const cleaned = webrtcToAsciiDigits(String(raw)).trim().replace(/[\s\-().]/g, '');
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

export function webrtcMaskSaudiPhone(raw) {
  const norm = webrtcNormalizeSaudiPhone(raw);
  if (norm) return `${norm.slice(0, 5)}•••••${norm.slice(-3)}`;
  return '•••••••';
}

async function webrtcHashPhone(e164) {
  const bytes = new TextEncoder().encode(`kas-voice-dnc:v1:${e164}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function normalizeCompanyCode(raw) {
  const upper = String(raw || 'SAF').trim().toUpperCase();
  if (WEBRTC_ALLOWED_COMPANIES.has(upper)) return upper;
  return 'SAF';
}

async function ensureD1WebrtcSchema(edgeDb) {
  if (!edgeDb || d1SchemaEnsured) return;
  await edgeDb
    .batch([
      edgeDb.prepare(
        `CREATE TABLE IF NOT EXISTS edge_webrtc_calls (
           call_id TEXT PRIMARY KEY,
           company_id TEXT NOT NULL,
           phone_e164 TEXT NOT NULL,
           phone_masked TEXT NOT NULL,
           direction TEXT NOT NULL,
           caller_label TEXT,
           status TEXT NOT NULL,
           offer_sdp TEXT NOT NULL,
           answer_sdp TEXT,
           caller_ice_json TEXT NOT NULL DEFAULT '[]',
           callee_ice_json TEXT NOT NULL DEFAULT '[]',
           ended_reason TEXT,
           created_at_ms INTEGER NOT NULL,
           connected_at_ms INTEGER,
           ended_at_ms INTEGER
         )`
      ),
      edgeDb.prepare(
        `CREATE INDEX IF NOT EXISTS idx_edge_webrtc_calls_lookup
         ON edge_webrtc_calls (status, direction, company_id, phone_e164, created_at_ms DESC)`
      ),
      edgeDb.prepare(
        `CREATE TABLE IF NOT EXISTS edge_webrtc_presence (
           presence_key TEXT PRIMARY KEY,
           role TEXT NOT NULL,
           company_id TEXT NOT NULL,
           phone_e164 TEXT,
           updated_at_ms INTEGER NOT NULL
         )`
      ),
    ])
    .catch(() => {});
  d1SchemaEnsured = true;
}

async function touchPresence(edgeDb, key, role, companyId, phoneE164, nowMs) {
  if (edgeDb) {
    await ensureD1WebrtcSchema(edgeDb);
    await edgeDb
      .prepare(
        `INSERT INTO edge_webrtc_presence (presence_key, role, company_id, phone_e164, updated_at_ms)
         VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(presence_key) DO UPDATE SET
           company_id = excluded.company_id,
           updated_at_ms = excluded.updated_at_ms`
      )
      .bind(key, role, companyId, phoneE164 || null, nowMs)
      .run()
      .catch(() => {});
    return;
  }
  memoryPresence.set(key, { role, companyId, phoneE164: phoneE164 || null, updatedAtMs: nowMs });
}

async function isPresenceOnline(edgeDb, key, nowMs) {
  const cutoff = nowMs - PRESENCE_TTL_MS;
  if (edgeDb) {
    await ensureD1WebrtcSchema(edgeDb);
    const row = await edgeDb
      .prepare(`SELECT updated_at_ms FROM edge_webrtc_presence WHERE presence_key = ?1`)
      .bind(key)
      .first()
      .catch(() => null);
    return Boolean(row && Number(row.updated_at_ms) >= cutoff);
  }
  const item = memoryPresence.get(key);
  return Boolean(item && item.updatedAtMs >= cutoff);
}

async function saveCallRecord(edgeDb, rec) {
  if (edgeDb) {
    await ensureD1WebrtcSchema(edgeDb);
    await edgeDb
      .prepare(
        `INSERT INTO edge_webrtc_calls (
           call_id, company_id, phone_e164, phone_masked, direction, caller_label, status,
           offer_sdp, answer_sdp, caller_ice_json, callee_ice_json, ended_reason,
           created_at_ms, connected_at_ms, ended_at_ms
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)
         ON CONFLICT(call_id) DO UPDATE SET
           status = excluded.status,
           answer_sdp = excluded.answer_sdp,
           caller_ice_json = excluded.caller_ice_json,
           callee_ice_json = excluded.callee_ice_json,
           ended_reason = excluded.ended_reason,
           connected_at_ms = excluded.connected_at_ms,
           ended_at_ms = excluded.ended_at_ms`
      )
      .bind(
        rec.callId,
        rec.companyId,
        rec.phoneE164,
        rec.phoneMasked,
        rec.direction,
        rec.callerLabel || null,
        rec.status,
        rec.offerSdp,
        rec.answerSdp || null,
        JSON.stringify(rec.callerCandidates || []),
        JSON.stringify(rec.calleeCandidates || []),
        rec.endedReason || null,
        rec.createdAtMs,
        rec.connectedAtMs || null,
        rec.endedAtMs || null
      )
      .run();
    return;
  }
  memoryCalls.set(rec.callId, { ...rec });
}

function hydrateD1Row(row) {
  if (!row) return null;
  let callerCandidates = [];
  let calleeCandidates = [];
  try {
    callerCandidates = JSON.parse(row.caller_ice_json || '[]');
  } catch {
    callerCandidates = [];
  }
  try {
    calleeCandidates = JSON.parse(row.callee_ice_json || '[]');
  } catch {
    calleeCandidates = [];
  }
  return {
    callId: row.call_id,
    companyId: row.company_id,
    phoneE164: row.phone_e164,
    phoneMasked: row.phone_masked,
    direction: row.direction,
    callerLabel: row.caller_label,
    status: row.status,
    offerSdp: row.offer_sdp,
    answerSdp: row.answer_sdp || null,
    callerCandidates,
    calleeCandidates,
    endedReason: row.ended_reason || null,
    createdAtMs: Number(row.created_at_ms),
    connectedAtMs: row.connected_at_ms ? Number(row.connected_at_ms) : null,
    endedAtMs: row.ended_at_ms ? Number(row.ended_at_ms) : null,
  };
}

async function getCallRecord(edgeDb, callId) {
  if (!callId) return null;
  if (edgeDb) {
    await ensureD1WebrtcSchema(edgeDb);
    const row = await edgeDb
      .prepare(`SELECT * FROM edge_webrtc_calls WHERE call_id = ?1`)
      .bind(callId)
      .first()
      .catch(() => null);
    return hydrateD1Row(row);
  }
  return memoryCalls.get(callId) || null;
}

async function findActiveRingingCall(edgeDb, { role, companyId, phoneE164, nowMs }) {
  const minCreated = nowMs - RING_TIMEOUT_MS;
  if (edgeDb) {
    await ensureD1WebrtcSchema(edgeDb);
    if (role === 'phone' && phoneE164) {
      const row = await edgeDb
        .prepare(
          `SELECT * FROM edge_webrtc_calls
           WHERE status = 'ringing' AND direction = 'outbound' AND phone_e164 = ?1 AND created_at_ms >= ?2
           ORDER BY created_at_ms DESC LIMIT 1`
        )
        .bind(phoneE164, minCreated)
        .first()
        .catch(() => null);
      return hydrateD1Row(row);
    }
    if (role === 'erp') {
      const row =
        companyId && companyId !== 'ALL'
          ? await edgeDb
              .prepare(
                `SELECT * FROM edge_webrtc_calls
                 WHERE status = 'ringing' AND direction = 'inbound' AND company_id = ?1 AND created_at_ms >= ?2
                 ORDER BY created_at_ms DESC LIMIT 1`
              )
              .bind(companyId, minCreated)
              .first()
              .catch(() => null)
          : await edgeDb
              .prepare(
                `SELECT * FROM edge_webrtc_calls
                 WHERE status = 'ringing' AND direction = 'inbound' AND created_at_ms >= ?1
                 ORDER BY created_at_ms DESC LIMIT 1`
              )
              .bind(minCreated)
              .first()
              .catch(() => null);
      return hydrateD1Row(row);
    }
    return null;
  }

  const all = Array.from(memoryCalls.values())
    .filter((c) => c.status === 'ringing' && c.createdAtMs >= minCreated)
    .sort((a, b) => b.createdAtMs - a.createdAtMs);

  if (role === 'phone' && phoneE164) {
    return all.find((c) => c.direction === 'outbound' && c.phoneE164 === phoneE164) || null;
  }
  if (role === 'erp') {
    return (
      all.find(
        (c) =>
          c.direction === 'inbound' &&
          (!companyId || companyId === 'ALL' || c.companyId === companyId)
      ) || null
    );
  }
  return null;
}

async function logCompletedWebrtcCallToSupabase({ supabaseUrl, serviceKey, call, durationSec }) {
  if (!supabaseUrl || !serviceKey || !call) return;
  try {
    const auditCompany = ['SAF', 'TOP', 'YAQ', 'DAR'].includes(call.companyId)
      ? call.companyId
      : 'SAF';
    const pHash = await webrtcHashPhone(call.phoneE164);
    const outcome = call.connectedAtMs ? 'transferred' : 'abandoned';
    const summaryAr = call.connectedAtMs
      ? `مكالمة صوتية حية مجانية (WebRTC المباشر — ${call.direction === 'outbound' ? 'صادر للجوال' : 'وارد من الجوال'}) — المدة ${durationSec} ثانية`
      : `محاولة اتصال صوتي WebRTC لم يُرد عليها (${call.endedReason || 'missed'})`;

    await fetch(`${supabaseUrl.replace(/\/$/, '')}/rest/v1/ai_voice_calls`, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify({
        id: call.callId,
        company_id: auditCompany,
        direction: call.direction === 'outbound' ? 'outbound' : 'inbound',
        caller_phone_masked: call.phoneMasked,
        caller_phone_hash: pHash,
        persona: 'noura',
        duration_sec: durationSec,
        outcome,
        transcript_ar: summaryAr,
        ai_summary: summaryAr,
        disclosure_played: true,
        cost_sar: 0,
      }),
    });
  } catch {
    // Non-blocking audit write
  }
}

export function resetWebrtcMemoryForTests() {
  memoryCalls.clear();
  memoryPresence.clear();
}

export async function handleWebrtcSoftphoneGateway(ctx) {
  const {
    method = 'GET',
    pathname = '',
    searchParams = new URLSearchParams(),
    body = {},
    edgeDb = null,
    supabaseUrl = '',
    serviceKey = '',
    isAuthenticatedErp = false,
    nowMs = Date.now(),
  } = ctx;

  // 1. Poll Inbox & Register Presence (`GET /api/webrtc-phone/inbox`)
  if (pathname === '/api/webrtc-phone/inbox' && method === 'GET') {
    const role = searchParams.get('role') === 'erp' ? 'erp' : 'phone';
    const rawComp = String(searchParams.get('companyId') || 'SAF').trim().toUpperCase();
    const companyId = rawComp === 'ALL' ? 'ALL' : normalizeCompanyCode(rawComp);
    const targetPhone = webrtcNormalizeSaudiPhone(searchParams.get('phone') || '');

    if (role === 'phone') {
      if (!targetPhone) {
        return {
          status: 400,
          jsonBody: { ok: false, code: 'INVALID_PHONE', messageAr: 'يرجى إدخال رقم جوال سعودي صحيح.' },
        };
      }
      await touchPresence(
        edgeDb,
        `phone:${targetPhone}`,
        'phone',
        companyId === 'ALL' ? 'SAF' : companyId,
        targetPhone,
        nowMs
      );
      const erpOnline =
        (await isPresenceOnline(edgeDb, `erp:${companyId}`, nowMs)) ||
        (await isPresenceOnline(edgeDb, 'erp:ALL', nowMs));
      const incoming = await findActiveRingingCall(edgeDb, {
        role: 'phone',
        companyId,
        phoneE164: targetPhone,
        nowMs,
      });

      return {
        status: 200,
        jsonBody: {
          ok: true,
          role: 'phone',
          phoneMasked: webrtcMaskSaudiPhone(targetPhone),
          erpOnline,
          incomingCall: incoming
            ? {
                callId: incoming.callId,
                companyId: incoming.companyId,
                phoneMasked: incoming.phoneMasked,
                direction: incoming.direction,
                callerLabel: incoming.callerLabel,
                offerSdp: incoming.offerSdp,
                callerCandidates: incoming.callerCandidates,
                createdAtMs: incoming.createdAtMs,
              }
            : null,
        },
      };
    }

    // role === 'erp'
    if (isAuthenticatedErp) {
      await touchPresence(edgeDb, `erp:${companyId}`, 'erp', companyId, null, nowMs);
    }
    const watchPhone = targetPhone;
    const phoneOnline = watchPhone
      ? await isPresenceOnline(edgeDb, `phone:${watchPhone}`, nowMs)
      : false;
    const incoming = isAuthenticatedErp
      ? await findActiveRingingCall(edgeDb, {
          role: 'erp',
          companyId,
          phoneE164: null,
          nowMs,
        })
      : null;

    return {
      status: 200,
      jsonBody: {
        ok: true,
        role: 'erp',
        companyId,
        phoneOnline,
        watchedPhoneMasked: watchPhone ? webrtcMaskSaudiPhone(watchPhone) : null,
        incomingCall: incoming
          ? {
              callId: incoming.callId,
              companyId: incoming.companyId,
              phoneMasked: incoming.phoneMasked,
              direction: incoming.direction,
              callerLabel: incoming.callerLabel,
              offerSdp: incoming.offerSdp,
              callerCandidates: incoming.callerCandidates,
              createdAtMs: incoming.createdAtMs,
            }
          : null,
      },
    };
  }

  // 2. Start Ringing (`POST /api/webrtc-phone/ring`)
  if (pathname === '/api/webrtc-phone/ring' && method === 'POST') {
    const direction = body.direction === 'outbound' ? 'outbound' : 'inbound';
    if (direction === 'outbound' && !isAuthenticatedErp) {
      return {
        status: 401,
        jsonBody: { ok: false, code: 'UNAUTHORIZED', messageAr: 'يتطلب الاتصال الصادر جلسة موظف نشطة.' },
      };
    }

    const phoneE164 = webrtcNormalizeSaudiPhone(body.phone);
    if (!phoneE164) {
      return {
        status: 400,
        jsonBody: { ok: false, code: 'INVALID_PHONE', messageAr: 'رقم الجوال السعودي غير صالح.' },
      };
    }
    const offerSdp = typeof body.offerSdp === 'string' ? body.offerSdp.trim() : '';
    if (!offerSdp || offerSdp.length > 64_000) {
      return {
        status: 400,
        jsonBody: { ok: false, code: 'INVALID_SDP', messageAr: 'بيانات الاتصال الصوتي (SDP Offer) غير صالحة.' },
      };
    }

    const companyId = normalizeCompanyCode(body.companyId);
    const phoneMasked = webrtcMaskSaudiPhone(phoneE164);
    const randSuffix = Math.random().toString(36).slice(2, 8).toUpperCase();
    const callId = `WCALL-${companyId}-${nowMs}-${randSuffix}`;

    const rec = {
      callId,
      companyId,
      phoneE164,
      phoneMasked,
      direction,
      callerLabel:
        typeof body.callerLabel === 'string' && body.callerLabel.trim()
          ? body.callerLabel.trim().slice(0, 80)
          : direction === 'outbound'
            ? `استقبال ${companyId}`
            : phoneMasked,
      status: 'ringing',
      offerSdp,
      answerSdp: null,
      callerCandidates: Array.isArray(body.callerCandidates) ? body.callerCandidates.slice(0, 30) : [],
      calleeCandidates: [],
      endedReason: null,
      createdAtMs: nowMs,
      connectedAtMs: null,
      endedAtMs: null,
    };

    await saveCallRecord(edgeDb, rec);
    const targetOnline =
      direction === 'outbound'
        ? await isPresenceOnline(edgeDb, `phone:${phoneE164}`, nowMs)
        : (await isPresenceOnline(edgeDb, `erp:${companyId}`, nowMs)) ||
          (await isPresenceOnline(edgeDb, 'erp:ALL', nowMs));

    return {
      status: 200,
      jsonBody: {
        ok: true,
        callId,
        companyId,
        direction,
        phoneMasked,
        targetOnline,
      },
    };
  }

  // 3. Answer Call (`POST /api/webrtc-phone/answer`)
  if (pathname === '/api/webrtc-phone/answer' && method === 'POST') {
    const callId = String(body.callId || '').trim();
    const answerSdp = typeof body.answerSdp === 'string' ? body.answerSdp.trim() : '';
    if (!callId || !answerSdp || answerSdp.length > 64_000) {
      return {
        status: 400,
        jsonBody: { ok: false, code: 'INVALID_ANSWER', messageAr: 'معرف المكالمة أو SDP Answer غير صالح.' },
      };
    }

    const existing = await getCallRecord(edgeDb, callId);
    if (!existing) {
      return { status: 404, jsonBody: { ok: false, code: 'CALL_NOT_FOUND', messageAr: 'المكالمة غير موجودة.' } };
    }
    if (existing.direction === 'inbound' && !isAuthenticatedErp) {
      return { status: 401, jsonBody: { ok: false, code: 'UNAUTHORIZED', messageAr: 'يتطلب الرد جلسة موظف.' } };
    }
    if (existing.status === 'ended') {
      return { status: 409, jsonBody: { ok: false, code: 'CALL_ENDED', messageAr: 'انتهت المكالمة قبل الرد.' } };
    }

    existing.status = 'connected';
    existing.answerSdp = answerSdp;
    existing.connectedAtMs = existing.connectedAtMs || nowMs;
    if (Array.isArray(body.calleeCandidates) && body.calleeCandidates.length > 0) {
      existing.calleeCandidates = body.calleeCandidates.slice(0, 30);
    }
    await saveCallRecord(edgeDb, existing);

    return {
      status: 200,
      jsonBody: {
        ok: true,
        callId: existing.callId,
        status: existing.status,
        connectedAtMs: existing.connectedAtMs,
      },
    };
  }

  // 4. Append Trickle ICE Candidate (`POST /api/webrtc-phone/ice`)
  if (pathname === '/api/webrtc-phone/ice' && method === 'POST') {
    const callId = String(body.callId || '').trim();
    const side = body.side === 'callee' ? 'callee' : 'caller';
    const candidate = body.candidate;
    const existing = await getCallRecord(edgeDb, callId);
    if (!existing || !candidate) {
      return { status: 404, jsonBody: { ok: false, code: 'CALL_NOT_FOUND' } };
    }
    if (side === 'callee') {
      if (existing.calleeCandidates.length < 40) existing.calleeCandidates.push(candidate);
    } else if (existing.callerCandidates.length < 40) {
      existing.callerCandidates.push(candidate);
    }
    await saveCallRecord(edgeDb, existing);
    return { status: 200, jsonBody: { ok: true } };
  }

  // 5. Poll Session State (`GET /api/webrtc-phone/session?callId=...`)
  if (pathname === '/api/webrtc-phone/session' && method === 'GET') {
    const callId = String(searchParams.get('callId') || '').trim();
    const existing = await getCallRecord(edgeDb, callId);
    if (!existing) {
      return { status: 404, jsonBody: { ok: false, code: 'CALL_NOT_FOUND' } };
    }
    if (existing.status === 'ringing' && nowMs - existing.createdAtMs > RING_TIMEOUT_MS) {
      existing.status = 'ended';
      existing.endedReason = 'missed';
      existing.endedAtMs = nowMs;
      await saveCallRecord(edgeDb, existing);
    }
    return {
      status: 200,
      jsonBody: {
        ok: true,
        call: {
          callId: existing.callId,
          companyId: existing.companyId,
          phoneMasked: existing.phoneMasked,
          direction: existing.direction,
          status: existing.status,
          answerSdp: existing.answerSdp,
          callerCandidates: existing.callerCandidates,
          calleeCandidates: existing.calleeCandidates,
          endedReason: existing.endedReason,
          createdAtMs: existing.createdAtMs,
          connectedAtMs: existing.connectedAtMs,
        },
      },
    };
  }

  // 6. Hangup / Decline Call (`POST /api/webrtc-phone/hangup`)
  if (pathname === '/api/webrtc-phone/hangup' && method === 'POST') {
    const callId = String(body.callId || '').trim();
    const existing = await getCallRecord(edgeDb, callId);
    if (!existing) {
      return { status: 200, jsonBody: { ok: true, alreadyEnded: true } };
    }
    if (existing.status !== 'ended') {
      existing.status = 'ended';
      existing.endedReason = String(body.reason || (existing.connectedAtMs ? 'completed' : 'declined')).slice(0, 32);
      existing.endedAtMs = nowMs;
      await saveCallRecord(edgeDb, existing);

      const durationSec = existing.connectedAtMs
        ? Math.max(1, Math.round((nowMs - existing.connectedAtMs) / 1000))
        : 0;
      await logCompletedWebrtcCallToSupabase({
        supabaseUrl,
        serviceKey,
        call: existing,
        durationSec,
      });
    }
    return {
      status: 200,
      jsonBody: {
        ok: true,
        callId: existing.callId,
        status: 'ended',
        endedReason: existing.endedReason,
      },
    };
  }

  return { status: 404, jsonBody: { ok: false, error: 'webrtc_phone_route_not_found' } };
}
