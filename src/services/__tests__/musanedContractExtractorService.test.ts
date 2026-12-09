import { describe, it, expect, beforeEach } from 'vitest';
import {
  parseMusanedContractText,
  extractAndAutoDistributeMusanedPdf,
  loadArchivedMusanedContracts,
  calculateArticle311DelayFineSar,
  calculateArticle314AgencyReimbursement,
  OFFICIAL_MUSANED_49_PROFESSIONS,
} from '../musanedContractExtractorService';
import { realErpDataStore } from '../realErpDataStore';

const SAMPLE_ATTACHED_MUSANED_PARTNERSHIP_OCR = `
Partnership contract in Recruitment of domestic labor to Saudi Arabia (Electronic Contract)
This Partnership contract is executed and entered at the Day Wednesday at the Date 09/12/2026 between the Two following Parties:
First Party: Saudi Recruitment Office / Company
Office / Com. name alsafeer almasy agency شركة السفير الماسي لاستقدام الايدي العاملة
Licensing Number 149
Licensing Date 21/06/2031
City Riyadh
Bank Name مصرف الراجحي
Account No. (IBAN) SA2480000446608010172098
Responsible Name خالد عبد العزيز زامل السليم
Office Owner Number +966561707146
Office Manager Number +966568742459
Second Party: External Recruitment Office
Office name مكتب الاستشاري
Licensing Number 585
Licensing Date 2027-09-07
City Khartoum
Bank Name العربي
Account No. (IBAN) SA95302000000000SD179382
E-mail alestishari585@gmail.com
Office Owner Number +249912997855
Office Manager Number +249912997855
3-1 Sending the workers to the Kingdom of Saudi Arabia within a maximum of 90 days
3-8 notification be 72 hours before the date of travel
3-11 Paying a fine equivalent to one hundred (100) Saudi riyals ... ( Three thousand Saudi riyals)
5-1 The duration of this contract is (two Years) Gregorian calendar
7-2 maximum period of thirty (30) days
8-4 under the age of Twenty-one years old
`;

