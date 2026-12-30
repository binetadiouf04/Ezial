import { useCallback, useEffect, useRef, useState } from 'react';
import { Gift, Loader2, Wallet } from 'lucide-react';
import { cancelDriverBonus, fetchAdminDriverWallets, giveDriverBonus } from '@/lib/supabaseAdminDrivers';
import type { AdminDriverWallet } from '@/lib/adminDriverWalletCore';
import { bonusInputError, formatFcfa } from '@/lib/driverWalletCore';
import { usePro } from '../ProContext';

const day = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { timeZone: 'Africa/Dakar', day: 'numeric', month: 'short' });

/** Fiche d'un livreur : reste à payer, déjà payé, puis le détail des paiements et des livraisons. */
export default function AdminDriverWalletCard({ driverId, firstName }: { driverId: string; firstName: string }) {
  const { navigate } = usePro();
  const [wallet, setWallet] = useState<AdminDriverWallet | null>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading');
  const [form, setForm] = useState<'closed' | 'edit' | 'confirm'>('closed');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [cancelId, setCancelId] = useState<string | null>(null);
  // Une même prime garde le même identifiant, même envoyée deux fois : la base n'en crée qu'une.
  const requestId = useRef(crypto.randomUUID());

  const load = useCallback(async () => {
    const list = await fetchAdminDriverWallets(driverId);
    setWallet(list?.[0] ?? null);
    setState(list?.[0] ? 'ok' : 'error');
  }, [driverId]);
  useEffect(() => { void load(); }, [load]);

  const value = amount.trim() === '' ? null : Number(amount.replace(/\s/g, ''));
  const give = async () => {
    if (value === null || busy) return;
    setBusy(true); setError('');
    const res = await giveDriverBonus(driverId, value, note, requestId.current);
    setBusy(false);
    if (res.error) { setError(res.error); return; }
    requestId.current = crypto.randomUUID();
    setForm('closed'); setAmount(''); setNote('');
    await load();
  };
  const cancel = async (id: string) => {
    setBusy(true); setError('');
    const res = await cancelDriverBonus(id);
    setBusy(false); setCancelId(null);
    if (res.error) { setError(res.error); return; }
    await load();
  };

  if (state === 'loading') return <div className="card p-6 text-center"><Loader2 size={18} className="mx-auto animate-spin text-ink/30" /></div>;
  if (!wallet) return <p className="card p-4 text-sm text-ink/55">Solde indisponible. Réessayez dans un instant.</p>;

  const tiles: [string, number][] = [['Déjà payé', wallet.paid], ['Livraisons en cours', wallet.upcoming], ['Total gagné', wallet.earned]];
  return (
    <section className="space-y-3" aria-label="Solde du livreur">
      <div className="rounded-2xl bg-burgundy p-5 text-cream">
        <p className="flex items-center gap-1.5 text-xs uppercase tracking-wider text-cream/70"><Wallet size={14} aria-hidden="true" /> Reste à payer</p>
        <p className="mt-1 font-display text-3xl font-semibold">{formatFcfa(wallet.due + wallet.inProgress)}</p>
        {wallet.inProgress > 0 && <p className="mt-1 text-xs text-cream/80">Dont {formatFcfa(wallet.inProgress)} déjà demandés, envoi en cours.</p>}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {tiles.map(([label, n]) => <div key={label} className="card p-3"><p className="text-xs text-ink/50">{label}</p><p className="mt-0.5 text-sm font-semibold text-ink">{formatFcfa(n)}</p></div>)}
      </div>

      {error && <p className="rounded-xl bg-burgundy/5 p-3 text-sm text-burgundy" role="alert">{error}</p>}
      {form === 'closed' && <button type="button" onClick={() => { setError(''); setForm('edit'); }} className="btn-outline w-full"><Gift size={16} aria-hidden="true" /> Donner une prime</button>}
      {form === 'edit' && (
        <div className="card space-y-3 p-4">
          <label className="block text-xs text-ink/55">Montant (FCFA)
            <input className="input-field mt-1 w-full" inputMode="numeric" placeholder="1000" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d\s]/g, ''))} />
          </label>
          <label className="block text-xs text-ink/55">Raison, vue par {firstName} (optionnel)
            <input className="input-field mt-1 w-full" maxLength={120} placeholder="Merci pour cette semaine" value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          {value !== null && bonusInputError(value) && <p className="text-xs text-burgundy">{bonusInputError(value)}</p>}
          <div className="flex gap-2">
            <button type="button" className="btn-outline flex-1" onClick={() => setForm('closed')}>Retour</button>
            <button type="button" className="btn-primary flex-1" disabled={bonusInputError(value) !== null} onClick={() => setForm('confirm')}>Continuer</button>
          </div>
        </div>
      )}
      {form === 'confirm' && value !== null && (
        <div className="card space-y-3 p-4">
          <p className="text-sm text-ink">Donner <strong>{formatFcfa(value)}</strong> de prime à {firstName} ? Elle s’ajoute à son solde et il est prévenu.</p>
          <div className="flex gap-2">
            <button type="button" className="btn-outline flex-1" disabled={busy} onClick={() => setForm('edit')}>Modifier</button>
            <button type="button" className="btn-primary flex-1" disabled={busy} onClick={() => void give()}>{busy ? <Loader2 size={16} className="animate-spin" /> : 'Confirmer'}</button>
          </div>
        </div>
      )}

      {wallet.bonuses.length > 0 && (
        <details className="card p-4">
          <summary className="min-h-[28px] cursor-pointer text-sm font-semibold text-ink">Primes ({wallet.bonuses.length})</summary>
          <ul className="mt-2 divide-y divide-line">
            {wallet.bonuses.map((b) => (
              <li key={b.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span className="min-w-0 break-words text-ink/60">{b.at && day(b.at)} · {b.note || 'Prime'}
                  <button type="button" disabled={busy} onClick={() => (cancelId === b.id ? void cancel(b.id) : setCancelId(b.id))} className="block min-h-[36px] text-xs text-burgundy">{cancelId === b.id ? 'Confirmer l’annulation' : 'Annuler'}</button></span>
                <span className="flex-shrink-0 font-semibold text-ink">{formatFcfa(b.amount)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}

      <details className="card p-4">
        <summary className="min-h-[28px] cursor-pointer text-sm font-semibold text-ink">Paiements ({wallet.payments.length})</summary>
        <ul className="mt-2 divide-y divide-line">
          {wallet.payments.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <span className="text-ink/60">{p.at && day(p.at)} · {p.label}</span><span className="flex-shrink-0 font-semibold text-ink">{formatFcfa(p.amount)}</span>
            </li>
          ))}
          {wallet.payments.length === 0 && <li className="py-2.5 text-sm text-ink/50">Aucun paiement.</li>}
        </ul>
      </details>
      <details className="card p-4">
        <summary className="min-h-[28px] cursor-pointer text-sm font-semibold text-ink">Livraisons ({wallet.deliveries.length})</summary>
        <ul className="mt-2 divide-y divide-line">
          {wallet.deliveries.map((d) => (
            <li key={d.orderId}>
              <button type="button" onClick={() => navigate(`/admin/commandes/${d.orderId}`)} className="flex min-h-[44px] w-full items-center justify-between gap-3 py-2 text-left text-sm">
                <span className="text-ink/60"><span className="font-medium text-ink">N° {Number(d.orderNumber.split('-').pop()) || d.orderNumber}</span> · {d.neighborhood} · {d.deliveredAt ? day(d.deliveredAt) : 'en cours'}</span>
                <span className="flex-shrink-0 font-semibold text-ink">{formatFcfa(d.gain)}</span>
              </button>
            </li>
          ))}
          {wallet.deliveries.length === 0 && <li className="py-2.5 text-sm text-ink/50">Aucune livraison.</li>}
        </ul>
      </details>
    </section>
  );
}
