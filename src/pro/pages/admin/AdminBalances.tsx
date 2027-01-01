import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Loader2, RefreshCw } from 'lucide-react';
import {
  OWNER_PROVIDER_LABEL, OWNER_STATUS_LABEL, hasOpenTransfer, maxTransfer, parseAmountInput, transferError,
  type OwnerAccount, type OwnerProvider, type OwnerWallet,
} from '@/lib/ownerWalletCore';
import { fetchOwnerWallet, requestOwnerTransfer, resolveOwnerTransfer, setOwnerRealBalance } from '@/lib/supabaseOwnerWallet';
import { formatFCFA } from '../../data';

// « Mon solde » : ce que la propriétaire peut retirer sur chaque compte, et le bouton pour l'envoyer sur son numéro.
// Calculé par la base ; ce qui est dû (fournisseurs, livreurs, remboursements) n'est jamais proposé.

const niceDate = (iso: string) => new Date(iso).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dakar' });
const nicePhone = (p: string) => p.replace(/^\+221(\d{2})(\d{3})(\d{2})(\d{2})$/, '$1 $2 $3 $4');
const inputClass = 'w-full rounded-lg border border-line bg-white px-3 py-2.5 text-base text-ink focus:border-burgundy focus:outline-none';
const mainButton = 'rounded-full bg-burgundy px-5 py-2.5 text-sm font-medium text-white disabled:opacity-40';
const softButton = 'rounded-full border border-line px-5 py-2.5 text-sm font-medium text-ink/70';

function AccountCard({ wallet, account, onDone }: { wallet: OwnerWallet; account: OwnerAccount; onDone: () => Promise<void> }) {
  const [mode, setMode] = useState<'idle' | 'amount' | 'confirm' | 'real'>('idle');
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Même identifiant tant que la demande n'a pas abouti : un double toucher ou un réseau coupé ne crée jamais deux transferts.
  const requestId = useRef('');
  const name = OWNER_PROVIDER_LABEL[account.provider];
  const amount = parseAmountInput(value);
  const max = maxTransfer(wallet, account);
  const open = (next: 'amount' | 'real') => { requestId.current = crypto.randomUUID(); setValue(''); setError(''); setMode(next); };

  const check = () => {
    const problem = transferError(wallet, account, amount, formatFCFA);
    setError(problem ?? '');
    if (!problem) setMode('confirm');
  };
  const submit = async (action: () => Promise<string | null>) => {
    if (busy) return;
    setBusy(true); setError('');
    const problem = await action();
    if (problem) setError(problem); else { setMode('idle'); await onDone(); }
    setBusy(false);
  };

  return (
    <section className="card p-4 sm:p-5" aria-label={name}>
      <h2 className="text-sm font-semibold text-ink/60">{name}</h2>
      <p className="mt-1 font-display text-3xl font-semibold tabular-nums text-ink">{formatFCFA(account.available)}</p>
      <p className="text-sm text-ink/60">que vous pouvez retirer</p>

      <dl className="mt-3 divide-y divide-line border-y border-line text-sm">
        <div className="flex justify-between gap-3 py-2"><dt className="text-ink/60">Sur le compte</dt><dd className="tabular-nums text-ink">{formatFCFA(account.balance)}</dd></div>
        {account.due.map((d) => <div key={d.label} className="flex justify-between gap-3 py-2"><dt className="text-ink/60">{d.label}</dt><dd className="tabular-nums text-ink">{formatFCFA(d.amount)}</dd></div>)}
      </dl>

      {error && <p role="alert" className="mt-3 flex items-start gap-1.5 text-sm text-burgundy"><AlertCircle size={15} className="mt-0.5 flex-shrink-0" /> {error}</p>}

      {mode === 'idle' && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="button" className={mainButton} disabled={!wallet.enabled || max <= 0 || hasOpenTransfer(wallet)} onClick={() => open('amount')}>Transférer</button>
          <button type="button" className="py-2 text-sm text-ink/60 underline" onClick={() => open('real')}>Corriger le solde</button>
        </div>
      )}
      {mode === 'amount' && (
        <form className="mt-4 space-y-3" onSubmit={(e) => { e.preventDefault(); check(); }}>
          <label className="block text-sm text-ink/70">Montant à envoyer (maximum {formatFCFA(max)})
            <input autoFocus inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} className={`${inputClass} mt-1`} />
          </label>
          <div className="flex gap-2"><button type="submit" className={mainButton}>Continuer</button><button type="button" className={softButton} onClick={() => setMode('idle')}>Annuler</button></div>
        </form>
      )}
      {mode === 'confirm' && amount !== null && (
        <div className="mt-4 space-y-3">
          <p className="text-sm text-ink">Envoyer <strong>{formatFCFA(amount)}</strong> sur votre {name}, au <strong className="whitespace-nowrap">{nicePhone(account.phone)}</strong> ?</p>
          <div className="flex gap-2">
            <button type="button" disabled={busy} className={mainButton} onClick={() => void submit(() => requestOwnerTransfer(account.provider, amount, requestId.current))}>{busy ? 'Envoi…' : 'Oui, envoyer'}</button>
            <button type="button" disabled={busy} className={softButton} onClick={() => setMode('idle')}>Annuler</button>
          </div>
        </div>
      )}
      {mode === 'real' && (
        <form className="mt-4 space-y-3" onSubmit={(e) => { e.preventDefault(); if (amount === null) setError('Indiquez le solde affiché.'); else void submit(() => setOwnerRealBalance(account.provider, amount)); }}>
          <label className="block text-sm text-ink/70">Solde affiché maintenant dans votre compte professionnel {name}
            <input autoFocus inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} className={`${inputClass} mt-1`} />
          </label>
          <div className="flex gap-2"><button type="submit" disabled={busy} className={mainButton}>Enregistrer</button><button type="button" className={softButton} onClick={() => setMode('idle')}>Annuler</button></div>
        </form>
      )}
    </section>
  );
}

