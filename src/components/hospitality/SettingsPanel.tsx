import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { HOSP_COMPANY_IDS, type HospCompanySettings } from '../../types/hospitality';
import { BellRing, Building2, CloudUpload, Trash2, Undo2 } from '../../hospitality/shared/HospIcons';
import { hospSounds, setSoundMuted, setSoundVolumeMode, unlockHospitalityAudio } from '../../hospitality/shared/soundEngine';
import { HospitalityLottie } from '../../hospitality/shared/HospitalityLottie';
import {
  HOSP_LOTTIE_PACK_LIST,
  clearCustomHospitalityLottie,
  hasCustomHospitalityLottie,
  saveCustomHospitalityLottie,
  type HospLottieScene,
} from '../../hospitality/shared/hospitalityLottiePack';
import { hospErrorMessage, parseEmailList } from '../../hospitality/shared/hospitalityLogic';
import {
  deleteDevicesAdmin,
  deleteHospitalityCompany,
  deleteOrdersAdmin,
  updateCompanySettings,
} from '../../services/hospitalityService';
import { KAS_ALLOWED_EMPLOYEES, authService } from '../../services/authService';
import {
  useModuleVisibilityStore,
  normalizeEmployeeVisibilityKey,
} from '../../services/moduleVisibility';
import { Button, Card, DetailedTimestamp, Field, Notice, SelectInput, TextInput, type Feedback } from './HospUi';
import { ImagePickerField } from './ImagePickerField';

interface Props {
  settings: HospCompanySettings;
  canManage: boolean;
  canManageGroup: boolean;
  onSaved: (settings: HospCompanySettings) => void;
  onDeleted?: (deletedCompanyId: string) => void;
}

const CORE_COMPANY_SET = new Set<string>(HOSP_COMPANY_IDS);

