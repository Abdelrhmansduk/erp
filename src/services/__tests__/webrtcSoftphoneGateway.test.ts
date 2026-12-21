import { beforeEach, describe, expect, it } from 'vitest';
import {
  handleWebrtcSoftphoneGateway,
  resetWebrtcMemoryForTests,
  webrtcMaskSaudiPhone,
  webrtcNormalizeSaudiPhone,
} from '../../../scripts/lib/webrtcSoftphoneGateway.mjs';

describe('Free Browser-to-Mobile WebRTC Softphone Gateway (/api/webrtc-phone/*)', () => {
  beforeEach(() => {
    resetWebrtcMemoryForTests();
  });

  it('normalizes and masks Saudi mobile 0543389314 per PDPL', () => {
    expect(webrtcNormalizeSaudiPhone('0543389314')).toBe('+966543389314');
    expect(webrtcNormalizeSaudiPhone('٠٥٤٣٣٨٩٣١٤')).toBe('+966543389314');
    expect(webrtcMaskSaudiPhone('0543389314')).toBe('+9665•••••314');
  });

  it('completes full Inbound Free Call flow (Mobile 0543389314 -> ERP Reception Desk)', async () => {
    const t0 = 1_700_000_000_000;

    // 1. ERP desk registers presence and watches 0543389314
    const erpIdle = await handleWebrtcSoftphoneGateway({
      method: 'GET',
      pathname: '/api/webrtc-phone/inbox',
      searchParams: new URLSearchParams('role=erp&companyId=SAF&phone=0543389314'),
      isAuthenticatedErp: true,
      nowMs: t0,
    });
    expect(erpIdle.status).toBe(200);
    expect(erpIdle.jsonBody.phoneOnline).toBe(false);

    // 2. Mobile 0543389314 opens /call?phone=0543389314&company=SAF
    const phoneInbox = await handleWebrtcSoftphoneGateway({
      method: 'GET',
      pathname: '/api/webrtc-phone/inbox',
      searchParams: new URLSearchParams('role=phone&companyId=SAF&phone=0543389314'),
      isAuthenticatedErp: false,
      nowMs: t0 + 500,
    });
    expect(phoneInbox.status).toBe(200);
    expect(phoneInbox.jsonBody.erpOnline).toBe(true);

    // 3. Mobile 0543389314 initiates inbound WebRTC call to SAF
    const ring = await handleWebrtcSoftphoneGateway({
      method: 'POST',
      pathname: '/api/webrtc-phone/ring',
      body: {
        companyId: 'SAF',
        phone: '0543389314',
        direction: 'inbound',
        offerSdp: 'v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\n',
      },
      isAuthenticatedErp: false,
      nowMs: t0 + 1000,
    });
    expect(ring.status).toBe(200);
    expect(ring.jsonBody.targetOnline).toBe(true);
    expect(ring.jsonBody.phoneMasked).toBe('+9665•••••314');
    const callId = ring.jsonBody.callId;

    // 4. ERP desk polls inbox -> sees phoneOnline=true AND incomingCall ringing!
    const erpRinging = await handleWebrtcSoftphoneGateway({
      method: 'GET',
      pathname: '/api/webrtc-phone/inbox',
      searchParams: new URLSearchParams('role=erp&companyId=SAF&phone=0543389314'),
      isAuthenticatedErp: true,
      nowMs: t0 + 1500,
    });
    expect(erpRinging.jsonBody.phoneOnline).toBe(true);
    expect(erpRinging.jsonBody.incomingCall?.callId).toBe(callId);

    // Unauthenticated caller cannot answer inbound ERP call
    const unauthAnswer = await handleWebrtcSoftphoneGateway({
      method: 'POST',
      pathname: '/api/webrtc-phone/answer',
      body: { callId, answerSdp: 'v=0\r\na=answer\r\n' },
      isAuthenticatedErp: false,
      nowMs: t0 + 2000,
    });
    expect(unauthAnswer.status).toBe(401);

    // 5. Authenticated ERP employee answers
    const answered = await handleWebrtcSoftphoneGateway({
      method: 'POST',
      pathname: '/api/webrtc-phone/answer',
      body: { callId, answerSdp: 'v=0\r\na=answer\r\n' },
      isAuthenticatedErp: true,
      nowMs: t0 + 2500,
    });
    expect(answered.status).toBe(200);
    expect(answered.jsonBody.status).toBe('connected');

    // 6. Mobile polls session and receives answerSdp
    const session = await handleWebrtcSoftphoneGateway({
      method: 'GET',
      pathname: '/api/webrtc-phone/session',
      searchParams: new URLSearchParams(`callId=${callId}`),
      nowMs: t0 + 3000,
    });
    expect(session.jsonBody.call.status).toBe('connected');
    expect(session.jsonBody.call.answerSdp).toContain('a=answer');

    // 7. Hangup completes call cleanly
    const ended = await handleWebrtcSoftphoneGateway({
      method: 'POST',
      pathname: '/api/webrtc-phone/hangup',
      body: { callId, reason: 'completed' },
      nowMs: t0 + 18_000,
    });
    expect(ended.status).toBe(200);
    expect(ended.jsonBody.status).toBe('ended');
  });

  it('completes full Outbound Free Call flow (ERP Desk -> Mobile 0543389314) and blocks unauthenticated outbound', async () => {
    const t0 = 1_700_000_100_000;

    // Unauthenticated outbound ring is rejected
    const blocked = await handleWebrtcSoftphoneGateway({
      method: 'POST',
      pathname: '/api/webrtc-phone/ring',
      body: {
        companyId: 'SAF',
        phone: '0543389314',
        direction: 'outbound',
        offerSdp: 'v=0\r\na=offer\r\n',
      },
      isAuthenticatedErp: false,
      nowMs: t0,
    });
    expect(blocked.status).toBe(401);

    // Authenticated ERP rings mobile 0543389314
    const ring = await handleWebrtcSoftphoneGateway({
      method: 'POST',
      pathname: '/api/webrtc-phone/ring',
      body: {
        companyId: 'SAF',
        phone: '0543389314',
        direction: 'outbound',
        offerSdp: 'v=0\r\na=offer\r\n',
      },
      isAuthenticatedErp: true,
      nowMs: t0 + 500,
    });
    expect(ring.status).toBe(200);
    const callId = ring.jsonBody.callId;

    // Mobile 0543389314 polls inbox and sees incoming call from ERP
    const mobileInbox = await handleWebrtcSoftphoneGateway({
      method: 'GET',
      pathname: '/api/webrtc-phone/inbox',
      searchParams: new URLSearchParams('role=phone&companyId=SAF&phone=0543389314'),
      isAuthenticatedErp: false,
      nowMs: t0 + 1000,
    });
    expect(mobileInbox.jsonBody.incomingCall?.callId).toBe(callId);

    // Mobile 0543389314 answers without needing ERP employee session
    const mobileAnswer = await handleWebrtcSoftphoneGateway({
      method: 'POST',
      pathname: '/api/webrtc-phone/answer',
      body: { callId, answerSdp: 'v=0\r\na=mobile-answer\r\n' },
      isAuthenticatedErp: false,
      nowMs: t0 + 2000,
    });
    expect(mobileAnswer.status).toBe(200);
    expect(mobileAnswer.jsonBody.status).toBe('connected');
  });
});
