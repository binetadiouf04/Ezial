import { CheckCircle2, MapPin, Navigation, Phone, Truck, Clock, Info } from 'lucide-react';
import { telHref } from '@/utils/geo';
import { resolveImageUrl } from '@/lib/supabaseCatalog';
import {
  supplierStopStatusLabel, supplierStopActionLabel, supplierStopPlace, supplierStopsProgress,
  type SupplierStop,
} from '@/lib/driverSupplierStopsCore';

// Arrêts fournisseur d'une mission (avant les boutiques). Aucun prix, coût
// ni montant dû n'est affiché : les données n'en contiennent pas.
interface Props {
  stops: SupplierStop[];
  busyStopId: string | null;
  error: string;
  onAction: (stop: SupplierStop) => void;
  onNavigate: (latitude: number, longitude: number, label: string) => void;
}

export default function DriverSupplierStops({ stops, busyStopId, error, onAction, onNavigate }: Props) {
  if (stops.length === 0) return null;
  const { collected, total } = supplierStopsProgress(stops);

  return (
    <section aria-label="Fournisseurs à collecter" className="space-y-3">
      <div className="flex items-center justify-between text-sm">
        <h2 className="font-semibold text-ink">Fournisseurs à collecter</h2>
        <span className="text-xs font-medium text-ink/60">{collected}/{total} {collected > 1 ? 'collectés' : 'collecté'}</span>
      </div>
      {error && <p className="text-sm text-burgundy" role="alert">{error}</p>}
      <ul className="space-y-3">
        {stops.map((s, i) => {
          const done = s.status === 'picked_up';
          const action = supplierStopActionLabel(s.status);
          const place = supplierStopPlace(s);
          const hasCoords = s.latitude != null && s.longitude != null;
          return (
            <li key={s.stopId} className={`rounded-xl border-2 p-4 ${done ? 'border-green-200 bg-green-50' : 'border-burgundy bg-white'}`}>
              <div className="flex items-start gap-3">
                {done
                  ? <CheckCircle2 size={22} className="mt-0.5 flex-shrink-0 text-green-600" />
                  : <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-burgundy text-xs font-semibold text-white">{i + 1}</span>}
                <div className="min-w-0 flex-1">
                  <p className={`text-base font-semibold ${done ? 'text-green-800' : 'text-ink'}`}>{s.supplierName}</p>
                  <p className={`mt-0.5 text-xs font-medium ${done ? 'text-green-700' : s.status === 'en_route' ? 'text-burgundy-ruby' : 'text-ink/55'}`}>
                    {supplierStopStatusLabel(s.status)}
                  </p>
                  {place && (
                    <p className="mt-1 flex items-start gap-1 text-sm text-ink/60"><MapPin size={14} className="mt-0.5 flex-shrink-0 text-ink/40" /> {place}</p>
                  )}
                  {s.slotText && (
                    <p className="mt-1 flex items-center gap-1 text-sm text-ink/60"><Clock size={14} className="flex-shrink-0 text-ink/40" /> {s.slotText}</p>
                  )}
                  {s.reference && <p className="mt-1 text-xs text-ink/45">Réf. {s.reference}</p>}
                </div>
              </div>

              {!done && (
                <>
                  {s.instructions && (
                    <p className="mt-3 flex items-start gap-1.5 rounded-lg bg-cream/70 p-3 text-sm text-ink/75">
                      <Info size={15} className="mt-0.5 flex-shrink-0 text-ink/40" /> {s.instructions}
                    </p>
                  )}

                  {s.items.length > 0 && (
                    <ul className="mt-3 space-y-2">
                      {s.items.map((item, j) => (
                        <li key={j} className="flex items-center gap-3">
                          <span className="h-12 w-12 flex-shrink-0 overflow-hidden rounded-lg bg-cream">
                            {item.imagePath && <img src={resolveImageUrl(item.imagePath)} alt={item.name} loading="lazy" className="h-full w-full object-cover" />}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium text-ink">{item.name}</span>
                            {item.options && <span className="block truncate text-xs text-ink/55">{item.options}</span>}
                          </span>
                          <span className="flex-shrink-0 text-sm font-semibold text-ink">× {item.quantity}</span>
                        </li>
                      ))}
                    </ul>
                  )}

                  <div className="mt-3 flex items-center justify-between gap-2">
                    <button
                      onClick={() => hasCoords && onNavigate(s.latitude!, s.longitude!, s.supplierName)}
                      disabled={!hasCoords}
                      className="flex min-h-[44px] items-center gap-1.5 px-1 text-sm font-medium text-burgundy disabled:text-ink/30"
                    >
                      <Navigation size={16} /> Itinéraire
                    </button>
                    {s.phone ? (
                      <a href={telHref(s.phone)} className="btn-outline min-h-[44px] px-4"><Phone size={16} /> Appeler</a>
                    ) : (
                      <span className="px-1 text-xs text-ink/40">Téléphone non renseigné</span>
                    )}
                  </div>

                  {action && (
                    <button
                      onClick={() => onAction(s)}
                      disabled={busyStopId !== null}
                      className="btn-primary mt-2 min-h-[52px] w-full text-base"
                    >
                      <Truck size={18} /> {busyStopId === s.stopId ? 'Enregistrement…' : action}
                    </button>
                  )}
                </>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