export default function AdminBalances() {
  const [wallet, setWallet] = useState<OwnerWallet | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const res = await fetchOwnerWallet();
    if ('error' in res) setError(res.error); else { setError(''); setWallet(res.wallet); }
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);
  // Transfert en cours : le résultat arrive tout seul.
  const waiting = wallet !== null && hasOpenTransfer(wallet);
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => void load(), 8000);
    return () => window.clearInterval(timer);
  }, [waiting, load]);

  const resolve = async (id: string, received: boolean) => {
    const problem = await resolveOwnerTransfer(id, received);
    if (problem) setError(problem); else await load();
  };
  const label = (p: OwnerProvider) => OWNER_PROVIDER_LABEL[p];

  return (
    <div className="space-y-4">
      {error && <p role="alert" className="flex items-start gap-1.5 rounded-lg bg-burgundy/5 p-3 text-sm text-burgundy"><AlertCircle size={15} className="mt-0.5 flex-shrink-0" /> {error}</p>}
      {loading && <div className="card p-10 text-center"><Loader2 size={20} className="mx-auto animate-spin text-ink/30" /></div>}
      {wallet && (
        <>
          <div className="card flex items-start justify-between gap-3 p-4 sm:p-5">
            <div>
              <p className="text-sm font-semibold text-ink/60">Chiffre d’affaires</p>
              <p className="mt-1 font-display text-3xl font-semibold tabular-nums text-ink">{formatFCFA(wallet.sales)}</p>
              <p className="text-sm text-ink/60">{wallet.orders} commande{wallet.orders > 1 ? 's' : ''} payée{wallet.orders > 1 ? 's' : ''}</p>
            </div>
            <button type="button" onClick={() => void load()} className="flex-shrink-0 rounded-full border border-line p-2.5 text-ink/60 hover:bg-cream" aria-label="Actualiser"><RefreshCw size={16} /></button>
          </div>
          {!wallet.enabled && <p className="rounded-lg bg-cream p-3 text-sm text-ink/70">Les transferts seront allumés après un premier essai avec un petit montant.</p>}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {wallet.accounts.map((a) => <AccountCard key={a.provider} wallet={wallet} account={a} onDone={load} />)}
          </div>
          <p className="text-sm text-ink/60">Limite : {formatFCFA(wallet.dailyMax)} par jour. Il reste {formatFCFA(wallet.leftToday)} aujourd’hui.</p>
          {wallet.history.length > 0 && (
            <section className="card p-4 sm:p-5">
              <h2 className="text-sm font-semibold text-ink">Mes transferts</h2>
              <ul className="mt-2 divide-y divide-line">
                {wallet.history.map((t) => (
                  <li key={t.id} className="py-3 text-sm">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="font-medium tabular-nums text-ink">{formatFCFA(t.amount)} · {label(t.provider)}</span>
                      <span className={t.status === 'failed' || t.status === 'unknown' ? 'text-burgundy' : 'text-ink/60'}>{OWNER_STATUS_LABEL[t.status]}</span>
                    </div>
                    <p className="text-ink/50">{niceDate(t.at)}</p>
                    {t.canResolve && (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <span className="w-full text-ink/70">Regardez dans {label(t.provider)} : avez-vous reçu cet argent ?</span>
                        <button type="button" className={softButton} onClick={() => void resolve(t.id, true)}>Oui, reçu</button>
                        <button type="button" className={softButton} onClick={() => void resolve(t.id, false)}>Non, pas reçu</button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
