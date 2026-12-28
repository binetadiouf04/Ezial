import { useState, useEffect, useCallback } from 'react';
import { useScrollMemory } from '@/lib/useScrollMemory';
import UrgentBadge from '@/components/UrgentBadge';
import { usePro } from '../../ProContext';
import {
  fetchAdminFailedOrders, fetchAdminOrders, fetchOrderPreviewItems,
  type AdminFailedOrder, type AdminOrderPreviewItem, type AdminOrderSummary,
} from '@/lib/supabaseAdminData';
import { failedOrderLabel, reminderMessage } from '@/lib/failedOrdersCore';
import { whatsappLink } from '@/lib/sellerContactCore';
import { paymentLabels } from '@/data/payments';
import { telHref } from '@/utils/geo';
import { formatFCFA } from '../../data';
import { StatusChip } from '../../components/StatusChip';
import { Search, ChevronRight, Loader2, AlertCircle, Package, Phone, MessageCircle } from 'lucide-react';

function formatDate(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('fr-FR', { timeZone: 'Africa/Dakar', day: '2-digit', month: 'short', year: 'numeric' });
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('fr-FR', { timeZone: 'Africa/Dakar', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

type Filter = 'all' | 'delivering' | 'failed';

function Thumb({ item }: { item: AdminOrderPreviewItem }) {
  return (
    <span className="relative block h-16 w-[52px] flex-shrink-0 overflow-hidden rounded-md bg-cream">
      {item.imageUrl
        ? <img src={item.imageUrl} alt={item.name} loading="lazy" className="h-full w-full object-cover" />
        : <span className="flex h-full items-center justify-center text-ink/25"><Package size={18} aria-hidden="true" /></span>}
      {item.quantity > 1 && <span className="absolute bottom-0 right-0 rounded-tl-md bg-ink/75 px-1 text-[10px] font-semibold text-white">×{item.quantity}</span>}
    </span>
  );
}

export default function AdminOrders() {
  const { navigate } = usePro();
  const [orders, setOrders] = useState<AdminOrderSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const rememberBeforeLeaving = useScrollMemory('admin-commandes', !loading);
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [failed, setFailed] = useState<AdminFailedOrder[]>([]);
  const [items, setItems] = useState<Record<string, AdminOrderPreviewItem[]>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [real, unpaid] = await Promise.all([fetchAdminOrders(), fetchAdminFailedOrders()]);
      setOrders(real);
      setFailed(unpaid);
      // Photos ensuite : la liste s'affiche sans attendre.
      void fetchOrderPreviewItems([...unpaid, ...real].map((o) => o.id)).then(setItems).catch(() => undefined);
    } catch {
      setLoadError('Chargement impossible. Réessayez.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const matches = (o: AdminOrderSummary) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return o.orderNumber.toLowerCase().includes(q) || o.customerName.toLowerCase().includes(q);
  };
  const filtered = orders.filter((o) => (filter === 'delivering' ? o.hasActiveDelivery : true)).filter(matches);
  const failedShown = failed.filter(matches);

  const deliveringCount = orders.filter((o) => o.hasActiveDelivery).length;

  return (
    <div className="space-y-5">
      <h1 className="font-display text-2xl font-semibold text-ink">Commandes</h1>

      {/* Filter: all orders vs. deliveries still in progress (not yet
          "Livrée") — folds delivery tracking into Commandes instead of a
          separate main section. */}
      <div className="flex flex-wrap gap-2">
        <button onClick={() => setFilter('all')} className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${filter === 'all' ? 'bg-burgundy text-white' : 'bg-white border border-line text-ink/60 hover:border-ink/20'}`}>
          Toutes
        </button>
        <button onClick={() => setFilter('delivering')} className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${filter === 'delivering' ? 'bg-burgundy text-white' : 'bg-white border border-line text-ink/60 hover:border-ink/20'}`}>
          Livraisons en cours{deliveringCount > 0 ? ` (${deliveringCount})` : ''}
        </button>
        <button onClick={() => setFilter('failed')} className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${filter === 'failed' ? 'bg-burgundy text-white' : 'bg-white border border-line text-ink/60 hover:border-ink/20'}`}>
          Échouées{failed.length > 0 ? ` (${failed.length})` : ''}
        </button>
      </div>

      {/* Search */}
      <div className="relative">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink/30" />
        <input
          className="input-field pl-9"
          placeholder="N° ou client"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {loadError && (
        <p className="flex items-start gap-1.5 rounded-lg bg-burgundy/5 p-3 text-sm text-burgundy">
          <AlertCircle size={15} className="mt-0.5 flex-shrink-0" /> {loadError}
        </p>
      )}

      {loading ? (
        <div className="card p-10 text-center"><Loader2 size={20} className="mx-auto animate-spin text-ink/30" /></div>
      ) : filter === 'failed' ? (
        <div className="space-y-3">
          {failedShown.length === 0 && <p className="card p-8 text-center text-sm text-ink/45">Aucune commande échouée</p>}
          {failedShown.map((o) => {
            const list = items[o.id] ?? [];
            const whatsapp = whatsappLink(o.phone, reminderMessage(o.firstName, list.map((it) => it.name)));
            return (
              <article key={o.id} className="card p-4">
                <button onClick={() => { rememberBeforeLeaving(); navigate(`/admin/commandes/${o.id}`); }} className="block w-full text-left">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-ink">{o.customerName}</p>
                      <p className="mt-0.5 text-xs text-ink/50">{formatDateTime(o.createdAt)}{o.neighborhood ? ` · ${o.neighborhood}` : ''}</p>
                      <p className="mt-0.5 font-mono text-[11px] text-ink/40">{o.orderNumber}</p>
                    </div>
                    <div className="flex-shrink-0 text-right">
                      <p className="text-sm font-semibold text-ink">{formatFCFA(o.totalAmount)}</p>
                      <p className="mt-0.5 text-xs text-ink/50">{paymentLabels[o.paymentMethod] ?? o.paymentMethod}</p>
                    </div>
                  </div>
                  <ul className="mt-3 space-y-2">
                    {list.map((it, i) => (
                      <li key={i} className="flex items-center gap-3">
                        <Thumb item={it} />
                        <span className="min-w-0">
                          <span className="line-clamp-2 text-sm text-ink">{it.name}</span>
                          {it.options && <span className="block text-xs text-ink/50">{it.options}</span>}
                        </span>
                      </li>
                    ))}
                  </ul>
                </button>
                <p className={`mt-3 text-xs font-medium ${o.recoveredBy ? 'text-green-700' : 'text-orange-700'}`}>
                  {o.recoveredBy ? `Payée ensuite : ${o.recoveredBy}` : failedOrderLabel(o.status)}
                </p>
                {o.phone && !o.recoveredBy && (
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <a href={telHref(o.phone)} className="btn-outline min-h-[44px] gap-1.5"><Phone size={15} aria-hidden="true" /> Appeler</a>
                    {whatsapp && (
                      <a href={whatsapp} target="_blank" rel="noopener noreferrer" className="btn-primary min-h-[44px] gap-1.5">
                        <MessageCircle size={15} aria-hidden="true" /> WhatsApp
                      </a>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      ) : (
        <div className="card divide-y divide-line">
          {filtered.length === 0 ? (
            <p className="p-8 text-center text-sm text-ink/45">Aucune commande</p>
          ) : (
            filtered.map((order) => (
              <button key={order.id} onClick={() => { rememberBeforeLeaving(); navigate(`/admin/commandes/${order.id}`); }} className="flex items-center gap-3 p-4 w-full text-left hover:bg-cream/40 transition-colors">
                {(items[order.id] ?? []).length > 0 && (
                  <span className="relative flex-shrink-0">
                    <Thumb item={items[order.id][0]} />
                    {items[order.id].length > 1 && <span className="absolute -right-1.5 -top-1.5 rounded-full bg-burgundy px-1.5 text-[10px] font-semibold text-white">+{items[order.id].length - 1}</span>}
                  </span>
                )}
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-mono text-sm font-semibold text-ink">{order.orderNumber}</p>
                    {order.fulfillmentType === 'pickup' && <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-ink/5 text-ink/50">Retrait</span>}
                    {order.isUrgent && <UrgentBadge />}
                  </div>
                  <p className="text-xs text-ink/45 mt-0.5">{order.customerName} · {formatDate(order.createdAt)}</p>
                </div>
                <div className="text-right flex-shrink-0">
                  <p className="text-sm font-semibold text-ink">{formatFCFA(order.totalAmount)}</p>
                  <div className="mt-1"><StatusChip status={order.status} /></div>
                </div>
                <ChevronRight size={16} className="text-ink/20 flex-shrink-0" />
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
