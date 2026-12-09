import { CompanyId } from '../../types';
import {
  resolveIfrsClassificationMetadata,
  resolveLegacyGlAccountCode,
  ComputedTrialBalanceRow,
  computeIfrsEngine,
  ifrsFinancialEngineService,
  normalizeAccountingCompanyId,
} from './ifrsFinancialEngineService';
import { erpIndexedStorage } from '../storage/erpIndexedStorage';

const COA_ENTITY_IDS: readonly ('SAF' | 'YAQ' | 'TOP' | 'KAS' | 'DAR')[] = [
  'SAF',
  'YAQ',
  'TOP',
  'KAS',
  'DAR',
];

export interface CustomFieldDefinition {
  key: string;
  label: string;
  section: 'أصول' | 'خصوم' | 'حقوق ملكية' | 'إيرادات' | 'مصروفات' | 'ALL';
  fieldType: 'text' | 'number' | 'percent' | 'date';
  defaultValue?: string;
}

export interface AccountItem {
  id: string;
  companyId: CompanyId;
  code: string;
  nameAr: string;
  nameEn: string;
  category: 'أصول' | 'خصوم' | 'حقوق ملكية' | 'إيرادات' | 'مصروفات';
  nature: 'مدين' | 'دائن';
  statementType: 'قائمة المركز المالي (ميزانية)' | 'قائمة الدخل (أرباح وخسائر)' | 'قائمة التدفقات النقدية';
  level: number;
  subcategory?: string;
  parentCode?: string;
  openingBalance: number;
  currentDebit: number;
  currentCredit: number;
  balance: number;
  currency: string;
  isActive: boolean;
  isHeader?: boolean;
  notes?: string;
  ifrsCode?: string;
  ifrsSubCode?: string;
  ifrsItemName?: string;
  ifrsSubItemName?: string;
  ifrsSection?: string;
  ifrsRef?: string;
  cashFlowType?: string;
  costCenter?: string;
  customFields?: Record<string, string>;
}

export interface AccountTreeNode extends AccountItem {
  children?: AccountTreeNode[];
}

export const DEFAULT_CUSTOM_ASSET_FIELDS: CustomFieldDefinition[] = [
  { key: 'depreciationRate', label: 'نسبة الإهلاك السنوي (%)', section: 'أصول', fieldType: 'percent', defaultValue: '10%' },
  { key: 'usefulLifeYears', label: 'العمر الإنتاجي (سنوات)', section: 'أصول', fieldType: 'number', defaultValue: '5' },
  { key: 'assetLocation', label: 'موقع الأصل / الفرع', section: 'أصول', fieldType: 'text', defaultValue: 'الرياض - المقر الرئيسي' },
  { key: 'acquisitionDate', label: 'تاريخ الشراء / الاستحواذ', section: 'أصول', fieldType: 'date', defaultValue: '2025-01-15' },
  { key: 'salvageValue', label: 'القيمة التخريدية (⃁)', section: 'أصول', fieldType: 'number', defaultValue: '0' },
];

export function enrichAccountWithIfrsClassification<T extends Partial<AccountItem>>(acc: T): T {
  const meta = resolveIfrsClassificationMetadata(acc.ifrsSubCode || acc.ifrsCode, acc.nameAr);
  return {
    ...acc,
    ifrsCode: meta.primaryCode || acc.ifrsCode,
    ifrsSubCode: acc.ifrsSubCode && acc.ifrsSubCode.includes('-') && acc.ifrsSubCode.split('-').length >= 3
      ? acc.ifrsSubCode
      : meta.subCode || acc.ifrsSubCode || acc.ifrsCode,
    ifrsItemName: meta.primaryNameAr || acc.ifrsItemName,
    ifrsSubItemName: meta.subNameAr || acc.ifrsSubItemName,
    ifrsSection: meta.sectionAr || acc.ifrsSection,
    ifrsRef: meta.ifrsRef || acc.ifrsRef,
    cashFlowType: meta.cashFlowType || acc.cashFlowType,
  };
}

/**
 * Hierarchical comparator so accounts sort in true tree order:
 * '1' -> '11' -> '1101' -> '110101' -> '110102' -> '1102' -> '12' -> '2'...
 */
export function sortAccountsHierarchically(accounts: AccountItem[]): AccountItem[] {
  return accounts.toSorted((a, b) => {
    const ca = String(a.code || '').trim();
    const cb = String(b.code || '').trim();
    if (ca === cb) return 0;
    // Compare character by character / segment by segment so prefix always comes before child
    const minLen = Math.min(ca.length, cb.length);
    const prefixA = ca.slice(0, minLen);
    const prefixB = cb.slice(0, minLen);
    if (prefixA !== prefixB) {
      return prefixA.localeCompare(prefixB, undefined, { numeric: true });
    }
    return ca.length - cb.length;
  });
}

/**
 * Recalculates parent header flags, levels, and bottom-up balance rollups
 * across all levels of the Chart of Accounts tree.
 */
export function recalculateHierarchyRollups(accounts: AccountItem[]): AccountItem[] {
  const cloned = accounts.map((a) => enrichAccountWithIfrsClassification({ ...a }));
  const byCode = new Map<string, AccountItem>();
  cloned.forEach((a) => byCode.set(a.code, a));

  // Fix missing parentCode or level based on code structure if needed
  cloned.forEach((acc) => {
    if (acc.parentCode && !byCode.has(acc.parentCode)) {
      // Try inferring parent from code prefix
      if (acc.code.length > 4 && byCode.has(acc.code.slice(0, 4))) {
        acc.parentCode = acc.code.slice(0, 4);
      } else if (acc.code.length > 2 && byCode.has(acc.code.slice(0, 2))) {
        acc.parentCode = acc.code.slice(0, 2);
      } else if (acc.code.length > 1 && byCode.has(acc.code.slice(0, 1))) {
        acc.parentCode = acc.code.slice(0, 1);
      } else {
        acc.parentCode = undefined;
      }
    }
  });

  // Compute exact levels from root
  const computeLevel = (acc: AccountItem, visited = new Set<string>()): number => {
    if (!acc.parentCode || !byCode.has(acc.parentCode) || visited.has(acc.code)) {
      return 1;
    }
    visited.add(acc.code);
    return computeLevel(byCode.get(acc.parentCode)!, visited) + 1;
  };

  cloned.forEach((acc) => {
    acc.level = computeLevel(acc);
  });

  // Identify children map
  const childrenMap = new Map<string, AccountItem[]>();
  cloned.forEach((acc) => {
    if (acc.parentCode && byCode.has(acc.parentCode)) {
      const list = childrenMap.get(acc.parentCode) || [];
      list.push(acc);
      childrenMap.set(acc.parentCode, list);
    }
  });

  // Mark isHeader accurately
  cloned.forEach((acc) => {
    const hasKids = (childrenMap.get(acc.code)?.length || 0) > 0;
    acc.isHeader = hasKids;
  });

  // Sort deepest level first for bottom-up rollup
  const byDepthDesc = cloned.toSorted((a, b) => b.level - a.level);
  for (const acc of byDepthDesc) {
    const kids = childrenMap.get(acc.code);
    if (kids && kids.length > 0) {
      let sumOpening = 0;
      let sumDebit = 0;
      let sumCredit = 0;
      let sumBalance = 0;
      for (const child of kids) {
        const sign = child.nature === acc.nature ? 1 : -1;
        sumOpening += (Number(child.openingBalance) || 0) * sign;
        sumDebit += Number(child.currentDebit) || 0;
        sumCredit += Number(child.currentCredit) || 0;
        sumBalance += (Number(child.balance) || 0) * sign;
      }
      acc.openingBalance = Math.round(sumOpening * 100) / 100;
      acc.currentDebit = Math.round(sumDebit * 100) / 100;
      acc.currentCredit = Math.round(sumCredit * 100) / 100;
      acc.balance = Math.round(sumBalance * 100) / 100;
    }
  }

  return sortAccountsHierarchically(cloned);
}

