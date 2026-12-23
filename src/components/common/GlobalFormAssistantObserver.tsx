import React, { useEffect, useState, useRef, useCallback } from 'react';
import { Check, RotateCcw, UserCheck, X } from 'lucide-react';
import {
  clearFormDraft,
  loadFormDraft,
  lookupClientByPhoneOrId,
  saveFormDraft,
  type ClientAutofillMatch,
  type FormDraftEnvelope,
} from '../../services/employeeExperienceEngine';
import { notificationPopupEngine } from '../../services/notificationPopupEngine';

interface GlobalFormAssistantObserverProps {
  activeTab: string;
}

function setReactControlledValue(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string
): void {
  const proto =
    el instanceof HTMLTextAreaElement
      ? window.HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement
      ? window.HTMLSelectElement.prototype
      : window.HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  if (descriptor?.set) {
    descriptor.set.call(el, value);
  } else {
    el.value = value;
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function describeFieldHint(el: HTMLElement): string {
  const input = el as HTMLInputElement;
  const parts: string[] = [
    input.name || '',
    input.id || '',
    input.placeholder || '',
    input.getAttribute('aria-label') || '',
  ];
  const labelEl =
    el.closest('label') ||
    (input.id ? document.querySelector(`label[for="${CSS.escape(input.id)}"]`) : null) ||
    el.parentElement?.querySelector('label');
  if (labelEl?.textContent) {
    parts.push(labelEl.textContent);
  }
  return parts.join(' ').toLowerCase();
}

function findModalContainer(target: HTMLElement | null): HTMLElement | null {
  if (!target) return null;
  const dialog = target.closest<HTMLElement>(
    '[role="dialog"], .erp-modal-card-enter, [data-form-draft-scope]'
  );
  if (dialog) {
    if (dialog.getAttribute('aria-label') === 'محرك الأوامر والبحث الموحد') {
      return null;
    }
    return dialog;
  }
  const fixedOverlay = target.closest<HTMLElement>('div.fixed.inset-0');
  if (fixedOverlay && fixedOverlay.getAttribute('aria-label') !== 'محرك الأوامر والبحث الموحد') {
    const innerCard = fixedOverlay.firstElementChild as HTMLElement | null;
    return innerCard || fixedOverlay;
  }
  return null;
}

function resolveModalTitle(container: HTMLElement): string {
  const heading = container.querySelector('h2, h3');
  const text = (heading?.textContent || '').trim();
  return text.slice(0, 60) || 'نموذج الإدخال';
}

function collectEditableFields(
  container: HTMLElement
): Array<{ key: string; el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement }> {
  const nodes = Array.from(
    container.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
      'input, textarea, select'
    )
  );
  const list: Array<{
    key: string;
    el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
  }> = [];

  nodes.forEach((node, idx) => {
    if (node.disabled || ('readOnly' in node && node.readOnly)) return;
    if (node instanceof HTMLInputElement) {
      const t = (node.type || 'text').toLowerCase();
      if (
        t === 'password' ||
        t === 'hidden' ||
        t === 'file' ||
        t === 'checkbox' ||
        t === 'radio' ||
        t === 'submit' ||
        t === 'button' ||
        t === 'search'
      ) {
        return;
      }
    }
    const hint = describeFieldHint(node).trim().slice(0, 48) || `field_${idx}`;
    list.push({ key: `${idx}_${hint}`, el: node });
  });
  return list;
}

export const GlobalFormAssistantObserver: React.FC<GlobalFormAssistantObserverProps> = ({
  activeTab,
}) => {
  const [autofillCandidate, setAutofillCandidate] = useState<{
    match: ClientAutofillMatch;
    container: HTMLElement;
  } | null>(null);
  const [recoverableDraft, setRecoverableDraft] = useState<{
    draft: FormDraftEnvelope;
    container: HTMLElement;
  } | null>(null);

  const draftTimerRef = useRef<number | null>(null);
  const dismissedPhonesRef = useRef<Set<string>>(new Set());
  const checkedContainersRef = useRef<WeakSet<HTMLElement>>(new WeakSet());

  // Reset transient banners on tab navigation
  useEffect(() => {
    setAutofillCandidate(null);
    setRecoverableDraft(null);
  }, [activeTab]);

  // Detect newly opened modal forms and check if an unfinished 24h draft exists
  useEffect(() => {
    if (typeof MutationObserver === 'undefined') return;

    const inspectOpenModals = () => {
      const candidates = Array.from(
        document.querySelectorAll<HTMLElement>('[role="dialog"], .erp-modal-card-enter')
      );
      for (const modal of candidates) {
        if (checkedContainersRef.current.has(modal)) continue;
        if (modal.getAttribute('aria-label') === 'محرك الأوامر والبحث الموحد') continue;
        const fields = collectEditableFields(modal);
        if (fields.length < 2) continue;
        checkedContainersRef.current.add(modal);

        const title = resolveModalTitle(modal);
        const existingDraft = loadFormDraft(activeTab, title);
        if (existingDraft) {
          const currentlyEmpty = fields.every((f) => !f.el.value || f.el.value.trim() === '');
          if (currentlyEmpty || fields.filter((f) => f.el.value.trim() !== '').length <= 1) {
            setRecoverableDraft({ draft: existingDraft, container: modal });
          }
        }
      }
    };

    const observer = new MutationObserver(() => {
      inspectOpenModals();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [activeTab]);

  // Listen to input changes for both Smart Phone Autofill & Auto-Draft Saving
  useEffect(() => {
    const handleInput = (e: Event) => {
      const target = e.target as HTMLElement | null;
      if (
        !target ||
        !(
          target instanceof HTMLInputElement ||
          target instanceof HTMLTextAreaElement ||
          target instanceof HTMLSelectElement
        )
      ) {
        return;
      }

      if (target instanceof HTMLInputElement && target.type === 'password') return;

      const hint = describeFieldHint(target);
      const isPhoneOrIdField =
        hint.includes('جوال') ||
        hint.includes('هاتف') ||
        hint.includes('phone') ||
        hint.includes('mobile') ||
        hint.includes('هوية') ||
        hint.includes('national_id');

      const formOrModal =
        findModalContainer(target) || target.closest<HTMLElement>('form');

      if (isPhoneOrIdField && formOrModal && target.value.trim().length >= 9) {
        const match = lookupClientByPhoneOrId(target.value);
        if (match && !dismissedPhonesRef.current.has(match.phone)) {
          setAutofillCandidate({ match, container: formOrModal });
        }
      }

      const modalOnly = findModalContainer(target);
      if (modalOnly) {
        if (draftTimerRef.current) {
          window.clearTimeout(draftTimerRef.current);
        }
        draftTimerRef.current = window.setTimeout(() => {
          const fields = collectEditableFields(modalOnly);
          if (fields.length < 2) return;
          const snapshot: Record<string, string> = {};
          for (const f of fields) {
            if (f.el.value && f.el.value.trim()) {
              snapshot[f.key] = f.el.value;
            }
          }
          saveFormDraft(activeTab, resolveModalTitle(modalOnly), snapshot);
        }, 450);
      }
    };

    const handleSubmitOrSaveClick = (e: Event) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (e.type === 'submit') {
        const modal = findModalContainer(target);
        if (modal) {
          clearFormDraft(activeTab, resolveModalTitle(modal));
          setRecoverableDraft(null);
        }
        return;
      }
      const btn = target.closest('button');
      if (!btn) return;
      const label = (btn.textContent || '').trim();
      if (
        label.includes('حفظ') ||
        label.includes('إضافة') ||
        label.includes('إنشاء') ||
        label.includes('إصدار') ||
        label.includes('تأكيد')
      ) {
        const modal = findModalContainer(btn);
        if (modal) {
          clearFormDraft(activeTab, resolveModalTitle(modal));
        }
      }
    };

    document.addEventListener('input', handleInput, true);
    document.addEventListener('submit', handleSubmitOrSaveClick, true);
    document.addEventListener('click', handleSubmitOrSaveClick, true);
    return () => {
      document.removeEventListener('input', handleInput, true);
      document.removeEventListener('submit', handleSubmitOrSaveClick, true);
      document.removeEventListener('click', handleSubmitOrSaveClick, true);
      if (draftTimerRef.current) window.clearTimeout(draftTimerRef.current);
    };
  }, [activeTab]);

  const applyClientAutofill = useCallback(() => {
    if (!autofillCandidate) return;
    const { match, container } = autofillCandidate;
    const fields = collectEditableFields(container);
    let filledCount = 0;

    for (const { el } of fields) {
      if (el instanceof HTMLSelectElement) continue;
      const currentVal = (el.value || '').trim();
      const h = describeFieldHint(el);

      if (
        !currentVal &&
        (h.includes('اسم العميل') ||
          h.includes('العميل') ||
          h.includes('client_name') ||
          h.includes('clientname') ||
          (h.includes('الاسم') && !h.includes('العاملة') && !h.includes('المرشح')))
      ) {
        setReactControlledValue(el, match.name);
        filledCount += 1;
      } else if (
        !currentVal &&
        match.nationalId &&
        (h.includes('هوية') || h.includes('سجل مدني') || h.includes('national_id'))
      ) {
        setReactControlledValue(el, match.nationalId);
        filledCount += 1;
      } else if (
        !currentVal &&
        match.phone &&
        (h.includes('جوال') || h.includes('هاتف') || h.includes('phone') || h.includes('mobile'))
      ) {
        setReactControlledValue(el, match.phone);
        filledCount += 1;
      } else if (
        !currentVal &&
        match.city &&
        (h.includes('مدينة') || h.includes('المدينة') || h.includes('city'))
      ) {
        setReactControlledValue(el, match.city);
        filledCount += 1;
      }
    }

    dismissedPhonesRef.current.add(match.phone);
    setAutofillCandidate(null);
    notificationPopupEngine.success(
      'تمت التعبئة الذكية لبيانات العميل',
      filledCount > 0
        ? `تم تعبئة بيانات (${match.name}) تلقائياً من السجل المعتمد.`
        : `العميل (${match.name}) مطابق في السجل وكافة الحقول معبأة مسبقاً.`
    );
  }, [autofillCandidate]);

  const applySavedDraft = useCallback(() => {
    if (!recoverableDraft) return;
    const { draft, container } = recoverableDraft;
    if (!container.isConnected) {
      setRecoverableDraft(null);
      return;
    }
    const fields = collectEditableFields(container);
    let restored = 0;
    for (const f of fields) {
      const savedVal = draft.fields[f.key];
      if (typeof savedVal === 'string' && savedVal.trim()) {
        setReactControlledValue(f.el, savedVal);
        restored += 1;
      }
    }
    setRecoverableDraft(null);
    if (restored > 0) {
      notificationPopupEngine.success(
        'تمت استعادة المسودة المحفوظة',
        `تم استرجاع (${restored}) حقول من نموذج «${draft.modalTitle}» بنجاح.`
      );
    }
  }, [recoverableDraft]);

  if (!autofillCandidate && !recoverableDraft) return null;

  return (
    <div
      data-slot="global-form-assistant-bar"
      className="fixed bottom-20 lg:bottom-5 inset-x-0 z-[2600] flex flex-col items-center gap-2 px-3 pointer-events-none"
      dir="rtl"
    >
      {recoverableDraft && recoverableDraft.container.isConnected && (
        <div className="pointer-events-auto max-w-2xl w-full sm:w-auto rounded-full bg-[#141414] text-[#ffffff] border border-[#262626] px-4 py-2 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <RotateCcw className="w-3.5 h-3.5 text-[#adadad] shrink-0" />
            <span className="font-semibold">
              مسودة محفوظة غير مكتملة لنموذج «{recoverableDraft.draft.modalTitle}»
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={applySavedDraft}
              className="px-3 py-1 rounded-full bg-[#ffffff] text-[#141414] hover:bg-[#f3f3f3] font-bold cursor-pointer transition-colors"
            >
              استعادة الحقول
            </button>
            <button
              type="button"
              onClick={() => {
                clearFormDraft(activeTab, recoverableDraft.draft.modalTitle);
                setRecoverableDraft(null);
              }}
              className="px-2.5 py-1 rounded-full bg-[#262626] text-[#ffffff] hover:bg-[#707070] font-semibold cursor-pointer transition-colors"
            >
              حذف
            </button>
          </div>
        </div>
      )}

      {autofillCandidate && autofillCandidate.container.isConnected && (
        <div className="pointer-events-auto max-w-2xl w-full sm:w-auto rounded-full bg-[#ffffff] text-[#141414] border-2 border-[#141414] px-4 py-2 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-[#141414] shrink-0" />
            <span>
              عميل مسجل: <strong>{autofillCandidate.match.name}</strong> ({autofillCandidate.match.city})
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={applyClientAutofill}
              className="px-3 py-1 rounded-full bg-[#141414] text-[#ffffff] hover:bg-[#262626] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
            >
              <Check className="w-3.5 h-3.5" />
              <span>تعبئة البيانات تلقائياً</span>
            </button>
            <button
              type="button"
              onClick={() => {
                dismissedPhonesRef.current.add(autofillCandidate.match.phone);
                setAutofillCandidate(null);
              }}
              className="w-7 h-7 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] flex items-center justify-center cursor-pointer"
              aria-label="تجاهل"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
