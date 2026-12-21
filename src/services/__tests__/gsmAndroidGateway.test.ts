import { beforeEach, describe, expect, it } from 'vitest';
import {
  gsmMaskPhone,
  gsmNormalizeSaudiPhone,
  handleGsmAndroidGateway,
  resetGsmGatewayMemoryForTests,
} from '../../../scripts/lib/gsmAndroidGateway.mjs';

describe('Option 3 Rooted Android GSM AI Gateway (/api/gsm-gateway/*)', () => {
  beforeEach(() => {
    resetGsmGatewayMemoryForTests();
  });

  it('normalizes and masks Saudi phone numbers per PDPL', () => {
    expect(gsmNormalizeSaudiPhone('0543389314')).toBe('+966543389314');
    expect(gsmMaskPhone('0543389314')).toBe('+9665•••••314');
  });

  it('pairs a rooted Android device, dispatches outbound GSM dial commands, and runs multi-turn Noura/Faris AI dialogue', async () => {
    const t0 = 1_700_000_500_000;

    // 1. Unauthorized issue-token is blocked
    const unauth = await handleGsmAndroidGateway({
      method: 'POST',
      pathname: '/api/gsm-gateway/issue-token',
      body: { companyId: 'SAF', simPhone: '0543389314' },
      isAuthenticatedErp: false,
      nowMs: t0,
    });
    expect(unauth.status).toBe(401);

    // 2. ERP Admin issues pairing code for SIM 0543389314
    const issued = await handleGsmAndroidGateway({
      method: 'POST',
      pathname: '/api/gsm-gateway/issue-token',
      body: { companyId: 'SAF', simPhone: '0543389314' },
      isAuthenticatedErp: true,
      nowMs: t0 + 100,
    });
    expect(issued.status).toBe(200);
    const pairingCode = String(issued.jsonBody.pairingCode);
    expect(pairingCode.startsWith('GSM-')).toBe(true);

    // 3. Rooted Android APK pairs with cloud gateway
    const paired = await handleGsmAndroidGateway({
      method: 'POST',
      pathname: '/api/gsm-gateway/pair',
      body: {
        pairingCode,
        simPhone: '0543389314',
        deviceModel: 'Xiaomi Poco F3',
        chipset: 'lahaina',
        rootGranted: true,
        batteryPct: 94,
      },
      nowMs: t0 + 500,
    });
    expect(paired.status).toBe(200);
    const secret = String(paired.jsonBody.deviceSecret);
    expect(secret.startsWith('gsec_')).toBe(true);

    // Single-use pairing code cannot be reused
    const replay = await handleGsmAndroidGateway({
      method: 'POST',
      pathname: '/api/gsm-gateway/pair',
      body: { pairingCode },
      nowMs: t0 + 600,
    });
    expect(replay.status).toBe(404);

    // 4. ERP queues an outbound GSM call to a customer
    const enq = await handleGsmAndroidGateway({
      method: 'POST',
      pathname: '/api/gsm-gateway/enqueue-dial',
      body: { companyId: 'SAF', phone: '0551234567' },
      isAuthenticatedErp: true,
      nowMs: t0 + 1000,
    });
    expect(enq.status).toBe(200);
    expect(enq.jsonBody.gatewayOnline).toBe(true);

    // 5. Rooted Android foreground service polls and pops the outbound command
    const poll1 = await handleGsmAndroidGateway({
      method: 'POST',
      pathname: '/api/gsm-gateway/poll',
      headers: { 'x-gateway-secret': secret },
      body: {
        deviceModel: 'Xiaomi Poco F3',
        chipset: 'lahaina',
        rootGranted: true,
        audioMode: 'root_incall_hal',
        batteryPct: 93,
        callState: 'IDLE',
      },
      nowMs: t0 + 2000,
    });
    expect(poll1.status).toBe(200);
    expect(poll1.jsonBody.command?.targetPhoneE164).toBe('+966551234567');

    // Second poll sees queue empty
    const poll2 = await handleGsmAndroidGateway({
      method: 'POST',
      pathname: '/api/gsm-gateway/poll',
      headers: { 'x-gateway-secret': secret },
      body: { callState: 'IN_CALL' },
      nowMs: t0 + 4000,
    });
    expect(poll2.jsonBody.command).toBeNull();

    // 6. Status endpoint reflects online rooted telemetry
    const st = await handleGsmAndroidGateway({
      method: 'GET',
      pathname: '/api/gsm-gateway/status',
      searchParams: new URLSearchParams('companyId=SAF'),
      isAuthenticatedErp: true,
      nowMs: t0 + 4500,
    });
    expect(st.jsonBody.gateway?.online).toBe(true);
    expect(st.jsonBody.gateway?.rootGranted).toBe(true);
    expect(st.jsonBody.gateway?.callState).toBe('IN_CALL');

    // 7. InCallService executes start -> utterance (driver -> Faris) -> soft_hold -> end
    const turnStart = await handleGsmAndroidGateway({
      method: 'POST',
      pathname: '/api/gsm-gateway/call-turn',
      headers: { 'x-gateway-secret': secret },
      body: {
        event: 'start',
        callSid: 'GSM-CALL-99',
        direction: 'inbound',
        remotePhone: '0559876543',
      },
      nowMs: t0 + 5000,
    });
    expect(turnStart.jsonBody.replyTextAr).toContain('مسجلة');

    const turnAsk = await handleGsmAndroidGateway({
      method: 'POST',
      pathname: '/api/gsm-gateway/call-turn',
      headers: { 'x-gateway-secret': secret },
      body: {
        event: 'utterance',
        callSid: 'GSM-CALL-99',
        direction: 'inbound',
        remotePhone: '0559876543',
        utterance: 'أبغى سائق خاص من الهند',
      },
      nowMs: t0 + 7000,
    });
    expect(turnAsk.jsonBody.persona).toBe('faris');

    const turnHold = await handleGsmAndroidGateway({
      method: 'POST',
      pathname: '/api/gsm-gateway/call-turn',
      headers: { 'x-gateway-secret': secret },
      body: {
        event: 'utterance',
        callSid: 'GSM-CALL-99',
        direction: 'inbound',
        remotePhone: '0559876543',
        utterance: 'موافق ثبت الحجز',
      },
      nowMs: t0 + 9000,
    });
    expect(turnHold.jsonBody.outcome).toBe('soft_hold');
    expect(turnHold.jsonBody.shouldHangup).toBe(true);

    const turnEnd = await handleGsmAndroidGateway({
      method: 'POST',
      pathname: '/api/gsm-gateway/call-turn',
      headers: { 'x-gateway-secret': secret },
      body: {
        event: 'end',
        callSid: 'GSM-CALL-99',
        direction: 'inbound',
        remotePhone: '0559876543',
        durationSec: 32,
      },
      nowMs: t0 + 11_000,
    });
    expect(turnEnd.jsonBody.logged).toBe(true);
  });
});
