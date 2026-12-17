import { useState } from 'react';
import { Clock, Info, MapPin, MessageCircle, Navigation, Phone } from 'lucide-react';
import NavigationAppPicker from '@/components/NavigationAppPicker';
import { hasNavigationTarget } from '@/utils/geo';
import { telUrl, whatsappUrl, type PickupPoint } from '@/lib/supabaseInternational';

// Fiche d'un point de retrait Retrait GP (paiement, récapitulatif, suivi de commande).
// Les boutons n'apparaissent que si l'information existe : « Itinéraire » (lien Google Maps saisi, sinon GPS, sinon adresse),
// « Appeler » (téléphone du point), « WhatsApp » (seulement si un numéro WhatsApp est renseigné : on ne suppose jamais
// que le téléphone est joignable sur WhatsApp). Rien n'est déduit ni inventé ici.

type PointData = Omit<PickupPoint, 'id'>;

/** Bouton « Itinéraire » : Google Maps, Plans (Apple) ou Waze au choix ; à défaut de GPS et d'adresse, le lien enregistré par Ezial. */
function DirectionsButton({ point, cityName, className, size = 15, children }: { point: PointData; cityName?: string | null; className: string; size?: number; children?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const fullAddress = [point.address, point.postalCode, cityName].filter((x) => x && String(x).trim()).join(', ');
  const target = { latitude: point.latitude ?? null, longitude: point.longitude ?? null, address: point.address ? fullAddress : null };
  const saved = point.mapsUrl && /^https:\/\//i.test(point.mapsUrl) ? point.mapsUrl : null;
  const label = children ?? 'Itinéraire';
  if (!hasNavigationTarget(target)) {
    return saved ? <a href={saved} target="_blank" rel="noopener noreferrer" className={className}><Navigation size={size} strokeWidth={1.75} aria-hidden="true" /> {label}</a> : null;
  }
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className}><Navigation size={size} strokeWidth={1.75} aria-hidden="true" /> {label}</button>
      {open && <NavigationAppPicker target={target} label={point.name} extraLink={saved ? { label: 'Lien enregistré par Ezial', href: saved } : null} onClose={() => setOpen(false)} />}
    </>
  );
}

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
  const directions = showActions && (hasNavigationTarget({ latitude: point.latitude, longitude: point.longitude, address: point.address }) || Boolean(point.mapsUrl && /^https:\/\//i.test(point.mapsUrl)));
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
          <DirectionsButton point={point} cityName={cityName} size={13} className="inline-flex min-h-[40px] items-center gap-1.5 text-xs font-medium text-burgundy underline-offset-2 hover:underline" />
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
          {directions && <DirectionsButton point={point} cityName={cityName} className={btnPrimary} />}
          {tel && <a href={tel} className={btnOutline} aria-label={`Appeler ${point.name} au ${point.phone}`}><Phone size={15} strokeWidth={1.75} aria-hidden="true" /> Appeler</a>}
          {wa && <a href={wa} target="_blank" rel="noopener noreferrer" className={btnOutline} aria-label={`Écrire à ${point.name} sur WhatsApp`}><MessageCircle size={15} strokeWidth={1.75} aria-hidden="true" /> WhatsApp</a>}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1">
          {directions && <DirectionsButton point={point} cityName={cityName} className={btnOutline} />}
          {tel && <a href={tel} className={linkDiscreet} aria-label={`Appeler ${point.name} au ${point.phone}`}><Phone size={13} strokeWidth={1.75} aria-hidden="true" /> {point.phone}</a>}
          {wa && <a href={wa} target="_blank" rel="noopener noreferrer" className={linkDiscreet}><MessageCircle size={13} strokeWidth={1.75} aria-hidden="true" /> WhatsApp</a>}
        </div>
      ))}
    </div>
  );
}
