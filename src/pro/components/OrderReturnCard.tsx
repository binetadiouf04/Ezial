import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Loader2, Undo2, X } from 'lucide-react';
import { supabase } from '@/lib/supabaseClient';
import { formatFcfa } from '@/lib/driverWalletCore';
import { parseOrderReturnInfo, returnRefund, shortOrderNumber, type OrderReturnInfo } from '@/lib/orderReturnCore';
import { usePro } from '../ProContext';

type Choice = 'all' | 'items' | 'none' | 'other';
const when = (iso: string) => new Date(iso).toLocaleString('fr-FR', { timeZone: 'Africa/Dakar', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Fiche commande : problème signalé par le livreur, et « Commande retournée ». Elle décide de tout ; aucun argent ne part d'ici. */
export default function OrderReturnCard({ orderId, orderNumber, onDone }: { orderId: string; orderNumber: string; onDone: () => void }) {
  const { navigate } = usePro();
  const [info, setInfo] = useState<OrderReturnInfo | null>(null);
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [other, setOther] = useState('');
  const [restock, setRestock] = useState(false);
  const [recover, setRecover] = useState(false);
  const [payDriver, setPayDriver] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.rpc('admin_order_return_info', { p_order_id: orderId });
    setInfo(e ? null : parseOrderReturnInfo(data));
  }, [orderId]);
  useEffect(() => { void load(); }, [load]);

  if (!info) return null;
  const refund = returnRefund(choice, other, info);
  const driver = info.driverName || 'le livreur';

  const save = async () => {
    if (refund === null || busy) return;
    setBusy(true); setError('');
    const { error: e } = await supabase.rpc('admin_mark_order_returned', { p_order_id: orderId, p_refund: refund, p_restock: restock, p_recover: recover, p_pay_driver: payDriver, p_note: note });
    setBusy(false);
    if (e) { setError(e.code === 'P0001' ? e.message : 'Retour non enregistré. Réessayez.'); return; }
    setOpen(false);
    await load();
    onDone();
  };

  const choices: [Choice, string][] = [
    ['all', `Tout : ${formatFcfa(info.left)}`],
    ...(info.itemsAmount > 0 && info.itemsAmount < info.left ? [['items', `Articles, sans la livraison : ${formatFcfa(info.itemsAmount)}`] as [Choice, string]] : []),
    ['other', 'Un autre montant'],
    ['none', 'Rien (échange, avoir…)'],
  ];
  const check = 'flex min-h-[44px] items-center gap-3 text-sm text-ink';

  return (
    <>
      {info.incident && (
        <div className="flex items-start gap-2 rounded-xl border border-orange-200 bg-orange-50 p-4" role="status">
          <AlertTriangle size={17} className="mt-0.5 flex-shrink-0 text-orange-600" aria-hidden="true" />
          <p className="min-w-0 break-words text-sm text-orange-800"><strong>{info.driverName || 'Le livreur'} signale : {info.incident.reason}</strong>
            {info.incident.comment && <><br />« {info.incident.comment} »</>}{info.incident.at && <span className="block text-xs text-orange-700">{when(info.incident.at)}</span>}</p>
        </div>
      )}
      {info.returned && (
        <div className="card space-y-1 p-5 text-sm text-ink">
          <h2 className="flex items-center gap-1.5 font-semibold"><Undo2 size={15} aria-hidden="true" /> Commande retournée</h2>
          <p className="text-ink/60">{when(info.returned.at)}{info.returned.restocked ? ' · remise en stock' : ''}{info.returned.driverPaid > 0 ? ` · course payée : ${formatFcfa(info.returned.driverPaid)}` : ''}</p>
          <p>{info.returned.refund > 0 ? `Remboursement : ${formatFcfa(info.returned.refund)}${info.returned.refundStatus === 'paid' ? ', envoyé' : ''}` : 'Pas de remboursement'}</p>
          {info.returned.note && <p className="italic text-ink/60">« {info.returned.note} »</p>}
          {info.returned.refund > 0 && info.returned.refundStatus === 'pending_authorization' && (
            <button type="button" onClick={() => navigate('/admin/remboursements')} className="btn-primary mt-2 w-full">Envoyer le remboursement</button>
          )}
        </div>
      )}
      {info.eligible && <button type="button" onClick={() => { setError(''); setOpen(true); }} className="btn-outline w-full"><Undo2 size={16} aria-hidden="true" /> Commande retournée</button>}

      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-4 sm:items-center" role="presentation" onClick={busy ? undefined : () => setOpen(false)}>
          <div role="dialog" aria-modal="true" aria-label="Commande retournée" className="card max-h-[90vh] w-full max-w-md space-y-4 overflow-y-auto p-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-semibold text-ink">Commande retournée</h3>
                <p className="text-xs text-ink/55">N° {shortOrderNumber(orderNumber)} · {info.delivered ? 'déjà livrée' : 'pas encore remise : elle sera annulée'}</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} disabled={busy} aria-label="Fermer" className="flex min-h-[44px] min-w-[44px] items-center justify-end text-ink/50 hover:text-ink"><X size={18} /></button>
            </div>

            <fieldset className="space-y-2">
              <legend className="mb-1 text-sm font-semibold text-ink">Rembourser la cliente ?</legend>
              {choices.map(([id, label]) => (
                <label key={id} className={`flex min-h-[44px] items-center gap-3 rounded-lg border px-3 text-sm ${choice === id ? 'border-burgundy bg-burgundy/5 text-burgundy' : 'border-line text-ink'}`}>
                  <input type="radio" name="refund" checked={choice === id} onChange={() => setChoice(id)} /> {label}
                </label>
              ))}
              {choice === 'other' && <input className="input-field w-full" inputMode="numeric" aria-label="Montant à rembourser" placeholder={`${formatFcfa(info.left)} au plus`} value={other} onChange={(e) => setOther(e.target.value.replace(/[^\d\s]/g, ''))} />}
            </fieldset>

            <div className="border-t border-line pt-2">
              <label className={check}><input type="checkbox" checked={restock} onChange={(e) => setRestock(e.target.checked)} /> Remettre les articles en stock</label>
              {info.paidOut.length > 0 && (
                <label className={check}><input type="checkbox" checked={recover} onChange={(e) => setRecover(e.target.checked)} />
                  <span>À récupérer : {info.paidOut.map((p) => `${p.name} (${formatFcfa(p.amount)})`).join(', ')}</span></label>
              )}
              {!info.delivered && info.driverGain >= 100 && (
                <label className={check}><input type="checkbox" checked={payDriver} onChange={(e) => setPayDriver(e.target.checked)} /> Payer quand même la course à {driver} ({formatFcfa(info.driverGain)})</label>
              )}
            </div>

            <label className="block text-xs text-ink/55">Raison (optionnel, pour vous)
              <input className="input-field mt-1 w-full" maxLength={300} placeholder="Taille trop petite…" value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
            <p className="text-xs text-ink/55">Aucun argent ne part maintenant : vous confirmerez l’envoi du remboursement ensuite.</p>
            {error && <p className="rounded-xl bg-burgundy/5 p-3 text-sm text-burgundy" role="alert">{error}</p>}
            <button type="button" className="btn-primary w-full" disabled={refund === null || busy} onClick={() => void save()}>{busy ? <Loader2 size={16} className="animate-spin" /> : 'Enregistrer le retour'}</button>
          </div>
        </div>
      )}
    </>
  );
}