// ─── Complete 4-Level Standard Saudi SOCPA / IFRS Chart of Accounts (Covers All 34 Primary & Extended 314 Classifications) ─────
export const STANDARD_SMACC_COA: Omit<AccountItem, 'id' | 'companyId'>[] = [
  // ═══════════════════════════════════════════════════════════════════════════
  // 1. الأصول (Assets — A-01 .. A-10)
  // ═══════════════════════════════════════════════════════════════════════════
  { code: '1', nameAr: 'الأصول (Assets)', nameEn: 'Assets', category: 'أصول', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 1, balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'A-01', ifrsSubCode: 'A-01-01' },

  // ─── 11. الأصول المتداولة (Current Assets — A-06 .. A-10) ───
  { code: '11', nameAr: 'الأصول المتداولة (Current Assets)', nameEn: 'Current Assets', category: 'أصول', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 2, parentCode: '1', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'A-10', ifrsSubCode: 'A-10-01' },

  // 1101. النقدية بالصناديق والعهد (A-10)
  { code: '1101', nameAr: 'النقدية بالصناديق والخزائن (Cash on Hand & Petty Cash)', nameEn: 'Cash on Hand & Petty Cash', category: 'أصول', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 3, parentCode: '11', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'A-10', ifrsSubCode: 'A-10-01' },
  { code: '110101', nameAr: 'الصندوق الرئيسي - الخزينة المركزية بالرياض', nameEn: 'Main Treasury Cash Box - Riyadh', category: 'أصول', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '1101', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'A-10', ifrsSubCode: 'A-10-01', customFields: { assetLocation: 'الرياض - الإدارة المالية' } },
  { code: '110102', nameAr: 'عهد الفروع النقدية ومراكز الإيواء والاستقدام', nameEn: 'Branches & Shelter Petty Cash', category: 'أصول', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '1101', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'A-10', ifrsSubCode: 'A-10-02', customFields: { assetLocation: 'فروع المملكة' } },

  // 1102. النقدية بالبنوك والمحافظ الرقمية (A-10)
  { code: '1102', nameAr: 'البنوك والحسابات المصرفية الجارية والودائع (Bank Accounts)', nameEn: 'Operating Bank Accounts', category: 'أصول', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 3, parentCode: '11', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'A-10', ifrsSubCode: 'A-10-08' },
  { code: '110201', nameAr: 'مصرف الراجحي - الحساب التشغيلي الرئيسي', nameEn: 'Al Rajhi Bank - Main Operating', category: 'أصول', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '1102', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'A-10', ifrsSubCode: 'A-10-08' },
  { code: '110202', nameAr: 'بنك الرياض - حساب عقود الاستقدام والتشغيل', nameEn: 'Riyad Bank - Recruitment Operations', category: 'أصول', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '1102', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'A-10', ifrsSubCode: 'A-10-08' },
  { code: '110203', nameAr: 'البنك الأهلي السعودي SNB - حساب نقاط البيع ومدى', nameEn: 'SNB Bank - POS & Mada Settlement', category: 'أصول', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '1102', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'A-10', ifrsSubCode: 'A-10-09' },

  // 1103. حسابات الضمان وأمانات منصة مساند (A-07)
  { code: '1103', nameAr: 'حسابات الضمان وأمانات منصة مساند (Musaned Escrow)', nameEn: 'Musaned Escrow & Retention Accounts', category: 'أصول', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 3, parentCode: '11', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'A-07', ifrsSubCode: 'A-07-05' },
  { code: '110301', nameAr: 'مستحقات عقود مساند المعلقة تحت التحصيل (فترة الضمان 90 يوماً)', nameEn: 'Musaned Pending Escrow Receivables', category: 'أصول', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '1103', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'A-07', ifrsSubCode: 'A-07-05' },
  { code: '110302', nameAr: 'أمانات بوابات الدفع الإلكتروني وحسابات التسوية الوسيطة', nameEn: 'Payment Gateway Clearing Receivables', category: 'أصول', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '1103', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'A-07', ifrsSubCode: 'A-07-05' },

  // 1104. الذمم المدينة التجارية وعملاء العقود (A-07)
  { code: '1104', nameAr: 'ذمم العملاء التجارية والمدينون (Trade Receivables — IFRS 15)', nameEn: 'Trade & Contract Receivables', category: 'أصول', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 3, parentCode: '11', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'A-07', ifrsSubCode: 'A-07-01' },
  { code: '110401', nameAr: 'ذمم عملاء عقود الاستقدام الأفراد (B2C)', nameEn: 'Individual Recruitment Customers (B2C)', category: 'أصول', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '1104', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'A-07', ifrsSubCode: 'A-07-01' },
  { code: '110402', nameAr: 'ذمم عملاء قطاع الأعمال وعقود التأجير والتشغيل (B2B)', nameEn: 'Corporate & Leasing Customers (B2B)', category: 'أصول', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '1104', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'A-07', ifrsSubCode: 'A-07-02' },

  // 1105. مخصص الخسائر الائتمانية المتوقعة (A-08 — طبيعة دائنة)
  { code: '1105', nameAr: 'مخصص الخسائر الائتمانية المتوقعة للذمم المدينة (IFRS 9 ECL)', nameEn: 'Allowance for Expected Credit Losses', category: 'أصول', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 3, parentCode: '11', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'A-08', ifrsSubCode: 'A-08-01' },
  { code: '110501', nameAr: 'مخصص الديون المشكوك في تحصيلها - ذمم عملاء تجارية (ECL)', nameEn: 'ECL Allowance - Trade Receivables', category: 'أصول', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '1105', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'A-08', ifrsSubCode: 'A-08-01' },

  // 1106. المخزون ومستلزمات الإيواء والتشغيل (A-06)
  { code: '1106', nameAr: 'المخزون ومستلزمات التشغيل والإيواء (Inventories — IAS 2)', nameEn: 'Operating & Shelter Inventories', category: 'أصول', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 3, parentCode: '11', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'A-06', ifrsSubCode: 'A-06-05' },
  { code: '110601', nameAr: 'مخزون مستلزمات الإعاشة والزي الموحد وحقائب الاستقبال', nameEn: 'Catering, Uniforms & Welcome Kits Inventory', category: 'أصول', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '1106', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'A-06', ifrsSubCode: 'A-06-05' },

  // 1107. المصروفات المدفوعة مقدماً والسلف (A-09)
  { code: '1107', nameAr: 'المصروفات المدفوعة مقدماً والسلف والدفعات للموردين (Prepayments)', nameEn: 'Prepayments & Supplier Advances', category: 'أصول', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 3, parentCode: '11', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'A-09', ifrsSubCode: 'A-09-01' },
  { code: '110701', nameAr: 'إيجارات مقرات وتأمين طبي ورخص مدفوعة مقدماً', nameEn: 'Prepaid Rent, Medical Insurance & Licenses', category: 'أصول', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '1107', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'A-09', ifrsSubCode: 'A-09-01' },
  { code: '110702', nameAr: 'سلف الموظفين والدفعات المقدمة لوكلاء الاستقدام بالخارج', nameEn: 'Staff Advances & Foreign Agent Prepayments', category: 'أصول', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '1107', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'A-09', ifrsSubCode: 'A-09-03' },

  // 1108. ضريبة القيمة المضافة للمدخلات والأطراف ذات العلاقة المدينة (A-09)
  { code: '1108', nameAr: 'ضريبة المدخلات والأرصدة المدينة الأخرى والأطراف الشقيقة (Other Current Assets)', nameEn: 'Input VAT & Due from Related Parties', category: 'أصول', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 3, parentCode: '11', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'A-09', ifrsSubCode: 'A-09-10' },
  { code: '110801', nameAr: 'ضريبة القيمة المضافة للمدخلات القابلة للاسترداد (Input VAT 15%)', nameEn: 'Recoverable Input VAT 15%', category: 'أصول', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '1108', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'A-09', ifrsSubCode: 'A-09-10' },
  { code: '110802', nameAr: 'المستحق من أطراف ذات علاقة وشركات شقيقة - متداول (IAS 24)', nameEn: 'Due from Related Parties - Current', category: 'أصول', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '1108', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'A-09', ifrsSubCode: 'A-09-08' },

  // ─── 12. الأصول غير المتداولة (Non-Current Assets — A-01 .. A-05) ───
  { code: '12', nameAr: 'الأصول غير المتداولة (Non-Current & Fixed Assets)', nameEn: 'Non-Current Assets', category: 'أصول', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 2, parentCode: '1', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'A-01', ifrsSubCode: 'A-01-01' },

  // 1201. الأراضي والمباني والتحسينات الرأسمالية (A-01)
  { code: '1201', nameAr: 'الأراضي والمباني وتحسينات مراكز الإيواء (Land, Buildings & Leasehold)', nameEn: 'Buildings & Leasehold Improvements', category: 'أصول', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 3, parentCode: '12', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'A-01', ifrsSubCode: 'A-01-02' },
  { code: '120101', nameAr: 'مباني وتجهيزات وإنشاءات مراكز الإيواء والاستقبال النموذجية', nameEn: 'Shelter Centers Buildings & Fit-out', category: 'أصول', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '1201', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'A-01', ifrsSubCode: 'A-01-02', customFields: { depreciationRate: '10%', usefulLifeYears: '10', assetLocation: 'مركز الإيواء - الرياض', acquisitionDate: '2023-11-20', salvageValue: '10000' } },

  // 1202. أسطول السيارات والحافلات (A-01-04)
  { code: '1202', nameAr: 'أسطول السيارات وحافلات نقل الكوادر (Vehicles & Fleet — IAS 16)', nameEn: 'Vehicles & Buses Fleet', category: 'أصول', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 3, parentCode: '12', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'A-01', ifrsSubCode: 'A-01-04' },
  { code: '120201', nameAr: 'حافلات وباصات نقل العمالة من المطار ومراكز الإيواء', nameEn: 'Airport & Shelter Transport Buses', category: 'أصول', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '1202', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'A-01', ifrsSubCode: 'A-01-04', customFields: { depreciationRate: '20%', usefulLifeYears: '5', assetLocation: 'الرياض - الحركة والنقل', acquisitionDate: '2024-03-10', salvageValue: '30000' } },
  { code: '120202', nameAr: 'سيارات العمليات والمشرفين والتوصيل الميداني', nameEn: 'Field Operations & Supervisors Vehicles', category: 'أصول', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '1202', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'A-01', ifrsSubCode: 'A-01-04', customFields: { depreciationRate: '20%', usefulLifeYears: '5', assetLocation: 'الفروع التشغيلية', acquisitionDate: '2024-05-15', salvageValue: '15000' } },

  // 1203. الأثاث المكتبي وأجهزة التقنية والخوادم (A-01-05 / A-01-06)
  { code: '1203', nameAr: 'الأثاث المكتبي وأجهزة الحاسب والشبكات (Furniture & IT Hardware)', nameEn: 'Furniture, Fixtures & IT Equipment', category: 'أصول', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 3, parentCode: '12', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'A-01', ifrsSubCode: 'A-01-05' },
  { code: '120301', nameAr: 'أثاث ومفروشات وتجهيزات المكاتب الإدارية والفروع', nameEn: 'Office Furniture & Fixtures', category: 'أصول', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '1203', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'A-01', ifrsSubCode: 'A-01-05', customFields: { depreciationRate: '15%', usefulLifeYears: '7', assetLocation: 'المقر الرئيسي - الرياض', acquisitionDate: '2024-01-10', salvageValue: '5000' } },
  { code: '120302', nameAr: 'أجهزة الحاسب الآلي والخوادم والشبكات وأنظمة البصمة', nameEn: 'Computers, Servers & Network Hardware', category: 'أصول', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '1203', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'A-01', ifrsSubCode: 'A-01-06', customFields: { depreciationRate: '25%', usefulLifeYears: '4', assetLocation: 'تقنية المعلومات', acquisitionDate: '2024-06-01', salvageValue: '5000' } },

  // 1204. مجمع إهلاك العقارات والآلات والمعدات (A-02 — طبيعة دائنة)
  { code: '1204', nameAr: 'مجمع إهلاك الممتلكات والآلات والمعدات (Accumulated Depreciation — IAS 16)', nameEn: 'Accumulated Depreciation - PPE', category: 'أصول', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 3, parentCode: '12', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'A-02', ifrsSubCode: 'A-02-01' },
  { code: '120401', nameAr: 'مجمع إهلاك أسطول السيارات والحافلات', nameEn: 'Accumulated Depreciation - Vehicles Fleet', category: 'أصول', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '1204', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'A-02', ifrsSubCode: 'A-02-03' },
  { code: '120402', nameAr: 'مجمع إهلاك المباني والأثاث وأجهزة التقنية', nameEn: 'Accumulated Depreciation - Furniture & IT', category: 'أصول', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '1204', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'A-02', ifrsSubCode: 'A-02-04' },

  // 1205. الأصول غير الملموسة والشهرة (A-03)
  { code: '1205', nameAr: 'الأصول غير الملموسة وتراخيص الأنظمة (Intangible Assets — IAS 38)', nameEn: 'Intangible Assets & Software Licenses', category: 'أصول', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 3, parentCode: '12', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'A-03', ifrsSubCode: 'A-03-01' },
  { code: '120501', nameAr: 'رخص نظام ERP المحاسبي والمنصات السحابية وقواعد البيانات', nameEn: 'ERP System & Cloud Software Licenses', category: 'أصول', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '1205', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'A-03', ifrsSubCode: 'A-03-01' },

  // 1206. الاستثمارات طويلة الأجل (A-04)
  { code: '1206', nameAr: 'الاستثمارات والأصول المالية غير المتداولة (Long-Term Investments)', nameEn: 'Long-Term Financial Investments', category: 'أصول', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 3, parentCode: '12', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'A-04', ifrsSubCode: 'A-04-04' },
  { code: '120601', nameAr: 'ودائع استثمارية وصكوك مرابحة طويلة الأجل (IFRS 9)', nameEn: 'Long-Term Murabaha & Sukuk Investments', category: 'أصول', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '1206', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'A-04', ifrsSubCode: 'A-04-04' },

  // 1207. أصول حق الاستخدام (A-05)
  { code: '1207', nameAr: 'أصول حق الاستخدام لعقود الإيجار بالصافي (Right-of-Use Assets — IFRS 16)', nameEn: 'Right-of-Use Assets (IFRS 16)', category: 'أصول', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 3, parentCode: '12', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'A-05', ifrsSubCode: 'A-05-01' },
  { code: '120701', nameAr: 'حق استخدام عقود إيجار المقرات الإدارية ومراكز الإيواء (IFRS 16)', nameEn: 'ROU Assets - Head Office & Shelters', category: 'أصول', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '1207', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'A-05', ifrsSubCode: 'A-05-01', customFields: { depreciationRate: '20%', usefulLifeYears: '5', assetLocation: 'فروع الرياض وجدة والدمام', acquisitionDate: '2024-01-01', salvageValue: '0' } },

  // ═══════════════════════════════════════════════════════════════════════════
  // 2. الخصوم والالتزامات (Liabilities — L-01 .. L-09)
  // ═══════════════════════════════════════════════════════════════════════════
  { code: '2', nameAr: 'الخصوم والالتزامات (Liabilities)', nameEn: 'Liabilities', category: 'خصوم', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 1, balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'L-04', ifrsSubCode: 'L-04-01' },

  // ─── 21. الالتزامات المتداولة (Current Liabilities — L-04 .. L-09) ───
  { code: '21', nameAr: 'الالتزامات المتداولة (Current Liabilities)', nameEn: 'Current Liabilities', category: 'خصوم', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 2, parentCode: '2', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'L-04', ifrsSubCode: 'L-04-01' },

  // 2101. الموردون والوكلاء الخارجيون (L-04)
  { code: '2101', nameAr: 'الذمم الدائنة التجارية والوكلاء الخارجيون (Trade & Agency Payables)', nameEn: 'Trade & Foreign Agencies Payables', category: 'خصوم', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 3, parentCode: '21', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'L-04', ifrsSubCode: 'L-04-02' },
  { code: '210101', nameAr: 'مستحقات الوكلاء والمكاتب الدولية المصدرة للعمالة بالخارج', nameEn: 'Foreign Recruitment Agencies Payables', category: 'خصوم', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '2101', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'L-04', ifrsSubCode: 'L-04-02' },
  { code: '210102', nameAr: 'ذمم موردي تذاكر الطيران والإعاشة والتأمين الطبي والفحص', nameEn: 'Airlines, Catering & Medical Suppliers Payables', category: 'خصوم', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '2101', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'L-04', ifrsSubCode: 'L-04-01' },

  // 2102. المصروفات المستحقة وإيرادات العقود المؤجلة (L-05)
  { code: '2102', nameAr: 'المصروفات المستحقة والرواتب وإيرادات العقود المؤجلة (Accruals & Deferred Rev)', nameEn: 'Accrued Expenses & Deferred Contract Revenue', category: 'خصوم', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 3, parentCode: '21', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'L-05', ifrsSubCode: 'L-05-01' },
  { code: '210201', nameAr: 'الرواتب والأجور المستحقة وأمانات التأمينات الاجتماعية (WPS & GOSI)', nameEn: 'Accrued Salaries & GOSI Payable', category: 'خصوم', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '2102', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'L-05', ifrsSubCode: 'L-05-01' },
  { code: '210202', nameAr: 'إيرادات عقود استقدام وتأجير مؤجلة الدفع (التزامات عقود — IFRS 15)', nameEn: 'Deferred Recruitment & Leasing Contract Liabilities', category: 'خصوم', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '2102', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'L-05', ifrsSubCode: 'L-05-02' },

  // 2103. أمانات ضريبة القيمة المضافة للمخرجات (L-05-09)
  { code: '2103', nameAr: 'ضريبة القيمة المضافة المستحقة لهيئة الزكاة والضريبة (VAT Payable)', nameEn: 'ZATCA VAT Output Liability', category: 'خصوم', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 3, parentCode: '21', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'L-05', ifrsSubCode: 'L-05-09' },
  { code: '210301', nameAr: 'ضريبة القيمة المضافة للمخرجات وصافي الإقرار الضريبي (VAT 15%)', nameEn: 'Output VAT 15% & Net VAT Payable', category: 'خصوم', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '2103', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'L-05', ifrsSubCode: 'L-05-09' },

  // 2104. القروض قصيرة الأجل والجزء المتداول من التمويل (L-06)
  { code: '2104', nameAr: 'القروض قصيرة الأجل والجزء المتداول من التمويل والإيجار (Short-Term Debt)', nameEn: 'Short-Term Borrowings & Current Lease Portion', category: 'خصوم', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 3, parentCode: '21', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'L-06', ifrsSubCode: 'L-06-03' },
  { code: '210401', nameAr: 'تسهيلات المرابحة الائتمانية قصيرة الأجل والجزء المتداول للقروض', nameEn: 'Short-Term Murabaha & Current Loan Portion', category: 'خصوم', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '2104', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'L-06', ifrsSubCode: 'L-06-03' },

  // 2105. المخصصات قصيرة الأجل وضمان العقود (L-07)
  { code: '2105', nameAr: 'مخصصات ضمان العقود والبديل والتعويضات (Short-Term Provisions — IAS 37)', nameEn: 'Contract Warranty & Claims Provisions', category: 'خصوم', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 3, parentCode: '21', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'L-07', ifrsSubCode: 'L-07-02' },
  { code: '210501', nameAr: 'مخصص ضمان استبدال العمالة ومطالبات فترة التجربة (90 يوماً)', nameEn: 'Worker Replacement & 90-Day Warranty Provision', category: 'خصوم', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '2105', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'L-07', ifrsSubCode: 'L-07-02' },

  // 2106. مخصص الزكاة الشرعية والضريبة المستحقة (L-08)
  { code: '2106', nameAr: 'مخصص الزكاة الشرعية وضريبة الدخل المستحقة (Zakat Payable — SOCPA)', nameEn: 'Zakat & Tax Payable Provision', category: 'خصوم', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 3, parentCode: '21', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'L-08', ifrsSubCode: 'L-08-01' },
  { code: '210601', nameAr: 'مخصص الزكاة الشرعية المستحقة لهيئة الزكاة والضريبة والجمارك', nameEn: 'ZATCA Zakat Provision Payable', category: 'خصوم', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '2106', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'L-08', ifrsSubCode: 'L-08-01' },

  // 2107. المستحق لأطراف ذات علاقة وجاري الشركاء (L-09)
  { code: '2107', nameAr: 'المستحق لأطراف ذات علاقة وجاري الشركاء الدائن (Related Parties — IAS 24)', nameEn: 'Due to Related Parties & Partners', category: 'خصوم', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 3, parentCode: '21', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'L-09', ifrsSubCode: 'L-09-04' },
  { code: '210701', nameAr: 'جاري الشركاء وأطراف ذات علاقة دائنة - متداول', nameEn: 'Partners Current Account & Related Parties Payable', category: 'خصوم', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '2107', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'L-09', ifrsSubCode: 'L-09-04' },

  // ─── 22. الالتزامات غير المتداولة (Non-Current Liabilities — L-01 .. L-03) ───
  { code: '22', nameAr: 'الالتزامات غير المتداولة (Non-Current Liabilities)', nameEn: 'Non-Current Liabilities', category: 'خصوم', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 2, parentCode: '2', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'L-01', ifrsSubCode: 'L-01-04' },

  // 2201. القروض والتمويل طويل الأجل (L-01)
  { code: '2201', nameAr: 'القروض والتمويل الإسلامي طويل الأجل (Long-Term Financing — IFRS 9)', nameEn: 'Long-Term Murabaha & Bank Financing', category: 'خصوم', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 3, parentCode: '22', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'L-01', ifrsSubCode: 'L-01-04' },
  { code: '220101', nameAr: 'تمويل المرابحة البنكي طويل الأجل لأسطول الحافلات والمقرات', nameEn: 'Al Rajhi Long-Term Fleet & Facility Murabaha', category: 'خصوم', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '2201', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'L-01', ifrsSubCode: 'L-01-04' },

  // 2202. التزامات عقود الإيجار طويلة الأجل (L-02)
  { code: '2202', nameAr: 'التزامات عقود الإيجار طويلة الأجل (Lease Liabilities — IFRS 16)', nameEn: 'Long-Term Lease Liabilities (IFRS 16)', category: 'خصوم', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 3, parentCode: '22', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'L-02', ifrsSubCode: 'L-02-01' },
  { code: '220201', nameAr: 'التزامات عقود إيجار المقرات ومراكز الإيواء غير المتداولة (IFRS 16)', nameEn: 'Non-Current Lease Liabilities - Shelters & Offices', category: 'خصوم', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '2202', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'L-02', ifrsSubCode: 'L-02-01' },

  // 2203. مخصص مكافأة نهاية الخدمة للموظفين (L-03)
  { code: '2203', nameAr: 'مخصص منافع ومكافأة نهاية الخدمة للموظفين (EOSB — IAS 19)', nameEn: 'Employees End of Service Benefits (IAS 19)', category: 'خصوم', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 3, parentCode: '22', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'L-03', ifrsSubCode: 'L-03-01' },
  { code: '220301', nameAr: 'مخصص مكافأة نهاية الخدمة للكادر الإداري والعمليات (تقييم اكتواري IAS 19)', nameEn: 'EOSB Actuarial Provision - Staff & Operations', category: 'خصوم', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '2203', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'L-03', ifrsSubCode: 'L-03-01' },

  // ═══════════════════════════════════════════════════════════════════════════
  // 3. حقوق الملكية والدخل الشامل الآخر (Equity & OCI — E-01 .. E-04, O-01)
  // ═══════════════════════════════════════════════════════════════════════════
  { code: '3', nameAr: 'حقوق الملكية والدخل الشامل (Equity & OCI)', nameEn: 'Equity & OCI', category: 'حقوق ملكية', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 1, balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'E-01', ifrsSubCode: 'E-01-01' },

  // ─── 31. رأس المال والاحتياطيات (Capital & Reserves — E-01, E-02) ───
  { code: '31', nameAr: 'رأس المال والاحتياطيات النظامية (Capital & Reserves)', nameEn: 'Share Capital & Reserves', category: 'حقوق ملكية', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 2, parentCode: '3', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'E-01', ifrsSubCode: 'E-01-01' },
  { code: '3101', nameAr: 'رأس المال المدفوع والمرخص به (Paid-in Capital)', nameEn: 'Issued & Paid-in Capital', category: 'حقوق ملكية', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 3, parentCode: '31', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'E-01', ifrsSubCode: 'E-01-01' },
  { code: '310101', nameAr: 'رأس المال العامل والمدفوع للشركة', nameEn: 'Paid-in Share Capital', category: 'حقوق ملكية', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '3101', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'E-01', ifrsSubCode: 'E-01-01' },

  { code: '3102', nameAr: 'الاحتياطي النظامي والاحتياطيات الاتفاقية (Statutory & General Reserves)', nameEn: 'Statutory & Contractual Reserves', category: 'حقوق ملكية', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 3, parentCode: '31', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'E-02', ifrsSubCode: 'E-02-01' },
  { code: '310201', nameAr: 'الاحتياطي النظامي المكون وفق نظام الشركات (10%)', nameEn: 'Statutory Reserve (Companies Law)', category: 'حقوق ملكية', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '3102', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'E-02', ifrsSubCode: 'E-02-01' },

  // ─── 32. الأرباح المبقاة والتوزيعات والدخل الشامل (Retained Earnings, Dividends & OCI — E-03, E-04, O-01) ───
  { code: '32', nameAr: 'الأرباح المبقاة والتوزيعات والدخل الشامل (Retained Earnings & OCI)', nameEn: 'Retained Earnings, Dividends & OCI', category: 'حقوق ملكية', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 2, parentCode: '3', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'E-03', ifrsSubCode: 'E-03-01' },
  { code: '3201', nameAr: 'الأرباح المبقاة والمدورة من أعوام سابقة (Retained Earnings)', nameEn: 'Retained Earnings', category: 'حقوق ملكية', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 3, parentCode: '32', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'E-03', ifrsSubCode: 'E-03-01' },
  { code: '320101', nameAr: 'الأرباح المبقاة المتراكمة وصافي فائض الدخل المرحل', nameEn: 'Accumulated Retained Earnings', category: 'حقوق ملكية', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '3201', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'E-03', ifrsSubCode: 'E-03-01' },

  { code: '3202', nameAr: 'توزيعات الأرباح المعلنة ومسحوبات الشركاء (Dividends — طبيعة مدينة)', nameEn: 'Dividends & Partner Drawings', category: 'حقوق ملكية', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 3, parentCode: '32', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'E-04', ifrsSubCode: 'E-04-02' },
  { code: '320201', nameAr: 'توزيعات الأرباح النقدية المعتمدة للشركاء والمساهمين', nameEn: 'Declared Cash Dividends to Partners', category: 'حقوق ملكية', nature: 'مدين', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '3202', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'E-04', ifrsSubCode: 'E-04-02' },

  { code: '3203', nameAr: 'الدخل الشامل الآخر وفروق إعادة القياس (Other Comprehensive Income — O-01)', nameEn: 'Other Comprehensive Income (OCI)', category: 'حقوق ملكية', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 3, parentCode: '32', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'O-01', ifrsSubCode: 'O-01-02' },
  { code: '320301', nameAr: 'أرباح وخسائر إعادة قياس منافع نهاية الخدمة الاكتوارية (IAS 19 OCI)', nameEn: 'Actuarial Gains/Losses on EOSB (OCI)', category: 'حقوق ملكية', nature: 'دائن', statementType: 'قائمة المركز المالي (ميزانية)', level: 4, parentCode: '3203', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'O-01', ifrsSubCode: 'O-01-02' },

  // ═══════════════════════════════════════════════════════════════════════════
  // 4. الإيرادات التشغيلية والتمويلية والأخرى (Revenues — R-01, R-05, R-08)
  // ═══════════════════════════════════════════════════════════════════════════
  { code: '4', nameAr: 'الإيرادات التشغيلية والمبيعات والعوائد (Revenues)', nameEn: 'Revenues & Income', category: 'إيرادات', nature: 'دائن', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 1, balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'R-01', ifrsSubCode: 'R-01-01' },

  // ─── 41. الإيرادات التشغيلية الرئيسية (Core Operating Revenues — R-01) ───
  { code: '41', nameAr: 'الإيرادات التشغيلية من العقود مع العملاء (IFRS 15 Operating Revenues)', nameEn: 'Operating Revenues from Contracts', category: 'إيرادات', nature: 'دائن', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 2, parentCode: '4', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'R-01', ifrsSubCode: 'R-01-07' },
  { code: '4101', nameAr: 'إيرادات عقود التوسط والاستقدام عبر منصة مساند (Recruitment Revenues)', nameEn: 'Musaned Recruitment Contract Revenues', category: 'إيرادات', nature: 'دائن', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 3, parentCode: '41', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'R-01', ifrsSubCode: 'R-01-07' },
  { code: '410101', nameAr: 'إيرادات استقدام العمالة المنزلية - عقود مساند للأفراد', nameEn: 'Domestic Worker Recruitment Revenue - Musaned', category: 'إيرادات', nature: 'دائن', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 4, parentCode: '4101', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'R-01', ifrsSubCode: 'R-01-07' },
  { code: '410102', nameAr: 'إيرادات استقدام الكوادر المهنية والطبية لقطاع الأعمال (B2B)', nameEn: 'Corporate & Medical Recruitment Revenue (B2B)', category: 'إيرادات', nature: 'دائن', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 4, parentCode: '4101', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'R-01', ifrsSubCode: 'R-01-01' },

  { code: '4102', nameAr: 'إيرادات عقود التأجير والتشغيل المرن والباقات الشهرية (Leasing & Manpower)', nameEn: 'Flexible Leasing & Manpower Revenues', category: 'إيرادات', nature: 'دائن', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 3, parentCode: '41', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'R-01', ifrsSubCode: 'R-01-15' },
  { code: '410201', nameAr: 'إيرادات باقات التأجير الشهري والسنوي للعمالة المنزلية المقيمة', nameEn: 'Monthly & Annual Resident Worker Leasing Revenue', category: 'إيرادات', nature: 'دائن', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 4, parentCode: '4102', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'R-01', ifrsSubCode: 'R-01-15' },

  { code: '4103', nameAr: 'إيرادات نقل الخدمات والتنازل والوساطة التشغيلية (Transfer & Brokerage)', nameEn: 'Sponsorship Transfer & Brokerage Revenues', category: 'إيرادات', nature: 'دائن', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 3, parentCode: '41', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'R-01', ifrsSubCode: 'R-01-12' },
  { code: '410301', nameAr: 'إيرادات رسوم نقل الخدمات والتنازل والوساطة', nameEn: 'Sponsorship Transfer & Services Brokerage Revenue', category: 'إيرادات', nature: 'دائن', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 4, parentCode: '4103', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'R-01', ifrsSubCode: 'R-01-12' },

  // ─── 42. الإيرادات الأخرى وعوائد التمويل (Other & Finance Income — R-05, R-08) ───
  { code: '42', nameAr: 'الإيرادات الأخرى وعوائد الودائع والتمويل (Other & Finance Income)', nameEn: 'Other Operating & Finance Income', category: 'إيرادات', nature: 'دائن', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 2, parentCode: '4', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'R-05', ifrsSubCode: 'R-05-06' },
  { code: '4201', nameAr: 'إيرادات نقل الكفالة وخدمات الإيواء والإعاشة الأخرى (Other Income — R-05)', nameEn: 'Sponsorship Transfer & Ancillary Income', category: 'إيرادات', nature: 'دائن', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 3, parentCode: '42', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'R-05', ifrsSubCode: 'R-05-06' },
  { code: '420101', nameAr: 'إيرادات رسوم نقل الخدمات وتجديد العقود والخدمات المساندة', nameEn: 'Sponsorship Transfer & Contract Renewal Fees', category: 'إيرادات', nature: 'دائن', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 4, parentCode: '4201', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'R-05', ifrsSubCode: 'R-05-06' },

  { code: '4202', nameAr: 'إيرادات الودائع البنكية وعوائد المرابحة والتمويل (Finance Income — R-08)', nameEn: 'Murabaha Deposit & Finance Income', category: 'إيرادات', nature: 'دائن', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 3, parentCode: '42', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'R-08', ifrsSubCode: 'R-08-01' },
  { code: '420201', nameAr: 'عوائد ودائع المرابحة البنكية والصكوك الاستثمارية', nameEn: 'Islamic Murabaha Time Deposit Returns', category: 'إيرادات', nature: 'دائن', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 4, parentCode: '4202', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'R-08', ifrsSubCode: 'R-08-01' },

  { code: '4209', nameAr: 'فائض ومكاسب تسويات الجرد المخزني والإيرادات المتنوعة (IAS 2)', nameEn: 'Inventory Count Surplus & Adjustments Income', category: 'إيرادات', nature: 'دائن', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 3, parentCode: '42', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'R-05', ifrsSubCode: 'R-05-06' },
  { code: '420901', nameAr: 'فائض ومكاسب تسوية الجرد المخزني (IAS 2)', nameEn: 'Inventory Surplus & Stock Count Gains (IAS 2)', category: 'إيرادات', nature: 'دائن', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 4, parentCode: '4209', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'R-05', ifrsSubCode: 'R-05-06' },

  // ═══════════════════════════════════════════════════════════════════════════
  // 5. المصروفات والتكاليف التشغيلية والتمويلية والزكاة (Expenses — R-02..R-04, R-06, R-07, R-09, R-10)
  // ═══════════════════════════════════════════════════════════════════════════
  { code: '5', nameAr: 'المصروفات والتكاليف التشغيلية والزكاة (Expenses & Zakat)', nameEn: 'Expenses, Finance Costs & Zakat', category: 'مصروفات', nature: 'مدين', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 1, balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'R-02', ifrsSubCode: 'R-02-01' },

  // ─── 51. تكلفة الإيرادات والتشغيل المباشر (Cost of Revenues — R-02) ───
  { code: '51', nameAr: 'تكلفة الإيرادات والتشغيل المباشر (Direct Cost of Revenues — R-02)', nameEn: 'Direct Cost of Revenues', category: 'مصروفات', nature: 'مدين', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 2, parentCode: '5', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'R-02', ifrsSubCode: 'R-02-07' },
  { code: '5101', nameAr: 'تكاليف المكاتب الخارجية والتأشيرات وتذاكر الطيران (Direct Recruitment Costs)', nameEn: 'Foreign Agencies, Visas & Flight Costs', category: 'مصروفات', nature: 'مدين', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 3, parentCode: '51', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'R-02', ifrsSubCode: 'R-02-07' },
  { code: '510101', nameAr: 'عمولات وتكاليف المكاتب والوكالات الخارجية المصدرة للعمالة', nameEn: 'Foreign Agency Recruitment Commissions', category: 'مصروفات', nature: 'مدين', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 4, parentCode: '5101', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'R-02', ifrsSubCode: 'R-02-07' },
  { code: '510102', nameAr: 'رسوم التصديق والتأشيرات وتذاكر الطيران الدولي والاستقبال', nameEn: 'Visa Stamping, International Flights & Reception Costs', category: 'مصروفات', nature: 'مدين', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 4, parentCode: '5101', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'R-02', ifrsSubCode: 'R-02-07' },

  { code: '5102', nameAr: 'تكاليف تشغيل مراكز الإيواء والإعاشة ورواتب العمالة المؤجرة (Shelter & Leasing Cost)', nameEn: 'Shelter Operations & Leased Manpower Costs', category: 'مصروفات', nature: 'مدين', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 3, parentCode: '51', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'R-02', ifrsSubCode: 'R-02-08' },
  { code: '510201', nameAr: 'تكاليف الإعاشة والرعاية الطبية والإقامات والتأمين للعمالة ومراكز الإيواء', nameEn: 'Shelter Catering, Medical Checkups & Iqama Fees', category: 'مصروفات', nature: 'مدين', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 4, parentCode: '5102', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'R-02', ifrsSubCode: 'R-02-08' },

  // ─── 52. مصروفات البيع والتسويق (Selling & Marketing Expenses — R-03) ───
  { code: '52', nameAr: 'مصروفات البيع والتسويق وعمولات المبيعات (Selling & Marketing — R-03)', nameEn: 'Selling & Marketing Expenses', category: 'مصروفات', nature: 'مدين', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 2, parentCode: '5', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'R-03', ifrsSubCode: 'R-03-02' },
  { code: '5201', nameAr: 'حملات التسويق الرقمي وعمولات المسوقين ورسوم المنصات (Marketing & Commissions)', nameEn: 'Digital Campaigns & Sales Commissions', category: 'مصروفات', nature: 'مدين', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 3, parentCode: '52', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'R-03', ifrsSubCode: 'R-03-02' },
  { code: '520101', nameAr: 'عمولات وحوافز فريق المبيعات وخدمة العملاء وتحصيل العقود', nameEn: 'Sales Representatives & Call Center Commissions', category: 'مصروفات', nature: 'مدين', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 4, parentCode: '5201', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'R-03', ifrsSubCode: 'R-03-01' },
  { code: '520102', nameAr: 'إعلانات المنصات الرقمية والحملات الترويجية والعلاقات العامة', nameEn: 'Digital Advertising & Promotional Campaigns', category: 'مصروفات', nature: 'مدين', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 4, parentCode: '5201', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'R-03', ifrsSubCode: 'R-03-02' },

  { code: '5209', nameAr: 'فروقات وتوالف تسويات الجرد المخزني المعتمدة (IAS 2 — R-06)', nameEn: 'Inventory Shortage & Scrap Write-offs (IAS 2)', category: 'مصروفات', nature: 'مدين', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 3, parentCode: '52', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'R-06', ifrsSubCode: 'R-06-05' },
  { code: '520901', nameAr: 'فروقات وعجز تسويات الجرد المخزني (IAS 2)', nameEn: 'Inventory Count Shortage & Variance Expense', category: 'مصروفات', nature: 'مدين', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 4, parentCode: '5209', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'R-06', ifrsSubCode: 'R-06-05' },
  { code: '520902', nameAr: 'مصروف تالف وإتلاف مخزون معتمد (IAS 2)', nameEn: 'Approved Scrap & Damaged Inventory Write-off', category: 'مصروفات', nature: 'مدين', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 4, parentCode: '5209', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'R-06', ifrsSubCode: 'R-06-05' },

  // ─── 53. المصروفات العمومية والإدارية (General & Administrative Expenses — R-04) ───
  { code: '53', nameAr: 'المصروفات العمومية والإدارية (General & Administrative — R-04)', nameEn: 'General & Administrative Expenses', category: 'مصروفات', nature: 'مدين', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 2, parentCode: '5', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'R-04', ifrsSubCode: 'R-04-01' },
  { code: '5301', nameAr: 'رواتب وأجور ومنافع الكادر الإداري والقيادي (Admin Salaries & Benefits)', nameEn: 'Administrative Salaries, Wages & GOSI', category: 'مصروفات', nature: 'مدين', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 3, parentCode: '53', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'R-04', ifrsSubCode: 'R-04-01' },
  { code: '530101', nameAr: 'الرواتب الأساسية وبدلات السكن والنقل للموظفين الإداريين', nameEn: 'Basic Salaries, Housing & Transport Allowances', category: 'مصروفات', nature: 'مدين', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 4, parentCode: '5301', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'R-04', ifrsSubCode: 'R-04-01' },
  { code: '530102', nameAr: 'حصة الشركة في التأمينات الاجتماعية والتأمين الطبي ومكافأة نهاية الخدمة', nameEn: 'Company GOSI, Medical Insurance & EOSB Expense', category: 'مصروفات', nature: 'مدين', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 4, parentCode: '5301', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'R-04', ifrsSubCode: 'R-04-03' },

  { code: '5302', nameAr: 'المصروفات الإدارية والمكتبية والمهنية والتقنية (Office, Legal & IT Expenses)', nameEn: 'Office, Utilities, Legal & Audit Expenses', category: 'مصروفات', nature: 'مدين', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 3, parentCode: '53', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'R-04', ifrsSubCode: 'R-04-08' },
  { code: '530201', nameAr: 'الكهرباء والمياه والاتصالات والإنترنت واشتراكات الأنظمة السحابية', nameEn: 'Utilities, Telecom & Cloud SaaS Subscriptions', category: 'مصروفات', nature: 'مدين', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 4, parentCode: '5302', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'R-04', ifrsSubCode: 'R-04-07' },
  { code: '530202', nameAr: 'أتعاب المراجع القانوني والاستشارات المهنية والرسوم الحكومية والبلدية', nameEn: 'External Audit, Legal Advisory & Gov Fees', category: 'مصروفات', nature: 'مدين', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 4, parentCode: '5302', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'R-04', ifrsSubCode: 'R-04-11' },

  { code: '5303', nameAr: 'عمولات البنوك وبوابات الدفع الإلكتروني وسداد ومدى (Gateway & Bank Fees)', nameEn: 'Bank, SADAD & Payment Gateway Fees', category: 'مصروفات', nature: 'مدين', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 3, parentCode: '53', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'R-04', ifrsSubCode: 'R-04-17' },
  { code: '530301', nameAr: 'عمولات بوابات الدفع الإلكتروني ورسوم سداد ومدى والحوالات البنكية', nameEn: 'Electronic Payment Gateway, MADA & SADAD Fees', category: 'مصروفات', nature: 'مدين', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 4, parentCode: '5303', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'R-04', ifrsSubCode: 'R-04-17' },

  // ─── 54. الإهلاك والإطفاء والخسائر الائتمانية المتوقعة (D&A & ECL — R-04, R-10) ───
  { code: '54', nameAr: 'مصروف الإهلاك والإطفاء والخسائر الائتمانية (D&A & ECL — R-04 / R-10)', nameEn: 'Depreciation, Amortization & ECL Provision', category: 'مصروفات', nature: 'مدين', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 2, parentCode: '5', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'R-10', ifrsSubCode: 'R-10-02' },
  { code: '5401', nameAr: 'مصروف مخصص الخسائر الائتمانية المتوقعة للذمم (ECL Expense — R-04)', nameEn: 'Expected Credit Loss (ECL) Provision Expense', category: 'مصروفات', nature: 'مدين', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 3, parentCode: '54', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'R-04', ifrsSubCode: 'R-04-17' },
  { code: '540101', nameAr: 'مصروف مخصص الديون المشكوك في تحصيلها للفترة (IFRS 9 ECL)', nameEn: 'Period Provision for Expected Credit Losses', category: 'مصروفات', nature: 'مدين', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 4, parentCode: '5401', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'R-04', ifrsSubCode: 'R-04-17' },

  { code: '5402', nameAr: 'مصروف الإهلاك والإطفاء السنوي للأصول وحق الاستخدام (D&A — R-10)', nameEn: 'Depreciation & Amortization Expense', category: 'مصروفات', nature: 'مدين', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 3, parentCode: '54', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'R-10', ifrsSubCode: 'R-10-02' },
  { code: '540201', nameAr: 'مصروف إهلاك السيارات والمباني والأثاث وأجهزة التقنية (IAS 16)', nameEn: 'Depreciation of Vehicles, Furniture & IT', category: 'مصروفات', nature: 'مدين', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 4, parentCode: '5402', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'R-10', ifrsSubCode: 'R-10-02' },
  { code: '540202', nameAr: 'مصروف إهلاك أصول حق الاستخدام وإطفاء الأنظمة (IFRS 16 / IAS 38)', nameEn: 'Amortization of ROU Assets & Software', category: 'مصروفات', nature: 'مدين', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 4, parentCode: '5402', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'R-10', ifrsSubCode: 'R-10-05' },

  // ─── 55. تكاليف التمويل والمصروفات الأخرى والزكاة (Finance Costs, Other Expenses & Zakat — R-06, R-07, R-09) ───
  { code: '55', nameAr: 'تكاليف التمويل والمصروفات الأخرى والزكاة الشرعية (Finance, Other & Zakat)', nameEn: 'Finance Costs, Other Expenses & Zakat', category: 'مصروفات', nature: 'مدين', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 2, parentCode: '5', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'R-07', ifrsSubCode: 'R-07-01' },
  { code: '5501', nameAr: 'المصروفات غير التشغيلية والغرامات والتسويات الأخرى (Other Expenses — R-06)', nameEn: 'Other Non-Operating Expenses', category: 'مصروفات', nature: 'مدين', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 3, parentCode: '55', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'R-06', ifrsSubCode: 'R-06-05' },
  { code: '550101', nameAr: 'مصروفات غير تشغيلية وتسويات عقود وتعويضات متنوعة', nameEn: 'Miscellaneous Non-Operating & Settlement Expenses', category: 'مصروفات', nature: 'مدين', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 4, parentCode: '5501', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'R-06', ifrsSubCode: 'R-06-05' },

  { code: '5502', nameAr: 'تكاليف التمويل وفوائد المرابحة وعقود الإيجار والعمولات البنكية (Finance Costs — R-07)', nameEn: 'Murabaha, Lease Finance Costs & Bank Charges', category: 'مصروفات', nature: 'مدين', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 3, parentCode: '55', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'R-07', ifrsSubCode: 'R-07-01' },
  { code: '550201', nameAr: 'أعباء تمويل المرابحة البنكية وفوائد التزامات عقود الإيجار والعمولات المصرفية', nameEn: 'Murabaha Profit Charges, Lease Interest & POS Fees', category: 'مصروفات', nature: 'مدين', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 4, parentCode: '5502', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'R-07', ifrsSubCode: 'R-07-01' },

  { code: '5503', nameAr: 'مصروف الزكاة الشرعية وضريبة الدخل للفترة (Zakat & Income Tax — R-09)', nameEn: 'Zakat & Income Tax Expense', category: 'مصروفات', nature: 'مدين', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 3, parentCode: '55', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: true, ifrsCode: 'R-09', ifrsSubCode: 'R-09-01' },
  { code: '550301', nameAr: 'مصروف الزكاة الشرعية المقدر عن السنة المالية (بنسبة 2.5% من الوعاء)', nameEn: 'Annual Zakat Provision Expense (2.5%)', category: 'مصروفات', nature: 'مدين', statementType: 'قائمة الدخل (أرباح وخسائر)', level: 4, parentCode: '5503', balance: 0, openingBalance: 0, currentDebit: 0, currentCredit: 0, currency: 'SAR', isActive: true, isHeader: false, ifrsCode: 'R-09', ifrsSubCode: 'R-09-01' },
];

