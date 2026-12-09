import { normalizeSaudiMobile } from './arabicNormalize';
import type { CallerLookupResult } from './types';

export interface CallerLookupClient {
  id: string;
  company_id?: string | null;
  companyId?: string | null;
  name?: string;
  phone?: string;
}

export interface CallerLookupContract {
  id: string;
  company_id?: string | null;
  companyId?: string | null;
  contract_number?: string | null;
  client_id?: string | null;
  client_phone?: string | null;
  stage?: string | null;
  created_at?: string | null;
}

export interface CallerLookupLead {
  id: string;
  company_id?: string | null;
  full_name?: string;
  phone?: string;
  stage?: string;
  preferred_nationality?: string | null;
  marketing_consent?: boolean;
}

export interface CallerLookupDataSources {
  clients: CallerLookupClient[];
  contracts: CallerLookupContract[];
  leads: CallerLookupLead[];
}

function matchesCompanyScope(recordCompany: string | null | undefined, requestedCompanyId: string): boolean {
  const reqNorm = (requestedCompanyId || 'SAF').trim().toUpperCase();
  const recNorm = String(recordCompany || 'SAF').trim().toUpperCase();
  if (reqNorm === 'KAS') return recNorm === 'KAS';
  if (recNorm === 'KAS') return false;
  if (reqNorm === 'ALL' || reqNorm === 'HOLDING' || reqNorm === 'GRP') return true;
  return recNorm === reqNorm || recNorm === 'ALL';
}

function extractFirstName(fullName: string | undefined): string | undefined {
  const cleaned = String(fullName || '').trim();
  if (!cleaned) return undefined;
  const first = cleaned.split(/\s+/)[0]?.replace(/\d+/g, '').trim();
  return first || undefined;
}

/**
 * Identifies an inbound or outbound caller in <300ms against scoped `clients`, `contracts`, and `crm_leads`.
 * Returns first-name-only display string to protect full identity per Saudi PDPL.
 */
export function lookupCaller(
  phone: string,
  companyId: string,
  sources: CallerLookupDataSources
): CallerLookupResult {
  const targetPhone = normalizeSaudiMobile(phone);
  if (!targetPhone) {
    return { kind: 'new', marketingConsent: true };
  }

  const matchedClient = sources.clients.find(
    (c) =>
      matchesCompanyScope(c.company_id ?? c.companyId, companyId) &&
      normalizeSaudiMobile(c.phone) === targetPhone
  );

  const matchedContracts = sources.contracts
    .filter(
      (ct) =>
        matchesCompanyScope(ct.company_id ?? ct.companyId, companyId) &&
        ((matchedClient && ct.client_id === matchedClient.id) ||
          normalizeSaudiMobile(ct.client_phone) === targetPhone)
    )
    .sort((a, b) => {
      const tB = b.created_at ? new Date(b.created_at).getTime() : 0;
      const tA = a.created_at ? new Date(a.created_at).getTime() : 0;
      return tB - tA;
    });

  const activeContract =
    matchedContracts.find((c) => c.stage && c.stage !== 'مكتمل' && c.stage !== 'مرتجع') ||
    matchedContracts[0];

  const matchedLead = sources.leads.find(
    (l) =>
      matchesCompanyScope(l.company_id, companyId) &&
      normalizeSaudiMobile(l.phone) === targetPhone
  );

  if (matchedClient) {
    return {
      kind: 'client',
      clientId: matchedClient.id,
      leadId: matchedLead?.id,
      displayName: extractFirstName(matchedClient.name),
      activeContractStage: activeContract?.stage ?? undefined,
      activeContractNumber: activeContract?.contract_number ?? undefined,
      marketingConsent: matchedLead?.marketing_consent ?? true,
    };
  }

  if (matchedLead) {
    return {
      kind: 'lead',
      leadId: matchedLead.id,
      displayName: extractFirstName(matchedLead.full_name),
      leadStage: matchedLead.stage,
      preferredNationality: matchedLead.preferred_nationality ?? undefined,
      marketingConsent: matchedLead.marketing_consent ?? true,
    };
  }

  return {
    kind: 'new',
    marketingConsent: true,
  };
}
