export * from './types';
export * from './arabicNormalize';
export * from './requirementExtractor';
export * from './cvSmartMatchingEngine';
export * from './complianceGuard';
export * from './callerLookup';
export * from './recruitmentCallOrchestrator';
export * from './voiceCallLogService';
export * from './unifonicWhatsAppClient';

export interface VoiceAgentToolSchema {
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, unknown>;
    required: string[];
  };
}

/**
 * MCP-compatible JSON-Schema tool definitions for Phase 2 Realtime / LiveKit / Edge LLM runtimes.
 */
export const VOICE_AGENT_TOOL_SCHEMAS: readonly VoiceAgentToolSchema[] = [
  {
    name: 'lookup_caller',
    description:
      'Looks up an inbound or outbound Saudi mobile number against tenant-scoped clients, active Musaned contracts, and CRM leads.',
    parameters: {
      type: 'object',
      properties: {
        companyId: { type: 'string', enum: ['SAF', 'TOP', 'YAQ', 'DAR'] },
        phone: { type: 'string', description: 'Caller phone number (05... or +9665...)' },
      },
      required: ['companyId', 'phone'],
    },
  },
  {
    name: 'match_cvs',
    description:
      'Runs the deterministic weighted CV matcher (0-100) against unheld, available CVs for the caller company scope.',
    parameters: {
      type: 'object',
      properties: {
        companyId: { type: 'string', enum: ['SAF', 'TOP', 'YAQ', 'DAR'] },
        serviceType: { type: 'string', enum: ['استقدام', 'تأجير', 'توسط'] },
        job: { type: 'string' },
        nationality: { type: 'string' },
        religion: { type: 'string' },
        skills: { type: 'array', items: { type: 'string' } },
        minExperienceYears: { type: 'number' },
        needsArabic: { type: 'boolean' },
      },
      required: ['companyId', 'serviceType', 'job'],
    },
  },
  {
    name: 'soft_hold_cv',
    description:
      'Places an atomic 2-hour soft-hold lease on a specific CV and advances the CRM lead to reserved (75%).',
    parameters: {
      type: 'object',
      properties: {
        companyId: { type: 'string' },
        cvId: { type: 'string' },
        callerPhone: { type: 'string' },
        hours: { type: 'number', default: 2 },
      },
      required: ['companyId', 'cvId', 'callerPhone'],
    },
  },
  {
    name: 'send_cv_cards',
    description:
      'Sends PDPL-safe CV summary cards (stripped of passport and personal worker phone numbers) to the caller via WhatsApp.',
    parameters: {
      type: 'object',
      properties: {
        companyId: { type: 'string' },
        callerPhone: { type: 'string' },
        cvIds: { type: 'array', items: { type: 'string' } },
      },
      required: ['companyId', 'callerPhone', 'cvIds'],
    },
  },
  {
    name: 'transfer_to_human',
    description:
      'Warm-transfers the call with full context whisper to the auto-assigned company sales representative.',
    parameters: {
      type: 'object',
      properties: {
        companyId: { type: 'string' },
        reasonAr: { type: 'string' },
      },
      required: ['companyId', 'reasonAr'],
    },
  },
  {
    name: 'register_opt_out',
    description:
      'Immediately adds the caller SHA-256 phone hash to the company DNC list and revokes marketing consent per CST & PDPL.',
    parameters: {
      type: 'object',
      properties: {
        companyId: { type: 'string' },
        callerPhone: { type: 'string' },
        reason: { type: 'string' },
      },
      required: ['companyId', 'callerPhone'],
    },
  },
  {
    name: 'add_to_waitlist',
    description:
      'Registers caller requirements in the smart back-in-stock CV waitlist for automatic notification when matching CVs arrive.',
    parameters: {
      type: 'object',
      properties: {
        companyId: { type: 'string' },
        callerPhone: { type: 'string' },
        requirements: { type: 'object' },
      },
      required: ['companyId', 'callerPhone', 'requirements'],
    },
  },
];
