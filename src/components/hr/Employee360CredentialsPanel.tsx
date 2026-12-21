import React, { useState, useEffect, useCallback } from 'react';
import {
  Key,
  Eye,
  EyeOff,
  Copy,
  Check,
  Mail,
  MessageCircle,
  RefreshCw,
  Save,
  ShieldCheck,
  Loader2,
} from 'lucide-react';
import {
  authService,
  findAllowedKasEmployee,
  generateOfficialKasCorporateEmail,
  generateStrongClientPassword,
  getHrIssuedEmployeeCredentials,
  provisionNewlyAddedHrEmployeeAccount,
} from '../../services/authService';

export interface Employee360CredentialsPanelProps {
  employee: Record<string, any>;
  companyCode: string;
  companyNameAr: string;
  readOnlyMode?: boolean;
  compact?: boolean;
}

export const Employee360CredentialsPanel: React.FC<Employee360CredentialsPanelProps> = ({
  employee,
  companyCode,
  companyNameAr,
  readOnlyMode = false,
  compact = false,
}) => {
  const resolvedCorporateEmail = (
    String(employee.email || '').trim() ||
    generateOfficialKasCorporateEmail({
      nameAr: String(employee.name || '').trim(),
      nameEn: String(employee.name_en || '').trim(),
      employeeCode: String(employee.employee_code || employee.id || 'EMP-001'),
      companyCode: (companyCode || 'SAF') as any,
      existingEmails: [],
    })
  ).toLowerCase();

  const username = resolvedCorporateEmail.split('@')[0] || String(employee.employee_code || '');
  const isStaticAccount = Boolean(findAllowedKasEmployee(resolvedCorporateEmail));

  const [passwordValue, setPasswordValue] = useState<string>('');
  const [hasSavedVaultPassword, setHasSavedVaultPassword] = useState<boolean>(false);
  const [isDirtyDraft, setIsDirtyDraft] = useState<boolean>(false);
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [personalEmail, setPersonalEmail] = useState<string>(
    String(employee.personal_email || '').trim()
  );
  const [loadingVault, setLoadingVault] = useState<boolean>(false);
  const [savingAction, setSavingAction] = useState<'save' | 'email' | 'whatsapp' | 'recovery' | null>(
    null
  );
  const [copiedField, setCopiedField] = useState<'all' | 'password' | 'email' | null>(null);
  const [statusNotice, setStatusNotice] = useState<{
    kind: 'ok' | 'err';
    text: string;
  } | null>(null);

  const loadVaultCredentials = useCallback(async () => {
    if (isStaticAccount) return;
    setLoadingVault(true);
    try {
      const res = await getHrIssuedEmployeeCredentials(resolvedCorporateEmail);
      if (res.personalEmail && !personalEmail) {
        setPersonalEmail(res.personalEmail);
      }
      if (res.hasStoredPassword && res.password) {
        setPasswordValue(res.password);
        setHasSavedVaultPassword(true);
        setIsDirtyDraft(false);
        setShowPassword(false);
      } else {
        setPasswordValue(generateStrongClientPassword());
        setHasSavedVaultPassword(false);
        setIsDirtyDraft(true);
        setShowPassword(true);
      }
    } finally {
      setLoadingVault(false);
    }
  }, [isStaticAccount, personalEmail, resolvedCorporateEmail]);

  useEffect(() => {
    setStatusNotice(null);
    void loadVaultCredentials();
  }, [loadVaultCredentials]);

  const copyText = async (text: string, tag: 'all' | 'password' | 'email') => {
    try {
      await navigator.clipboard?.writeText(text);
      setCopiedField(tag);
      window.setTimeout(() => setCopiedField(null), 2200);
    } catch {
      // ignore clipboard errors
    }
  };

  const buildCredentialsMessage = (pwd: string) =>
    [
      `مرحباً ${employee.name || username}،`,
      `فيما يلي بيانات دخولك الرسمية المعتمدة على منظومة ${companyNameAr}:`,
      `- البريد الوظيفي للدخول: ${resolvedCorporateEmail}`,
      `- اسم المستخدم: ${username}`,
      `- كلمة المرور المعتمدة: ${pwd}`,
      `- الرقم الوظيفي: ${employee.employee_code || employee.id || ''}`,
      `- رابط الدخول الرسمي للنظام: https://kas-erp.com`,
    ].join('\n');

  const executeProvisionAndSync = async (sendEmailNow: boolean): Promise<boolean> => {
    const cleanPwd = passwordValue.trim();
    if (cleanPwd.length < 8) {
      setStatusNotice({
        kind: 'err',
        text: 'يجب ألا تقل كلمة المرور المعتمدة عن 8 أحرف.',
      });
      return false;
    }
    setStatusNotice(null);
    const res = await provisionNewlyAddedHrEmployeeAccount({
      employeeCode: String(employee.employee_code || employee.id || 'EMP-001'),
      fullNameAr: String(employee.name || username).trim(),
      fullNameEn: String(employee.name_en || '').trim() || undefined,
      email: resolvedCorporateEmail,
      personalEmail: personalEmail.trim() || undefined,
      initialPassword: cleanPwd,
      jobTitleAr: String(employee.job_title || employee.role || 'موظف').trim(),
      departmentAr: String(employee.department || 'الإدارة العامة').trim(),
      systemRole: String(employee.system_role || 'Sales Agent').trim(),
      companyId: companyCode || 'SAF',
      companyNameAr,
      branch: String(employee.branch || 'الفرع الرئيسي - الرياض').trim(),
      sendCredentialsEmail: sendEmailNow,
      portalUrl: 'https://kas-erp.com',
    });

    if (!res.cloudProvisioned && res.error && res.error !== 'Supabase not configured') {
      setStatusNotice({
        kind: 'err',
        text: `تعذر تفعيل كلمة المرور سحابياً: ${res.error}`,
      });
      return false;
    }

    setHasSavedVaultPassword(true);
    setIsDirtyDraft(false);

    if (sendEmailNow) {
      if (res.emailSent) {
        const targets = (res.emailDeliveredTo || [resolvedCorporateEmail]).join(' ، ');
        setStatusNotice({
          kind: 'ok',
          text: `تم اعتماد كلمة المرور على الدومين (kas-erp.com) وإرسال بيانات الدخول إلى (${targets}).`,
        });
      } else {
        setStatusNotice({
          kind: 'ok',
          text: `تم اعتماد وحفظ كلمة المرور على الدومين (kas-erp.com)${
            res.emailError ? ` — ملاحظة البريد: ${res.emailError}` : '.'
          }`,
        });
      }
    } else {
      setStatusNotice({
        kind: 'ok',
        text: 'تم اعتماد وحفظ كلمة المرور في ملف الموظف وتفعيلها للدخول عبر https://kas-erp.com.',
      });
    }
    return true;
  };

  const handleSaveOnly = async () => {
    setSavingAction('save');
    try {
      await executeProvisionAndSync(false);
    } finally {
      setSavingAction(null);
    }
  };

  const handleSaveAndSendEmail = async () => {
    setSavingAction('email');
    try {
      await executeProvisionAndSync(true);
    } finally {
      setSavingAction(null);
    }
  };

  const handleSendViaWhatsApp = async () => {
    setSavingAction('whatsapp');
    try {
      if (!hasSavedVaultPassword || isDirtyDraft) {
        const ok = await executeProvisionAndSync(false);
        if (!ok) return;
      }
      const rawDigits = String(employee.phone || '').replace(/\D/g, '');
      const waPhone = rawDigits.startsWith('966')
        ? rawDigits
        : rawDigits.startsWith('05') && rawDigits.length === 10
          ? `966${rawDigits.slice(1)}`
          : rawDigits.startsWith('5') && rawDigits.length === 9
            ? `966${rawDigits}`
            : '';
      const msg = buildCredentialsMessage(passwordValue.trim());
      const waUrl =
        waPhone && waPhone !== '966500000000'
          ? `https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`
          : `https://wa.me/?text=${encodeURIComponent(msg)}`;
      window.open(waUrl, '_blank', 'noopener,noreferrer');
    } finally {
      setSavingAction(null);
    }
  };

  const handleSendStaticRecoveryLink = async () => {
    setSavingAction('recovery');
    setStatusNotice(null);
    try {
      const { error } = await authService.requestPasswordReset(resolvedCorporateEmail);
      if (error) {
        setStatusNotice({ kind: 'err', text: error });
      } else {
        setStatusNotice({
          kind: 'ok',
          text: `تم إرسال رابط استعادة وتعيين كلمة المرور على الدومين (https://kas-erp.com) إلى (${resolvedCorporateEmail}).`,
        });
      }
    } finally {
      setSavingAction(null);
    }
  };

  if (readOnlyMode) return null;

  return (
    <div
      data-slot="employee-360-credentials-panel"
      className={`bg-[#ffffff] border border-[#e0e0e0] rounded-[20px] ${
        compact ? 'p-4' : 'p-4 sm:p-5'
      } space-y-3.5 min-w-0 print:hidden`}
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-[12px] bg-[#141414] text-[#ffffff] flex items-center justify-center shrink-0">
            <Key className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h4 className="text-xs sm:text-sm font-bold text-[#141414] m-0 truncate">
              بيانات دخول الموظف وكلمة المرور المعتمدة على الدومين (kas-erp.com)
            </h4>
            <p className="text-[11px] text-[#707070] m-0 truncate">
              {isStaticAccount
                ? 'حساب تأسيسي مشفر — يمكنك نسخ البريد الوظيفي أو إرسال رابط تعيين كلمة مرور رسمي للموظف'
                : hasSavedVaultPassword && !isDirtyDraft
                  ? 'كلمة المرور مفعّلة ومحفوظة بشكل مشفر في ملف الموظف — اضغط أيقونة العين لإظهارها أو إرسالها'
                  : 'كلمة مرور جديدة جاهزة — اضغط (اعتماد وحفظ) أو (إرسال) لتفعيلها فوراً على kas-erp.com'}
            </p>
          </div>
        </div>

        <span
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold border shrink-0 ${
            isStaticAccount || (hasSavedVaultPassword && !isDirtyDraft)
              ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
              : 'bg-[#f3f3f3] text-[#141414] border-[#e0e0e0]'
          }`}
        >
          <ShieldCheck className="w-3 h-3" />
          <span>
            {isStaticAccount
              ? 'حساب مؤسسي معتمد'
              : hasSavedVaultPassword && !isDirtyDraft
                ? 'مفعّلة على kas-erp.com'
                : 'بانتظار الاعتماد والحفظ'}
          </span>
        </span>
      </div>

      {/* Corporate Email + Username + Personal Email Row */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs min-w-0">
        <div className="p-2.5 rounded-[14px] bg-[#f3f3f3] border border-[#e0e0e0] min-w-0">
          <div className="text-[10px] font-bold text-[#707070] mb-1">البريد الوظيفي للدخول</div>
          <div className="flex items-center justify-between gap-1.5 min-w-0">
            <span
              dir="ltr"
              className="font-mono font-bold text-[#141414] truncate text-xs"
              title={resolvedCorporateEmail}
            >
              {resolvedCorporateEmail}
            </span>
            <button
              type="button"
              onClick={() => void copyText(resolvedCorporateEmail, 'email')}
              className="p-1 rounded-full bg-[#ffffff] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] shrink-0 cursor-pointer"
              title="نسخ البريد الوظيفي"
            >
              {copiedField === 'email' ? (
                <Check className="w-3 h-3" />
              ) : (
                <Copy className="w-3 h-3" />
              )}
            </button>
          </div>
        </div>

        <div className="p-2.5 rounded-[14px] bg-[#f3f3f3] border border-[#e0e0e0] min-w-0">
          <div className="text-[10px] font-bold text-[#707070] mb-1">اسم المستخدم وبوابة النظام</div>
          <div className="flex items-center justify-between gap-1.5 min-w-0" dir="ltr">
            <span className="font-mono font-bold text-[#141414] truncate">{username}</span>
            <span className="text-[10px] font-mono text-[#707070] shrink-0">kas-erp.com</span>
          </div>
        </div>

        <div className="p-2.5 rounded-[14px] bg-[#f3f3f3] border border-[#e0e0e0] min-w-0">
          <label className="block text-[10px] font-bold text-[#707070] mb-1">
            البريد الشخصي (اختياري لإرسال نسخة)
          </label>
          <input
            type="email"
            dir="ltr"
            value={personalEmail}
            onChange={(e) => setPersonalEmail(e.target.value)}
            placeholder="employee@gmail.com"
            disabled={isStaticAccount}
            className="w-full bg-[#ffffff] border border-[#e0e0e0] rounded-[10px] px-2.5 py-1 text-xs font-mono text-[#141414] focus:border-[#141414] focus:outline-none disabled:opacity-60"
          />
        </div>
      </div>

      {/* Password Reveal / Edit / Dispatch Controls */}
      {isStaticAccount ? (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <span className="text-[11px] text-[#707070]">
            كلمة المرور التأسيسية محمية ببصمة تشفيرية؛ لإعادة تعيينها أرسل رابط التعيين المباشر لبريد الموظف:
          </span>
          <button
            type="button"
            disabled={savingAction !== null}
            onClick={() => void handleSendStaticRecoveryLink()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            {savingAction === 'recovery' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Mail className="w-3.5 h-3.5" />
            )}
            <span>إرسال رابط تعيين كلمة المرور على kas-erp.com</span>
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 min-w-0">
            <div className="relative flex-1 min-w-0">
              <input
                type={showPassword ? 'text' : 'password'}
                dir="ltr"
                value={loadingVault ? 'جاري الجلب...' : passwordValue}
                disabled={loadingVault}
                onChange={(e) => {
                  setPasswordValue(e.target.value);
                  setIsDirtyDraft(true);
                }}
                aria-label="كلمة مرور الموظف"
                className="w-full h-11 pl-20 pr-3.5 rounded-[16px] bg-[#f3f3f3] focus:bg-[#ffffff] border border-[#e0e0e0] focus:border-[#141414] font-mono text-xs sm:text-sm font-bold text-[#141414] text-left focus:outline-none"
              />
              <div className="absolute left-2 top-1/2 -translate-y-1/2 z-20 flex items-center gap-1">
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-pressed={showPassword}
                  title={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                  className="w-7 h-7 rounded-full bg-[#ffffff] hover:bg-[#e0e0e0] border border-[#e0e0e0] flex items-center justify-center text-[#141414] cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => void copyText(passwordValue.trim(), 'password')}
                  title="نسخ كلمة المرور فقط"
                  className="w-7 h-7 rounded-full bg-[#ffffff] hover:bg-[#e0e0e0] border border-[#e0e0e0] flex items-center justify-center text-[#141414] cursor-pointer"
                >
                  {copiedField === 'password' ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setPasswordValue(generateStrongClientPassword());
                setIsDirtyDraft(true);
                setShowPassword(true);
              }}
              className="inline-flex items-center justify-center gap-1.5 h-11 px-3.5 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-xs font-bold text-[#141414] shrink-0 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>توليد كلمة جديدة</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={savingAction !== null || loadingVault}
              onClick={() => void handleSaveOnly()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {savingAction === 'save' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>اعتماد وحفظ كلمة المرور</span>
            </button>

            <button
              type="button"
              disabled={savingAction !== null || loadingVault}
              onClick={() => void handleSaveAndSendEmail()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#141414] text-[#141414] text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {savingAction === 'email' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Mail className="w-3.5 h-3.5" />
              )}
              <span>إرسال لبريد الموظف</span>
            </button>

            <button
              type="button"
              disabled={savingAction !== null || loadingVault}
              onClick={() => void handleSendViaWhatsApp()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] border border-[#e0e0e0] text-[#141414] text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {savingAction === 'whatsapp' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <MessageCircle className="w-3.5 h-3.5" />
              )}
              <span>إرسال عبر واتساب</span>
            </button>

            <button
              type="button"
              onClick={() => void copyText(buildCredentialsMessage(passwordValue.trim()), 'all')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#ffffff] hover:bg-[#f3f3f3] border border-[#e0e0e0] text-[#141414] text-xs font-bold cursor-pointer"
            >
              {copiedField === 'all' ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copiedField === 'all' ? 'تم نسخ بيانات الدخول' : 'نسخ بيانات الدخول كاملة'}</span>
            </button>
          </div>
        </div>
      )}

      {statusNotice && (
        <div
          className={`p-3 rounded-[14px] text-xs font-bold border ${
            statusNotice.kind === 'ok'
              ? 'bg-[#f3f3f3] border-[#141414] text-[#141414]'
              : 'bg-[#fdecea] border-[#f5c2c7] text-[#b42318]'
          }`}
        >
          {statusNotice.text}
        </div>
      )}
    </div>
  );
};
