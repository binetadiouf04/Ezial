import { Clock, Info, MapPin, MessageCircle, Navigation, Phone } from 'lucide-react';
import { pickupDirectionsUrl, telUrl, whatsappUrl, type PickupPoint } from '@/lib/supabaseInternational';

// Fiche d'un point de retrait Retrait GP (paiement, récapitulatif, suivi de commande).
// Les boutons n'apparaissent que si l'information existe : « Itinéraire » (lien Google Maps saisi, sinon GPS, sinon adresse),
// « Appeler » (téléphone du point), « WhatsApp » (seulement si un numéro WhatsApp est renseigné : on ne suppose jamais
// que le téléphone est joignable sur WhatsApp). Rien n'est déduit ni inventé ici.

type PointData = Omit<PickupPoint, 'id'>;

const btnBase = 'inline-flex min-h-[40px] max-w-full items-center justify-center gap-1.5 rounded-full px-4 py-2 text-sm font-medium transition-colors';
const btnPrimary = `${btnBase} bg-burgundy text-cream hover:bg-burgundy-ruby`;
const btnOutline = `${btnBase} border border-burgundy/30 bg-white text-burgundy hover:border-burgundy`;
const linkDiscreet = 'inline-flex min-h-[40px] max-w-full items-center gap-1.5 text-sm text-ink/65 underline-offset-2 hover:text-burgundy hover:underline';

export default function PickupPointDetails({ point, cityName, compact = false, showActions = true, showContact = true, prominent = false, className = '' }: {
  point: PointData;
  /** Ville du point : complète l'adresse pour l'itinéraire quand il n'y a ni lien Google Maps ni GPS. */
  cityName?: string | null;
  /** Version courte : nom, adresse et horaires. */
  compact?: boolean;
  showActions?: boolean;
  /** Boutons « Appeler » et « WhatsApp » (sinon seulement « Itinéraire »). */
  showContact?: boolean;
  /** Commande disponible : les trois boutons sont mis en avant ; sinon le contact reste discret. */
  prominent?: boolean;
  className?: string;
}) {
  const address = [point.address, point.postalCode].filter(Boolean).join(', ');
  const directions = showActions ? pickupDirectionsUrl(point, cityName) : null;
  const tel = showActions && showContact ? telUrl(point.phone) : null;
  const wa = showActions && showContact ? whatsappUrl(point.whatsapp) : null;
  const hasActions = Boolean(directions || tel || wa);

  if (compact) {
    return (
      <div className={`min-w-0 space-y-0.5 break-words text-sm ${className}`}>
        <p className="font-medium text-ink">{point.name}</p>
        {address && <p className="text-xs text-ink/60">{address}</p>}
        {point.hours && <p className="flex items-start gap-1 text-xs text-ink/55"><Clock size={12} className="mt-0.5 flex-shrink-0" aria-hidden="true" /> <span className="min-w-0">{point.hours}</span></p>}
        {directions && (
          <a href={directions} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[40px] items-center gap-1.5 text-xs font-medium text-burgundy underline-offset-2 hover:underline">
            <Navigation size={13} aria-hidden="true" /> Itinéraire
          </a>
        )}
      </div>
    );
  }

  return (
    <div className={`min-w-0 space-y-1.5 break-words text-sm ${className}`}>
      <p className="flex items-start gap-1.5 font-medium text-ink"><MapPin size={15} className="mt-0.5 flex-shrink-0 text-burgundy" aria-hidden="true" /> <span className="min-w-0">{point.name}</span></p>
      {address && <p className="pl-[21px] text-ink/70">{address}</p>}
      {point.hours && <p className="flex items-start gap-1.5 pl-[21px] text-ink/65"><Clock size={13} className="mt-1 flex-shrink-0" aria-hidden="true" /> <span className="min-w-0">{point.hours}</span></p>}
      {point.instructions && <p className="flex items-start gap-1.5 pl-[21px] text-ink/65"><Info size={13} className="mt-1 flex-shrink-0" aria-hidden="true" /> <span className="min-w-0">{point.instructions}</span></p>}
      {showContact && point.phone && !tel && <p className="flex items-start gap-1.5 pl-[21px] text-ink/65"><Phone size={13} className="mt-1 flex-shrink-0" aria-hidden="true" /> {point.phone}</p>}

      {hasActions && (prominent ? (
        <div className="flex flex-wrap gap-2 pt-1.5">
          {directions && <a href={directions} target="_blank" rel="noopener noreferrer" className={btnPrimary}><Navigation size={15} strokeWidth={1.75} aria-hidden="true" /> Itinéraire</a>}
          {tel && <a href={tel} className={btnOutline} aria-label={`Appeler ${point.name} au ${point.phone}`}><Phone size={15} strokeWidth={1.75} aria-hidden="true" /> Appeler</a>}
          {wa && <a href={wa} target="_blank" rel="noopener noreferrer" className={btnOutline} aria-label={`Écrire à ${point.name} sur WhatsApp`}><MessageCircle size={15} strokeWidth={1.75} aria-hidden="true" /> WhatsApp</a>}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1">
          {directions && <a href={directions} target="_blank" rel="noopener noreferrer" className={btnOutline}><Navigation size={15} strokeWidth={1.75} aria-hidden="true" /> Itinéraire</a>}
          {tel && <a href={tel} className={linkDiscreet} aria-label={`Appeler ${point.name} au ${point.phone}`}><Phone size={13} strokeWidth={1.75} aria-hidden="true" /> {point.phone}</a>}
          {wa && <a href={wa} target="_blank" rel="noopener noreferrer" className={linkDiscreet}><MessageCircle size={13} strokeWidth={1.75} aria-hidden="true" /> WhatsApp</a>}
        </div>
      ))}
    </div>
  );
}
