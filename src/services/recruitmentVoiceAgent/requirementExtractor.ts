import { normalizeAr } from './arabicNormalize';
import type { CallerRequirements, ServiceType } from './types';

const NATIONALITY_PATTERNS: Array<{ canonical: string; keywords: string[] }> = [
  { canonical: 'الفلبين', keywords: ['الفلبين', 'فلبين', 'فلبينيه', 'فلبيني', 'مانيلا'] },
  { canonical: 'إندونيسيا', keywords: ['اندونيسيا', 'اندونيسيه', 'اندونيسي', 'جاكرتا'] },
  { canonical: 'سريلانكا', keywords: ['سريلانكا', 'سيرلانكا', 'سريلانكيه', 'سيرلانكيه', 'سريلانكي'] },
  { canonical: 'الهند', keywords: ['الهند', 'هنديه', 'هندي'] },
  { canonical: 'كينيا', keywords: ['كينيا', 'كينيه', 'كيني'] },
  { canonical: 'أوغندا', keywords: ['اوغندا', 'اوغنديه', 'اوغندي'] },
  { canonical: 'إثيوبيا', keywords: ['اثيوبيا', 'اثيوبيه', 'اثيوبي', 'حبشيه'] },
  { canonical: 'بنغلاديش', keywords: ['بنغلاديش', 'بنقلاديش', 'بنغاليه', 'بنغالي', 'بنجلاديش'] },
];

const JOB_PATTERNS: Array<{ canonical: string; keywords: string[] }> = [
  { canonical: 'سائق خاص', keywords: ['سائق خاص', 'سائق', 'سواق'] },
  { canonical: 'رعاية كبار السن', keywords: ['رعايه كبار السن', 'كبار السن', 'كبار سن', 'مسنين', 'ممرضه منزليه', 'امي الكبيره', 'الوالده الكبيره'] },
  { canonical: 'مربية أطفال', keywords: ['مربيه اطفال', 'مربيه', 'حاضنه'] },
  { canonical: 'طباخة', keywords: ['طباخه', 'شيف'] },
  { canonical: 'عاملة منزلية', keywords: ['عامله منزليه', 'شغاله', 'خادمه', 'عامله'] },
];

const SKILL_PATTERNS: Array<{ canonical: string; keywords: string[] }> = [
  { canonical: 'طبخ', keywords: ['طبخ', 'تطبخ', 'كبسه', 'مطبخ'] },
  { canonical: 'رعاية أطفال', keywords: ['اطفال', 'رضع', 'بيبي', 'تربيه'] },
  { canonical: 'تنظيف', keywords: ['تنظيف', 'ترتيب', 'نظافه'] },
  { canonical: 'كوي', keywords: ['كوي', 'غسيل'] },
  { canonical: 'رعاية مسنين', keywords: ['مسنين', 'كبار السن', 'كبار سن'] },
  { canonical: 'قيادة', keywords: ['قياده', 'سواقه', 'رخصه قياده'] },
];

function parseServiceType(normText: string): ServiceType | undefined {
  if (/(تاجير|ايجار|شهري|بالشهر|ساعات|باقه مرنه)/.test(normText)) {
    return 'تأجير';
  }
  if (/(نقل خدمات|نقل كفاله|توسط|تنازل)/.test(normText)) {
    return 'توسط';
  }
  if (/(استقدام|استقدم|فيزا جديده)/.test(normText)) {
    return 'استقدام';
  }
  return undefined;
}

function parseReligion(normText: string): string | undefined {
  if (/(غير مسلمه|مسيحيه|مسيحي)/.test(normText)) {
    return 'مسيحية';
  }
  if (/(مسلمه|مسلم|الاسلام)/.test(normText)) {
    return 'مسلمة';
  }
  return undefined;
}

function parseExperienceYears(normText: string): number | undefined {
  const patterns = [
    /خبره\s*(?:لا تقل عن\s*|اكثر من\s*|فوق\s*)?(\d{1,2})/,
    /(\d{1,2})\s*(?:سنوات|سنين|سنه)\s*خبره/,
    /خبره\s*(?:سنتين|عامين)/,
    /خبره\s*سنه/,
  ];
  for (const re of patterns) {
    const m = normText.match(re);
    if (m) {
      if (m[1]) {
        const yrs = Number(m[1]);
        if (yrs >= 1 && yrs <= 25) return yrs;
      } else if (re.source.includes('سنتين')) {
        return 2;
      } else {
        return 1;
      }
    }
  }
  if (/(خبره خليج|خبره بالخليج|سبق لها العمل|مشتغله قبل)/.test(normText)) {
    return 2;
  }
  return undefined;
}