const STORAGE_KEY_PREFIX = 'ALSULAIM_COA_V7_';
const CUSTOM_FIELDS_KEY_PREFIX = 'ALSULAIM_COA_FIELDS_V1_';

// Pure Commercial & Trade COA Overrides for Standalone KAS Company (`شركة كاس للتجارة والمنافسات`) — Zero Recruitment References
const KAS_TRADE_ACCOUNT_OVERRIDES: Record<string, { nameAr: string; nameEn: string; ifrsSubCode?: string }> = {
  '110102': { nameAr: 'عهد المعارض التجارية وقطاع الأميال والمستودعات', nameEn: 'Showrooms, Imal & Warehouses Petty Cash' },
  '110202': { nameAr: 'بنك الرياض - حساب التجارة والمنافسات الحكومية', nameEn: 'Riyad Bank - Commercial & Tenders Account' },
  '1103': { nameAr: 'الضمانات البنكية ومحتجزات مشاريع منصة اعتماد (Etimad Retentions)', nameEn: 'Bank Guarantees & Etimad Project Retentions', ifrsSubCode: 'A-07-01' },
  '110301': { nameAr: 'خطابات الضمان البنكي الابتدائي والنهائي ومستخلصات اعتماد', nameEn: 'Bid & Performance Bank Guarantees - Etimad', ifrsSubCode: 'A-07-01' },
  '110401': { nameAr: 'ذمم عملاء المعارض التجارية ومبيعات التجزئة', nameEn: 'Commercial Showrooms & Retail Receivables' },
  '110402': { nameAr: 'ذمم عملاء قطاع الأميال والجهات الحكومية والشركات (B2B/B2G)', nameEn: 'Imal Division & B2B/B2G Trade Receivables' },
  '1106': { nameAr: 'المخزون السلعي وبضائع المعارض والمستودعات (Trade Inventories — IAS 2)', nameEn: 'Commercial Merchandise & Warehouse Inventories', ifrsSubCode: 'A-06-01' },
  '110601': { nameAr: 'مخزون البضائع التجارية والتجهيزات ومواد التوريد بالمستودعات', nameEn: 'Merchandise, Supplies & Tender Goods Inventory', ifrsSubCode: 'A-06-01' },
  '110702': { nameAr: 'سلف الموظفين والدفعات المقدمة للمصانع والموردين التجاريين', nameEn: 'Staff Advances & Commercial Supplier Prepayments' },
  '1201': { nameAr: 'الأراضي والمباني وتجهيزات المعارض والمستودعات التجارية', nameEn: 'Buildings, Showrooms & Warehouses Fit-out' },
  '120101': { nameAr: 'مباني وتجهيزات المعارض التجارية ومستودعات كاس المركزية', nameEn: 'KAS Showrooms & Central Warehouses Fit-out' },
  '1202': { nameAr: 'أسطول شاحنات التوزيع وسيارات النقل التجاري (Logistics Fleet — IAS 16)', nameEn: 'Commercial Distribution & Logistics Fleet' },
  '120201': { nameAr: 'شاحنات ومركبات التوزيع اللوجستي وتوريد المشاريع', nameEn: 'Commercial Delivery Trucks & Supply Vans' },
  '120701': { nameAr: 'حق استخدام عقود إيجار المعارض التجارية والمستودعات (IFRS 16)', nameEn: 'ROU Assets - Commercial Showrooms & Warehouses' },
  '2101': { nameAr: 'الذمم الدائنة لموردي البضائع والمصانع والتوريدات (Trade Payables)', nameEn: 'Commercial Suppliers & Manufacturers Payables', ifrsSubCode: 'L-04-01' },
  '210101': { nameAr: 'مستحقات المصانع والموردين المعتمدين للبضائع والمنافسات', nameEn: 'Approved Merchandise & Tender Suppliers Payables', ifrsSubCode: 'L-04-01' },
  '210102': { nameAr: 'ذمم موردي الشحن اللوجستي والتغليف والخدمات اللوجستية', nameEn: 'Freight, Packaging & Logistics Suppliers Payables', ifrsSubCode: 'L-04-01' },
  '210202': { nameAr: 'دفعات مقدمة من عملاء التوريدات وعقود الأميال التجارية (IFRS 15)', nameEn: 'Unearned Commercial & Supply Contract Revenue' },
  '2105': { nameAr: 'مخصصات ضمان جودة البضائع وصيانة المشاريع التجارية (IAS 37)', nameEn: 'Product Warranty & Commercial Maintenance Provisions' },
  '210501': { nameAr: 'مخصص ضمان الأجهزة والتوريدات التجارية ما بعد البيع', nameEn: 'Post-Sale Commercial Goods Warranty Provision' },
  '220201': { nameAr: 'التزامات عقود إيجار المعارض والمستودعات غير المتداولة (IFRS 16)', nameEn: 'Non-Current Lease Liabilities - Showrooms & Warehouses' },
  '4101': { nameAr: 'إيرادات مبيعات المعارض التجارية وقطاع الأميال (Commercial Sales)', nameEn: 'Showrooms & Imal Commercial Sales Revenues', ifrsSubCode: 'R-01-01' },
  '410101': { nameAr: 'مبيعات المعارض التجارية والسلع والأجهزة (نقاط البيع والفواتير)', nameEn: 'Commercial Showroom & Merchandise Sales', ifrsSubCode: 'R-01-01' },
  '410102': { nameAr: 'إيرادات عقود وتوريدات قطاع الأميال التجاري لقطاع الأعمال (B2B)', nameEn: 'Imal Division B2B Commercial Supply Revenues', ifrsSubCode: 'R-01-01' },
  '4102': { nameAr: 'إيرادات عقود المنافسات والتوريدات الحكومية عبر منصة اعتماد (Etimad)', nameEn: 'Government Tenders & Etimad Supply Revenues', ifrsSubCode: 'R-01-01' },
  '410201': { nameAr: 'إيرادات مستخلصات وأوامر توريد مشاريع المنافسات الحكومية', nameEn: 'Approved Etimad Tender & Project Billing Revenues', ifrsSubCode: 'R-01-01' },
  '4103': { nameAr: 'إيرادات عقود الخدمات التجارية وخدمات ما بعد البيع والضمان', nameEn: 'Commercial Services & After-Sales Support Revenues', ifrsSubCode: 'R-01-01' },
  '410301': { nameAr: 'إيرادات رسوم عقود التشغيل التجاري وخدمات الصيانة المعتمدة', nameEn: 'Commercial Service Contracts & Support Fees', ifrsSubCode: 'R-01-01' },
  '4201': { nameAr: 'إيرادات خدمات التوزيع اللوجستي والتركيب والصيانة التجارية', nameEn: 'Commercial Logistics, Installation & Maintenance Income' },
  '420101': { nameAr: 'إيرادات خدمات التركيب والتشغيل الفني وعقود الصيانة السنوية', nameEn: 'Installation & Annual Maintenance Contract Fees' },
  '5101': { nameAr: 'تكلفة البضاعة المباعة ومشتريات التوريدات التجارية (COGS — IAS 2)', nameEn: 'Cost of Goods Sold & Commercial Supplies (COGS)', ifrsSubCode: 'R-02-01' },
  '510101': { nameAr: 'تكلفة شراء البضائع والأجهزة والمواد الموردة للمعارض والمشاريع', nameEn: 'Merchandise & Project Goods Purchase Cost', ifrsSubCode: 'R-02-01' },
  '510102': { nameAr: 'تكاليف الشحن الجمركي والنقل اللوجستي ورسوم كراسات المنافسات', nameEn: 'Customs, Freight & Etimad Tender Booklet Fees', ifrsSubCode: 'R-02-01' },
  '5102': { nameAr: 'تكاليف تشغيل المستودعات والمعارض التجارية والتغليف', nameEn: 'Warehouse & Commercial Showroom Operating Costs', ifrsSubCode: 'R-02-01' },
  '510201': { nameAr: 'مصاريف التخزين والمناولة والتغليف وتشغيل المعارض التجارية', nameEn: 'Storage, Handling & Showroom Operations Expense', ifrsSubCode: 'R-02-01' },
};

