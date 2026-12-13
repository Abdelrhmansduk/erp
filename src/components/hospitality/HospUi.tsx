/**
 * Minimal Mobbin-style building blocks for the hospitality admin panels
 * (monochrome, pill buttons, borderless 16px inputs, 24px cards, no shadows).
 */
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';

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
