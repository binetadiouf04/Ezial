import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, RefreshCw, Wallet } from 'lucide-react';
import { fetchSellersOwed, paySellerManually, PROVIDER_LABEL, type OwedShop, type PayProvider } from '@/lib/supabaseAdminPayDue';
import { formatFCFA } from '../../data';
import AdminSupplierPayouts from './AdminSupplierPayouts';
import AdminWaveFinance from './AdminWaveFinance';

// « À payer » : qui l'on doit payer, combien, et sur quel compte (celui que la personne a fourni).
// Plan B quand l'envoi automatique n'est pas possible : on paie depuis l'application Wave ou Orange Money,
// puis on note la référence ici (même écritures que l'envoi automatique, aucun double versement).

type Sub = 'sellers' | 'suppliers' | 'drivers';
const SUBS: { id: Sub; label: string }[] = [{ id: 'sellers', label: 'Vendeurs' }, { id: 'suppliers', label: 'Fournisseurs' }, { id: 'drivers', label: 'Livreurs' }];

function SellersDue() {
  const [shops, setShops] = useState<OwedShop[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [open, setOpen] = useState<OwedShop | null>(null);
  const [provider, setProvider] = useState<PayProvider>('orange_money');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    const res = await fetchSellersOwed();
    if ('error' in res) setError(res.error); else setShops(res.shops);
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const start = (s: OwedShop) => {
    setOpen(s); setProvider(s.methods[0]?.provider ?? 'orange_money'); setReference(''); setNote(''); setFormError(''); setDone('');
  };
  const confirm = async () => {
    if (!open) return;
    setBusy(true); setFormError('');
    const res = await paySellerManually(open.shopId, provider, reference.trim(), note.trim());
    setBusy(false);
    if ('error' in res) { setFormError(res.error); return; }
    setDone(`${formatFCFA(res.amount)} enregistrés pour ${open.name} (${PROVIDER_LABEL[provider]}).`);
    setOpen(null);
    void load();
  };

  const method = open?.methods.find((m) => m.provider === provider);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-ink/55">Sommes dues aux vendeuses (hors boutique officielle). Les versements automatiques les règlent seuls quand ils sont actifs.</p>
        <button type="button" className="btn-ghost flex-shrink-0" onClick={() => void load()} aria-label="Actualiser"><RefreshCw size={16} /></button>
      </div>
      {done && <p className="flex items-start gap-2 rounded-xl bg-green-50 p-3 text-sm text-green-800"><CheckCircle2 size={16} className="mt-0.5 shrink-0" />{done}</p>}
      {error && <p className="flex items-start gap-2 rounded-xl bg-burgundy/5 p-3 text-sm text-burgundy"><AlertCircle size={16} className="mt-0.5 shrink-0" />{error}</p>}
      {loading ? (
        <div className="card p-8 text-center"><Loader2 size={18} className="mx-auto animate-spin text-ink/30" /></div>
      ) : shops.length === 0 && !error ? (
        <div className="card p-8 text-center text-sm text-ink/50">Rien à payer aux vendeuses pour le moment.</div>
      ) : (
        <ul className="space-y-2">
          {shops.map((s) => (
            <li key={s.shopId} className="card space-y-2 p-4">
              <div className="flex items-center justify-between gap-3">
                <p className="min-w-0 truncate text-sm font-semibold text-ink">{s.name}</p>
                <p className="flex-shrink-0 text-base font-semibold text-burgundy">{formatFCFA(s.total)}</p>
              </div>
              {s.methods.length === 0
                ? <p className="text-xs text-amber-700">Aucun compte de réception validé : demandez à la vendeuse d'enregistrer son numéro Wave ou Orange Money.</p>
                : <p className="text-xs text-ink/55">{s.methods.map((m) => `${PROVIDER_LABEL[m.provider]} ${m.phone}${m.holder ? ` (${m.holder})` : ''}`).join(' · ')}</p>}
              {s.inProgress > 0 && <p className="text-xs text-amber-700">Un envoi automatique de {formatFCFA(s.inProgress)} est en cours : patientez avant de payer à la main.</p>}
              <button type="button" className="btn-primary min-h-[44px] w-full sm:w-auto" disabled={s.methods.length === 0 || s.inProgress > 0 || s.total <= 0} onClick={() => start(s)}>
                <Wallet size={16} /> Faire un paiement
              </button>
            </li>
          ))}
        </ul>
      )}

      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center" role="dialog" aria-modal="true" aria-label="Paiement manuel">
          <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-5">
            <div>
              <h3 className="font-display text-xl font-semibold text-ink">Payer {open.name}</h3>
              <p className="mt-1 text-sm text-ink/60">Montant : <strong>{formatFCFA(open.total)}</strong></p>
            </div>
            <fieldset className="space-y-2">
              <legend className="mb-1 text-xs font-semibold text-ink/70">Compte de la vendeuse</legend>
              {open.methods.map((m) => (
                <label key={m.provider} className={`opt-row cursor-pointer ${provider === m.provider ? 'opt-row-active' : ''}`}>
                  <input type="radio" name="prov" className="sr-only" checked={provider === m.provider} onChange={() => setProvider(m.provider)} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-ink">{PROVIDER_LABEL[m.provider]}</span>
                    <span className="block truncate text-xs text-ink/55">{m.phone}{m.holder ? ` · ${m.holder}` : ''}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            <p className="rounded-lg bg-cream p-3 text-xs leading-relaxed text-ink/70">
              1. Envoyez <strong>{formatFCFA(open.total)}</strong> au <strong>{method?.phone}</strong> depuis votre application {PROVIDER_LABEL[provider]}.<br />
              2. Recopiez ici la référence de la transaction.
            </p>
            <div>
              <label className="co-label" htmlFor="pay-ref">Référence du paiement</label>
              <input id="pay-ref" className="co-input" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Ex. : MP261217.1234.A56789" autoCapitalize="characters" />
            </div>
            <div>
              <label className="co-label" htmlFor="pay-note">Note (optionnelle)</label>
              <input id="pay-note" className="co-input" value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
            {formError && <p className="flex items-start gap-1.5 text-sm text-burgundy"><AlertCircle size={15} className="mt-0.5 shrink-0" />{formError}</p>}
            <div className="flex gap-2">
              <button type="button" className="btn-outline min-h-[48px] flex-1" disabled={busy} onClick={() => setOpen(null)}>Annuler</button>
              <button type="button" className="btn-primary min-h-[48px] flex-1" disabled={busy || reference.trim().length < 4} onClick={() => void confirm()}>
                {busy ? 'Enregistrement…' : 'C’est payé'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function AdminPayDue() {
  const [sub, setSub] = useState<Sub>('sellers');
  return (
    <div className="space-y-4">
      <div className="flex w-fit rounded-full border border-line p-1">
        {SUBS.map((s) => (
          <button key={s.id} onClick={() => setSub(s.id)} className={`rounded-full px-4 py-1.5 text-sm font-medium transition-colors ${sub === s.id ? 'bg-burgundy text-white' : 'text-ink/60'}`}>{s.label}</button>
        ))}
      </div>
      {sub === 'sellers' && <SellersDue />}
      {sub === 'suppliers' && <AdminSupplierPayouts />}
      {sub === 'drivers' && <AdminWaveFinance />}
    </div>
  );
}