function applyCompanyAccountOverrides<T extends Partial<AccountItem> & { code: string }>(acc: T, norm: CompanyId): T {
  if (norm !== 'KAS') return acc;
  const ov = KAS_TRADE_ACCOUNT_OVERRIDES[acc.code];
  if (!ov) return acc;
  return {
    ...acc,
    nameAr: ov.nameAr,
    nameEn: ov.nameEn,
    ifrsSubCode: ov.ifrsSubCode || acc.ifrsSubCode,
  };
}

function roundCoa2(val: number): number {
  return Math.round((Number(val) || 0) * 100) / 100;
}

const DEDICATED_GENERAL_LEAF_BY_PREFIX: Record<string, string> = {
  '11': '110701',
  '12': '120301',
  '21': '210201',
  '22': '220301',
  '31': '310101',
  '32': '320101',
  '41': '410101',
  '42': '420101',
  '51': '510201',
  '52': '520102',
  '53': '530201',
  '54': '540201',
  '55': '550101',
  '1': '110701',
  '2': '210201',
  '3': '320101',
  '4': '420101',
  '5': '530201',
};

function findTargetLeafAccount(
  accounts: AccountItem[],
  rawCode: string,
  accountName = '',
  warnOnFallback = false
): AccountItem | undefined {
  const cleanRaw = String(rawCode || '').trim();
  const mappedCode = resolveLegacyGlAccountCode(cleanRaw, accountName);
  if (!mappedCode) return undefined;

  let targetLeaf = accounts.find((a) => !a.isHeader && a.code === mappedCode);
  if (!targetLeaf && cleanRaw !== mappedCode) {
    targetLeaf = accounts.find((a) => !a.isHeader && a.code === cleanRaw);
  }
  if (!targetLeaf && mappedCode.length >= 4) {
    targetLeaf = accounts.find((a) => !a.isHeader && a.code.startsWith(mappedCode));
  }
  if (!targetLeaf && mappedCode.length >= 4) {
    targetLeaf = accounts.find((a) => !a.isHeader && a.code.startsWith(mappedCode.slice(0, 4)));
  }
  if (!targetLeaf && mappedCode.length >= 2) {
    const dedicated2 = DEDICATED_GENERAL_LEAF_BY_PREFIX[mappedCode.slice(0, 2)];
    if (dedicated2) {
      targetLeaf = accounts.find((a) => !a.isHeader && a.code === dedicated2);
    }
    if (!targetLeaf) {
      targetLeaf = accounts.find((a) => !a.isHeader && a.code.startsWith(mappedCode.slice(0, 2)));
    }
    if (warnOnFallback && targetLeaf) {
      console.warn(
        `[chartOfAccountsService] Unmapped GL code "${cleanRaw}" (mapped "${mappedCode}") routed to dedicated group leaf "${targetLeaf.code}".`
      );
    }
  }
  if (!targetLeaf && mappedCode.length >= 1) {
    const dedicated1 = DEDICATED_GENERAL_LEAF_BY_PREFIX[mappedCode[0]];
    if (dedicated1) {
      targetLeaf = accounts.find((a) => !a.isHeader && a.code === dedicated1);
    }
    if (warnOnFallback) {
      console.warn(
        `[chartOfAccountsService] Unknown GL code "${cleanRaw}" routed to general suspense leaf "${targetLeaf?.code || 'NONE'}".`
      );
    }
  }
  return targetLeaf;
}

