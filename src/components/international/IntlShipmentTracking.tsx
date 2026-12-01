import { AlertTriangle, Check, Clock, Globe2, Info, MapPin, Phone, User } from 'lucide-react';
import { formatFCFA } from '@/data/products';
import { CUSTOMER_STEPS, INCIDENT_LABELS, formatDays, formatMoney, type MyShipment } from '@/lib/supabaseInternational';

// Bloc « Retrait GP » du suivi client : étapes simples, incident éventuel, destination, point de retrait
// (adresse et téléphone toujours visibles), personne qui récupère, délai et frais payés.
// Toutes les valeurs viennent de my_international_shipment ; rien n'est déduit ni inventé ici.
export default function IntlShipmentTracking({ shipment, showSteps = true }: { shipment: MyShipment; showSteps?: boolean }) {
  const currentIdx = Math.max(0, CUSTOMER_STEPS.findIndex((s) => s.key === shipment.status));
  const delay = formatDays(shipment.minDays, shipment.maxDays);
  const pp = shipment.pickupPoint;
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
        <div className="flex justify-between gap-3"><dt className="text-ink/60">Destination</dt><dd className="text-right font-medium text-ink">{shipment.city}, {shipment.country}</dd></div>
        {delay && <div className="flex justify-between gap-3"><dt className="text-ink/60">Délai estimé</dt><dd className="text-right font-medium text-ink">{delay}</dd></div>}
        <div className="flex justify-between gap-3">
          <dt className="text-ink/60">Frais d’expédition</dt>
          <dd className="text-right font-medium text-ink">{shipment.priceDisplay > 0 ? `${formatMoney(shipment.priceDisplay, shipment.currency)} · ` : ''}{formatFCFA(shipment.priceXof)}</dd>
        </div>
      </dl>

      {pp && (
        <div className="space-y-1 rounded-lg bg-cream/60 p-3.5 text-sm">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-ink/55">Point de retrait</p>
          <p className="flex items-start gap-1.5 font-medium text-ink"><MapPin size={14} className="mt-0.5 flex-shrink-0 text-burgundy" aria-hidden="true" /> {pp.name}</p>
          {(pp.address || pp.postalCode) && <p className="pl-5 text-ink/70">{[pp.address, pp.postalCode].filter(Boolean).join(', ')}</p>}
          {pp.phone && (
            <a href={`tel:${pp.phone.replace(/\s/g, '')}`} className="flex items-center gap-1.5 pl-5 font-medium text-burgundy underline-offset-2 hover:underline">
              <Phone size={13} aria-hidden="true" /> {pp.phone}
            </a>
          )}
          {pp.hours && <p className="flex items-start gap-1.5 pl-5 text-ink/60"><Clock size={13} className="mt-0.5 flex-shrink-0" aria-hidden="true" /> {pp.hours}</p>}
          {pp.instructions && <p className="flex items-start gap-1.5 pl-5 text-ink/60"><Info size={13} className="mt-0.5 flex-shrink-0" aria-hidden="true" /> {pp.instructions}</p>}
        </div>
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
