import { useState } from 'react';
import NavigationAppPicker from '@/components/NavigationAppPicker';
import { CheckCircle2, Clock, Flag, MapPin, Navigation, Route, Store, Warehouse } from 'lucide-react';
import { nextRouteStop } from '@/shared/deliveryRoute';
import type { MissionRoute as MissionRouteData, MissionRouteStop } from '@/lib/supabaseDriverRoute';

// Itinéraire de la mission dans Ezial Livreur (demande de la personne, 8 déc. 2026) :
// arrêts numérotés du trajet de référence et prochain point à rejoindre.
// Le prix ne change jamais : une collecte en retard ou déjà faite ne modifie
// que l'ordre des arrêts restants (nextRouteStop), sans renvoyer le livreur
// à une boutique déjà visitée. Le trajet jusqu'au premier retrait n'est pas facturé.

interface Props {
  route: MissionRouteData;
  /** Mission partie vers le client (étape to_customer, arrived ou delivered). */
  outForDelivery: boolean;
  /** Quartier et adresse du client, déjà connus de la mission. */
  destination?: string;
  destinationAddress?: string;
  destinationNotes?: string;
}

const kmFormat = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function formatKm(meters: number): string {
  return `${kmFormat.format(meters / 1000)} km`;
}

function stopTitle(s: MissionRouteStop): string {
  if (s.kind === 'hub') return 'Siège Ezial';
  if (s.kind === 'client') return 'Client';
  return s.names.length > 0 ? s.names.join(', ') : 'Point de collecte';
}

function stopDetail(s: MissionRouteStop, props: Props): string {
  if (s.kind === 'hub') {
    const parts = [props.route.hub?.address];
    if (s.names.length > 0) parts.push(`récupérer aussi : ${s.names.join(', ')}`);
    return parts.filter(Boolean).join(' · ');
  }
  if (s.kind === 'client') return [props.destination, props.destinationAddress, props.destinationNotes].filter(Boolean).join(' · ');
  return '';
}

function StopIcon({ kind, className }: { kind: MissionRouteStop['kind']; className?: string }) {
  if (kind === 'hub') return <Warehouse size={14} strokeWidth={1.75} className={className} />;
  if (kind === 'client') return <Flag size={14} strokeWidth={1.75} className={className} />;
  return <Store size={14} strokeWidth={1.75} className={className} />;
}

