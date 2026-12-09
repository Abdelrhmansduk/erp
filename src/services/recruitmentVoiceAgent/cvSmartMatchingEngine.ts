import { normalizeAr } from './arabicNormalize';
import type {
  CallerRequirements,
  CvMatchResult,
  MatchableCv,
  SoftHoldPatch,
} from './types';

export interface MatchCvsOptions {
  now?: number;
  limit?: number;
  officeRatings?: Record<string, number>;
}

export interface MatchCvsOutcome {
  top: CvMatchResult[];
  alternatives: CvMatchResult[];
  suggestWaitlist: boolean;
}

function isCompanyMatch(cv: MatchableCv, requestedCompanyId: string): boolean {
  const reqNorm = (requestedCompanyId || 'SAF').trim().toUpperCase();
  const cvCompany = String(cv.company_id || cv.target_company_scope || 'SAF')
    .trim()
    .toUpperCase();

  // Strict isolation: KAS commercial division never mixes with recruitment/rental/shelter
  if (reqNorm === 'KAS') {
    return cvCompany === 'KAS';
  }
  if (cvCompany === 'KAS') {
    return false;
  }
  if (reqNorm === 'ALL' || reqNorm === 'HOLDING' || reqNorm === 'GRP') {
    return true;
  }
  return cvCompany === reqNorm || cvCompany === 'ALL';
}

function isCvAvailableAndUnheld(cv: MatchableCv, nowMs: number): boolean {
  if (String(cv.status || '').trim() !== 'متاح') {
    return false;
  }

  if (cv.lease_expires_at) {
    const leaseExpMs = new Date(cv.lease_expires_at).getTime();
    if (!Number.isNaN(leaseExpMs) && leaseExpMs > nowMs) {
      return false;
    }
  }

  if (cv.hold_expires_at) {
    const holdExpMs = new Date(cv.hold_expires_at).getTime();
    if (!Number.isNaN(holdExpMs) && holdExpMs > nowMs) {
      return false;
    }
  }

  return true;
}

function matchesJob(cvJob: string | undefined, reqJob: string | undefined): boolean {
  if (!reqJob) return true;
  const a = normalizeAr(cvJob);
  const b = normalizeAr(reqJob);
  if (!a || !b) return false;
  return a.includes(b) || b.includes(a);
}

function scoreCandidate(
  cv: MatchableCv,
  req: CallerRequirements,
  officeRatings: Record<string, number>,
  relaxedFilters: string[]
): CvMatchResult {
  const reasonsAr: string[] = [];

  // 1. Skills (35 pts)
  const cvSkillsNorm = (cv.skills || []).map((s) => normalizeAr(s)).filter(Boolean);
  let skillsScore = 35;
  if (req.skills.length > 0) {
    let matchedCount = 0;
    const matchedLabels: string[] = [];
    for (const reqSkill of req.skills) {
      const target = normalizeAr(reqSkill);
      const hit = cvSkillsNorm.some((cs) => cs.includes(target) || target.includes(cs));
      if (hit) {
        matchedCount += 1;
        matchedLabels.push(reqSkill);
      }
    }
    skillsScore = (matchedCount / req.skills.length) * 35;
    if (matchedLabels.length > 0) {
      reasonsAr.push(`تجيد ${matchedLabels.join(' و')}`);
    }
  } else if ((cv.skills || []).length > 0) {
    reasonsAr.push(`مهارات معتمدة: ${(cv.skills || []).slice(0, 2).join('، ')}`);
  }

  // 2. Experience (25 pts)
  const expYears = Math.max(0, Number(cv.experience_years || 0));
  let expRatio = 0;
  if (req.minExperienceYears && req.minExperienceYears > 0) {
    expRatio = Math.min(expYears / req.minExperienceYears, 1);
  } else {
    expRatio = Math.min(expYears / 5, 1);
  }
  const experienceScore = expRatio * 25;
  if (expYears > 0) {
    reasonsAr.push(`خبرة ${expYears} سنوات`);
  }

  // 3. Language (15 pts)
  const arStars = cv.arabic_stars ?? null;
  const enStars = cv.english_stars ?? null;
  let langRatio = 0.5;
  if (req.needsArabic) {
    langRatio = arStars !== null ? Math.min(Math.max(arStars, 0), 5) / 5 : 0.5;
    if (arStars !== null && arStars >= 3) {
      reasonsAr.push('تتحدث العربية');
    }
  } else if (arStars !== null || enStars !== null) {
    langRatio = Math.min(Math.max(arStars ?? 0, enStars ?? 0, 0), 5) / 5;
  }
  const languageScore = langRatio * 15;

  // 4. Demographics: Age (10 pts) + Religion (5 pts) = 15 pts
  let ageScore = 10;
  if (req.ageRange) {
    const [minAge, maxAge] = req.ageRange;
    if (typeof cv.age === 'number') {
      if (cv.age >= minAge && cv.age <= maxAge) {
        ageScore = 10;
        reasonsAr.push(`العمر ${cv.age} سنة ضمن النطاق المطلوب`);
      } else {
        const distance = cv.age < minAge ? minAge - cv.age : cv.age - maxAge;
        ageScore = Math.max(0, 10 - distance * 2);
      }
    } else {
      ageScore = 5;
    }
  }

  let religionScore = 5;
  if (req.religion) {
    if (cv.religion && normalizeAr(cv.religion) === normalizeAr(req.religion)) {
      religionScore = 5;
      reasonsAr.push(`الديانة: ${cv.religion}`);
    } else {
      religionScore = 0;
    }
  }
  const demographicsScore = ageScore + religionScore;

  // 5. External Office Rating (10 pts)
  let officeRatio = 0.6;
  if (cv.external_office && officeRatings[cv.external_office] !== undefined) {
    officeRatio = Math.min(Math.max(officeRatings[cv.external_office], 0), 5) / 5;
  }
  const officeScore = officeRatio * 10;

  if (relaxedFilters.includes('nationality') && cv.nationality) {
    reasonsAr.push(`بديل متاح فوراً من ${cv.nationality}`);
  }

  const totalScore = Math.min(
    100,
    Math.max(
      0,
      Math.round(skillsScore + experienceScore + languageScore + demographicsScore + officeScore)
    )
  );

  return {
    cv,
    score: totalScore,
    rank: 1,
    reasonsAr,
    relaxedFilters,
  };
}

