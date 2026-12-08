import type { DeliveryFeeQuote } from '@/lib/supabaseDeliveryFee';

const kmFormat = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Distance en km, une décimale, format français (ex. « 2,4 km »). */
export function formatKm(meters: number): string {
  return `${kmFormat.format(meters / 1000)} km`;
}

/** Libellé d'un arrêt de l'itinéraire, tel qu'affiché au client. */
function stopLabel(stop: DeliveryFeeQuote['stops'][number], pickupIndex: number): string {
  const names = stop.names.filter((n) => typeof n === 'string' && n.trim());
  if (stop.kind === 'client') return 'Votre adresse';
  if (stop.kind === 'hub') {
    return names.length > 0 ? `Siège Ezial (${names.join(', ')})` : 'Siège Ezial';
  }
  return `${pickupIndex}. ${names.length > 0 ? names.join(', ') : 'Boutique'}`;
}

/**
 * Résumé de l'itinéraire retenu par le devis serveur : arrêts dans l'ordre, distance de chaque
 * étape et distance totale. Le prix est calculé une seule fois sur cette distance totale.
 */
export default function DeliveryRouteSummary({ quote }: { quote: DeliveryFeeQuote }) {
  if (quote.stops.length === 0) {
    return (
      <p className="mt-1 text-[11px] leading-relaxed text-ink/50">
        Distance totale : {formatKm(quote.totalMeters)}. Prix calculé une seule fois sur la distance totale du trajet.
      </p>
    );
  }
  let pickupIndex = 0;
  return (
    <div className="mt-1.5 rounded-md bg-ink/[0.03] px-2.5 py-2 text-[11px] leading-relaxed text-ink/55">
      <p className="font-medium text-ink/65">Itinéraire de livraison</p>
      <ol className="mt-1 space-y-0.5">
        {quote.stops.map((stop) => {
          if (stop.kind === 'pickup') pickupIndex += 1;
          return (
            <li key={`${stop.seq}-${stop.kind}`} className="flex justify-between gap-3">
              <span className="min-w-0 break-words">{stopLabel(stop, pickupIndex)}</span>
              <span className="flex-shrink-0 tabular-nums text-ink/45">{stop.legMeters > 0 ? `+ ${formatKm(stop.legMeters)}` : 'départ'}</span>
            </li>
          );
        })}
      </ol>
      <p className="mt-1 flex justify-between gap-3 border-t border-ink/10 pt-1 font-medium text-ink/65">
        <span>Distance totale</span>
        <span className="tabular-nums">{formatKm(quote.totalMeters)}</span>
      </p>
      <p className="mt-0.5">Prix calculé une seule fois sur la distance totale du trajet.</p>
    </div>
  );
}
