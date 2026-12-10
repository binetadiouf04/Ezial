import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckSquare, Layers, Loader2, Mail, MapPin, Printer, Square, Truck, Undo2, X } from 'lucide-react';
import {
  ADMIN_STATUS_LABELS, INCIDENT_LABELS, adminIntlCreateBatch, adminIntlUpdate, fetchAdminPostForwardings, formatMoney,
  type AdminIntlOrder, type AdminPartner, type PostForwardingDetails, type ShipmentIncident, type ShipmentStatus,
} from '@/lib/supabaseInternational';
import { ARRIVAL_PENDING_TEXT, arrivalPickupTitle, postForwardingAddress, postForwardingTitle } from '@/lib/ticketLabel';
import {
  INTL_ORDER_FILTERS, SHIPMENT_FLOW, checkBatchSelection, checkStatusChange, countIntlOrders, destinationOptions, filterIntlOrders,
  formatGrams, formatSignedXof, marginTone, nextWeightTargetId, parseGramsInput, shopStatusLabel, summarizeSelection, weightGap, type IntlOrderFilter,
} from '@/lib/adminInternationalCore';
import { formatDateTime } from '../../../data';
import LabelPrintDialog from './IntlLabels';
import { Badge, ErrorNote, Spinner, SuccessNote, inputSm } from './ui';
import YobbalLinkModal from './YobbalLinkModal';
import ArrivalModal, { type ArrivalSent } from './ArrivalModal';

/** Yóbbal GP ne transporte que vers la France, le Maroc et New York (le Canada passe par Keur Rassoul GP Cargo). */
const YOBBAL_COUNTRIES = new Set(['FR', 'MA', 'US']);

/** Sélection associable à un envoi Yóbbal : une seule ville, desservie par Yóbbal. */
function checkYobbalSelection(selected: AdminIntlOrder[]): { ok: true; cityName: string } | { ok: false; reason: string } {
  if (selected.length === 0) return { ok: false, reason: 'Sélectionnez au moins une commande.' };
  const outside = selected.filter((o) => !YOBBAL_COUNTRIES.has(o.countryCode.toUpperCase()));
  if (outside.length) return { ok: false, reason: `Yóbbal ne dessert que la France, le Maroc et New York : retirez ${[...new Set(outside.map((o) => `${o.city} (${o.country})`))].join(', ')} de la sélection.` };
  const cities = new Set(selected.map((o) => o.cityId));
  if (cities.size > 1) return { ok: false, reason: `Un envoi Yóbbal regroupe une seule ville : la sélection mélange ${[...new Set(selected.map((o) => o.city))].join(', ')}.` };
  return { ok: true, cityName: selected[0].city };
}

/** Sélection à laquelle envoyer une adresse d'arrivée : une seule ville (règle de admin_intl_set_arrival). */
function checkArrivalSelection(selected: AdminIntlOrder[]): { ok: true; cityName: string } | { ok: false; reason: string } {
  if (selected.length === 0) return { ok: false, reason: 'Sélectionnez au moins une commande.' };
  if (new Set(selected.map((o) => o.cityId)).size > 1) {
    return { ok: false, reason: `L’adresse d’arrivée s’envoie ville par ville : la sélection mélange ${[...new Set(selected.map((o) => o.city))].join(', ')}.` };
  }
  return { ok: true, cityName: selected[0].city };
}

/** Commande sans point de retrait ni envoi par la Poste : depuis international-9, la base ne l'accepte que pour une ville
 * à retrait annoncé (adresse et numéro communiqués à l'arrivée). */
function isArrivalOrder(o: AdminIntlOrder, post: PostForwardingDetails | undefined): boolean {
  return !post && !o.pickupPoint;
}

/** Étiquette d'un envoi par la Poste : « Envoi La Poste depuis Paris » et l'adresse postale à la place du point de retrait.
 * Retrait annoncé : « Retrait à Paris » et l'adresse saisie à l'arrivée (sinon « Adresse communiquée à l'arrivée »). */