function sortAndRank(results: CvMatchResult[], limit: number): CvMatchResult[] {
  return [...results]
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const expB = Number(b.cv.experience_years || 0);
      const expA = Number(a.cv.experience_years || 0);
      if (expB !== expA) return expB - expA;
      const timeB = b.cv.created_at ? new Date(b.cv.created_at).getTime() : 0;
      const timeA = a.cv.created_at ? new Date(a.cv.created_at).getTime() : 0;
      return timeB - timeA;
    })
    .slice(0, limit)
    .map((item, idx) => ({ ...item, rank: idx + 1 }));
}

/**
 * Matches caller requirements against available CVs with strict multi-company isolation,
 * soft-hold expiry enforcement, weighted 0-100 scoring, and automatic nationality-relaxed alternatives.
 */
export function matchCvs(
  req: CallerRequirements,
  cvs: MatchableCv[],
  options: MatchCvsOptions = {}
): MatchCvsOutcome {
  const nowMs = options.now ?? Date.now();
  const limit = Math.max(1, options.limit ?? 3);
  const officeRatings = options.officeRatings ?? {};

  const baseEligible = cvs.filter((cv) => {
    if (!isCompanyMatch(cv, req.companyId)) return false;
    if (!isCvAvailableAndUnheld(cv, nowMs)) return false;
    if (req.serviceType && cv.type && normalizeAr(cv.type) !== normalizeAr(req.serviceType)) {
      return false;
    }
    if (req.serviceType && !cv.type && req.serviceType !== 'استقدام') {
      return false;
    }
    if (!matchesJob(cv.job, req.job)) return false;
    return true;
  });

  const strictPool = req.nationality
    ? baseEligible.filter(
        (cv) => normalizeAr(cv.nationality) === normalizeAr(req.nationality)
      )
    : baseEligible;

  const scoredStrict = strictPool.map((cv) => scoreCandidate(cv, req, officeRatings, []));
  const top = sortAndRank(scoredStrict, limit);

  const hasStrongTopMatch = top.some((item) => item.score >= 80);
  let alternatives: CvMatchResult[] = [];

  if (!hasStrongTopMatch && req.nationality) {
    const topIds = new Set(top.map((t) => t.cv.id));
    const relaxedPool = baseEligible.filter((cv) => !topIds.has(cv.id));
    const scoredRelaxed = relaxedPool.map((cv) =>
      scoreCandidate(cv, req, officeRatings, ['nationality'])
    );
    alternatives = sortAndRank(scoredRelaxed, limit);
  }

  const suggestWaitlist = top.length === 0 && alternatives.length === 0;

  return {
    top,
    alternatives,
    suggestWaitlist,
  };
}

/**
 * Builds an atomic soft-hold patch for a CV without mutating `status` (keeps `متاح` once expired).
 */
export function buildSoftHoldPatch(
  _cvId: string,
  agentLabel: string,
  hours = 2,
  nowMs: number = Date.now()
): SoftHoldPatch {
  const safeHours = Math.max(0.25, hours);
  const expiresIso = new Date(nowMs + safeHours * 3600 * 1000).toISOString();
  return {
    lease_locked_by: agentLabel,
    lease_expires_at: expiresIso,
    hold_expires_at: expiresIso,
    held_by_name: agentLabel,
    reservation_state: 'ai_soft_hold',
  };
}