export function SettingsPanel({ settings, canManage, canManageGroup, onSaved, onDeleted }: Props) {
  const [form, setForm] = useState(settings);
  const [emails, setEmails] = useState(settings.manager_emails.join('\n'));
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [busy, setBusy] = useState(false);
  const [lottieRev, setLottieRev] = useState(0);
  const lottieUploadSceneRef = useRef<HospLottieScene>('espresso');
  const lottieFileInputRef = useRef<HTMLInputElement | null>(null);

  const handleLottieJsonUpload = async (file: File | undefined) => {
    if (!file) return;
    try {
      const jsonText = await file.text();
      const targetScene = lottieUploadSceneRef.current;
      saveCustomHospitalityLottie(targetScene, jsonText);
      setLottieRev(v => v + 1);
      setFeedback({ tone: 'success', text: 'تم تطبيق ملف Lottie JSON المخصص على مشهد الضيافة بنجاح.' });
    } catch (e) {
      setFeedback({ tone: 'error', text: hospErrorMessage(e) });
    } finally {
      if (lottieFileInputRef.current) lottieFileInputRef.current.value = '';
    }
  };

  useEffect(() => {
    setForm(settings);
    setEmails(settings.manager_emails.join('\n'));
  }, [settings]);

  const num = (key: keyof HospCompanySettings) => (e: ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [key]: Number(e.target.value) });
  const text = (key: keyof HospCompanySettings) => (e: ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [key]: e.target.value.trim() || null });

  const toggleLanguage = (lang: string) => {
    const has = form.languages.includes(lang);
    const next = has ? form.languages.filter(l => l !== lang) : [...form.languages, lang];
    if (next.length) setForm({ ...form, languages: next });
  };

  const save = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const parsedManagerEmails = canManageGroup ? parseEmailList(emails) : [];
      const patch = {
        company_name_ar: form.company_name_ar?.trim() || null,
        company_name_en: form.company_name_en?.trim() || null,
        expense_account_code: form.expense_account_code,
        clearing_account_code: form.clearing_account_code,
        default_cost_center_code: form.default_cost_center_code,
        max_items_per_order: form.max_items_per_order,
        max_items_per_session: form.max_items_per_session,
        idle_seconds: form.idle_seconds,
        session_idle_minutes: form.session_idle_minutes,
        languages: form.languages,
        logo_url: form.logo_url,
        welcome_title_ar: form.welcome_title_ar,
        welcome_title_en: form.welcome_title_en,
        admin_pin: form.admin_pin,
        stuck_order_minutes: form.stuck_order_minutes,
        ring_until_started: form.ring_until_started,
        ...(canManageGroup
          ? { enabled: form.enabled, max_devices: form.max_devices, manager_emails: parsedManagerEmails }
          : {}),
      };
      const saved = await updateCompanySettings(settings.company_id, patch);
      if (canManageGroup && parsedManagerEmails.length > 0) {
        const visStore = useModuleVisibilityStore.getState();
        const actor = authService.getCurrentUser()?.email || 'a.salif.dev@kas.sa';
        await Promise.all(
          parsedManagerEmails.map(async (mgrEmail) => {
            const norm = normalizeEmployeeVisibilityKey(mgrEmail);
            if (!norm) return;
            const prev = visStore.employeeRules[norm];
            const nextGranted = Array.from(new Set([...(prev?.grantedIds || []), 'hospitality']));
            const nextHidden = (prev?.hiddenIds || []).filter(
              (h) => h !== 'hospitality' && h !== 'hospitality-admin'
            );
            await visStore.setEmployeeRule(
              norm,
              { hiddenIds: nextHidden, grantedIds: nextGranted },
              actor
            );
          })
        );
      }
      onSaved(saved);
      setFeedback({ tone: 'success', text: 'تم حفظ الإعدادات وتفعيل ظهور قسم الضيافة لمسؤولي الضيافة المحددين.' });
    } catch (e) {
      setFeedback({ tone: 'error', text: hospErrorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {feedback && <Notice tone={feedback.tone}>{feedback.text}</Notice>}

      <Card>
        <h3 className="mb-1 text-base font-semibold">الخدمة والأجهزة</h3>
        <p className="mb-4 text-xs text-[#707070]">
          {canManageGroup
            ? 'هذه الحقول يعدلها مدير المجموعة فقط.'
            : 'تشغيل الخدمة والحد الأقصى للأجهزة ومسؤولو الضيافة يعدلها مدير المجموعة فقط.'}
        </p>
        <div className="grid gap-3 md:grid-cols-3">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={form.enabled}
              disabled={!canManageGroup}
              onChange={e => setForm({ ...form, enabled: e.target.checked })}
            />
            الخدمة مفعلة لهذه الشركة
          </label>
          <Field label="الحد الأقصى للتابلتات المربوطة" hint="خفض الحد لا يلغي أجهزة تلقائيا">
            <TextInput type="number" min={0} max={500} disabled={!canManageGroup} value={form.max_devices} onChange={num('max_devices')} />
          </Field>
          <Field label="مسؤولو الضيافة (بريد إلكتروني)" hint="بريد في كل سطر. يستطيعون إدارة أماكن وأجهزة ومنيو الشركة ويُفعّل لهم قسم الضيافة تلقائيا">
            <div className="flex flex-col gap-2">
              {canManageGroup && (
                <SelectInput
                  value=""
                  onChange={e => {
                    const picked = e.target.value.trim().toLowerCase();
                    if (!picked) return;
                    const currentList = parseEmailList(emails);
                    if (!currentList.includes(picked)) {
                      setEmails([...currentList, picked].join('\n'));
                    }
                  }}
                >
                  <option value="">+ اختيار موظف من دليل المجموعة (@kas.sa)...</option>
                  {KAS_ALLOWED_EMPLOYEES.map(emp => (
                    <option key={emp.id} value={emp.email.toLowerCase()}>
                      {emp.nameAr} — {emp.email} ({emp.company_id === 'all' ? 'المجموعة' : emp.company_id})
                    </option>
                  ))}
                </SelectInput>
              )}
              <textarea
                dir="ltr"
                rows={3}
                disabled={!canManageGroup}
                className="w-full rounded-2xl border-0 bg-[#f0f0f0] px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#141414] disabled:opacity-60"
                value={emails}
                onChange={e => setEmails(e.target.value)}
              />
            </div>
          </Field>
        </div>
      </Card>

      <Card>
        <h3 className="mb-4 text-base font-semibold">الهوية البصرية وشاشة التابلت</h3>
        <div className="grid gap-3 md:grid-cols-3">
          <Field label="اسم الشركة المعروض (عربي)" hint={`رمز الشركة: ${settings.company_id}`}>
            <TextInput
              disabled={!canManage}
              value={form.company_name_ar ?? ''}
              onChange={e => setForm({ ...form, company_name_ar: e.target.value })}
              placeholder="مثال: شركة السليم العقارية"
            />
          </Field>
          <Field label="Company Name (English)">
            <TextInput
              dir="ltr"
              disabled={!canManage}
              value={form.company_name_en ?? ''}
              onChange={e => setForm({ ...form, company_name_en: e.target.value })}
              placeholder="e.g. Al-Sulaim Real Estate"
            />
          </Field>
          <Field label="رمز PIN لصيانة التابلت (اختياري)" hint="يقفل شاشة إعادة الربط المخفية على التابلت">
            <TextInput
              dir="ltr"
              disabled={!canManage}
              maxLength={12}
              value={form.admin_pin ?? ''}
              onChange={text('admin_pin')}
              placeholder="مثال: 2040"
            />
          </Field>
          <Field label="عنوان الترحيب (عربي)">
            <TextInput
              disabled={!canManage}
              value={form.welcome_title_ar ?? ''}
              onChange={text('welcome_title_ar')}
              placeholder="اتركه فارغا لاستخدام اسم الشركة تلقائيا"
            />
          </Field>
          <Field label="Welcome headline (English)">
            <TextInput
              dir="ltr"
              disabled={!canManage}
              value={form.welcome_title_en ?? ''}
              onChange={text('welcome_title_en')}
              placeholder="Optional English welcome headline"
            />
          </Field>
          <div className="md:col-span-3">
            <Field label="شعار الشركة على التابلت (اختياري - يستخدم الشعار الرسمي للشركة افتراضيا)">
              <ImagePickerField
                companyId={settings.company_id}
                value={form.logo_url}
                iconKey="saudi_coffee"
                disabled={!canManage}
                onChange={url => setForm({ ...form, logo_url: url || null })}
              />
            </Field>
          </div>
        </div>
      </Card>

      <Card>
        <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold">حزمة رسوم الضيافة المتحركة (Coffee Shop Lottie Pack)</h3>
            <p className="mt-1 text-xs text-[#707070]">
              تعمل المشاهد الأربعة تلقائيا في شاشة ترحيب الزوار ومتتبع مراحل الطلب وشاشة البار (KDS) وصواني التوصيل. يمكنك أيضا رفع ملف{' '}
              <span dir="ltr" className="font-mono">.json</span> محمل من IconScout لاستبدال أي مشهد فورا.
            </p>
          </div>
        </div>
        <input
          ref={lottieFileInputRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={e => void handleLottieJsonUpload(e.target.files?.[0])}
        />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-lottie-rev={lottieRev}>
          {HOSP_LOTTIE_PACK_LIST.map(entry => {
            const isCustomized = hasCustomHospitalityLottie(entry.scene);
            return (
              <div key={entry.scene} className="flex flex-col justify-between rounded-2xl bg-[#f3f3f3] p-3.5">
                <div>
                  <div className="flex h-36 w-full items-center justify-center rounded-xl bg-white p-2">
                    <HospitalityLottie scene={entry.scene} forcePlay className="h-full w-full" />
                  </div>
                  <div className="mt-2.5 flex items-center justify-between gap-1">
                    <h4 className="text-sm font-semibold text-[#141414]">{entry.titleAr}</h4>
                    {isCustomized && (
                      <span className="rounded-full bg-[#141414] px-2.5 py-0.5 text-[11px] font-semibold text-white">
                        مخصص
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-[#707070]">{entry.usageAr}</p>
                </div>
                {canManage && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <Button
                      variant="outline"
                      className="flex-1 justify-center bg-white text-xs"
                      onClick={() => {
                        lottieUploadSceneRef.current = entry.scene;
                        lottieFileInputRef.current?.click();
                      }}
                    >
                      <CloudUpload className="h-3.5 w-3.5" />
                      رفع JSON
                    </Button>
                    {isCustomized && (
                      <Button
                        variant="soft"
                        className="bg-white text-xs"
                        onClick={() => {
                          clearCustomHospitalityLottie(entry.scene);
                          setLottieRev(v => v + 1);
                          setFeedback({ tone: 'success', text: 'تمت استعادة رسم Lottie الافتراضي للمشهد.' });
                        }}
                      >
                        <Undo2 className="h-3.5 w-3.5" />
                        افتراضي
                      </Button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </Card>

      <Card>
        <h3 className="mb-4 text-base font-semibold">ضوابط الطلب والخمول</h3>
        <div className="grid gap-3 md:grid-cols-5">
          <Field label="أقصى أصناف للطلب">
            <TextInput disabled={!canManage} type="number" min={1} max={200} value={form.max_items_per_order} onChange={num('max_items_per_order')} />
          </Field>
          <Field label="أقصى أصناف للجلسة">
            <TextInput disabled={!canManage} type="number" min={1} max={1000} value={form.max_items_per_session} onChange={num('max_items_per_session')} />
          </Field>
          <Field label="مهلة شاشة الترحيب (ث)">
            <TextInput disabled={!canManage} type="number" min={15} max={3600} value={form.idle_seconds} onChange={num('idle_seconds')} />
          </Field>
          <Field label="إغلاق الجلسة الخاملة (د)">
            <TextInput disabled={!canManage} type="number" min={1} max={240} value={form.session_idle_minutes} onChange={num('session_idle_minutes')} />
          </Field>
          <Field label="تنبيه الطلب العالق (د)">
            <TextInput disabled={!canManage} type="number" min={5} max={180} value={form.stuck_order_minutes} onChange={num('stuck_order_minutes')} />
          </Field>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-4 border-t border-[#f0f0f0] pt-4 text-sm">
          <div className="flex items-center gap-4">
            <span className="font-semibold">لغات التابلت:</span>
            {[
              ['ar', 'العربية'],
              ['en', 'English'],
            ].map(([code, label]) => (
              <label key={code} className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={form.languages.includes(code)}
                  onChange={() => toggleLanguage(code)}
                />
                {label}
              </label>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 rounded-2xl bg-[#f3f3f3] px-4 py-2.5 text-sm font-semibold text-[#141414]">
              <input
                type="checkbox"
                disabled={!canManage}
                checked={Boolean(form.ring_until_started)}
                onChange={e => setForm({ ...form, ring_until_started: e.target.checked })}
              />
              <span>رنين صوتي متواصل في شاشة البار والمطبخ حتى يتم الانتباه أو بدء التحضير</span>
            </label>
            <Button
              variant="outline"
              onClick={() => {
                setSoundMuted(false);
                setSoundVolumeMode('kitchen_max');
                void unlockHospitalityAudio().then(() => hospSounds.kitchenOrderAlarm());
              }}
            >
              <BellRing className="h-4 w-4" />
              تجربة جرس المطبخ العالي
            </Button>
          </div>
        </div>
      </Card>

      <Card>
        <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="mb-1 text-base font-semibold">القيد المحاسبي الشهري</h3>
            <p className="text-xs text-[#707070]">
              تُنشأ مسودة قيد أول كل شهر: مدين مصروف الضيافة موزعا على مراكز تكلفة الأماكن، ودائن الحساب الوسيط.
            </p>
          </div>
          <div className="text-left text-[11px] text-[#707070]">
            <div>آخر تحديث للإعدادات:</div>
            <DetailedTimestamp value={settings.updated_at} timeZone={settings.timezone} compact />
          </div>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          <Field label="رمز حساب مصروف الضيافة">
            <TextInput disabled={!canManage} dir="ltr" value={form.expense_account_code ?? ''} onChange={text('expense_account_code')} placeholder="مثال: 520401" />
          </Field>
          <Field label="رمز الحساب الوسيط (الدائن)">
            <TextInput disabled={!canManage} dir="ltr" value={form.clearing_account_code ?? ''} onChange={text('clearing_account_code')} placeholder="مثال: 210509" />
          </Field>
          <Field label="مركز التكلفة الافتراضي" hint="للأماكن غير المربوطة بمركز تكلفة">
            <TextInput disabled={!canManage} dir="ltr" value={form.default_cost_center_code ?? ''} onChange={text('default_cost_center_code')} placeholder="مثال: CC-HOSP-DEFAULT" />
          </Field>
        </div>
      </Card>

      {canManage && (
        <Card className="border-[#f5c2c0] bg-[#fafafa]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-[#141414]">تصفية بيانات الاختبار قبل التشغيل الفعلي</h3>
              <p className="mt-0.5 text-xs text-[#707070]">
                تصفية كافة الطلبات التجريبية غير المرحلة ماليا وإعادة ترقيم الطلبات اليومية من #1، أو تصفية الأجهزة الملغاة وغير المقترنة دفعة واحدة.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                onClick={async () => {
                  if (!window.confirm('تصفية وحذف جميع الأجهزة الملغاة وغير المقترنة لهذه الشركة؟')) return;
                  setFeedback(null);
                  try {
                    const res = await deleteDevicesAdmin(settings.company_id, 'purge_revoked');
                    setFeedback({ tone: 'success', text: `تمت تصفية وحذف (${res.deleted_count}) جهاز ملغى أو غير مقترن.` });
                  } catch (e) {
                    setFeedback({ tone: 'error', text: hospErrorMessage(e) });
                  }
                }}
              >
                <Trash2 className="h-4 w-4" />
                تصفية الأجهزة الملغاة
              </Button>
              <Button
                variant="danger"
                onClick={async () => {
                  const confirmCode = window.prompt(
                    `سيتم حذف جميع طلبات الشركة (${settings.company_id}) غير المرحلة ماليا وإعادة الترقيم من #1.\nللتأكيد اكتب (${settings.company_id}):`,
                    ''
                  );
                  if (!confirmCode || confirmCode.trim().toUpperCase() !== String(settings.company_id).toUpperCase()) return;
                  setFeedback(null);
                  try {
                    const res = await deleteOrdersAdmin(settings.company_id, 'purge_unposted_all');
                    setFeedback({ tone: 'success', text: `تمت تصفية (${res.deleted_count}) طلب تجريبي غير مرحل بنجاح.` });
                  } catch (e) {
                    setFeedback({ tone: 'error', text: hospErrorMessage(e) });
                  }
                }}
              >
                <Trash2 className="h-4 w-4" />
                تصفية الطلبات التجريبية
              </Button>
            </div>
          </div>
        </Card>
      )}

      {canManageGroup && !CORE_COMPANY_SET.has(String(settings.company_id).toUpperCase()) && (
        <Card className="border-[#f5c2c0] bg-[#fffafa]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <Building2 className="mt-0.5 h-5 w-5 shrink-0 text-[#b42318]" />
              <div>
                <h3 className="text-base font-semibold text-[#141414]">
                  حذف الشركة المضافة ({settings.company_name_ar || settings.company_id}) من قسم الضيافة
                </h3>
                <p className="mt-0.5 text-xs text-[#707070]">
                  متاح فقط للشركات المضافة يدويا التي لا تحتوي على قيود محاسبية مرحلة أو طلبات مسجلة. لتعطيل الخدمة مؤقتا دون حذف الشركة، ألغِ تحديد &quot;الخدمة مفعلة لهذه الشركة&quot; أعلاه.
                </p>
              </div>
            </div>
            <Button
              variant="danger"
              disabled={busy}
              onClick={async () => {
                const confirmCode = window.prompt(
                  `سيتم حذف الشركة (${settings.company_name_ar || settings.company_id} — ${settings.company_id}) وكافة أماكنها ومنيوها من قسم الضيافة.\nللتأكيد النهائي اكتب رمز الشركة (${settings.company_id}):`,
                  ''
                );
                if (!confirmCode || confirmCode.trim().toUpperCase() !== String(settings.company_id).toUpperCase()) return;
                setBusy(true);
                setFeedback(null);
                try {
                  await deleteHospitalityCompany(settings.company_id);
                  onDeleted?.(settings.company_id);
                } catch (e) {
                  setFeedback({ tone: 'error', text: hospErrorMessage(e) });
                } finally {
                  setBusy(false);
                }
              }}
            >
              <Trash2 className="h-4 w-4" />
              حذف الشركة نهائيا
            </Button>
          </div>
        </Card>
      )}

      {canManage && (
        <div>
          <Button onClick={() => void save()} disabled={busy}>
            {busy ? 'جار الحفظ' : 'حفظ الإعدادات'}
          </Button>
        </div>
      )}
    </div>
  );
}
