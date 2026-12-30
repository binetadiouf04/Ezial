import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Wallet, AlertCircle, CheckCircle2, Gift } from 'lucide-react';
import { fetchDriverWallet, requestDriverWithdrawal, submitDriverPayoutPhone } from '@/lib/supabaseWaveFinance';
import { formatFcfa, maskPhone, withdrawalInputError, WITHDRAWAL_LABELS, type DriverWallet } from '@/lib/driverWalletCore';

function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('fr-FR', { timeZone: 'Africa/Dakar', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

const newRequestId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);

// Gains et retraits du livreur. Les chiffres viennent du serveur (livraisons terminées seulement) ;
// la demande réserve le montant côté serveur et part par Wave, ou est réglée par Ezial tant que l'envoi automatique est éteint.
export default function DriverEarnings() {
  const [wallet, setWallet] = useState<DriverWallet | null>(null);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [amount, setAmount] = useState('');
  const [all, setAll] = useState(false);
  const [step, setStep] = useState<'form' | 'confirm'>('form');
  const [busy, setBusy] = useState(false);
  const [phone, setPhone] = useState('');
  const [provider, setProvider] = useState<'wave' | 'orange_money'>('orange_money');
  const [editPhone, setEditPhone] = useState(false);
  const requestId = useRef(newRequestId());

  const load = useCallback(async () => {
    const res = await fetchDriverWallet();
    if (res.missing) setMissing(true);
    else if (res.error) setError(res.error);
    else setWallet(res.data);
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (loading) return <div className="card p-10 text-center"><Loader2 size={20} className="mx-auto animate-spin text-ink/30" /></div>;
  if (missing) return <div className="card p-6 text-center text-sm text-ink/55">Les gains seront bientôt disponibles ici.</div>;
  if (!wallet) return <div className="card p-6 text-center text-sm text-burgundy">{error || 'Gains indisponibles.'}</div>;

  const parsed = amount.trim() === '' ? null : Number(amount.replace(/\s/g, ''));
  const value = all ? wallet.available : parsed;
  const inputError = withdrawalInputError(wallet, parsed, all);

  const savePhone = async () => {
    setBusy(true); setError(''); setMessage('');
    const res = await submitDriverPayoutPhone(phone, provider);
    setBusy(false);
    if (res.error) { setError(res.error); return; }
    setMessage(res.data === 'pending_review' ? 'Nouveau numéro envoyé : Ezial le vérifie avant les prochains retraits.' : 'Numéro Wave enregistré.');
    setEditPhone(false); setPhone('');
    await load();
  };

  const confirm = async () => {
    setBusy(true); setError(''); setMessage('');
    const res = await requestDriverWithdrawal(parsed, all, requestId.current);
    setBusy(false);
    if (res.error) { setError(res.error); setStep('form'); return; }
    setMessage(`Votre demande de retrait de ${formatFcfa(res.data?.amount ?? 0)} a bien été enregistrée.`);
    requestId.current = newRequestId();
    setAmount(''); setAll(false); setStep('form');
    await load();
  };

  const tiles: [string, number][] = [
    ['Gains en attente', wallet.pendingGains], ['Retraits en cours', wallet.reserved], ['Total retiré', wallet.withdrawn],
    ['Cette semaine', wallet.week], ['Cette année', wallet.year],
  ];

  return (
    <div className="space-y-5">
      <h1 className="font-display text-2xl font-semibold text-ink">Mes gains</h1>

      <div className="rounded-2xl bg-burgundy p-5 text-cream">
        <p className="text-xs uppercase tracking-wider text-cream/70">Solde disponible</p>
        <p className="mt-1 font-display text-3xl font-semibold">{formatFcfa(wallet.available)}</p>
        <p className="mt-1 text-xs text-cream/70">Livraisons terminées et primes, moins les retraits.</p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        {tiles.map(([label, n]) => (
          <div key={label} className="card p-3">
            <p className="text-xs text-ink/50">{label}</p>
            <p className="text-sm font-semibold text-ink">{formatFcfa(n)}</p>
          </div>
        ))}
      </div>

      {message && <p className="flex items-start gap-2 rounded-xl bg-green-50 p-3 text-sm text-green-700"><CheckCircle2 size={16} className="mt-0.5 shrink-0" />{message}</p>}
      {error && <p className="flex items-start gap-2 rounded-xl bg-burgundy/5 p-3 text-sm text-burgundy"><AlertCircle size={16} className="mt-0.5 shrink-0" />{error}</p>}

      {wallet.bonuses.length > 0 && (
        <section className="rounded-xl border border-green-200 bg-green-50 p-4">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-green-800"><Gift size={16} aria-hidden="true" /> Primes reçues</h2>
          <p className="mt-0.5 text-xs text-green-800/80">Déjà comptées dans votre solde.</p>
          <ul className="mt-2 divide-y divide-green-200">
            {wallet.bonuses.map((b) => (
              <li key={b.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="min-w-0 text-ink/70"><span className="block break-words font-medium text-ink">{b.note || 'Prime'}</span>{formatDate(b.at)}</span>
                <span className="flex-shrink-0 font-semibold text-green-800">+ {formatFcfa(b.amount)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card space-y-3 p-4">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-ink"><Wallet size={16} /> Où recevoir mon argent</h2>
        {wallet.phone && !editPhone && (
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm text-ink">{wallet.provider === 'orange_money' ? 'Orange Money' : 'Wave'} · {maskPhone(wallet.phone)}</p>
            <button type="button" className="text-xs font-semibold text-burgundy" onClick={() => setEditPhone(true)}>Changer</button>
          </div>
        )}
        {wallet.pendingPhone && <p className="text-xs text-ink/55">Nouveau numéro {maskPhone(wallet.pendingPhone)} en cours de vérification par Ezial.</p>}
        {(!wallet.phone || editPhone) && (
          <div className="space-y-2">
            <div className="flex gap-2" role="radiogroup" aria-label="Moyen de réception">
              {([['orange_money', 'Orange Money'], ['wave', 'Wave']] as const).map(([id, label]) => (
                <button key={id} type="button" role="radio" aria-checked={provider === id} onClick={() => setProvider(id)}
                  className={`min-h-[44px] flex-1 rounded-lg border px-3 text-sm font-medium ${provider === id ? 'border-burgundy bg-burgundy/5 text-burgundy' : 'border-ink/15 text-ink/70'}`}>{label}</button>
              ))}
            </div>
          <div className="flex gap-2">
            <input className="input-field flex-1" inputMode="tel" placeholder="77 123 45 67" value={phone} onChange={(e) => setPhone(e.target.value)} />
            <button type="button" className="btn-primary" disabled={busy || phone.trim().length < 9} onClick={() => void savePhone()}>Enregistrer</button>
          </div>
          </div>
        )}
      </section>

      <section className="card space-y-3 p-4">
        <h2 className="text-sm font-semibold text-ink">Demander un paiement</h2>
        {step === 'form' ? (
          <>
            <input className="input-field w-full" inputMode="numeric" placeholder="Montant en FCFA" value={all ? String(wallet.available) : amount}
              disabled={all} onChange={(e) => setAmount(e.target.value.replace(/[^\d\s]/g, ''))} />
            <label className="flex items-center gap-2 text-sm text-ink/70">
              <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Tout retirer ({formatFcfa(wallet.available)})
            </label>
            {(wallet.min !== null || wallet.max !== null) && (
              <p className="text-xs text-ink/50">
                {wallet.min !== null && `Minimum ${formatFcfa(wallet.min)}. `}{wallet.max !== null && `Maximum ${formatFcfa(wallet.max)}.`}
              </p>
            )}
            {inputError && (parsed !== null || all) && <p className="text-xs text-burgundy">{inputError}</p>}
            <button type="button" className="btn-primary w-full" disabled={!!inputError} onClick={() => setStep('confirm')}>Retirer mon argent</button>
          </>
        ) : (
          <>
            <p className="text-sm text-ink">
              Retirer <strong>{formatFcfa(value ?? 0)}</strong> vers votre compte {wallet.provider === 'orange_money' ? 'Orange Money' : 'Wave'} <strong>{maskPhone(wallet.phone)}</strong> ?
            </p>
            <div className="flex gap-2">
              <button type="button" className="btn-outline flex-1" disabled={busy} onClick={() => setStep('form')}>Modifier</button>
              <button type="button" className="btn-primary flex-1" disabled={busy} onClick={() => void confirm()}>
                {busy ? <Loader2 size={16} className="mx-auto animate-spin" /> : 'Confirmer'}
              </button>
            </div>
          </>
        )}
      </section>

      <section>
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink/40">Historique des retraits</h2>
        {wallet.history.length === 0 ? (
          <p className="card p-4 text-center text-sm text-ink/50">Aucun retrait pour le moment.</p>
        ) : (
          <ul className="space-y-2">
            {wallet.history.map((h) => (
              <li key={h.id} className="card flex items-center justify-between gap-3 p-3">
                <div>
                  <p className="text-sm font-semibold text-ink">{formatFcfa(h.amount)}</p>
                  <p className="text-xs text-ink/50">{formatDate(h.createdAt)}</p>
                </div>
                <span className={`text-xs font-semibold ${h.status === 'succeeded' ? 'text-green-700' : h.status === 'failed' || h.status === 'cancelled' ? 'text-burgundy' : 'text-ink/60'}`}>
                  {WITHDRAWAL_LABELS[h.status]}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
