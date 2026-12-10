import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { usePro } from '../../ProContext';
import { fetchTicket, updateTicketGp, type GpIncident, type GpStatus, type TicketDetail, type TicketItem } from '@/lib/supabaseOps';
import {
  GP_INCIDENTS, gpIncidentLabel, gpStatusLabel, itemOptionsText, kindLabel, missionStatusLabel, nextGpStep,
  ARRIVAL_PENDING_TEXT, arrivalPickupTitle, paymentStatusLabel, phaseLabel, postForwardingAddress, postForwardingTitle, shopStatusLabel, type TicketWithPost,
} from '@/lib/ticketLabel';
import { fetchIntlForwardingDetails, pickupDirectionsUrl, telUrl, whatsappUrl, type IntlForwardingDetails } from '@/lib/supabaseInternational';
import { paymentLabels } from '@/data/payments';
import { formatDeliveryWish } from '@/lib/deliveryDay';
import { formatWaistCm } from '@/lib/waistMeasure';
import { formatDateTime } from '../../data';
import ShippingLabelPrint from '@/components/labels/ShippingLabelPrint';
import {
  AlertCircle, AlertTriangle, ArrowLeft, Camera, Clock, Loader2, Mail, MapPin, MessageCircle, Navigation, Package, Phone, Plane,
  Printer, RefreshCw, Store, Truck, User,
} from 'lucide-react';

// Détail d'un ticket de livraison (une commande = un colis). Consultation complète pour préparer, collecter et remettre ;
// les seules actions sont l'impression de l'étiquette (aucun changement de statut) et, pour une expédition GP, les étapes
// et incidents existants (contrôlés par la base : paiement, boutiques prêtes ; auteur et date enregistrés).
// La livraison Dakar reste conduite par le livreur (code de remise et photo) : consultation seule ici.

type PendingAction =
  | { type: 'status'; status: GpStatus; label: string }
  | { type: 'incident'; incident: GpIncident; label: string }
  | { type: 'clear'; label: string };

function Section({ title, icon, children }: { title: string; icon: ReactNode; children: ReactNode }) {
  return (
    <section className="card space-y-3 p-4 sm:p-5">
      <h2 className="flex items-center gap-1.5 text-sm font-semibold text-ink">{icon} {title}</h2>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-ink/45">{label}</p>
      <div className="break-words text-sm text-ink">{children}</div>
    </div>
  );
}

function PhoneLinks({ phone, whatsapp }: { phone: string | null; whatsapp?: string | null }) {
  const tel = telUrl(phone);
  const wa = whatsappUrl(whatsapp ?? null);
  if (!phone && !wa) return <span className="text-ink/45">—</span>;
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {phone && (tel
        ? <a href={tel} className="inline-flex items-center gap-1 font-medium text-burgundy hover:underline"><Phone size={13} /> {phone}</a>
        : <span>{phone}</span>)}
      {wa && <a href={wa} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-burgundy hover:underline"><MessageCircle size={13} /> WhatsApp</a>}
    </span>
  );
}

function ItemList({ items }: { items: TicketItem[] }) {
  if (items.length === 0) return <p className="text-xs text-ink/45">Aucun article.</p>;
  return (
    <ul className="divide-y divide-line">
      {items.map((it, i) => {
        const opts = itemOptionsText(it.options);
        return (
          <li key={`${it.name}-${i}`} className="flex items-start justify-between gap-3 py-2">
            <div className="min-w-0">
              <p className="text-sm text-ink">{it.name}</p>
              {it.reference && <p className="font-mono text-[11px] text-ink/45">Réf. {it.reference}</p>}
              {opts && <p className="text-xs text-ink/55">{opts}</p>}
              {it.waistCm !== null && it.waistCm !== undefined && <p className="text-xs text-ink/55">Tour de taille : {formatWaistCm(it.waistCm)}</p>}
            </div>
            <span className="flex-shrink-0 text-sm font-semibold text-ink">× {it.quantity}</span>
          </li>
        );
      })}
    </ul>
  );
}

