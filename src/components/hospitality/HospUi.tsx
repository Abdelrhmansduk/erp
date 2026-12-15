/**
 * Minimal Mobbin-style building blocks for the hospitality admin panels
 * (monochrome, pill buttons, borderless 16px inputs, 24px cards, no shadows).
 */
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';
import {
  formatDurationBetweenAr,
  formatHospitalityTimestamp,
  formatRelativeAgeAr,
} from '../../hospitality/shared/hospitalityDateTime';

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-[24px] border border-[#f0f0f0] bg-white p-5 ${className}`}>{children}</div>;
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-xs font-semibold text-[#141414]">{label}</span>
      {children}
      {hint && <span className="text-xs text-[#707070]">{hint}</span>}
    </label>
  );
}

const inputClass =
  'w-full rounded-2xl border-0 bg-[#f0f0f0] px-4 py-2.5 text-sm text-[#141414] outline-none placeholder:text-[#adadad] focus:ring-2 focus:ring-[#141414]';

export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`${inputClass} ${props.className ?? ''}`} />;
}

export function SelectInput(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={`${inputClass} ${props.className ?? ''}`} />;
}

type Variant = 'primary' | 'soft' | 'outline' | 'danger';

export function Button({ variant = 'primary', className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  const styles: Record<Variant, string> = {
    primary: 'bg-[#141414] text-white hover:bg-[#262626]',
    soft: 'bg-[#f3f3f3] text-[#141414] hover:bg-[#e0e0e0]',
    outline: 'border border-[#e0e0e0] bg-white text-[#141414] hover:bg-[#f3f3f3]',
    danger: 'border border-[#f5c2c0] bg-white text-[#b42318] hover:bg-[#fdecea]',
  };
  return (
    <button
      type="button"
      {...props}
      className={`inline-flex items-center justify-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${styles[variant]} ${className}`}
    />
  );
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'error' | 'success'; children: ReactNode }) {
  const styles = {
    info: 'bg-[#f3f3f3] text-[#141414]',
    error: 'bg-[#fdecea] text-[#b42318]',
    success: 'bg-[#eaf6ef] text-[#146c43]',
  };
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`rounded-2xl px-4 py-3 text-sm ${styles[tone]}`}>
      {children}
    </div>
  );
}

export function Pill({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'ok' | 'warn' | 'bad' }) {
  const styles = {
    neutral: 'bg-[#f3f3f3] text-[#141414]',
    ok: 'bg-[#eaf6ef] text-[#146c43]',
    warn: 'bg-[#fff4e5] text-[#8a4b00]',
    bad: 'bg-[#fdecea] text-[#b42318]',
  };
  return <span className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ${styles[tone]}`}>{children}</span>;
}

export function EmptyRow({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-sm text-[#707070]">{children}</p>;
}

export type Feedback = { tone: 'error' | 'success' | 'info'; text: string } | null;

/**
 * Detailed dual-calendar Saudi timestamp block:
 *  - Line 1: Weekday + Gregorian full date (`الثلاثاء، 15 ديسمبر 2026 م`)
 *  - Line 2: Umm al-Qura Hijri date + exact 12h time with seconds (`6 رجب 1448 هـ - 04:58:12 م`)
 *  - Optional Line 3: Live relative age (`منذ 4 د`) or completion duration (`أنجز خلال 3 د 20 ث`)
 */
export function DetailedTimestamp({
  value,
  endValue,
  endLabel = 'المدة',
  showRelative = false,
  nowMs,
  compact = false,
  timeZone = 'Asia/Riyadh',
}: {
  value: string | null | undefined;
  endValue?: string | null;
  endLabel?: string;
  showRelative?: boolean;
  nowMs?: number;
  compact?: boolean;
  timeZone?: string;
}) {
  const fmt = formatHospitalityTimestamp(value, timeZone);
  if (!fmt.valid) {
    return <span className="text-xs text-[#adadad]">-</span>;
  }

  const relative = showRelative ? formatRelativeAgeAr(value, nowMs ?? Date.now()) : '';
  const duration = endValue ? formatDurationBetweenAr(value, endValue) : '';

  if (compact) {
    return (
      <span className="inline-flex flex-wrap items-center gap-1.5 text-xs text-[#707070]" title={fmt.exportStamp}>
        <span className="font-semibold text-[#141414]">{fmt.gregorianFull}</span>
        <span>({fmt.hijriDate})</span>
        <span dir="ltr" className="font-mono text-[11px] text-[#141414]">
          {fmt.timeWithSeconds}
        </span>
        {relative && <span className="rounded-full bg-[#f3f3f3] px-2 py-0.5 text-[10px] font-semibold text-[#141414]">{relative}</span>}
      </span>
    );
  }

  return (
    <div className="flex flex-col gap-0.5 leading-snug" title={fmt.exportStamp}>
      <span className="text-xs font-semibold text-[#141414]">{fmt.gregorianFull}</span>
      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#707070]">
        <span>{fmt.hijriDate}</span>
        <span>-</span>
        <span className="font-semibold text-[#141414]">{fmt.timeWithSeconds}</span>
      </div>
      {(duration && duration !== '-') || relative ? (
        <div className="mt-0.5 flex flex-wrap items-center gap-1">
          {duration && duration !== '-' && (
            <span className="rounded-full bg-[#eaf6ef] px-2 py-0.5 text-[10px] font-semibold text-[#146c43]">
              {endLabel}: {duration}
            </span>
          )}
          {relative && (
            <span className="rounded-full bg-[#f3f3f3] px-2 py-0.5 text-[10px] font-semibold text-[#707070]">
              {relative}
            </span>
          )}
        </div>
      ) : null}
    </div>
  );
}

export function FilterChip({
  active,
  onClick,
  children,
  count,
  tone = 'default',
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
  count?: number;
  tone?: 'default' | 'danger' | 'warn';
}) {
  const activeStyle =
    tone === 'danger'
      ? 'bg-[#b42318] text-white'
      : tone === 'warn'
        ? 'bg-[#8a4b00] text-white'
        : 'bg-[#141414] text-white';
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
        active ? activeStyle : 'bg-[#f3f3f3] text-[#141414] hover:bg-[#e5e5e5]'
      }`}
    >
      <span>{children}</span>
      {typeof count === 'number' && (
        <span
          className={`rounded-full px-1.5 py-0.2 text-[10px] ${
            active ? 'bg-white/20 text-white' : 'bg-white text-[#707070]'
          }`}
        >
          {count}
        </span>
      )}
    </button>
  );
}

export function BulkSelectionBar({
  selectedCount,
  totalVisibleCount,
  onSelectAllVisible,
  onClearSelection,
  children,
}: {
  selectedCount: number;
  totalVisibleCount: number;
  onSelectAllVisible: () => void;
  onClearSelection: () => void;
  children: ReactNode;
}) {
  if (selectedCount <= 0) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-[24px] bg-[#141414] px-5 py-3 text-xs text-white">
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="rounded-full bg-white px-3 py-1 font-semibold text-[#141414]">
          محدد: {selectedCount} من {totalVisibleCount}
        </span>
        {selectedCount < totalVisibleCount && (
          <button
            type="button"
            onClick={onSelectAllVisible}
            className="rounded-full bg-white/15 px-3 py-1 font-semibold text-white hover:bg-white/25"
          >
            تحديد كل النتائج ({totalVisibleCount})
          </button>
        )}
        <button
          type="button"
          onClick={onClearSelection}
          className="rounded-full bg-white/10 px-3 py-1 font-semibold text-white/80 hover:bg-white/20 hover:text-white"
        >
          إلغاء التحديد
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}