export const chartOfAccountsService = {
  /**
   * Resolve any 4/5/6-digit operational or legacy GL account code to its canonical 6-digit Level-4 leaf code
   */
  resolveAccountCode(companyId: CompanyId | string, rawCode: string, accountName = ''): string {
    const cleanRaw = String(rawCode || '').trim();
    if (!cleanRaw) return cleanRaw;
    const norm = normalizeAccountingCompanyId(companyId);
    const targetCompany = norm === 'all' ? 'SAF' : norm;
    const accounts = this.getAccountsByCompany(targetCompany);
    const leaf = findTargetLeafAccount(accounts, cleanRaw, accountName, false);
    return leaf ? leaf.code : resolveLegacyGlAccountCode(cleanRaw, accountName);
  },

  /**
   * Get all accounts for a specific company or entire group (sorted & rolled up)
   */
  getAccountsByCompany(companyId: CompanyId | string): AccountItem[] {
    const norm = normalizeAccountingCompanyId(companyId);
    if (norm === 'all') {
      const aggregatedByCode = new Map<string, AccountItem>();
      for (const cid of COA_ENTITY_IDS) {
        const entAccounts = this.getAccountsByCompany(cid);
        for (const acc of entAccounts) {
          const existing = aggregatedByCode.get(acc.code);
          if (!existing) {
            const baseTemplate =
              cid === 'SAF'
                ? acc
                : STANDARD_SMACC_COA.find((s) => s.code === acc.code) || acc;
            aggregatedByCode.set(acc.code, {
              ...acc,
              nameAr: baseTemplate.nameAr,
              nameEn: baseTemplate.nameEn,
              ifrsCode: baseTemplate.ifrsCode || acc.ifrsCode,
              ifrsSubCode: baseTemplate.ifrsSubCode || acc.ifrsSubCode,
              id: `all-${acc.code}`,
              companyId: 'all',
              openingBalance: acc.isHeader ? 0 : roundCoa2(acc.openingBalance),
              currentDebit: acc.isHeader ? 0 : roundCoa2(acc.currentDebit),
              currentCredit: acc.isHeader ? 0 : roundCoa2(acc.currentCredit),
              balance: acc.isHeader ? 0 : roundCoa2(acc.balance),
            });
          } else if (!acc.isHeader) {
            const sign = acc.nature === existing.nature ? 1 : -1;
            existing.openingBalance = roundCoa2(existing.openingBalance + (Number(acc.openingBalance) || 0) * sign);
            existing.currentDebit = roundCoa2(existing.currentDebit + (Number(acc.currentDebit) || 0));
            existing.currentCredit = roundCoa2(existing.currentCredit + (Number(acc.currentCredit) || 0));
            existing.balance = roundCoa2(existing.balance + (Number(acc.balance) || 0) * sign);
          }
        }
      }
      return recalculateHierarchyRollups(Array.from(aggregatedByCode.values()));
    }

    const key = `${STORAGE_KEY_PREFIX}${norm}`;
    const stored = erpIndexedStorage.getSync<AccountItem[] | null>(key, null);
    if (Array.isArray(stored) && stored.length > 0) {
      return recalculateHierarchyRollups(stored.map((a) => applyCompanyAccountOverrides(a, norm)));
    }

    return this.resetToStandardTree(norm);
  },

  /**
   * Save entire account list for a company (automatically sorted & rolled up)
   */
  saveAccountsForCompany(companyId: CompanyId | string, accounts: AccountItem[]): AccountItem[] {
    const norm = normalizeAccountingCompanyId(companyId);
    const target = norm === 'all' ? 'SAF' : norm;
    const organized = recalculateHierarchyRollups(accounts.map((a) => applyCompanyAccountOverrides(a, target)));
    erpIndexedStorage.setSync(`${STORAGE_KEY_PREFIX}${target}`, organized);
    return organized;
  },

  /**
   * Reset to the full 4-level standard Saudi SOCPA / IFRS tree
   */
  resetToStandardTree(companyId: CompanyId | string): AccountItem[] {
    const norm = normalizeAccountingCompanyId(companyId);
    if (norm === 'all') {
      for (const cid of COA_ENTITY_IDS) {
        this.resetToStandardTree(cid);
      }
      return this.getAccountsByCompany('all');
    }
    const seeded: AccountItem[] = STANDARD_SMACC_COA.map((item, idx) =>
      enrichAccountWithIfrsClassification(
        applyCompanyAccountOverrides(
          {
            ...item,
            id: `${norm.toLowerCase()}-${item.code}-${idx}`,
            companyId: norm,
          },
          norm
        )
      )
    );
    return this.saveAccountsForCompany(norm, seeded);
  },

  /**
   * Organize tree, add any missing standard accounts/levels without losing custom accounts,
   * fix hierarchy links, and recalculate all parent rollups.
   */
  syncAndCompleteMissingAccounts(companyId: CompanyId | string): {
    accounts: AccountItem[];
    addedCount: number;
  } {
    const norm = normalizeAccountingCompanyId(companyId);
    const target = norm === 'all' ? 'SAF' : norm;
    const current = this.getAccountsByCompany(target);
    const existingCodes = new Set(current.map((a) => a.code));
    let addedCount = 0;
    const merged = [...current];

    STANDARD_SMACC_COA.forEach((stdAcc, idx) => {
      if (!existingCodes.has(stdAcc.code)) {
        merged.push(
          enrichAccountWithIfrsClassification(
            applyCompanyAccountOverrides(
              {
                ...stdAcc,
                id: `${target.toLowerCase()}-${stdAcc.code}-sync-${idx}`,
                companyId: target,
              },
              target
            )
          )
        );
        existingCodes.add(stdAcc.code);
        addedCount++;
      }
    });

    const organized = this.saveAccountsForCompany(target, merged);
    return { accounts: organized, addedCount };
  },

  /**
   * Sync leaf balances in the COA tree with the live 211-account Trial Balance
   * matching by ifrsSubCode first (falling back to ifrsCode) with exact final-leaf remainder assignment (0.00 drift).
   */
  syncBalancesFromTrialBalance(
    companyId: CompanyId | string,
    tbRows?: ComputedTrialBalanceRow[]
  ): AccountItem[] {
    const norm = normalizeAccountingCompanyId(companyId);
    const targetCompany = norm === 'all' ? 'SAF' : norm;
    const effectiveRows: ComputedTrialBalanceRow[] =
      Array.isArray(tbRows) && tbRows.length > 0
        ? tbRows
        : computeIfrsEngine(
            ifrsFinancialEngineService.getTrialBalance(targetCompany),
            ifrsFinancialEngineService.getSettings(targetCompany)
          ).rows;
    const current = this.syncAndCompleteMissingAccounts(targetCompany).accounts;
    const leafAccounts = current.filter((a) => !a.isHeader);

    const priorWeights = new Map<string, number>();
    for (const leaf of leafAccounts) {
      priorWeights.set(leaf.code, Math.max(1, Math.abs(Number(leaf.balance) || 0)));
      leaf.openingBalance = 0;
      leaf.currentDebit = 0;
      leaf.currentCredit = 0;
      leaf.balance = 0;
    }

    const isPrimaryDebitNature = (pCode: string): boolean => {
      if (pCode.startsWith('A-') && pCode !== 'A-02' && pCode !== 'A-08') return true;
      if (pCode === 'E-04') return true;
      if (pCode.startsWith('R-') && pCode !== 'R-01' && pCode !== 'R-05' && pCode !== 'R-08') return true;
      return false;
    };

    const leavesByPrimary = new Map<string, AccountItem[]>();
    for (const leaf of leafAccounts) {
      const pCode = leaf.ifrsCode || 'A-10';
      const arr = leavesByPrimary.get(pCode) || [];
      arr.push(leaf);
      leavesByPrimary.set(pCode, arr);
    }

    const rowsByPrimary = new Map<string, ComputedTrialBalanceRow[]>();
    for (const r of effectiveRows) {
      if (!r.approvedCode) continue;
      const arr = rowsByPrimary.get(r.approvedCode) || [];
      arr.push(r);
      rowsByPrimary.set(r.approvedCode, arr);
    }

    const distributeBucketAdditively = (
      leaves: AccountItem[],
      bucket: { openNet: number; debit: number; credit: number; closeNet: number },
      bucketIsDebitNature: boolean
    ) => {
      if (leaves.length === 0) return;
      const targetOpen = roundCoa2(bucket.openNet);
      const targetDebit = roundCoa2(bucket.debit);
      const targetCredit = roundCoa2(bucket.credit);
      const targetClose = roundCoa2(bucket.closeNet);
      if (targetOpen === 0 && targetDebit === 0 && targetCredit === 0 && targetClose === 0) {
        return;
      }

      const totalWeight = leaves.reduce((s, l) => s + (priorWeights.get(l.code) || 1), 0);
      let allocOpen = 0;
      let allocDebit = 0;
      let allocCredit = 0;
      let allocClose = 0;

      leaves.forEach((leaf, idx) => {
        const isLast = idx === leaves.length - 1;
        const w = totalWeight > 0 ? (priorWeights.get(leaf.code) || 1) / totalWeight : 1 / leaves.length;
        const shareOpen = isLast ? roundCoa2(targetOpen - allocOpen) : roundCoa2(targetOpen * w);
        const shareDebit = isLast ? roundCoa2(targetDebit - allocDebit) : roundCoa2(targetDebit * w);
        const shareCredit = isLast ? roundCoa2(targetCredit - allocCredit) : roundCoa2(targetCredit * w);
        const shareClose = isLast ? roundCoa2(targetClose - allocClose) : roundCoa2(targetClose * w);

        allocOpen = roundCoa2(allocOpen + shareOpen);
        allocDebit = roundCoa2(allocDebit + shareDebit);
        allocCredit = roundCoa2(allocCredit + shareCredit);
        allocClose = roundCoa2(allocClose + shareClose);

        const leafIsDebit = leaf.nature === 'مدين';
        const sign = leafIsDebit === bucketIsDebitNature ? 1 : -1;
        leaf.openingBalance = roundCoa2(leaf.openingBalance + shareOpen * sign);
        leaf.currentDebit = roundCoa2(leaf.currentDebit + shareDebit);
        leaf.currentCredit = roundCoa2(leaf.currentCredit + shareCredit);
        leaf.balance = roundCoa2(leaf.balance + shareClose * sign);
      });
    };

    leavesByPrimary.forEach((pLeaves, pCode) => {
      const pRows = rowsByPrimary.get(pCode);
      if (!pRows || pRows.length === 0 || pLeaves.length === 0) return;

      const debitNature = isPrimaryDebitNature(pCode);
      const leavesBySub = new Map<string, AccountItem[]>();
      for (const l of pLeaves) {
        if (l.ifrsSubCode) {
          const list = leavesBySub.get(l.ifrsSubCode) || [];
          list.push(l);
          leavesBySub.set(l.ifrsSubCode, list);
        }
      }

      const subBuckets = new Map<string, { openNet: number; debit: number; credit: number; closeNet: number }>();
      const fallbackBucket = { openNet: 0, debit: 0, credit: 0, closeNet: 0 };

      for (const r of pRows) {
        const openVal = debitNature
          ? (Number(r.openingDebit) || 0) - (Number(r.openingCredit) || 0)
          : (Number(r.openingCredit) || 0) - (Number(r.openingDebit) || 0);
        const closeVal = debitNature
          ? (Number(r.closingDebit) || 0) - (Number(r.closingCredit) || 0)
          : (Number(r.closingCredit) || 0) - (Number(r.closingDebit) || 0);
        const subKey = r.approvedSubCode && leavesBySub.has(r.approvedSubCode) ? r.approvedSubCode : '';
        if (subKey) {
          const prev = subBuckets.get(subKey) || { openNet: 0, debit: 0, credit: 0, closeNet: 0 };
          prev.openNet += openVal;
          prev.debit += Number(r.periodDebit) || 0;
          prev.credit += Number(r.periodCredit) || 0;
          prev.closeNet += closeVal;
          subBuckets.set(subKey, prev);
        } else {
          fallbackBucket.openNet += openVal;
          fallbackBucket.debit += Number(r.periodDebit) || 0;
          fallbackBucket.credit += Number(r.periodCredit) || 0;
          fallbackBucket.closeNet += closeVal;
        }
      }

      const matchedSubCodes = new Set<string>();
      subBuckets.forEach((bucket, subCode) => {
        const subLeaves = leavesBySub.get(subCode) || [];
        if (subLeaves.length > 0) {
          matchedSubCodes.add(subCode);
          distributeBucketAdditively(subLeaves, bucket, debitNature);
        }
      });

      const unmatchedLeaves = pLeaves.filter((l) => !l.ifrsSubCode || !matchedSubCodes.has(l.ifrsSubCode));
      const fallbackTargetLeaves = unmatchedLeaves.length > 0 ? unmatchedLeaves : pLeaves;
      distributeBucketAdditively(fallbackTargetLeaves, fallbackBucket, debitNature);
    });

    return this.saveAccountsForCompany(targetCompany, current);
  },

  /**
   * Get custom field definitions for Assets and expandable sections
   */
  getCustomFieldDefinitions(companyId: CompanyId | string): CustomFieldDefinition[] {
    const norm = normalizeAccountingCompanyId(companyId);
    try {
      const raw = localStorage.getItem(`${CUSTOM_FIELDS_KEY_PREFIX}${norm}`);
      if (raw) return JSON.parse(raw);
    } catch (e) {
      // ignore
    }
    return DEFAULT_CUSTOM_ASSET_FIELDS;
  },

  /**
   * Save custom field definitions
   */
  saveCustomFieldDefinitions(companyId: CompanyId | string, defs: CustomFieldDefinition[]): void {
    const norm = normalizeAccountingCompanyId(companyId);
    try {
      localStorage.setItem(`${CUSTOM_FIELDS_KEY_PREFIX}${norm}`, JSON.stringify(defs));
    } catch (e) {
      // ignore
    }
  },

  /**
   * Build hierarchical tree node list from flat accounts
   */
  buildTree(accounts: AccountItem[]): AccountTreeNode[] {
    const sorted = recalculateHierarchyRollups(accounts);
    const map: Record<string, AccountTreeNode> = {};
    const roots: AccountTreeNode[] = [];

    sorted.forEach((acc) => {
      map[acc.code] = { ...acc, children: [] };
    });

    sorted.forEach((acc) => {
      const node = map[acc.code];
      if (acc.parentCode && map[acc.parentCode]) {
        map[acc.parentCode].children = map[acc.parentCode].children || [];
        map[acc.parentCode].children!.push(node);
      } else {
        roots.push(node);
      }
    });

    return roots;
  },

  /**
   * Add a new account node and persist to storage
   */
  addAccount(
    companyId: CompanyId | string,
    newAcc: Omit<AccountItem, 'id' | 'companyId' | 'currentDebit' | 'currentCredit' | 'balance'> & {
      currentDebit?: number;
      currentCredit?: number;
      balance?: number;
    }
  ): AccountItem {
    const norm = normalizeAccountingCompanyId(companyId);
    const target = norm === 'all' ? 'SAF' : norm;
    const current = this.getAccountsByCompany(target);

    if (current.some((a) => a.code === newAcc.code)) {
      throw new Error(`كود الحساب (${newAcc.code}) مسجل مسبقاً في الدليل المحاسبي.`);
    }

    const opBal = Number(newAcc.openingBalance) || 0;
    const curDeb = Number(newAcc.currentDebit) || 0;
    const curCred = Number(newAcc.currentCredit) || 0;
    const computedBal =
      newAcc.balance !== undefined
        ? Number(newAcc.balance)
        : newAcc.nature === 'مدين'
        ? opBal + curDeb - curCred
        : opBal + curCred - curDeb;

    const created: AccountItem = enrichAccountWithIfrsClassification({
      ...newAcc,
      id: `${target.toLowerCase()}-${newAcc.code}-${Date.now()}`,
      companyId: target,
      openingBalance: opBal,
      currentDebit: curDeb,
      currentCredit: curCred,
      balance: computedBal,
    });

    const updated = [...current, created];
    this.saveAccountsForCompany(target, updated);
    return created;
  },

  /**
   * Update an existing account (supports updating leaf or distributing header balance edit)
   */
  updateAccount(companyId: CompanyId, code: string, updates: Partial<AccountItem>): AccountItem {
    const current = this.getAccountsByCompany(companyId);
    const index = current.findIndex((a) => a.code === code);
    if (index === -1) {
      throw new Error(`الحساب (${code}) غير موجود.`);
    }

    const existing = current[index];
    const next = enrichAccountWithIfrsClassification({ ...existing, ...updates });

    // If user edited balance directly on a header account, adjust its first child or create a child so rollup matches
    const children = current.filter((a) => a.parentCode === code);
    if (updates.balance !== undefined && children.length > 0) {
      const delta = Number(updates.balance) - Number(existing.balance);
      if (Math.abs(delta) > 0.01) {
        const firstLeaf = current.find((a) => a.code.startsWith(code) && !a.isHeader);
        if (firstLeaf) {
          const sign = firstLeaf.nature === existing.nature ? 1 : -1;
          firstLeaf.balance = (Number(firstLeaf.balance) || 0) + delta * sign;
          firstLeaf.openingBalance = (Number(firstLeaf.openingBalance) || 0) + delta * sign;
        }
      }
    } else if (
      updates.openingBalance !== undefined ||
      updates.currentDebit !== undefined ||
      updates.currentCredit !== undefined
    ) {
      if (updates.balance === undefined) {
        const op = Number(next.openingBalance) || 0;
        const deb = Number(next.currentDebit) || 0;
        const cred = Number(next.currentCredit) || 0;
        next.balance = next.nature === 'مدين' ? op + deb - cred : op + cred - deb;
      }
    }

    current[index] = next;
    const saved = this.saveAccountsForCompany(companyId, current);
    return saved.find((a) => a.code === next.code) || next;
  },

  /**
   * Delete account if it has no children
   */
  deleteAccount(companyId: CompanyId, code: string): boolean {
    const current = this.getAccountsByCompany(companyId);
    const hasChildren = current.some((a) => a.parentCode === code);
    if (hasChildren) {
      return false;
    }

    const filtered = current.filter((a) => a.code !== code);
    this.saveAccountsForCompany(companyId, filtered);
    return true;
  },

  /**
   * Find account by code (resolving legacy 4/5-digit aliases if exact match not found)
   */
  getAccountByCode(companyId: CompanyId | string, code: string, accountName = ''): AccountItem | undefined {
    const accounts = this.getAccountsByCompany(companyId);
    const exact = accounts.find((a) => a.code === code);
    if (exact) return exact;
    const resolved = resolveLegacyGlAccountCode(code, accountName);
    return accounts.find((a) => a.code === resolved);
  },

  /**
   * Apply posted double-entry journal lines directly to leaf accounts in the COA tree
   * and recalculate all parent hierarchy rollups.
   */
  applyJournalLinesToAccounts(
    companyId: CompanyId | string,
    lines: Array<{ accountCode: string; accountName?: string; debit: number; credit: number }>,
    factor: 1 | -1 = 1
  ): AccountItem[] {
    const norm = normalizeAccountingCompanyId(companyId);
    const targetCompany = norm === 'all' ? 'SAF' : norm;
    const current = this.getAccountsByCompany(targetCompany);

    for (const line of lines) {
      const rawCode = String(line.accountCode || '').trim();
      const targetLeaf = findTargetLeafAccount(current, rawCode, line.accountName, true);
      if (!targetLeaf) continue;

      const d = roundCoa2((Number(line.debit) || 0) * factor);
      const c = roundCoa2((Number(line.credit) || 0) * factor);

      let nextDebit = roundCoa2((Number(targetLeaf.currentDebit) || 0) + d);
      let nextCredit = roundCoa2((Number(targetLeaf.currentCredit) || 0) + c);
      if (nextDebit < 0) {
        nextCredit = roundCoa2(nextCredit + Math.abs(nextDebit));
        nextDebit = 0;
      }
      if (nextCredit < 0) {
        nextDebit = roundCoa2(nextDebit + Math.abs(nextCredit));
        nextCredit = 0;
      }

      targetLeaf.currentDebit = Math.max(0, nextDebit);
      targetLeaf.currentCredit = Math.max(0, nextCredit);

      const op = Number(targetLeaf.openingBalance) || 0;
      targetLeaf.balance =
        targetLeaf.nature === 'مدين'
          ? roundCoa2(op + targetLeaf.currentDebit - targetLeaf.currentCredit)
          : roundCoa2(op + targetLeaf.currentCredit - targetLeaf.currentDebit);
    }

    return this.saveAccountsForCompany(targetCompany, current);
  },
};