describe('Musaned PDF Contract Extractor, Original Archiver & Multi-Department Sync Engine', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('parses bilingual Musaned Electronic Partnership Contract and flags license-before-contract expiry risk', () => {
    const draft = parseMusanedContractText({
      rawText: SAMPLE_ATTACHED_MUSANED_PARTNERSHIP_OCR,
      sourceFileName: 'safir-alestishari-585.pdf',
      fileSizeBytes: 185_000,
    });

    expect(draft.contractKind).toBe('partnership_agency');
    expect(draft.partnership).toBeDefined();

    const p = draft.partnership!;
    expect(p.contractDateIso).toBe('2026-12-09');
    expect(p.expiryDateIso).toBe('2028-12-09');
    expect(p.nonRenewalNoticeDateIso).toBe('2028-11-09');

    expect(p.firstParty.companyId).toBe('SAF');
    expect(p.firstParty.licenseNo).toBe('149');
    expect(p.firstParty.licenseExpiryIso).toBe('2031-06-21');
    expect(p.firstParty.iban).toBe('SA2480000446608010172098');

    expect(p.secondParty.officeNameAr).toBe('مكتب الاستشاري');
    expect(p.secondParty.licenseNo).toBe('585');
    expect(p.secondParty.licenseExpiryIso).toBe('2027-09-07');
    expect(p.secondParty.countryAr).toBe('السودان');
    expect(p.secondParty.iban).toBe('SA95302000000000SD179382');
    expect(p.secondParty.email).toBe('alestishari585@gmail.com');

    expect(p.guardrails.maxArrivalSlaDays).toBe(90);
    expect(p.guardrails.flightPreNoticeHours).toBe(72);
    expect(p.guardrails.delayFinePerDaySar).toBe(100);
    expect(p.guardrails.delayFineMaxCapSar).toBe(3000);
    expect(p.guardrails.minimumWorkerAgeYears).toBe(21);
    expect(p.professionsPricingUsd.length).toBe(OFFICIAL_MUSANED_49_PROFESSIONS.length);

    expect(
      draft.riskAlertsAr.some((a) => a.includes('2027-09-07') && a.includes('2028-12-09'))
    ).toBe(true);
  });

  it('archives intact original PDF with SHA-256 digest and automatically distributes across all departments idempotently', async () => {
    await realErpDataStore.saveRecords('musaned_archived_contracts', []);
    await realErpDataStore.saveRecords('offices', []);
    await realErpDataStore.saveRecords('external_recruitment_offices', []);
    await realErpDataStore.saveRecords('external_office_files', []);
    await realErpDataStore.saveRecords('agency_finance_rules', []);
    await realErpDataStore.saveRecords('constants_nationalities', []);
    await realErpDataStore.saveRecords('constants_professions', []);
    await realErpDataStore.saveRecords('legal_contract_radar', []);
    await realErpDataStore.saveRecords('crm_content_calendar', []);
    await realErpDataStore.saveRecords('activity_log', []);
    await realErpDataStore.saveRecords('ai_cv_waitlist', [
      {
        id: 'WL-SAF-101',
        company_id: 'SAF',
        caller_name: 'عبدالرحمن الشمري',
        caller_phone: '+966550011223',
        requested_nationality: 'السودان',
        requested_job: 'سائق خاص',
        status: 'waiting',
      },
    ]);

    const pdfContent = `%PDF-1.4\n${SAMPLE_ATTACHED_MUSANED_PARTNERSHIP_OCR}\n%%EOF`;
    const file = new File([pdfContent], 'musaned-safir-alestishari.pdf', {
      type: 'application/pdf',
    });

    const { draft, syncResult } = await extractAndAutoDistributeMusanedPdf({
      file,
      autoDistribute: true,
      actorName: 'خالد السليم',
    });

    expect(draft.originalPdfDataUrl.startsWith('data:application/pdf;base64,')).toBe(true);
    expect(draft.fileSha256.length).toBeGreaterThanOrEqual(32);
    expect(syncResult).toBeDefined();
    expect(syncResult!.matchedWaitlistLeadsCount).toBe(1);
    expect(syncResult!.receipts.length).toBe(8);

    // 1. Original PDF preserved in archive & external office files
    const archived = await loadArchivedMusanedContracts('SAF');
    expect(archived).toHaveLength(1);
    expect(archived[0].original_pdf_data_url).toBe(draft.originalPdfDataUrl);
    expect(archived[0].iban_locked).toBe('SA95302000000000SD179382');

    const officeFiles = await realErpDataStore.getRecords<{ id: string } & Record<string, unknown>>(
      'external_office_files',
      []
    );
    expect(officeFiles).toHaveLength(1);
    expect(officeFiles[0].file_data_url).toBe(draft.originalPdfDataUrl);

    // 2. Offices synced
    const offices = await realErpDataStore.getRecords<{ id: string } & Record<string, unknown>>(
      'offices',
      []
    );
    expect(offices.some((o) => o.license_no === '585' && o.nationality === 'السودان')).toBe(true);

    // 3. Finance IBAN lock & 49-profession matrix synced
    const finRules = await realErpDataStore.getRecords<{ id: string } & Record<string, unknown>>(
      'agency_finance_rules',
      []
    );
    expect(finRules[0].locked_agency_iban).toBe('SA95302000000000SD179382');
    expect(finRules[0].etawtheeq_iban_lock).toBe(true);

    // 4. Nationalities & 49 Professions synced
    const nats = await realErpDataStore.getRecords<{ id: string; title: string }>('constants_nationalities', []);
    expect(nats.some((n) => n.title === 'السودان')).toBe(true);

    const profs = await realErpDataStore.getRecords<{ id: string; title: string }>('constants_professions', []);
    expect(profs.length).toBe(OFFICIAL_MUSANED_49_PROFESSIONS.length);

    // 5. Waitlist lead activated
    const waitlist = await realErpDataStore.getRecords<{ id: string; status: string }>('ai_cv_waitlist', []);
    expect(waitlist[0].status).toBe('agency_contracted_ready');

    // 6. Re-uploading same contract is idempotent (no duplicate archives or offices)
    await extractAndAutoDistributeMusanedPdf({ file, autoDistribute: true });
    const archivedAfterSecondRun = await loadArchivedMusanedContracts('SAF');
    expect(archivedAfterSecondRun).toHaveLength(1);
  });

  it('computes Article 3-11 delay fines (100 SAR/day capped at 3,000 SAR) and Article 3-14 pro-rata agency claims', () => {
    const fine12Days = calculateArticle311DelayFineSar(12);
    expect(fine12Days.fineAmountSar).toBe(1200);
    expect(fine12Days.cappedAtMax).toBe(false);

    const fine45Days = calculateArticle311DelayFineSar(45);
    expect(fine45Days.fineAmountSar).toBe(3000);
    expect(fine45Days.cappedAtMax).toBe(true);

    // Worker cost $1,200 over 24-month contract, worked 3 months -> 21 remaining months -> (1200/24)*21 = $1,050 + $350 return ticket = $1,400
    const claim = calculateArticle314AgencyReimbursement({
      totalRecruitmentCostUsd: 1200,
      contractDurationMonths: 24,
      monthsWorked: 3,
      returnTicketCostUsd: 350,
    });
    expect(claim.proRataRefundUsd).toBe(1050);
    expect(claim.totalClaimFromAgencyUsd).toBe(1400);
    expect(claim.totalClaimEquivalentSar).toBe(5250);
  });
});
