import { useCallback, useEffect, useState } from 'react';
import { advanceTeamOrder, fetchTeamOrders, type TeamOrder } from '@/lib/supabaseShopTeam';
import { formatDeliveryWish } from '@/lib/deliveryDay';
import UrgentBadge from '@/components/UrgentBadge';
import OrderItemCard from '../../components/OrderItemCard';
import { StatusChip } from '../../components/StatusChip';
import { AlertCircle, Check, Clock, Gift, Loader2 } from 'lucide-react';

// Commandes d'une personne de l'équipe d'Ezial Boutique : seulement les articles de ses fournisseurs, sans nom, téléphone,
// adresse ni prix (la base ne les envoie pas). Une commande à plusieurs fournisseurs n'est « prête » que lorsque tout l'est.
const TODO = ['confirmed', 'preparing'];

export default function TeamOrders() {
  const [orders, setOrders] = useState<TeamOrder[] | null>(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<{ id: string; text: string } | null>(null);

  const load = useCallback(async () => {
    const r = await fetchTeamOrders();
    if ('error' in r) { setError(r.error); return; }
    setError('');
    setOrders(r);
  }, []);
  useEffect(() => {
    void load();
    const onVisible = () => { if (document.visibilityState === 'visible') void load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [load]);

  const advance = async (o: TeamOrder, step: 'preparing' | 'ready') => {
    setBusy(o.orderShopId);
    setActionError(null);
    const r = await advanceTeamOrder(o.orderShopId, step);
    if (r.error) setActionError({ id: o.orderShopId, text: r.error });
    await load();
    setBusy(null);
  };

  const list = (orders ?? []).filter((o) => TODO.includes(o.status) !== done);
  return (
    <div className="space-y-5">
      <h1 className="font-display text-2xl font-semibold text-ink">Commandes</h1>
      <div className="flex gap-2">
        {[false, true].map((d) => (
          <button key={String(d)} onClick={() => setDone(d)} aria-pressed={done === d} className={`min-h-[44px] rounded-full px-4 text-sm font-medium ${done === d ? 'bg-burgundy text-white' : 'border border-line bg-white text-ink/60'}`}>
            {d ? 'Terminées' : 'À préparer'}
          </button>
        ))}
      </div>
      {error && (
        <div className="card p-6 text-center">
          <p className="text-sm text-burgundy">{error}</p>
          <button onClick={() => void load()} className="btn-outline mt-3">Réessayer</button>
        </div>
      )}
      {!orders && !error && <div className="card p-10 text-center"><Loader2 size={20} className="mx-auto animate-spin text-ink/30" /></div>}
      {orders && list.length === 0 && <div className="card p-10 text-center"><p className="text-sm text-ink/45">Aucune commande</p></div>}
      {list.map((o) => {
        const wish = o.date || o.slot ? formatDeliveryWish(o.date, o.slot) : '';
        const waiting = o.mineReady && o.otherItems > 0;
        return (
          <article key={o.orderShopId} className="card space-y-3 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-mono text-sm font-semibold text-ink">{o.orderNumber}</h2>
              <StatusChip status={o.status} />
              {o.urgent && <UrgentBadge />}
            </div>
            {wish && <p className="flex items-center gap-1.5 text-sm text-ink/60"><Clock size={14} className="text-ink/40" /> {o.urgent ? '' : 'Souhait, sans priorité : '}{wish}</p>}
            {o.items.map((i) => (
              <div key={i.id}>
                <OrderItemCard item={i} showTotal={false} />
                <p className="mt-1 text-xs text-ink/55">{[i.supplier ?? 'Sans fournisseur', i.reference].filter(Boolean).join(' · ')}</p>
              </div>
            ))}
            {o.giftWrap && <p className="flex items-center gap-1.5 text-sm text-ink/70"><Gift size={14} className="text-burgundy" /> Emballage cadeau{o.giftMessage ? ` : « ${o.giftMessage} »` : ''}</p>}
            {o.otherItems > 0 && <p className="text-xs text-ink/55">Autres articles de cette commande : préparés par quelqu’un d’autre.</p>}
            {actionError?.id === o.orderShopId && <p role="alert" className="flex items-start gap-1.5 text-sm text-burgundy"><AlertCircle size={14} className="mt-0.5 flex-shrink-0" /> {actionError.text}</p>}
            {TODO.includes(o.status) && (waiting ? (
              <p className="flex items-center gap-2 rounded-lg bg-green-50 p-3 text-sm font-medium text-green-700"><Check size={16} /> Vos articles sont prêts. Le reste est en cours.</p>
            ) : (
              <button onClick={() => void advance(o, o.status === 'confirmed' ? 'preparing' : 'ready')} disabled={busy !== null} className="btn-primary min-h-[48px] w-full">
                {busy === o.orderShopId && <Loader2 size={16} className="animate-spin" />}
                {o.status === 'confirmed' ? 'Commencer la préparation' : o.otherItems > 0 ? 'Mes articles sont prêts' : 'Marquer comme prête'}
              </button>
            ))}
          </article>
        );
      })}
    </div>
  );
}
