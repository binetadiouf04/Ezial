import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ExternalLink, Loader2, ShieldCheck } from 'lucide-react';
import { SELLER_RULES_HREF, SELLER_RULES_SUMMARY } from '@/shared/sellerRules';
import { acceptSellerRules } from '@/lib/supabaseSellerRules';

// Fenêtre bloquante : tant que la boutique n'a pas accepté la version en
// vigueur des règles de vente et d'hygiène, elle ne peut pas être fermée.
// La page complète s'ouvre dans un nouvel onglet, sans quitter Ezial Pro.
export default function SellerRulesModal({ onAccepted }: { onAccepted: () => void }) {
  const [checked, setChecked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    titleRef.current?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previous; };
  }, []);

  // Le focus reste dans la fenêtre (Tab / Maj+Tab).
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab' || !dialogRef.current) return;
    const items = Array.from(dialogRef.current.querySelectorAll<HTMLElement>('a[href], input:not([disabled]), button:not([disabled])'));
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === titleRef.current)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  const accept = async () => {
    if (!checked || saving) return;
    setSaving(true);
    setError('');
    const result = await acceptSellerRules();
    setSaving(false);
    if (result.error) { setError(result.error); return; }
    onAccepted();
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-ink/50 sm:items-center sm:p-6" role="presentation">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="seller-rules-title"
        aria-describedby="seller-rules-intro"
        onKeyDown={onKeyDown}
        className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl sm:p-6"
      >
        <div className="flex items-center gap-2 text-burgundy">
          <ShieldCheck size={20} strokeWidth={1.5} aria-hidden="true" />
          <h2 id="seller-rules-title" ref={titleRef} tabIndex={-1} className="font-display text-xl font-semibold text-ink outline-none">
            Règles de vente et d’hygiène
          </h2>
        </div>
        <p id="seller-rules-intro" className="mt-2 text-sm text-ink/70">Pour continuer à vendre sur Ezial, lisez et acceptez ces règles.</p>
        <ul className="mt-4 list-disc space-y-2 pl-5 text-sm text-ink/85">
          {SELLER_RULES_SUMMARY.map((rule) => <li key={rule}>{rule}</li>)}
        </ul>
        <a
          href={SELLER_RULES_HREF}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-4 inline-flex items-center gap-1.5 self-start text-sm font-medium text-burgundy underline underline-offset-2"
        >
          Lire les règles complètes <ExternalLink size={14} aria-hidden="true" />
          <span className="sr-only">(nouvel onglet)</span>
        </a>
        <label className="mt-5 flex cursor-pointer items-start gap-3 rounded-lg border border-line p-3 text-sm text-ink">
          <input
            type="checkbox"
            checked={checked}
            onChange={(e) => { setChecked(e.target.checked); setError(''); }}
            className="mt-0.5 h-4 w-4 flex-shrink-0 accent-burgundy"
          />
          <span>J’ai lu et j’accepte les règles de vente</span>
        </label>
        {error && <p role="alert" className="mt-3 text-sm text-burgundy-ruby">{error}</p>}
        <button type="button" onClick={() => void accept()} disabled={!checked || saving} className="btn-primary mt-4 w-full disabled:opacity-50">
          {saving ? <Loader2 size={16} className="mx-auto animate-spin" aria-label="Enregistrement…" /> : 'Accepter'}
        </button>
      </div>
    </div>
  );
}
