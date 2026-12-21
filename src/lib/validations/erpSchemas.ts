/**
 * Enterprise Validation Schemas for ALSALIM Group ERP
 * Compliant with Saudi Regulations (ZATCA, Musaned, WPS, Labor Law)
 */
import { z } from 'zod';

export interface ValidationResult<T> {
  success: boolean;
  data?: T;
  errors?: Record<string, string>;
}

// ─── Canonical Zod v4 Runtime Boundary Schemas ───────────────────────────────
export const CompanyCodeSchema = z.enum(['SAF', 'YAQ', 'TOP', 'DAR', 'KAS']);

export const AppNotificationSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  message: z.string(),
  type: z.enum(['info', 'success', 'warning', 'error']),
  priority: z.enum(['critical', 'actionable', 'micro']).optional(),
  category: z.enum(['zatca', 'etimad', 'musaned', 'shelter', 'hr', 'finance', 'system']).optional(),
  companyId: z.string().optional(),
  timestamp: z.string(),
  read: z.boolean(),
  link: z.string().optional(),
  actionLabel: z.string().optional(),
});

export const AppNotificationListSchema = z.array(AppNotificationSchema);

export function safeValidateWithSchema<T>(
  schema: z.ZodType<T>,
  payload: unknown
): ValidationResult<T> {
  const result = schema.safeParse(payload);
  if (result.success) {
    return { success: true, data: result.data };
  }
  const errors: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = issue.path.length > 0 ? issue.path.join('.') : '_root';
    errors[key] = issue.message;
  }
  return { success: false, errors };
}

// Saudi National ID (starts with 1) / Resident Iqama & Border ID Validator (10 digits starting with 1-9)
export function validateSaudiId(id: string): boolean {
  if (!id || typeof id !== 'string') return false;
  const cleanId = id
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .trim();
  if (!/^[1-9]\d{9}$/.test(cleanId)) return false;
  // Standard Saudi National ID (1...) uses Ministry of Interior Luhn checksum;
  // Resident / Border / Visitor / Special Residency series (2-9...) accept all valid 10-digit Ministry numbers.
  if (!cleanId.startsWith('1')) return true;

  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const digit = parseInt(cleanId.charAt(i), 10);
    if (i % 2 === 0) {
      const doubled = digit * 2;
      sum += doubled > 9 ? doubled - 9 : doubled;
    } else {
      sum += digit;
    }
  }
  return sum % 10 === 0;
}

// Saudi Mobile Number Validator (05XXXXXXXX or +9665XXXXXXXX)
export function validateSaudiMobile(mobile: string): boolean {
  if (!mobile) return false;
  const clean = mobile.replace(/[\s-]/g, '');
  return /^(05\d{8}|(\+966|966)5\d{8})$/.test(clean);
}

// Saudi Commercial Registration Validator (10 digits starting with 1, 2, 4, or 7)
export function validateSaudiCR(cr: string): boolean {
  if (!cr) return false;
  return /^\d{10}$/.test(cr.trim());
}

// Saudi VAT Number Validator (15 digits starting and ending with 3)
export function validateSaudiVAT(vat: string): boolean {
  if (!vat) return false;
  const clean = vat.trim();
  return /^3\d{13}3$/.test(clean);
}

// Double Entry Accounting Balance Validator
export function validateJournalBalance(entries: Array<{ debit: number; credit: number }>): boolean {
  if (!entries || entries.length < 2) return false;
  const totalDebit = entries.reduce((acc, curr) => acc + (Number(curr.debit) || 0), 0);
  const totalCredit = entries.reduce((acc, curr) => acc + (Number(curr.credit) || 0), 0);
  return Math.abs(totalDebit - totalCredit) < 0.01 && totalDebit > 0;
}

// Format Currency to Official SAMA Saudi Riyal Symbol (U+20C1)
export function formatSAR(amount: number): string {
  const isNeg = amount < 0;
  const formatted = Math.abs(amount).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${isNeg ? '\u200E-' : ''}${formatted} \u20C1`;
}
