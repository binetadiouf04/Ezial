import { useState, type ReactNode } from 'react';
import { AlertCircle, CheckCircle2, ChevronDown, Loader2 } from 'lucide-react';
import { marginTone } from '@/lib/adminInternationalCore';

// Petits éléments partagés par les sections de l'onglet International (style des pages admin existantes).

export function ErrorNote({ message }: { message: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="flex items-start gap-1.5 rounded-lg bg-burgundy/5 p-3 text-sm text-burgundy">
      <AlertCircle size={15} className="mt-0.5 flex-shrink-0" /> {message}
    </p>
  );
}

export function SuccessNote({ message }: { message: string }) {
  if (!message) return null;
  return (
    <p role="status" className="flex items-start gap-1.5 rounded-lg bg-green-50 p-3 text-sm text-green-800">
      <CheckCircle2 size={15} className="mt-0.5 flex-shrink-0" /> {message}
    </p>
  );
}

export function Spinner() {
  return <div className="card p-10 text-center"><Loader2 size={20} className="mx-auto animate-spin text-ink/30" /></div>;
}

/** Section repliable (ouverte par défaut si demandé) : garde les réglages lisibles sur téléphone. */
export function Collapsible({ title, subtitle, defaultOpen = false, children, badge }: { title: string; subtitle?: string; defaultOpen?: boolean; children: ReactNode; badge?: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="card">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full items-center justify-between gap-3 p-4 text-left">
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-2 font-display text-lg font-semibold text-ink">{title}{badge}</span>
          {subtitle && <span className="mt-0.5 block text-xs text-ink/50">{subtitle}</span>}
        </span>
        <ChevronDown size={18} className={`flex-shrink-0 text-ink/40 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && <div className="space-y-4 border-t border-line p-4">{children}</div>}
    </section>
  );
}

export function Stat({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: string; tone?: 'negative' | 'positive' | 'neutral' }) {
  const color = tone === 'negative' ? 'text-red-700' : tone === 'positive' ? 'text-green-700' : 'text-ink';
  return (
    <div className="rounded-lg bg-ink/5 p-2.5">
      <dt className="text-xs text-ink/50">{label}</dt>
      <dd className={`mt-0.5 text-sm font-semibold ${color}`}>{value}</dd>
      {hint && <dd className="mt-0.5 text-[11px] text-ink/45">{hint}</dd>}
    </div>
  );
}

/** Montant de marge : rouge si négatif. */
export function MarginValue({ value, children }: { value: number | null; children: ReactNode }) {
  const tone = marginTone(value);
  return <span className={tone === 'negative' ? 'font-semibold text-red-700' : tone === 'positive' ? 'text-green-700' : ''}>{children}</span>;
}

export function Field({ label, children, hint, className = '' }: { label: ReactNode; children: ReactNode; hint?: string; className?: string }) {
  return (
    <label className={`block text-xs text-ink/60 ${className}`}>
      {label}
      <span className="mt-1 block">{children}</span>
      {hint && <span className="mt-0.5 block text-[11px] text-ink/40">{hint}</span>}
    </label>
  );
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'green' | 'amber' | 'red' | 'violet' }) {
  const style = {
    neutral: 'bg-ink/5 text-ink/60 border-line',
    green: 'bg-green-50 text-green-700 border-green-100',
    amber: 'bg-amber-50 text-amber-800 border-amber-100',
    red: 'bg-red-50 text-red-700 border-red-100',
    violet: 'bg-violet-50 text-violet-700 border-violet-100',
  }[tone];
  return <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${style}`}>{children}</span>;
}

/** Champ compact (saisie dans les listes et les grilles de réglages). */
export const inputSm = 'w-full rounded-lg border border-line bg-white px-3 py-2 text-base text-ink placeholder:text-ink/35 focus:border-burgundy focus:outline-none focus:ring-1 focus:ring-burgundy/20 sm:text-sm';
export const btnSm = 'inline-flex items-center justify-center gap-1.5 rounded-full border border-line bg-white px-3.5 py-2 text-sm font-medium text-ink transition-colors hover:border-ink/30 disabled:opacity-40';
export const btnSmPrimary = 'inline-flex items-center justify-center gap-1.5 rounded-full bg-burgundy px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-burgundy-deep disabled:opacity-40';
