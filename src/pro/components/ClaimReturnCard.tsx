import { useCallback, useEffect, useState } from 'react';
import { Loader2, Undo2 } from 'lucide-react';
import { supabase } from '@/lib/supabaseClient';
import { formatFcfa } from '@/lib/driverWalletCore';
import { fetchAdminDrivers, type AdminDriverSummary } from '@/lib/supabaseAdminDrivers';
import { parseClaimReturnInfo, returnAmount, returnMessage, returnProgress, type ClaimReturnInfo } from '@/lib/claimReturnCore';
import { RETURN_FEE_FCFA, suggestedReturnFee } from '@/shared/returnRules';
import { usePro } from '../ProContext';

/** Réclamation : accepter le retour (somme, message, livreur), puis suivre la récupération. Le remboursement part quand le livreur a l'article. */
export default function ClaimReturnCard({ claimId, motif, claimedAt, onDone, onInfo }: { claimId: string; motif: string; claimedAt: string; onDone: () => void; onInfo: (info: ClaimReturnInfo | null) => void }) {
  const { navigate } = usePro();
  const [info, setInfo] = useState<ClaimReturnInfo | null>(null);
  const [drivers, setDrivers] = useState<AdminDriverSummary[]>([]);
  const [open, setOpen] = useState(false);
  const [itemId, setItemId] = useState('');
  const [amount, setAmount] = useState('');
  const [message, setMessage] = useState('');
  const [withFee, setWithFee] = useState(() => suggestedReturnFee(motif, claimedAt) > 0);
  const [edited, setEdited] = useState(false);
  const [driverId, setDriverId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.rpc('admin_claim_return_info', { p_claim_id: claimId });
    const next = e ? null : parseClaimReturnInfo(data);
    setInfo(next);
    onInfo(next);
  }, [claimId, onInfo]);
  useEffect(() => { void load(); }, [load]);

  if (!info || (!info.eligible && !info.pickup)) return null;
  if (info.pickup) {
    return (
      <section className="card space-y-2 p-5" aria-label="Retour de l’article">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-ink"><Undo2 size={15} aria-hidden="true" /> Retour de l’article</h2>
        <p className="text-sm text-ink/70">{returnProgress(info.pickup)}</p>
        <button type="button" onClick={() => navigate('/admin/livraisons/pickup')} className="min-h-[44px] text-sm font-medium text-burgundy underline">Voir dans Pick up</button>
      </section>
    );
  }

  const item = info.items.find((i) => i.id === itemId);
  const value = returnAmount(amount, info.left);
  const wallet = info.provider === 'wave' ? 'Wave' : 'Orange Money';
  // Somme proposée : le prix de l'article, moins les frais de retour quand ils s'appliquent.
  const choose = (id: string, fee = withFee) => {
    const next = info.items.find((i) => i.id === id);
    const sum = Math.min(Math.max(0, (next?.amount ?? 0) - (fee ? RETURN_FEE_FCFA : 0)), info.left);
    setItemId(id);
    setAmount(sum ? String(sum) : '');
    if (!edited) setMessage(next ? returnMessage(info.firstName, next.name, sum, fee ? RETURN_FEE_FCFA : 0) : '');
  };
  const changeAmount = (raw: string) => {
    const clean = raw.replace(/[^\d\s]/g, '');
    setAmount(clean);
    const sum = returnAmount(clean, info.left);
    if (!edited && item && sum) setMessage(returnMessage(info.firstName, item.name, sum, withFee ? RETURN_FEE_FCFA : 0));
  };
  const start = async () => {
    setError(''); setOpen(true); setDriverId(info.driverId);
    if (info.itemId || info.items.length === 1) choose(info.itemId || info.items[0].id);
    setDrivers((await fetchAdminDrivers()).filter((d) => !d.isSuspended));
  };
  const send = async () => {
    if (!item || value === null || busy) return;
    setBusy(true); setError('');
    const { error: e } = await supabase.rpc('admin_accept_return', { p_claim_id: claimId, p_item_id: item.id, p_amount: value, p_message: message, p_driver_id: driverId || null });
    setBusy(false);
    if (e) { setError(e.code === 'P0001' ? e.message : 'Retour non enregistré. Vérifiez votre connexion et réessayez.'); return; }
    setOpen(false);
    await load();
    onDone();
  };

  return (
    <section className="card space-y-3 p-5" aria-label="Accepter le retour">
      <h2 className="text-sm font-semibold text-ink">Accepter le retour</h2>
      {!open ? (
        <>
          <p className="text-sm text-ink/60">Vous choisissez la somme, la cliente reçoit votre message et un livreur est prévenu.</p>
          <button type="button" onClick={() => void start()} className="btn-primary min-h-[48px] w-full">Accepter le retour</button>
        </>
      ) : (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <label className="block text-sm text-ink/60">Article rendu
            <select required className="input-field mt-1" value={itemId} onChange={(e) => choose(e.target.value)}>
              <option value="">Choisir</option>
              {info.items.map((i) => <option key={i.id} value={i.id}>{i.name}{i.options && ` (${i.options})`}, {formatFcfa(i.amount)}</option>)}
            </select>
          </label>
          <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 text-sm text-ink">
            <input type="checkbox" className="h-5 w-5 flex-shrink-0 rounded border-ink/30 text-burgundy focus:ring-burgundy/30" checked={withFee} onChange={(e) => { setWithFee(e.target.checked); choose(itemId, e.target.checked); }} />
            <span>Retirer {formatFcfa(RETURN_FEE_FCFA)} de frais de retour <span className="text-ink/55">(décochez si l’erreur vient de nous)</span></span>
          </label>
          <label className="block text-sm text-ink/60">Somme à rembourser (FCFA)
            <input className="input-field mt-1" inputMode="numeric" value={amount} onChange={(e) => changeAmount(e.target.value)} />
          </label>
          {amount.trim() !== '' && value === null && <p className="text-sm text-burgundy">{formatFcfa(info.left)} au plus.</p>}
          <label className="block text-sm text-ink/60">Message à {info.firstName || 'la cliente'}
            <textarea required minLength={10} maxLength={800} rows={7} className="input-field mt-1" value={message} onChange={(e) => { setEdited(true); setMessage(e.target.value); }} />
          </label>
          <p className="text-xs text-ink/55">{info.hasEmail ? 'Envoyé par e-mail et dans son compte Ezial.' : 'Visible dans son compte Ezial seulement : elle n’a pas donné d’e-mail.'}</p>
          <label className="block text-sm text-ink/60">Livreur
            <select className="input-field mt-1" value={driverId} onChange={(e) => setDriverId(e.target.value)}>
              <option value="">Tous, le premier qui accepte</option>
              {drivers.map((d) => <option key={d.id} value={d.id}>{`${d.firstName} ${d.lastName}`.trim() || d.username}</option>)}
            </select>
          </label>
          {value !== null && (
            <p className="rounded-lg bg-cream p-3 text-sm text-ink">
              {value <= info.maxAuto
                ? <><strong>{formatFcfa(value)}</strong> partiront tout seuls par {wallet} au {info.phone}, environ 5 minutes après que le livreur a touché « Article récupéré ».</>
                : <>Au-dessus de {formatFcfa(info.maxAuto)}, vous confirmerez l’envoi dans Remboursements après la récupération.</>}
            </p>
          )}
          {error && <p role="alert" className="text-sm text-burgundy">{error}</p>}
          <div className="flex gap-2">
            <button type="submit" disabled={busy || !item || value === null || message.trim().length < 10} className="btn-primary min-h-[48px] flex-1">{busy ? <Loader2 size={16} className="animate-spin" /> : 'Envoyer et prévenir le livreur'}</button>
            <button type="button" disabled={busy} onClick={() => setOpen(false)} className="btn-outline min-h-[48px]">Annuler</button>
          </div>
        </form>
      )}
    </section>
  );
}