export default function MissionRoute(props: Props) {
  const { route, outForDelivery } = props;
  // Itinéraire : le livreur choisit Google Maps, Plans (Apple) ou Waze ; aucune application n'est imposée.
  // Chaque arrêt restant a son itinéraire : le livreur choisit l'ordre des collectes (28 déc. 2026).
  const [navStop, setNavStop] = useState<MissionRouteStop | null>(null);
  const done = new Set(route.stops.filter((s) => s.done).map((s) => s.seq));
  const ready = new Set(route.stops.filter((s) => s.ready).map((s) => s.seq));
  const next = nextRouteStop(route.stops, { done, ready, outForDelivery });
  const nextStop = route.stops.find((s) => s.seq === next.seq);
  const nextDetail = nextStop ? stopDetail(nextStop, props) : '';

  const pendingPickups = route.stops.filter((s) => s.kind === 'pickup' && !s.done).length;

  const doneLabel = (s: MissionRouteStop) => (s.kind === 'client' ? 'Livré' : s.kind === 'hub' ? 'Étape passée' : 'Récupéré');

  return (
    <section aria-labelledby="mission-route-title" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 id="mission-route-title" className="flex items-center gap-1.5 text-sm font-semibold text-ink">
          <Route size={16} strokeWidth={1.75} className="text-burgundy" /> Itinéraire de la mission
        </h2>
        <span className="text-xs font-medium text-ink/55">{formatKm(route.totalMeters)}</span>
      </div>

      {nextStop && !(nextStop.kind === 'client' && nextStop.done) && (
        <div className="rounded-xl bg-burgundy p-4 text-cream shadow-sm" role="status">
          <p className="text-xs font-semibold uppercase tracking-wider text-cream/70">{pendingPickups > 1 && nextStop.kind === 'pickup' ? 'Arrêt conseillé' : 'Prochain arrêt'} · n° {nextStop.seq}</p>
          <p className="mt-1 flex items-start gap-1.5 text-base font-semibold">
            <StopIcon kind={nextStop.kind} className="mt-1 flex-shrink-0 text-cream/80" /> {stopTitle(nextStop)}
          </p>
          {nextDetail && <p className="mt-0.5 pl-5 text-sm text-cream/80">{nextDetail}</p>}
          {next.waiting && (
            <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-cream/10 p-2.5 text-sm text-cream">
              <Clock size={15} strokeWidth={1.75} className="mt-0.5 flex-shrink-0" />
              La boutique n'est pas encore prête : passez à l'arrêt suivant si possible.
            </p>
          )}
          <button
            type="button"
            onClick={() => setNavStop(nextStop)}
            className="mt-3 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-cream text-base font-semibold text-burgundy"
          >
            <Navigation size={18} strokeWidth={1.75} /> Itinéraire
          </button>
        </div>
      )}

      {pendingPickups > 1 && <p className="text-sm text-ink/70">Récupérez les colis dans l'ordre de votre choix.</p>}

      <ol className="space-y-2">
        {route.stops.map((s) => {
          const isNext = s.seq === next.seq && !s.done;
          const waiting = s.kind === 'pickup' && !s.done && !s.ready;
          const detail = stopDetail(s, props);
          let status: { text: string; cls: string };
          if (s.done) status = { text: doneLabel(s), cls: 'text-green-700' };
          else if (isNext) status = { text: `${pendingPickups > 1 && s.kind === 'pickup' ? 'Arrêt conseillé' : 'Prochain arrêt'}${next.waiting ? ' · en attente de la boutique' : ''}`, cls: 'text-burgundy-ruby' };
          else if (waiting) status = { text: 'En attente de la boutique', cls: 'text-orange-700' };
          else status = { text: 'À venir', cls: 'text-ink/50' };
          return (
            <li
              key={s.seq}
              className={`flex items-start gap-3 rounded-xl border px-3.5 py-3 ${
                s.done ? 'border-green-200 bg-green-50' : isNext ? 'border-burgundy bg-white' : 'border-line bg-white'
              }`}
            >
              {s.done
                ? <CheckCircle2 size={22} strokeWidth={1.75} className="flex-shrink-0 text-green-600" />
                : (
                  <span className={`flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                    isNext ? 'bg-burgundy text-white' : 'border-2 border-ink/20 text-ink/50'
                  }`}
                  >
                    {s.seq}
                  </span>
                )}
              <div className="min-w-0 flex-1">
                <p className={`flex items-center gap-1.5 text-sm font-medium ${s.done ? 'text-green-800' : 'text-ink'}`}>
                  <StopIcon kind={s.kind} className="flex-shrink-0 opacity-60" />
                  <span className="min-w-0 break-words">{stopTitle(s)}</span>
                </p>
                {detail && (
                  <p className="mt-0.5 flex items-start gap-1 text-xs text-ink/55">
                    <MapPin size={12} strokeWidth={1.75} className="mt-0.5 flex-shrink-0 text-ink/40" /> {detail}
                  </p>
                )}
                <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs">
                  <span className={`font-medium ${status.cls}`}>{status.text}</span>
                  <span className="text-ink/45">
                    {s.legMeters > 0 ? `${formatKm(s.legMeters)} depuis l'arrêt précédent` : 'Premier arrêt'}
                  </span>
                </p>
              </div>
              {!s.done && !isNext && (
                <button
                  type="button"
                  onClick={() => setNavStop(s)}
                  aria-label={`Itinéraire vers ${stopTitle(s)}`}
                  className="flex min-h-[44px] flex-shrink-0 items-center gap-1.5 px-1 text-sm font-medium text-burgundy"
                >
                  <Navigation size={16} strokeWidth={1.75} /> Itinéraire
                </button>
              )}
            </li>
          );
        })}
      </ol>

      <p className="text-xs leading-relaxed text-ink/50">
        Distance totale du trajet de référence : {formatKm(route.totalMeters)}.{' '}
        Trajet de référence facturé au client : {route.usesHub ? 'collectes → siège → client' : 'collectes → client'}.{' '}
        Votre trajet jusqu'au premier retrait n'est pas compté.
      </p>
      {navStop && <NavigationAppPicker target={{ latitude: navStop.lat, longitude: navStop.lng }} label={stopTitle(navStop)} onClose={() => setNavStop(null)} />}
    </section>
  );
}
