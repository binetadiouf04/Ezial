import { useEffect, useState } from 'react';
import { AlertTriangle, Check, Globe2, Info, Mail, MapPin, Phone, User } from 'lucide-react';
import { formatFCFA } from '@/data/products';
import { CUSTOMER_STEPS, INCIDENT_LABELS, fetchIntlForwardingDetails, formatDays, formatMoney, telUrl, type IntlForwardingDetails, type MyShipment } from '@/lib/supabaseInternational';
import PickupPointDetails from './PickupPointDetails';
import YobbalTracking from './YobbalTracking';

// Bloc « Retrait GP » du suivi client : étapes simples, incident éventuel, destination, point de retrait
// (adresse, horaires et itinéraire toujours visibles ; Appeler / WhatsApp mis en avant quand la commande est disponible),
// personne qui récupère, délai et frais payés.
// Toutes les valeurs viennent de my_international_shipment ; rien n'est déduit ni inventé ici.
// Pour la France, le Maroc et les États-Unis, suivi du transport groupé Yóbbal en plus (jamais pour le Canada) ;
// la remise reste confirmée par le parcours Ezial (statut « récupéré »).
export default function IntlShipmentTracking({ shipment, showSteps = true }: { shipment: MyShipment & { orderId?: string }; showSteps?: boolean }) {
  const currentIdx = Math.max(0, CUSTOMER_STEPS.findIndex((s) => s.key === shipment.status));
  const delay = formatDays(shipment.minDays, shipment.maxDays);
  const pp = shipment.pickupPoint;
  const available = shipment.status === 'available';
  // intl_post_forwarding_details : envoi par la Poste (« Autre ville »), retrait annoncé à l'arrivée, adresse et numéro
  // de récupération saisis par l'équipe à l'arrivée du colis.
  const [details, setDetails] = useState<IntlForwardingDetails | null>(null);
  useEffect(() => {
    let alive = true;
    if (!shipment.orderId) { setDetails(null); return; }
    void fetchIntlForwardingDetails(shipment.orderId).then((d) => { if (alive) setDetails(d); });
    return () => { alive = false; };
  }, [shipment.orderId, shipment.status]);
  const post = details?.post ?? null;
  const arrival = details?.arrival ?? null;
  const fromCity = post?.fromCity ?? shipment.city;
  const arrivalTel = telUrl(arrival?.phone ?? null);
  return (
    <section className="card space-y-4 p-5" aria-labelledby="retrait-gp">
      <h2 id="retrait-gp" className="flex items-center gap-2 font-display text-xl font-semibold text-ink"><Globe2 size={18} className="text-burgundy" aria-hidden="true" /> Retrait GP</h2>

      {shipment.incident && (
        <p role="status" className="flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm font-medium text-amber-800">
          <AlertTriangle size={15} className="mt-0.5 flex-shrink-0" aria-hidden="true" /> {INCIDENT_LABELS[shipment.incident] ?? 'Incident'} : le service client Ezial vous tient informé.
        </p>
      )}

      {showSteps && (
        <ol>
          {CUSTOMER_STEPS.map((step, i) => {
            const last = i === CUSTOMER_STEPS.length - 1;
            const done = i < currentIdx || (i === currentIdx && last);
            const active = i === currentIdx;
            return (
              <li key={step.key} className="flex gap-3" aria-current={active ? 'step' : undefined}>
                <div className="flex flex-col items-center">
                  <span className={`flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full border-2 ${done ? 'border-burgundy bg-burgundy text-white' : active ? 'border-burgundy bg-white' : 'border-line bg-white'}`}>
                    {done ? <Check size={13} strokeWidth={3} /> : active ? <span className="h-2 w-2 rounded-full bg-burgundy" /> : null}
                  </span>
                  {!last && <span className={`w-0.5 flex-1 ${i < currentIdx ? 'bg-burgundy' : 'bg-line'}`} style={{ minHeight: 18 }} />}
                </div>
                <p className={`${last ? 'pb-0' : 'pb-4'} text-sm leading-6 ${active ? 'font-semibold text-ink' : done ? 'text-ink/70' : 'text-ink/40'}`}>{step.label}</p>
              </li>
            );
          })}
        </ol>
      )}

      <dl className="space-y-3 border-t border-line pt-4 text-sm">
        <div className="flex justify-between gap-3"><dt className="text-ink/60">Destination</dt><dd className="text-right font-medium text-ink">{post?.city || shipment.city}, {shipment.country}</dd></div>
        {delay && <div className="flex justify-between gap-3"><dt className="text-ink/60">Délai estimé</dt><dd className="text-right font-medium text-ink">{delay}</dd></div>}
        <div className="flex justify-between gap-3">
          <dt className="text-ink/60">Frais d’expédition</dt>
          <dd className="text-right font-medium text-ink">{shipment.priceDisplay > 0 ? `${formatMoney(shipment.priceDisplay, shipment.currency)} · ` : ''}{formatFCFA(shipment.priceXof)}</dd>
        </div>
      </dl>

      {shipment.orderId && <YobbalTracking orderId={shipment.orderId} country={shipment.country} />}

      {post && (
        <section className="space-y-1.5 rounded-lg bg-cream/60 p-3.5 text-sm" aria-labelledby="envoi-poste-gp">
          <h3 id="envoi-poste-gp" className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-ink/55">
            <Mail size={13} className="text-burgundy" aria-hidden="true" /> Envoi par la Poste
          </h3>
          <p className="text-ink/80">
            Votre colis part de {fromCity} par la Poste vers <span className="font-medium text-ink">{post.city || 'votre ville'}</span> : convenez-en avec la personne qui vous le remet.
          </p>
          {!arrival && <p className="text-ink/80">Vous recevrez un e-mail avec son contact dès l’arrivée à {fromCity}.</p>}
          <p className="text-xs text-ink/60">Les frais de la Poste ne sont pas inclus : ils se règlent directement avec elle.</p>
        </section>
      )}

      {arrival ? (
        <section className="space-y-2 rounded-lg border border-burgundy/25 bg-burgundy/[0.05] p-3.5 text-sm" aria-labelledby="adresse-recuperation-gp">
          <h3 id="adresse-recuperation-gp" className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-ink/55">
            <MapPin size={13} className="text-burgundy" aria-hidden="true" /> Adresse de récupération
          </h3>
          <p className="whitespace-pre-line font-medium text-ink">{arrival.address}</p>
          {arrival.phone && (arrivalTel
            ? <a href={arrivalTel} className="inline-flex min-h-[40px] items-center gap-1.5 font-medium text-burgundy hover:underline"><Phone size={14} aria-hidden="true" /> {arrival.phone}</a>
            : <p className="flex items-center gap-1.5 text-ink/80"><Phone size={14} aria-hidden="true" /> {arrival.phone}</p>)}
          {arrival.note && (
            <p className="flex items-start gap-1.5 text-ink/75"><Info size={14} className="mt-0.5 flex-shrink-0 text-ink/45" aria-hidden="true" /> <span className="whitespace-pre-line">{arrival.note}</span></p>
          )}
          <p className="text-xs text-ink/60">Munissez-vous de votre numéro de commande.</p>
        </section>
      ) : details?.pickupOnArrival && !post && !pp && (
        <p className="flex items-start gap-1.5 rounded-lg bg-cream/60 p-3.5 text-sm text-ink/80">
          <Mail size={15} className="mt-0.5 flex-shrink-0 text-burgundy" aria-hidden="true" />
          <span>L’adresse et le numéro de récupération vous seront envoyés par e-mail à l’arrivée du colis.</span>
        </p>
      )}

      {pp && !post && !arrival && (
        <section className={`space-y-2 rounded-lg p-3.5 text-sm ${available ? 'border border-burgundy/25 bg-burgundy/[0.05]' : 'bg-cream/60'}`} aria-labelledby="point-retrait-gp">
          <h3 id="point-retrait-gp" className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-ink/55">
            <MapPin size={13} className="text-burgundy" aria-hidden="true" /> Votre point de retrait
          </h3>
          {available && (
            <p role="status" className="font-medium text-burgundy">
              Votre commande vous attend : retirez-la au point « {pp.name} ».
            </p>
          )}
          <PickupPointDetails point={pp} cityName={shipment.city} prominent={available} />
        </section>
      )}

      {shipment.recipientName && (
        <div className="flex items-start gap-1.5 text-sm text-ink/70">
          <User size={14} className="mt-0.5 flex-shrink-0 text-ink/40" aria-hidden="true" />
          <span>Personne qui récupère : {shipment.recipientName}{shipment.recipientPhone ? ` · ${shipment.recipientPhone}` : ''}</span>
        </div>
      )}
    </section>
  );
}
