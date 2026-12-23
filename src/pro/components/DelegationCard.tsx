import { useEffect, useState } from 'react';
import { Loader2, UserCheck } from 'lucide-react';
import { fetchMyDelegation, setMyDelegation } from '@/lib/supabaseDelegation';

// Espace vendeur : autoriser (ou non) l'équipe Ezial à publier des produits pour la boutique. Retirable à tout moment.
export default function DelegationCard() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { let off = false; void fetchMyDelegation().then((v) => { if (!off) setEnabled(v); }); return () => { off = true; }; }, []);
  if (enabled === null) return null; // lecture impossible (fonction absente, hors connexion) : rien n'est affiché
  const toggle = async () => {
    setBusy(true); setError('');
    const next = !enabled;
    const result = await setMyDelegation(next);
    setBusy(false);
    if (result.error) { setError('Impossible de modifier l’autorisation. Réessayez.'); return; }
    setEnabled(next);
  };
  return (
    <section className="card p-4" aria-labelledby="delegation-title">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-burgundy/10 text-burgundy"><UserCheck size={18} /></span>
        <div className="min-w-0 flex-1">
          <h2 id="delegation-title" className="text-sm font-semibold text-ink">Laisser Ezial ajouter mes produits</h2>
          <p className="mt-1 text-xs leading-relaxed text-ink/55">
            {enabled
              ? 'L’équipe Ezial peut créer et modifier des produits dans votre boutique, et seulement cela (ni commandes, ni paiements). Vous les voyez dans « Mes produits » et pouvez les modifier ou les retirer.'
              : 'Si vous le souhaitez, l’équipe Ezial peut ajouter des produits pour vous. Rien ne se fait sans votre accord, que vous pouvez retirer à tout moment.'}
          </p>
          {error && <p className="mt-2 text-xs text-burgundy">{error}</p>}
          <button type="button" onClick={() => void toggle()} disabled={busy} className={enabled ? 'btn-outline mt-3 !py-2 text-sm' : 'btn-primary mt-3 !py-2 text-sm'}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : null} {enabled ? 'Retirer mon autorisation' : 'J’autorise Ezial'}
          </button>
          {enabled && <p className="mt-2 text-[11px] font-medium text-green-700">Autorisation active</p>}
        </div>
      </div>
    </section>
  );
}