export default function AdminTicketDetail({ orderId }: { orderId: string }) {
  const { navigate } = usePro();
  const [ticket, setTicket] = useState<TicketDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [printing, setPrinting] = useState(false);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState('');
  const [actionDone, setActionDone] = useState('');
  // intl_post_forwarding_details : envoi par la Poste (adresse postale à la place du point), retrait annoncé à l'arrivée,
  // adresse et numéro de récupération saisis à l'arrivée.
  const [intlDetails, setIntlDetails] = useState<IntlForwardingDetails | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    const result = await fetchTicket(orderId);
    if ('error' in result) { setLoadError(result.error); setTicket(null); setIntlDetails(null); }
    else {
      setTicket(result);
      setIntlDetails(result.kind === 'gp' ? await fetchIntlForwardingDetails(result.orderId) : null);
    }
    setLoading(false);
  }, [orderId]);
  useEffect(() => { void load(); }, [load]);

  const closePrint = useCallback(() => setPrinting(false), []);

  const runAction = async () => {
    if (!pending || !ticket) return;
    setSaving(true);
    setActionError('');
    setActionDone('');
    const patch = pending.type === 'status' ? { status: pending.status }
      : pending.type === 'incident' ? { incident: pending.incident }
        : { clearIncident: true };
    const res = await updateTicketGp(ticket.orderId, patch);
    setSaving(false);
    if (res.error) { setActionError(res.error); return; }
    setActionDone(`${pending.label} : enregistré.`);
    setPending(null);
    await load();
  };

  if (loading && !ticket) {
    return <div className="py-16 text-center"><Loader2 size={20} className="mx-auto animate-spin text-ink/30" /></div>;
  }

  if (!ticket) {
    return (
      <div className="py-16 text-center">
        <p className="text-sm text-ink/55">{loadError || 'Ticket introuvable.'}</p>
        <button type="button" onClick={() => navigate('/admin/tickets')} className="btn-outline mt-4">Retour aux tickets</button>
      </div>
    );
  }

  const t = ticket;
  const r = t.recipient;
  const gp = t.gp;
  const pp = gp?.pickupPoint ?? null;
  const next = gp ? nextGpStep(gp.status) : null;
  const gpClosed = !gp || gp.status === 'picked_up' || t.phase === 'cancelled';
  const directions = pp ? pickupDirectionsUrl(pp, gp?.city) : null;
  const wish = r.date || r.slot ? formatDeliveryWish(r.date, r.slot) : null;
  const post = intlDetails?.post ?? null;
  const arrival = intlDetails?.arrival ?? null;
  const pickupOnArrival = intlDetails?.pickupOnArrival === true;
  const labelTicket: TicketWithPost = intlDetails ? { ...t, postForwarding: post, pickupOnArrival, arrival } : t;

  return (
    <div className="space-y-5">
      <button type="button" onClick={() => navigate('/admin/tickets')} className="flex items-center gap-1.5 text-sm text-ink/50 hover:text-ink">
        <ArrowLeft size={16} /> Tickets
      </button>

      {/* En-tête */}
      <div className="card space-y-3 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h1 className="break-all font-display text-xl font-semibold text-ink">{t.orderNumber}</h1>
            <p className="break-all font-mono text-sm text-ink/60">Colis {t.parcelCode}</p>
          </div>
          <div className="flex flex-col items-end gap-1">
            <span className="rounded-full border border-line bg-white px-2.5 py-1 text-xs font-medium text-ink/75">{phaseLabel(t.phase, t.kind)}</span>
            {t.lateOrIncident && (
              <span className="flex items-center gap-1 rounded-full border border-red-100 bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-700"><AlertTriangle size={11} /> En retard / incident</span>
            )}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label="Date">{formatDateTime(t.createdAt)}</Field>
          <Field label="Mode"><span className="inline-flex items-center gap-1">{t.kind === 'gp' ? <Plane size={13} className="text-ink/40" /> : <Truck size={13} className="text-ink/40" />} {kindLabel(t.kind)}</span></Field>
          <Field label="Paiement">
            <span className={t.paymentStatus === 'paid' ? 'text-green-700' : t.paymentRequired ? 'text-orange-700' : ''}>{paymentStatusLabel(t.paymentStatus, t.paymentRequired)}</span>
            {t.paymentMethod && <span className="block text-xs text-ink/50">{paymentLabels[t.paymentMethod] ?? t.paymentMethod}</span>}
          </Field>
          <Field label="Phase">{phaseLabel(t.phase, t.kind)}</Field>
        </div>
        {t.phase === 'awaiting_payment' && (
          <p className="flex items-start gap-1.5 rounded-lg bg-orange-50 p-3 text-xs text-orange-800">
            <AlertCircle size={14} className="mt-0.5 flex-shrink-0" /> Paiement en ligne encore attendu : ne pas préparer ce colis tant que le paiement n’est pas confirmé.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setPrinting(true)} className="btn-primary"><Printer size={16} /> Imprimer l’étiquette</button>
          <button type="button" onClick={() => void load()} disabled={loading} className="btn-outline"><RefreshCw size={15} className={loading ? 'animate-spin' : ''} /> Actualiser</button>
        </div>
        {loadError && <p className="rounded-lg bg-burgundy/5 p-3 text-sm text-burgundy">{loadError}</p>}
      </div>

      {/* Destinataire et remise */}
      <Section title="Destinataire et remise" icon={<User size={15} className="text-ink/40" />}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Nom">{r.name || '—'}</Field>
          <Field label="Téléphone"><PhoneLinks phone={r.phone} /></Field>
          {t.kind === 'gp' ? (
            <>
              <Field label="Ville">{gp?.city ?? '—'}</Field>
              <Field label="Pays">{gp?.country ?? '—'}</Field>
            </>
          ) : (
            <>
              <Field label="Quartier">{r.neighborhood ?? '—'}</Field>
              <Field label="Adresse">{r.address ?? '—'}</Field>
            </>
          )}
          {r.notes && <Field label="Consignes"><span className="italic">« {r.notes} »</span></Field>}
          {wish && <Field label="Date et créneau demandés"><span className="inline-flex items-center gap-1"><Clock size={13} className="text-ink/40" /> {wish}</span></Field>}
        </div>
        {t.kind === 'gp' && post && (
          <div className="rounded-xl border border-line bg-cream/60 p-3">
            <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink/55"><Mail size={13} /> {postForwardingTitle(post.fromCity, gp?.city)}</p>
            <div className="mt-2 space-y-1.5 text-sm text-ink">
              <p className="font-semibold">{postForwardingAddress(post) ?? 'Adresse postale non renseignée.'}</p>
              <p className="text-xs text-ink/65">
                Acheminé par GP jusqu’à {post.fromCity ?? gp?.city ?? 'la ville de départ'}, puis envoyé par la Poste par la personne qui remet le colis. Frais de la Poste réglés directement avec elle par la cliente.
              </p>
            </div>
            {gp?.partner && <p className="mt-2 text-xs text-ink/55">GP : {gp.partner}</p>}
          </div>
        )}
        {t.kind === 'gp' && (arrival || (pickupOnArrival && !post)) && (
          <div className="rounded-xl border border-line bg-cream/60 p-3">
            <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink/55"><MapPin size={13} /> {arrivalPickupTitle(gp?.city)}</p>
            {arrival ? (
              <div className="mt-2 space-y-1.5 text-sm text-ink">
                <p className="whitespace-pre-line font-semibold">{arrival.address}</p>
                <PhoneLinks phone={arrival.phone} />
                {arrival.note && <p className="whitespace-pre-line text-xs text-ink/65">{arrival.note}</p>}
                {arrival.at && <p className="text-xs text-ink/45">Envoyée à la cliente le {formatDateTime(arrival.at)}</p>}
              </div>
            ) : (
              <p className="mt-1 text-sm text-ink/65">{ARRIVAL_PENDING_TEXT} : à saisir dans Admin › International › Commandes quand le colis est arrivé.</p>
            )}
            {gp?.partner && <p className="mt-2 text-xs text-ink/55">GP : {gp.partner}</p>}
          </div>
        )}
        {t.kind === 'gp' && !post && !arrival && !pickupOnArrival && (
          <div className="rounded-xl border border-line bg-cream/60 p-3">
            <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink/55"><MapPin size={13} /> Point de retrait choisi</p>
            {pp ? (
              <div className="mt-2 space-y-1.5 text-sm text-ink">
                <p className="font-semibold">{pp.name}</p>
                {(pp.address || pp.postalCode) && <p>{[pp.address, [pp.postalCode, gp?.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')}</p>}
                {pp.hours && <p className="text-xs text-ink/65">Horaires : {pp.hours}</p>}
                {pp.instructions && <p className="text-xs italic text-ink/65">{pp.instructions}</p>}
                <PhoneLinks phone={pp.phone} whatsapp={pp.whatsapp} />
                {directions && (
                  <a href={directions} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-burgundy hover:underline"><Navigation size={13} /> Itinéraire</a>
                )}
              </div>
            ) : <p className="mt-1 text-sm text-ink/55">Point de retrait non renseigné.</p>}
            {gp?.partner && <p className="mt-2 text-xs text-ink/55">GP : {gp.partner}</p>}
          </div>
        )}
      </Section>

      {/* Articles par boutique */}
      <Section title="Articles du colis, par boutique" icon={<Package size={15} className="text-ink/40" />}>
        {t.shops.length === 0 && <p className="text-sm text-ink/45">Aucune boutique.</p>}
        <div className="space-y-3">
          {t.shops.map((s) => (
            <div key={s.orderShopId} className="rounded-xl border border-line p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-sm font-semibold text-ink"><Store size={14} className="text-ink/40" /> {s.name}</p>
                <span className="rounded-full border border-line bg-white px-2 py-0.5 text-xs font-medium text-ink/70">{shopStatusLabel(s.status)}</span>
              </div>
              <div className="mt-1.5 space-y-0.5 text-xs text-ink/60">
                {(s.address || s.neighborhood) && <p className="flex items-start gap-1"><MapPin size={12} className="mt-0.5 flex-shrink-0" /> {[s.address, s.neighborhood].filter(Boolean).join(', ')}</p>}
                {s.phone && <div className="text-sm"><PhoneLinks phone={s.phone} /></div>}
                {(s.scheduledDate || s.scheduledWindow) && <p>Collecte prévue : {formatDeliveryWish(s.scheduledDate, s.scheduledWindow)}</p>}
              </div>
              <div className="mt-2"><ItemList items={s.items} /></div>
            </div>
          ))}
        </div>
      </Section>

      {/* Fournisseurs */}
      {t.suppliers.length > 0 && (
        <Section title="Fournisseurs" icon={<Store size={15} className="text-ink/40" />}>
          <div className="space-y-3">
            {t.suppliers.map((s, i) => (
              <div key={s.supplierId ?? i} className="rounded-xl border border-line p-3">
                <p className="text-sm font-semibold text-ink">{s.name ?? 'Fournisseur'}</p>
                <div className="mt-1.5 space-y-1 text-xs text-ink/60">
                  <div className="text-sm"><PhoneLinks phone={s.phone} whatsapp={s.whatsapp} /></div>
                  {(s.address || s.zone || s.neighborhood) && <p className="flex items-start gap-1"><MapPin size={12} className="mt-0.5 flex-shrink-0" /> {[s.address, s.neighborhood, s.zone].filter(Boolean).join(', ')}</p>}
                  {s.instructions && <p className="italic">{s.instructions}</p>}
                  {s.slot && <p>Créneau de collecte : {s.slot}</p>}
                </div>
                <div className="mt-2"><ItemList items={s.items} /></div>
              </div>
            ))}
          </div>
        </Section>
      )}

      {/* Livraison Dakar : consultation seule */}
      {t.kind === 'standard' && (
        <Section title="Livraison Dakar" icon={<Truck size={15} className="text-ink/40" />}>
          {t.delivery ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Livreur">{t.delivery.driver || 'Non assigné'}</Field>
              <Field label="Téléphone du livreur"><PhoneLinks phone={t.delivery.driverPhone} /></Field>
              <Field label="Statut">{missionStatusLabel(t.delivery.status)}</Field>
              <Field label="Dernier incident">{t.delivery.incident ? <span className="text-red-700">{t.delivery.incident}</span> : 'Aucun'}</Field>
              <Field label="Preuve photo"><span className="inline-flex items-center gap-1"><Camera size={13} className="text-ink/40" /> {t.delivery.hasProof ? 'Oui' : 'Non'}</span></Field>
              {t.delivery.deliveredAt && <Field label="Livrée le">{formatDateTime(t.delivery.deliveredAt)}</Field>}
            </div>
          ) : <p className="text-sm text-ink/55">Pas encore de mission de livraison.</p>}
          <p className="text-xs text-ink/45">Les étapes de livraison sont validées par le livreur (code de remise et photo), pas depuis ce ticket.</p>
        </Section>
      )}

      {/* Expédition GP */}
      {gp && (
        <Section title="Expédition GP" icon={<Plane size={15} className="text-ink/40" />}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Statut actuel">
              {gpStatusLabel(gp.status)}
              {gp.statusAt && <span className="block text-xs text-ink/50">depuis le {formatDateTime(gp.statusAt)}</span>}
            </Field>
            <Field label="Dernier incident">{gp.incident ? <span className="font-medium text-red-700">{gpIncidentLabel(gp.incident)}</span> : 'Aucun'}</Field>
            <Field label="Groupage">
              {gp.batch ? <span className="font-mono">{gp.batch.reference}</span> : 'Pas encore groupé'}
              {gp.batch?.departureDate && <span className="block text-xs text-ink/50">Départ : {gp.batch.departureDate}</span>}
            </Field>
            <Field label="Référence Yóbbal">
              {gp.batch?.yobbalReference ? <span className="font-mono">{gp.batch.yobbalReference}</span> : '—'}
              {gp.batch?.yobbalDepartureDate && <span className="block text-xs text-ink/50">Départ : {gp.batch.yobbalDepartureDate}</span>}
            </Field>
          </div>

          {!gpClosed && (
            <div className="space-y-2 border-t border-line pt-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-ink/55">Mettre à jour</p>
              <div className="flex flex-wrap gap-2">
                {next && (
                  <button type="button" disabled={saving} onClick={() => { setActionError(''); setActionDone(''); setPending({ type: 'status', status: next.key, label: next.label }); }} className="btn-primary">
                    Étape suivante : {next.label}
                  </button>
                )}
                {gp.incident && (
                  <button type="button" disabled={saving} onClick={() => { setActionError(''); setActionDone(''); setPending({ type: 'clear', label: 'Lever l’incident' }); }} className="btn-outline">
                    Lever l’incident
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Signaler un incident">
                <span className="self-center text-xs text-ink/50">Signaler :</span>
                {GP_INCIDENTS.map((inc) => (
                  <button
                    key={inc.key}
                    type="button"
                    disabled={saving || gp.incident === inc.key}
                    onClick={() => { setActionError(''); setActionDone(''); setPending({ type: 'incident', incident: inc.key, label: `Incident « ${inc.label} »` }); }}
                    className="rounded-full border border-red-100 bg-white px-3 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-40"
                  >
                    {inc.label}
                  </button>
                ))}
              </div>
              {pending && (
                <div className="rounded-xl border border-burgundy/20 bg-burgundy/5 p-3" role="alertdialog" aria-label="Confirmer la mise à jour">
                  <p className="text-sm text-ink">Confirmer : <span className="font-semibold">{pending.label}</span> pour le colis {t.parcelCode} ?</p>
                  <div className="mt-2 flex gap-2">
                    <button type="button" onClick={() => void runAction()} disabled={saving} className="btn-primary">{saving && <Loader2 size={14} className="animate-spin" />} Confirmer</button>
                    <button type="button" onClick={() => setPending(null)} disabled={saving} className="btn-outline">Annuler</button>
                  </div>
                </div>
              )}
            </div>
          )}
          {actionError && <p className="flex items-start gap-1.5 rounded-lg bg-burgundy/5 p-3 text-sm text-burgundy"><AlertCircle size={15} className="mt-0.5 flex-shrink-0" /> {actionError}</p>}
          {actionDone && <p className="rounded-lg bg-green-50 p-3 text-sm text-green-800">{actionDone}</p>}

          <div className="border-t border-line pt-3">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink/55">Historique</p>
            {gp.history.length === 0 ? <p className="text-sm text-ink/45">Aucun événement.</p> : (
              <ol className="space-y-2">
                {[...gp.history].reverse().map((h, i) => (
                  <li key={`${h.at}-${i}`} className="text-sm">
                    <p className="text-ink">
                      {h.status && <span className="font-medium">{gpStatusLabel(h.status)}</span>}
                      {h.status && h.incident && ' · '}
                      {h.incident === 'resolved' && <span className="font-medium text-green-700">Incident levé</span>}
                      {h.incident && h.incident !== 'resolved' && <span className="font-medium text-red-700">Incident : {gpIncidentLabel(h.incident)}</span>}
                      {!h.status && !h.incident && <span className="text-ink/60">Note</span>}
                    </p>
                    {h.note && <p className="text-xs text-ink/60">{h.note}</p>}
                    <p className="text-xs text-ink/45">{formatDateTime(h.at)}{h.by ? ` · ${h.by}` : ''}</p>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </Section>
      )}

      {printing && <ShippingLabelPrint tickets={[labelTicket]} onClose={closePrint} />}
    </div>
  );
}