function withPostLabel(o: AdminIntlOrder, post: PostForwardingDetails | undefined, arrival: ArrivalSent | undefined): AdminIntlOrder {
  if (post) return { ...o, pickupPoint: postForwardingTitle(null, o.city), pickupAddress: postForwardingAddress(post), pickupPostalCode: null, pickupPhone: null };
  if (isArrivalOrder(o, post)) {
    return { ...o, pickupPoint: arrivalPickupTitle(o.city), pickupAddress: arrival?.address ?? ARRIVAL_PENDING_TEXT, pickupPostalCode: null, pickupPhone: arrival?.phone ?? null };
  }
  return o;
}

// Commandes Retrait GP : filtres, sélection, actions groupées et saisie rapide du poids réel (une ligne = un colis).

const STATUS_TONE: Record<ShipmentStatus, 'neutral' | 'violet' | 'green' | 'amber'> = {
  collecting: 'neutral', handed_over: 'violet', in_transit: 'violet', available: 'green', picked_up: 'neutral',
};
const NOTIFYING: ShipmentStatus[] = ['handed_over', 'available', 'picked_up'];

type WeightState = { saving?: boolean; error?: string; saved?: boolean };

export default function IntlOrders({
  orders, partners, loading, loadError, includeDone, onIncludeDone, onReload, onLocalWeight, onBatchCreated,
}: {
  orders: AdminIntlOrder[];
  partners: AdminPartner[];
  loading: boolean;
  loadError: string;
  includeDone: boolean;
  onIncludeDone: (v: boolean) => void;
  onReload: () => Promise<void>;
  onLocalWeight: (orderId: string, grams: number | null) => void;
  onBatchCreated: (reference: string) => void;
}) {
  const [filter, setFilter] = useState<IntlOrderFilter>('to_group');
  const [country, setCountry] = useState('');
  const [cityId, setCityId] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [labels, setLabels] = useState<AdminIntlOrder[] | null>(null);
  const [yobbalLink, setYobbalLink] = useState<{ orderIds: string[]; cityName: string } | null>(null);
  const [arrivalFor, setArrivalFor] = useState<{ orderIds: string[]; cityName: string } | null>(null);
  // Adresses d'arrivée envoyées depuis cette page (admin_intl_orders ne les renvoie pas) : affichées sous la commande.
  const [sentArrivals, setSentArrivals] = useState<Record<string, ArrivalSent>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [weightState, setWeightState] = useState<Record<string, WeightState>>({});
  const inputs = useRef(new Map<string, HTMLInputElement>());
  const savedWeights = useRef(new Map<string, number | null>());
  const inflight = useRef(new Set<string>());
  // Envois par la Poste depuis la ville de départ (orderId → adresse postale), relus à chaque rechargement de la liste.
  const [posts, setPosts] = useState<Record<string, PostForwardingDetails>>({});
  useEffect(() => {
    let alive = true;
    void fetchAdminPostForwardings().then((p) => { if (alive) setPosts(p); });
    return () => { alive = false; };
  }, [orders]);

  useEffect(() => {
    for (const o of orders) savedWeights.current.set(o.orderId, o.weightGrams);
  }, [orders]);

  const dest = useMemo(() => ({ country, cityId }), [country, cityId]);
  const options = useMemo(() => destinationOptions(orders), [orders]);
  const cities = options.find((c) => c.code === country)?.cities ?? options.flatMap((c) => c.cities);
  const counts = useMemo(() => countIntlOrders(orders, dest), [orders, dest]);
  const visible = useMemo(() => filterIntlOrders(orders, filter, dest), [orders, filter, dest]);
  const selectedOrders = useMemo(() => orders.filter((o) => selected.has(o.orderId)), [orders, selected]);
  const summary = summarizeSelection(selectedOrders);
  const yobbalCheck = checkYobbalSelection(selectedOrders);
  const arrivalCheck = checkArrivalSelection(selectedOrders);
  const allVisibleSelected = visible.length > 0 && visible.every((o) => selected.has(o.orderId));

  // Une commande qui disparaît de la liste (rechargement) sort aussi de la sélection.
  useEffect(() => {
    setSelected((prev) => {
      const ids = new Set(orders.map((o) => o.orderId));
      const next = new Set([...prev].filter((id) => ids.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [orders]);

  const toggle = (id: string) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const toggleAllVisible = () => setSelected((prev) => {
    const next = new Set(prev);
    if (allVisibleSelected) visible.forEach((o) => next.delete(o.orderId)); else visible.forEach((o) => next.add(o.orderId));
    return next;
  });

  const run = async (action: () => Promise<{ error?: string }>, success: string) => {
    setBusy(true); setError(''); setDone('');
    const res = await action();
    if (res.error) setError(res.error);
    else { setDone(success); setSelected(new Set()); }
    await onReload();
    setBusy(false);
  };

  const createBatch = async () => {
    const check = checkBatchSelection(selectedOrders, partners);
    if (!check.ok) { setError(check.error); setDone(''); return; }
    setBusy(true); setError(''); setDone('');
    const res = await adminIntlCreateBatch(selectedOrders.map((o) => o.orderId));
    if (res.error) { setError(res.error); setBusy(false); return; }
    setSelected(new Set());
    await onReload();
    setBusy(false);
    onBatchCreated(res.reference ?? '');
  };

  const changeStatus = async (status: ShipmentStatus) => {
    const check = checkStatusChange(selectedOrders, status);
    if (!check.ok) { setError(check.error); setDone(''); return; }
    const n = selectedOrders.length;
    const notify = NOTIFYING.includes(status) ? ' Les clients concernés reçoivent une notification.' : '';
    if (!window.confirm(`Passer ${n} commande${n > 1 ? 's' : ''} au statut « ${ADMIN_STATUS_LABELS[status]} » ?${notify}`)) return;
    await run(() => adminIntlUpdate(selectedOrders.map((o) => o.orderId), { status }), `${n} commande${n > 1 ? 's' : ''} : ${ADMIN_STATUS_LABELS[status]}.`);
  };

  const setIncident = async (incident: ShipmentIncident | null) => {
    const n = selectedOrders.length;
    if (n === 0) { setError('Sélectionnez au moins une commande.'); return; }
    const label = incident ? INCIDENT_LABELS[incident] : 'Incident résolu';
    const msg = incident
      ? `Signaler « ${label} » pour ${n} commande${n > 1 ? 's' : ''} ? Le client est prévenu par notification.`
      : `Marquer l’incident comme résolu pour ${n} commande${n > 1 ? 's' : ''} ?`;
    if (!window.confirm(msg)) return;
    await run(() => adminIntlUpdate(selectedOrders.map((o) => o.orderId), { incident }), `${n} commande${n > 1 ? 's' : ''} : ${label}.`);
  };

  const removeFromBatch = async () => {
    const inBatch = selectedOrders.filter((o) => o.batchId && o.status === 'collecting');
    if (inBatch.length === 0) { setError('Aucune commande sélectionnée n’est dans un groupage en préparation.'); return; }
    if (!window.confirm(`Retirer ${inBatch.length} commande${inBatch.length > 1 ? 's' : ''} de leur groupage ? (possible seulement tant que le groupage est en préparation)`)) return;
    await run(() => adminIntlUpdate(inBatch.map((o) => o.orderId), { removeFromBatch: true }), 'Commandes retirées du groupage.');
  };

  // ── Saisie rapide du poids réel ──
  const saveWeight = useCallback(async (orderId: string, raw: string, advance: boolean) => {
    const parsed = parseGramsInput(raw);
    if (!parsed.ok) { setWeightState((s) => ({ ...s, [orderId]: { error: parsed.error } })); return; }
    const focusNext = () => {
      if (!advance) return;
      const next = nextWeightTargetId(visible, orderId);
      const el = next ? inputs.current.get(next) : null;
      if (el) { el.focus(); el.select(); } else inputs.current.get(orderId)?.blur();
    };
    if (savedWeights.current.get(orderId) === parsed.value || inflight.current.has(orderId)) { focusNext(); return; }
    inflight.current.add(orderId);
    setWeightState((s) => ({ ...s, [orderId]: { saving: true } }));
    focusNext();
    const res = await adminIntlUpdate([orderId], { weightGrams: parsed.value === null ? '' : parsed.value });
    inflight.current.delete(orderId);
    if (res.error) { setWeightState((s) => ({ ...s, [orderId]: { error: res.error } })); return; }
    savedWeights.current.set(orderId, parsed.value);
    onLocalWeight(orderId, parsed.value);
    setDrafts((d) => { const next = { ...d }; delete next[orderId]; return next; });
    setWeightState((s) => ({ ...s, [orderId]: { saved: true } }));
  }, [visible, onLocalWeight]);

  const closeLabels = useCallback(() => setLabels(null), []);
  const closeYobbal = useCallback(() => setYobbalLink(null), []);
  const onYobbalLinked = useCallback(async () => {
    setSelected(new Set());
    await onReload();
  }, [onReload]);
  const openYobbal = () => {
    if (!yobbalCheck.ok) return;
    setError(''); setDone('');
    setYobbalLink({ orderIds: selectedOrders.map((o) => o.orderId), cityName: yobbalCheck.cityName });
  };
  const closeArrival = useCallback(() => setArrivalFor(null), []);
  const onArrivalSent = useCallback(async (arrival: ArrivalSent) => {
    const ids = arrivalFor?.orderIds ?? [];
    setSentArrivals((prev) => ({ ...prev, ...Object.fromEntries(ids.map((id) => [id, arrival])) }));
    setSelected(new Set());
    await onReload();
  }, [arrivalFor, onReload]);
  const openArrival = () => {
    if (!arrivalCheck.ok) return;
    setError(''); setDone('');
    setArrivalFor({ orderIds: selectedOrders.map((o) => o.orderId), cityName: arrivalCheck.cityName });
  };
  const shipmentStatuses = SHIPMENT_FLOW as readonly ShipmentStatus[];

  return (
    <div className="space-y-4">
      <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0" role="group" aria-label="Filtrer les commandes internationales">
        {INTL_ORDER_FILTERS.map((f) => (
          <button
            key={f.id}
            onClick={() => setFilter(f.id)}
            aria-pressed={filter === f.id}
            className={`flex-shrink-0 rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors ${filter === f.id ? 'border-burgundy bg-burgundy text-white' : 'border-line bg-white text-ink/65 hover:border-ink/25 hover:text-ink'}`}
          >
            {f.label} <span className={filter === f.id ? 'text-white/70' : f.id === 'incidents' && counts[f.id] > 0 ? 'text-red-600' : 'text-ink/35'}>{counts[f.id]}</span>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Pays" className={`${inputSm} w-auto`} value={country} onChange={(e) => { setCountry(e.target.value); setCityId(''); }}>
          <option value="">Tous les pays</option>
          {options.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
        </select>
        <select aria-label="Ville" className={`${inputSm} w-auto`} value={cityId} onChange={(e) => setCityId(e.target.value)}>
          <option value="">Toutes les villes</option>
          {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <label className="flex items-center gap-2 text-xs text-ink/60">
          <input type="checkbox" checked={includeDone} onChange={(e) => onIncludeDone(e.target.checked)} /> Inclure les commandes récupérées et anciennes
        </label>
      </div>

      <ErrorNote message={loadError || error} />
      <SuccessNote message={done} />

      {loading && orders.length === 0 ? <Spinner /> : visible.length === 0 ? (
        <div className="card p-8 text-center"><p className="text-sm text-ink/45">{orders.length === 0 ? 'Aucune commande internationale pour le moment.' : 'Aucune commande dans cette catégorie.'}</p></div>
      ) : (
        <>
          <button type="button" onClick={toggleAllVisible} className="flex items-center gap-2 text-sm font-medium text-ink/70 hover:text-ink">
            {allVisibleSelected ? <CheckSquare size={17} className="text-burgundy" /> : <Square size={17} />}
            {allVisibleSelected ? 'Tout désélectionner' : `Tout sélectionner (${visible.length})`}
          </button>
          <ul className={`space-y-2.5 transition-opacity ${loading ? 'opacity-60' : ''}`}>
            {visible.map((o) => {
              const isSel = selected.has(o.orderId);
              const ws = weightState[o.orderId] ?? {};
              const draft = drafts[o.orderId] ?? (o.weightGrams === null ? '' : String(o.weightGrams));
              const gap = weightGap(o);
              const post = posts[o.orderId] ?? null;
              const sentArrival = sentArrivals[o.orderId] ?? null;
              const arrivalOrder = isArrivalOrder(o, post ?? undefined);
              const addressSent = (arrivalOrder || post) && (o.status === 'available' || o.status === 'picked_up');
              return (
                <li key={o.orderId} className={`card p-3.5 transition-colors ${isSel ? 'border-burgundy/50 bg-burgundy/[0.03]' : ''}`}>
                  <div className="flex items-start gap-3">
                    <input type="checkbox" className="mt-1 h-5 w-5 flex-shrink-0 accent-burgundy" checked={isSel} onChange={() => toggle(o.orderId)} aria-label={`Sélectionner la commande ${o.orderNumber}`} />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="font-mono text-sm font-semibold text-ink">{o.orderNumber || 'Commande'}</span>
                        {o.parcelCode && <span className="rounded bg-ink/5 px-1.5 py-0.5 font-mono text-[11px] text-ink/70">{o.parcelCode}</span>}
                        <Badge tone={STATUS_TONE[o.status]}>{ADMIN_STATUS_LABELS[o.status] ?? o.status}</Badge>
                        {o.incident && <Badge tone="red">{INCIDENT_LABELS[o.incident] ?? o.incident}</Badge>}
                        {!o.paid ? <Badge tone="red">Non payée</Badge> : o.readyToShip ? <Badge tone="green">Prête</Badge> : <Badge tone="amber">Pas prête</Badge>}
                        {post && <Badge tone="violet">Envoi La Poste</Badge>}
                        {(addressSent || sentArrival) && <Badge tone="green">Adresse envoyée</Badge>}
                      </div>
                      {post ? (
                        <>
                          <p className="text-sm text-ink/75"><span className="font-medium text-ink">{o.city}</span>, {o.country} · par la Poste</p>
                          <p className="flex items-start gap-1.5 text-xs text-ink/70">
                            <Mail size={13} className="mt-0.5 flex-shrink-0 text-ink/40" aria-hidden="true" />
                            <span><span className="font-medium text-ink/85">{postForwardingAddress(post) ?? 'Adresse postale non renseignée'}</span>{post.estimate !== null ? ` · Poste estimée ${formatMoney(post.estimate, post.currency)}, payée à part` : ' · Poste payée à part'}</span>
                          </p>
                        </>
                      ) : (
                        <p className="text-sm text-ink/75"><span className="font-medium text-ink">{o.city}</span>, {o.country}{o.pickupPoint ? ` · ${o.pickupPoint}` : ` · ${ARRIVAL_PENDING_TEXT.toLowerCase()}`}</p>
                      )}
                      {sentArrival && (
                        <p className="flex items-start gap-1.5 text-xs text-ink/70">
                          <MapPin size={13} className="mt-0.5 flex-shrink-0 text-ink/40" aria-hidden="true" />
                          <span><span className="font-medium text-ink/85">{sentArrival.address}</span> · {sentArrival.phone}{sentArrival.note ? ` · ${sentArrival.note}` : ''}</span>
                        </p>
                      )}
                      <p className="text-xs text-ink/55">Destinataire : <span className="font-medium text-ink/80">{o.recipientName || '—'}</span>{o.recipientPhone ? ` · ${o.recipientPhone}` : ''}{o.partnerName ? ` · GP : ${o.partnerName}` : ''}</p>
                      {o.shops.length > 0 && (
                        <p className="text-xs text-ink/55">
                          {o.shops.map((s, i) => (
                            <span key={`${s.name}-${i}`}>{i > 0 && ' · '}{s.name} <span className={s.status === 'ready' ? 'text-green-700' : s.status === 'cancelled' ? 'text-ink/40' : 'text-amber-700'}>({shopStatusLabel(s.status)})</span></span>
                          ))}
                        </p>
                      )}
                      <p className="text-[11px] text-ink/40">{formatDateTime(o.createdAt)} · {o.itemsCount} article{o.itemsCount > 1 ? 's' : ''}{o.batchReference ? ` · groupage ${o.batchReference}` : ''}</p>
                      {o.margin && (
                        <p className="text-[11px] text-ink/55">
                          Marge {o.margin.provisional ? 'estimée' : 'réelle'} :{' '}
                          {o.margin.marginXof === null
                            ? <span className="text-ink/45">coût GP inconnu</span>
                            : <Badge tone={({ positive: 'green', negative: 'red', neutral: 'neutral' } as const)[marginTone(o.margin.marginXof)]}>{formatSignedXof(o.margin.marginXof)}</Badge>}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-1">
                        <span className="text-xs text-ink/55">Estimé : <span className="font-medium text-ink/80">{formatGrams(o.estimatedWeightG)}</span></span>
                        <label className="flex items-center gap-1.5 text-xs text-ink/55">
                          Réel
                          <input
                            ref={(el) => { if (el) inputs.current.set(o.orderId, el); else inputs.current.delete(o.orderId); }}
                            className={`${inputSm} w-24 py-1.5 text-right font-mono ${ws.error ? 'border-red-400' : ''}`}
                            inputMode="numeric"
                            enterKeyHint="next"
                            autoComplete="off"
                            placeholder="g"
                            aria-label={`Poids réel en grammes, commande ${o.orderNumber}`}
                            value={draft}
                            onChange={(e) => { const v = e.target.value; setDrafts((d) => ({ ...d, [o.orderId]: v })); setWeightState((s) => ({ ...s, [o.orderId]: {} })); }}
                            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void saveWeight(o.orderId, e.currentTarget.value, true); } }}
                            onBlur={(e) => { if (drafts[o.orderId] !== undefined) void saveWeight(o.orderId, e.currentTarget.value, false); }}
                          />
                          g
                        </label>
                        {ws.saving && <Loader2 size={14} className="animate-spin text-ink/40" />}
                        {ws.saved && !ws.saving && <span className="text-xs text-green-700">Enregistré</span>}
                        {gap !== null && !ws.saving && <span className={`text-xs ${gap > 0 ? 'text-amber-700' : 'text-ink/45'}`}>écart {gap > 0 ? '+' : ''}{formatGrams(gap)}</span>}
                      </div>
                      {ws.error && <p className="text-xs text-red-700">{ws.error}</p>}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {selectedOrders.length > 0 && (
        <div className="sticky bottom-3 z-20 rounded-2xl border border-burgundy/20 bg-white/95 p-3 shadow-lg backdrop-blur">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-ink">
              {summary.count} sélectionnée{summary.count > 1 ? 's' : ''}
              <span className="ml-1 font-normal text-ink/50">· {formatGrams(summary.budgetG)}{summary.missingWeights > 0 ? ` · ${summary.missingWeights} à peser` : ''}</span>
            </p>
            <button onClick={() => setSelected(new Set())} className="rounded-full p-1.5 text-ink/50 hover:bg-ink/5" aria-label="Vider la sélection"><X size={16} /></button>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
            <button onClick={() => void createBatch()} disabled={busy} className="col-span-2 inline-flex items-center justify-center gap-1.5 rounded-full bg-burgundy px-3.5 py-2.5 text-sm font-medium text-white hover:bg-burgundy-deep disabled:opacity-40 sm:col-span-1">
              {busy ? <Loader2 size={15} className="animate-spin" /> : <Layers size={15} />} Créer un groupage
            </button>
            <select aria-label="Changer le statut" disabled={busy} value="" onChange={(e) => { if (e.target.value) void changeStatus(e.target.value as ShipmentStatus); }} className={`${inputSm} sm:w-auto`}>
              <option value="">Changer le statut…</option>
              {shipmentStatuses.map((s) => <option key={s} value={s}>{ADMIN_STATUS_LABELS[s]}</option>)}
            </select>
            <select aria-label="Incident" disabled={busy} value="" onChange={(e) => { const v = e.target.value; if (v) void setIncident(v === 'resolved' ? null : (v as ShipmentIncident)); }} className={`${inputSm} sm:w-auto`}>
              <option value="">Incident…</option>
              {(Object.keys(INCIDENT_LABELS) as ShipmentIncident[]).map((k) => <option key={k} value={k}>Signaler : {INCIDENT_LABELS[k]}</option>)}
              <option value="resolved">Incident résolu</option>
            </select>
            <button
              type="button"
              onClick={openYobbal}
              disabled={busy || !yobbalCheck.ok}
              aria-describedby={yobbalCheck.ok ? undefined : 'yobbal-link-reason'}
              className="col-span-2 inline-flex items-center justify-center gap-1.5 rounded-full border border-burgundy/40 bg-white px-3.5 py-2 text-sm font-medium text-burgundy hover:border-burgundy disabled:opacity-40 sm:col-span-1"
            >
              <Truck size={15} /> Associer à un envoi Yóbbal
            </button>
            <button
              type="button"
              onClick={openArrival}
              disabled={busy || !arrivalCheck.ok}
              aria-describedby={arrivalCheck.ok ? undefined : 'arrival-reason'}
              className="col-span-2 inline-flex items-center justify-center gap-1.5 rounded-full border border-burgundy/40 bg-white px-3.5 py-2 text-sm font-medium text-burgundy hover:border-burgundy disabled:opacity-40 sm:col-span-1"
            >
              <MapPin size={15} /> Colis arrivé : envoyer l’adresse
            </button>
            <button onClick={() => setLabels(selectedOrders.map((o) => withPostLabel(o, posts[o.orderId], sentArrivals[o.orderId])))} disabled={busy} className="inline-flex items-center justify-center gap-1.5 rounded-full border border-line bg-white px-3.5 py-2 text-sm font-medium text-ink hover:border-ink/30 disabled:opacity-40">
              <Printer size={15} /> Étiquettes
            </button>
            {selectedOrders.some((o) => o.batchId && o.status === 'collecting') && (
              <button onClick={() => void removeFromBatch()} disabled={busy} className="inline-flex items-center justify-center gap-1.5 rounded-full border border-line bg-white px-3.5 py-2 text-sm font-medium text-ink hover:border-ink/30 disabled:opacity-40">
                <Undo2 size={15} /> Retirer du groupage
              </button>
            )}
          </div>
          {!yobbalCheck.ok && <p id="yobbal-link-reason" className="mt-2 text-[11px] text-ink/55">{yobbalCheck.reason}</p>}
          {!arrivalCheck.ok && <p id="arrival-reason" className="mt-1 text-[11px] text-ink/55">{arrivalCheck.reason}</p>}
        </div>
      )}

      {labels && <LabelPrintDialog orders={labels} title="Étiquettes des commandes sélectionnées" onClose={closeLabels} />}
      {arrivalFor && <ArrivalModal orderIds={arrivalFor.orderIds} cityName={arrivalFor.cityName} onClose={closeArrival} onSent={onArrivalSent} />}
      {yobbalLink && <YobbalLinkModal orderIds={yobbalLink.orderIds} cityName={yobbalLink.cityName} onClose={closeYobbal} onLinked={onYobbalLinked} />}
    </div>
  );
}
