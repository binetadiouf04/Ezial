import { useCallback, useEffect, useRef, useState } from 'react';
import { usePro } from '../../ProContext';
import { fetchTickets, type TicketFilter, type TicketPhase, type TicketSummary } from '@/lib/supabaseOps';
import { TICKET_FILTERS, kindLabel, paymentStatusLabel, phaseLabel } from '@/lib/ticketLabel';
import { formatDateTime } from '../../data';
import { AlertCircle, AlertTriangle, ChevronRight, Loader2, RefreshCw, Search, Truck, Plane } from 'lucide-react';

// Tickets de livraison : une commande = un colis = un ticket. Les filtres et les phases sont calculés par la base
// (ops_tickets) : une commande dont le paiement en ligne est encore attendu est signalée et n'est jamais « À préparer ».

const PHASE_STYLE: Record<TicketPhase, string> = {
  to_prepare: 'bg-amber-50 text-amber-700 border-amber-100',
  to_collect: 'bg-blue-50 text-blue-700 border-blue-100',
  in_delivery: 'bg-violet-50 text-violet-700 border-violet-100',
  done: 'bg-ink/5 text-ink/60 border-line',
  cancelled: 'bg-red-50 text-red-700 border-red-100',
  awaiting_payment: 'bg-orange-50 text-orange-700 border-orange-100',
};

export default function AdminTickets() {
  const { navigate } = usePro();
  const [filter, setFilter] = useState<TicketFilter>('all');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [tickets, setTickets] = useState<TicketSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const requestId = useRef(0);

  // Recherche : lancée après une courte pause de saisie.
  useEffect(() => {
    const id = window.setTimeout(() => setQuery(search.trim()), 300);
    return () => window.clearTimeout(id);
  }, [search]);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    setLoadError('');
    const result = await fetchTickets(filter, query);
    if (id !== requestId.current) return;
    if ('error' in result) setLoadError(result.error);
    else setTickets(result);
    setLoading(false);
  }, [filter, query]);
  useEffect(() => { void load(); }, [load]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-semibold text-ink">Tickets de livraison</h1>
          <p className="text-xs text-ink/50">Une commande = un colis. Étiquette, préparation par boutique, collecte et remise.</p>
        </div>
        <button type="button" onClick={() => void load()} disabled={loading} aria-label="Actualiser" className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full border border-line bg-white text-ink/55 hover:text-ink disabled:opacity-50">
          <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

      <label className="relative block">
        <span className="sr-only">Rechercher un ticket</span>
        <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink/35" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="N° de commande ou identifiant du colis"
          className="input-field w-full pl-9"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
        />
      </label>

      <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0" role="group" aria-label="Filtrer les tickets">
        {TICKET_FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFilter(f.id)}
            aria-pressed={filter === f.id}
            className={`flex-shrink-0 rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors ${filter === f.id ? 'border-burgundy bg-burgundy text-white' : 'border-line bg-white text-ink/65 hover:border-ink/25 hover:text-ink'}`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {loadError && (
        <p className="flex items-start gap-1.5 rounded-lg bg-burgundy/5 p-3 text-sm text-burgundy">
          <AlertCircle size={15} className="mt-0.5 flex-shrink-0" /> {loadError}
        </p>
      )}

      {loading && tickets.length === 0 ? (
        <div className="card p-10 text-center"><Loader2 size={20} className="mx-auto animate-spin text-ink/30" /></div>
      ) : tickets.length === 0 ? (
        <div className="card p-8 text-center">
          <p className="text-sm text-ink/45">{query ? 'Aucun ticket ne correspond à cette recherche.' : 'Aucun ticket dans cette catégorie.'}</p>
        </div>
      ) : (
        <div className={`space-y-3 transition-opacity ${loading ? 'opacity-60' : ''}`}>
          <p className="text-xs text-ink/45">{tickets.length} ticket{tickets.length > 1 ? 's' : ''}{tickets.length >= 200 ? ' (les 200 plus récents)' : ''}</p>
          {tickets.map((t) => (
            <button key={t.orderId} type="button" onClick={() => navigate(`/admin/tickets/${t.orderId}`)} className="card w-full p-4 text-left transition-all hover:card-shadow">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="break-all font-mono text-sm font-semibold text-ink">{t.orderNumber || 'Commande'}</p>
                  {t.parcelCode && t.parcelCode !== t.orderNumber && <p className="break-all font-mono text-xs text-ink/55">Colis {t.parcelCode}</p>}
                </div>
                <div className="flex flex-shrink-0 flex-col items-end gap-1">
                  <span className={`rounded-full border px-2.5 py-1 text-xs font-medium ${PHASE_STYLE[t.phase] ?? PHASE_STYLE.in_delivery}`}>{phaseLabel(t.phase, t.kind)}</span>
                  {t.lateOrIncident && (
                    <span className="flex items-center gap-1 rounded-full border border-red-100 bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-700">
                      <AlertTriangle size={11} /> En retard / incident
                    </span>
                  )}
                </div>
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink/75">
                <span className="flex items-center gap-1 text-xs font-medium text-ink/60">
                  {t.kind === 'gp' ? <Plane size={13} className="text-ink/40" /> : <Truck size={13} className="text-ink/40" />} {kindLabel(t.kind)}
                </span>
                {t.destination && <span className="text-xs text-ink/60">→ <span className="font-medium text-ink/80">{t.destination}</span></span>}
              </div>
              <p className="mt-1 text-sm text-ink"><span className="text-xs text-ink/45">Destinataire :</span> {t.recipient || '—'}</p>
              {t.shops.length > 0 && <p className="mt-0.5 text-xs text-ink/55">Boutique{t.shops.length > 1 ? 's' : ''} : {t.shops.join(', ')}</p>}

              <div className="mt-2 flex items-center justify-between gap-3 text-xs text-ink/45">
                <span className="min-w-0">
                  {formatDateTime(t.createdAt)} · <span className={t.paymentStatus === 'paid' ? 'text-green-700' : t.paymentRequired ? 'text-orange-700' : ''}>{paymentStatusLabel(t.paymentStatus, t.paymentRequired)}</span>
                  {t.yobbalReference && <> · Yóbbal <span className="font-mono">{t.yobbalReference}</span></>}
                </span>
                <ChevronRight size={16} className="flex-shrink-0 text-ink/20" />
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