function parseAgeRange(normText: string): [number, number] | undefined {
  const between = normText.match(/(?:عمر|عمرها|العمر)?\s*بين\s*(\d{2})\s*(?:و|الي|-)\s*(\d{2})/);
  if (between) {
    const a = Number(between[1]);
    const b = Number(between[2]);
    if (a >= 18 && b <= 60) {
      return [Math.min(a, b), Math.max(a, b)];
    }
  }
  const under = normText.match(/(?:عمر|عمرها|العمر)?\s*(?:اقل من|تحت|ما يتعدي)\s*(\d{2})/);
  if (under) {
    const maxAge = Number(under[1]);
    if (maxAge >= 21 && maxAge <= 60) {
      return [21, maxAge];
    }
  }
  const over = normText.match(/(?:عمر|عمرها|العمر)\s*(?:فوق|اكبر من)\s*(\d{2})/);
  if (over) {
    const minAge = Number(over[1]);
    if (minAge >= 18 && minAge <= 55) {
      return [minAge, 50];
    }
  }
  return undefined;
}

function parseVisaStatus(normText: string): boolean | undefined {
  if (/(ما عندي تاشيره|ماعندي تاشيره|بدون تاشيره|لسه ما طلعت تاشيره|لا يوجد تاشيره|ما طلعت فيزا)/.test(normText)) {
    return false;
  }
  if (/(عندي تاشيره|تاشيره جاهزه|تاشيرتي جاهزه|معي تاشيره|صدرت التاشيره|عندي فيزا)/.test(normText)) {
    return true;
  }
  return undefined;
}

/**
 * Extracts caller recruitment requirements from a Saudi Arabic utterance and merges
 * non-destructively into `prev` (never erasing previously captured slots).
 */
export function extractRequirements(
  utterance: string,
  prev: CallerRequirements
): CallerRequirements {
  const norm = normalizeAr(utterance);
  if (!norm) {
    return { ...prev, skills: [...prev.skills] };
  }

  let nationality = prev.nationality;
  for (const item of NATIONALITY_PATTERNS) {
    if (item.keywords.some((kw) => norm.includes(normalizeAr(kw)))) {
      nationality = item.canonical;
      break;
    }
  }

  let job = prev.job;
  for (const item of JOB_PATTERNS) {
    if (item.keywords.some((kw) => norm.includes(normalizeAr(kw)))) {
      job = item.canonical;
      break;
    }
  }

  const detectedService = parseServiceType(norm);
  const serviceType = detectedService ?? prev.serviceType;

  const detectedReligion = parseReligion(norm);
  const religion = detectedReligion ?? prev.religion;

  const mergedSkills = new Set<string>(prev.skills);
  for (const sk of SKILL_PATTERNS) {
    if (sk.keywords.some((kw) => norm.includes(normalizeAr(kw)))) {
      mergedSkills.add(sk.canonical);
    }
  }
  if (job === 'طباخة') mergedSkills.add('طبخ');
  if (job === 'مربية أطفال') mergedSkills.add('رعاية أطفال');
  if (job === 'رعاية كبار السن') mergedSkills.add('رعاية مسنين');
  if (job === 'سائق خاص') mergedSkills.add('قيادة');

  const detectedExp = parseExperienceYears(norm);
  const minExperienceYears =
    detectedExp !== undefined ? detectedExp : prev.minExperienceYears;

  const detectedAge = parseAgeRange(norm);
  const ageRange = detectedAge ?? prev.ageRange;

  const needsArabic =
    /(تتكلم عربي|تعرف عربي|لغه عربيه|عربي ممتاز)/.test(norm)
      ? true
      : prev.needsArabic;

  const detectedVisa = parseVisaStatus(norm);
  const hasVisa = detectedVisa !== undefined ? detectedVisa : prev.hasVisa;

  return {
    companyId: prev.companyId,
    serviceType,
    job,
    nationality,
    religion,
    skills: Array.from(mergedSkills),
    minExperienceYears,
    ageRange,
    needsArabic,
    hasVisa,
  };
}

/**
 * Returns the next concise Saudi Arabic clarifying question in priority order:
 * service -> job -> nationality -> visa -> skills/experience.
 * Returns `null` when ready to match (`service + job + nationality`, or `service + job` after 2 asks).
 */
export function getNextQuestionAr(
  req: CallerRequirements,
  askedCount = 0
): string | null {
  if (req.serviceType && req.job && req.nationality) {
    return null;
  }
  if (req.serviceType && req.job && askedCount >= 2) {
    return null;
  }

  if (!req.serviceType) {
    return 'تبشر، تفضل الخدمة استقدام بعقد جديد، أو باقة تأجير مرنة، أو نقل خدمات؟';
  }
  if (!req.job) {
    return 'وش المهنة المطلوبة طال عمرك؟ عاملة منزلية، مربية أطفال، طباخة، رعاية كبار السن، أو سائق خاص؟';
  }
  if (!req.nationality) {
    return 'أي جنسية تفضلون؟ متوفر لدينا الفلبين، إندونيسيا، سريلانكا، كينيا، أوغندا، والهند.';
  }
  if (req.serviceType === 'استقدام' && req.hasVisa === undefined && askedCount < 3) {
    return 'هل تأشيرة مساند جاهزة عندكم حالياً، أو تحبون نرشدكم لخطوات إصدارها؟';
  }
  if (req.skills.length === 0 && req.minExperienceYears === undefined && askedCount < 3) {
    return 'هل تشترطون خبرة سابقة بالخليج أو مهارات معينة مثل الطبخ أو رعاية الأطفال؟';
  }
  return null;
}
