import type { AssistantPersona } from '../../types';

export type ServiceType = 'استقدام' | 'تأجير' | 'توسط';

export type VoiceCallDirection = 'inbound' | 'outbound';

export type VoiceCallOutcome =
  | 'matched'
  | 'soft_hold'
  | 'transferred'
  | 'info_only'
  | 'opt_out'
  | 'no_match_waitlist'
  | 'abandoned';

export interface CallerRequirements {
  companyId: string;
  serviceType?: ServiceType;
  job?: string;
  nationality?: string;
  religion?: string;
  skills: string[];
  minExperienceYears?: number;
  ageRange?: [number, number];
  needsArabic?: boolean;
  hasVisa?: boolean;
}

export interface MatchableCv {
  id: string;
  company_id?: string | null;
  target_company_scope?: string | null;
  cv_code?: string | null;
  maid_name?: string;
  maid_name_ar?: string | null;
  nationality?: string;
  job?: string;
  type?: string | null;
  status?: string | null;
  age?: number | null;
  salary?: number | null;
  religion?: string | null;
  marital_status?: string | null;
  experience_years?: number | null;
  experience_country?: string | null;
  skills?: string[] | null;
  arabic_stars?: number | null;
  english_stars?: number | null;
  external_office?: string | null;
  lease_locked_by?: string | null;
  lease_expires_at?: string | null;
  hold_expires_at?: string | null;
  held_by_name?: string | null;
  reservation_state?: string | null;
  passport_number?: string | null;
  photo_url?: string | null;
  portrait_url?: string | null;
  video_url?: string | null;
  created_at?: string | null;
}

export interface CvMatchResult {
  cv: MatchableCv;
  score: number;
  rank: number;
  reasonsAr: string[];
  relaxedFilters: string[];
}

export interface SoftHoldPatch {
  lease_locked_by: string;
  lease_expires_at: string;
  hold_expires_at: string;
  held_by_name: string;
  reservation_state: 'ai_soft_hold';
}

export type AgentAction =
  | { type: 'send_whatsapp_cards'; cvIds: string[] }
  | { type: 'soft_hold'; cvId: string; cvCode?: string }
  | {
      type: 'transfer_human';
      reasonAr: string;
      assignedEmail: string;
      assignedNameAr: string;
    }
  | { type: 'opt_out' }
  | { type: 'create_or_update_lead' }
  | { type: 'add_waitlist' }
  | { type: 'end_call' };

export interface CallerLookupResult {
  kind: 'client' | 'lead' | 'new';
  displayName?: string;
  activeContractStage?: string;
  activeContractNumber?: string;
  leadStage?: string;
  preferredNationality?: string;
  marketingConsent?: boolean;
  clientId?: string;
  leadId?: string;
}

export interface CallTurn {
  speaker: 'agent' | 'caller';
  text: string;
  timestampIso: string;
  persona?: AssistantPersona;
}

export interface VoiceCallSession {
  id: string;
  companyId: string;
  direction: VoiceCallDirection;
  callerPhoneRaw: string;
  callerPhoneNormalized: string | null;
  callerPhoneMasked: string;
  persona: AssistantPersona;
  startedAtIso: string;
  endedAtIso?: string;
  disclosurePlayed: boolean;
  callerProfile: CallerLookupResult;
  requirements: CallerRequirements;
  askedQuestionsCount: number;
  turns: CallTurn[];
  latestMatches: CvMatchResult[];
  heldCvId?: string;
  transferredToEmail?: string;
  outcome: VoiceCallOutcome;
}

export interface AiVoiceCallRecord {
  id: string;
  company_id: string;
  direction: VoiceCallDirection;
  caller_phone_masked: string;
  caller_phone_hash: string;
  client_id?: string | null;
  lead_id?: string | null;
  persona: AssistantPersona;
  started_at: string;
  ended_at?: string | null;
  duration_sec: number;
  outcome: VoiceCallOutcome;
  sentiment_score?: number | null;
  extracted_requirements: CallerRequirements;
  transcript_ar: string;
  ai_summary: string;
  transferred_to_email?: string | null;
  disclosure_played: boolean;
  cost_sar: number;
  created_at: string;
}

export interface AiCallCvMatchRecord {
  id: string;
  company_id: string;
  call_id: string;
  cv_id: string;
  cv_code: string | null;
  match_score: number;
  rank: number;
  relaxed_filters: string[];
  sent_via_whatsapp: boolean;
  soft_held: boolean;
  converted_order_id?: string | null;
  created_at: string;
}

export interface AiCvWaitlistRecord {
  id: string;
  company_id: string;
  lead_id?: string | null;
  phone_masked: string;
  phone_hash?: string | null;
  requirements: CallerRequirements;
  status: 'waiting' | 'notified' | 'closed';
  created_at: string;
}

export interface AiVoiceDncRecord {
  id: string;
  company_id: string;
  phone_hash: string;
  reason?: string | null;
  source: 'voice_opt_out' | 'manual' | 'consent_revoked';
  created_at: string;
}
