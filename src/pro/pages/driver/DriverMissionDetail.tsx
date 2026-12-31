import { useCallback, useEffect, useRef, useState } from 'react';
import DriverItemList from './DriverItemList';
import CollectCard from './CollectCard';
import MissionGain from './MissionGain';
import { fetchMissionItems, fetchMissionShopPhones, fetchSupplierStops, markSupplierStopEnRoute, markSupplierStopPickedUp } from '@/lib/supabaseDriverSupplierStops';
import { canStartDeliveryWithSuppliers, shopsServedBySuppliers, shopsWithoutItems, supplierStopPlace, itemsCountLabel, type SupplierStop, type SupplierStopItem } from '@/lib/driverSupplierStopsCore';
import { fetchMissionRoute, type MissionRoute as MissionRouteData } from '@/lib/supabaseDriverRoute';
import UrgentBadge from '@/components/UrgentBadge';
import { formatDeliveryWish } from '@/lib/deliveryDay';
import { usePro, type Incident } from '../../ProContext';
import NavigationAppPicker from '@/components/NavigationAppPicker';
import { haversineDistanceKm, formatDistanceKm, telHref, type NavigationTarget } from '@/utils/geo';
import {
  ArrowLeft, MapPin, Navigation, Phone, CheckCircle2, Package,
  AlertTriangle, X, Clock, ChevronDown, Lock,
} from 'lucide-react';

// Ezial Livreur — une seule page par mission (demande de la propriétaire,
// 25 nov. 2026) : accepter, récupérer chaque colis, livrer et confirmer se
// font ici, sans changer de page. Plus d'étiquette à imprimer ni de bouton
// « Commencer la livraison » : la mission passe « en livraison » toute
// seule quand le dernier colis est récupéré (voir collectParcel).

const collectionIncidentReasons = [
  'Boutique fermée',
  'Commande pas prête',
  'Colis introuvable',
  'Problème avec le colis',
  'Adresse de la boutique introuvable',
  'Autre',
];

const deliveryIncidentReasons = [
  'Commande retournée',
  'Client absent',
  'Client injoignable',
  'Adresse introuvable',
  'Problème avec le colis',
  'Autre',
];

type IncidentTarget = { phase: 'collection'; shopId: string; name: string } | { phase: 'delivery' };

export default function DriverMissionDetail({ missionId }: { missionId: string }) {
  const {
    navigate, driverVisibleMissions, acceptMission,
    collectParcel, startDelivery, completeDelivery, reportIncident,
  } = usePro();

  const mission = driverVisibleMissions.find((m) => m.id === missionId);
  const [incidentTarget, setIncidentTarget] = useState<IncidentTarget | null>(null);
  const [incidentReason, setIncidentReason] = useState('');
  const [incidentComment, setIncidentComment] = useState('');
  const [incidentError, setIncidentError] = useState('');
  const [incidentBusy, setIncidentBusy] = useState(false);
  const [deliveryCode, setDeliveryCode] = useState('');
  const [navTarget, setNavTarget] = useState<{ point: NavigationTarget; label?: string } | null>(null);
  const [shopPhones, setShopPhones] = useState<Record<string, string>>({});
  const [codeError, setCodeError] = useState('');
  const [busy, setBusy] = useState<'accept' | 'collect' | 'deliver' | null>(null);
  const [collectingId, setCollectingId] = useState<string | null>(null);
  const [deliveryOpenChoice, setDeliveryOpenChoice] = useState<boolean | null>(null);

  const isAssigned = Boolean(mission?.driverId);
  const isDelivered = mission?.step === 'delivered';
  const shopsCollected = Boolean(mission && mission.collections.length > 0 && mission.collections.every((c) => c.collected));

  // Arrêts fournisseur (avant les boutiques) : chargés pour une mission
  // acceptée. Sans arrêt fournisseur, rien ne change.
  const [supplierStops, setSupplierStops] = useState<SupplierStop[]>([]);
  const [suppliersLoaded, setSuppliersLoaded] = useState(false);
  const [supplierBusyId, setSupplierBusyId] = useState<string | null>(null);
  const [supplierError, setSupplierError] = useState('');
  const suppliersReady = canStartDeliveryWithSuppliers(supplierStops);
  const allCollected = shopsCollected && suppliersReady;

  // Articles à prendre à chaque arrêt, dès la mission disponible : le livreur prépare ses sacs avant de partir.
  const [itemsByPoint, setItemsByPoint] = useState<Map<string, SupplierStopItem[]>>(new Map());
  const missionKnown = Boolean(mission);
  useEffect(() => {
    if (!missionKnown || isDelivered) return;
    let cancelled = false;
    void fetchMissionItems(missionId).then((m) => { if (!cancelled) setItemsByPoint(m); });
    return () => { cancelled = true; };
  }, [missionId, missionKnown, isDelivered, isAssigned]);
  const allItems = [...itemsByPoint.values()].flat();

  const reloadSupplierStops = useCallback(async (id: string) => {
    const result = await fetchSupplierStops(id);
    setSupplierStops(result.stops);
    if (result.error) setSupplierError(result.error);
    setSuppliersLoaded(true);
  }, []);

  useEffect(() => {
    if (!isAssigned || isDelivered) return;
    void reloadSupplierStops(missionId);
    void fetchMissionShopPhones(missionId).then(setShopPhones);
  }, [missionId, isAssigned, isDelivered, reloadSupplierStops]);

  const handleSupplierAction = async (stop: SupplierStop) => {
    setSupplierBusyId(stop.stopId);
    setSupplierError('');
    // Un seul bouton pour le livreur ; la base garde ses deux étapes (en route, puis collecté).
    const enRoute = stop.status === 'pending' ? await markSupplierStopEnRoute(stop.stopId) : { error: undefined };
    const { error } = enRoute.error ? enRoute : await markSupplierStopPickedUp(stop.stopId);
    if (error) setSupplierError(error);
    await reloadSupplierStops(missionId);
    setSupplierBusyId(null);
  };

  // Itinéraire de référence (arrêts numérotés, prochain point). Rechargé à
  // chaque changement d'état de la mission ou d'une collecte (boutique ou
  // fournisseur) et au retour sur l'application. Sans itinéraire enregistré
  // (anciennes commandes, fonction pas encore installée) : affichage habituel.
  const [route, setRoute] = useState<MissionRouteData | null>(null);
  const routeSignature = mission
    ? [
      mission.step,
      mission.collections.map((c) => `${c.shopId}:${c.collected ? 1 : 0}`).join(','),
      supplierStops.map((s) => `${s.stopId}:${s.status}`).join(','),
    ].join('|')
    : '';
  useEffect(() => {
    if (!isAssigned || isDelivered) return;
    let cancelled = false;
    const load = async () => {
      const result = await fetchMissionRoute(missionId);
      // Erreur passagère (réseau) : on garde l'itinéraire déjà affiché.
      if (!cancelled && !result.error) setRoute(result.route);
    };
    void load();
    const onVisible = () => { if (document.visibilityState === 'visible') void load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [missionId, isAssigned, isDelivered, routeSignature]);

  // Article chez un fournisseur seulement (28 déc. 2026) : pas de détour par la boutique. Dès que tous les
  // fournisseurs sont collectés, la part de la boutique est enregistrée seule et la livraison démarre.
  const shopIds = mission ? mission.collections.map((c) => c.shopId) : [];
  const viaSupplierIds = [...new Set([...shopsServedBySuppliers(shopIds, route?.stops, supplierStops.length), ...shopsWithoutItems(shopIds, itemsByPoint, supplierStops.length)])];
  const autoCollectShopId = isAssigned && !isDelivered && suppliersLoaded && suppliersReady
    ? mission?.collections.find((c) => !c.collected && viaSupplierIds.includes(c.shopId))?.shopId ?? null
    : null;
  const autoCollectedRef = useRef(new Set<string>());
  const [autoCollectFailed, setAutoCollectFailed] = useState(false);
  useEffect(() => {
    if (!autoCollectShopId || autoCollectedRef.current.has(autoCollectShopId)) return;
    autoCollectedRef.current.add(autoCollectShopId);
    void collectParcel(missionId, autoCollectShopId).then(({ error }) => { if (error) setAutoCollectFailed(true); });
  }, [autoCollectShopId, collectParcel, missionId]);

  // Rattrapage : une mission restée « colis récupérés » (coupure réseau
  // juste après le dernier colis) passe en livraison automatiquement,
  // une seule fois, sans bouton. Jamais tant que des fournisseurs attendent.
  const autoStartedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!mission || !isAssigned || mission.step !== 'all_collected') return;
    if (!suppliersLoaded || !suppliersReady) return;
    if (autoStartedRef.current === mission.id) return;
    autoStartedRef.current = mission.id;
    void startDelivery(mission.id);
  }, [mission, isAssigned, startDelivery, suppliersLoaded, suppliersReady]);

  // Quand le dernier colis est récupéré, l'étape « Livrer au client »
  // s'ouvre et vient à l'écran toute seule.
  const deliveryRef = useRef<HTMLLIElement | null>(null);
  const wasAllCollectedRef = useRef(allCollected);
  useEffect(() => {
    if (allCollected && !wasAllCollectedRef.current) {
      deliveryRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    wasAllCollectedRef.current = allCollected;
  }, [allCollected]);

  if (!mission) {
    return (
      <div className="text-center py-16">
        <Package size={36} className="mx-auto text-ink/20" />
        <p className="mt-3 text-sm text-ink/55">Mission introuvable</p>
        <button onClick={() => navigate('/driver')} className="btn-outline mt-4 min-h-[44px]">Retour à l'accueil</button>
      </div>
    );
  }

  // Points de collecte réels, dans l'ordre conseillé : fournisseurs + boutiques à visiter (jamais la boutique qui n'a rien à
  // remettre ; si son enregistrement automatique échoue, elle réapparaît avec son bouton).
  const routeStop = (id: string) => route?.stops.find((s) => s.kind !== 'client' && (s.shopIds.includes(id) || s.supplierIds.includes(id)));
  const points = [
    ...supplierStops.map((stop) => ({ kind: 'supplier' as const, id: stop.stopId, seq: route?.stops.find((s) => s.names.includes(stop.supplierName))?.seq ?? stop.order, stop })),
    ...mission.collections.filter((c) => !viaSupplierIds.includes(c.shopId) || (autoCollectFailed && !c.collected))
      .map((shop, i) => ({ kind: 'shop' as const, id: shop.shopId, seq: routeStop(shop.shopId)?.seq ?? 100 + i, shop })),
  ].sort((a, b) => a.seq - b.seq);
  const pointsTotal = points.length;
  const pointsDone = points.filter((p) => (p.kind === 'supplier' ? p.stop.status === 'picked_up' : p.shop.collected)).length;
  const collectCount = isAssigned ? pointsTotal : mission.collections.length;
  const hubStop = route?.usesHub ? route.stops.find((s) => s.kind === 'hub') : undefined;
  const deliveryOpen = allCollected && (deliveryOpenChoice ?? true);
  const hasDestinationCoords = mission.destinationLatitude != null && mission.destinationLongitude != null;
  const slotText = formatDeliveryWish(mission.slotDate, mission.slot);

  // Estimation honnête à vol d'oiseau (première boutique → client), jamais
  // présentée comme un vrai trajet.
  const firstWithCoords = mission.collections.find((c) => c.latitude != null && c.longitude != null);
  const distanceKm = firstWithCoords && hasDestinationCoords
    ? haversineDistanceKm(
      { latitude: firstWithCoords.latitude!, longitude: firstWithCoords.longitude! },
      { latitude: mission.destinationLatitude!, longitude: mission.destinationLongitude! },
    )
    : null;

  const openNav = (latitude: number | undefined, longitude: number | undefined, label: string) => {
    if (latitude == null || longitude == null) return;
    setNavTarget({ point: { latitude, longitude }, label });
  };

  /** Itinéraire d'une collecte : position GPS, sinon adresse écrite ; rien si aucune des deux n'est enregistrée. */
  const collectNav = (latitude: number | null | undefined, longitude: number | null | undefined, address: string, label: string) => {
    if (latitude != null && longitude != null) return () => openNav(latitude, longitude, label);
    return address ? () => setNavTarget({ point: { address: `${address}, Dakar, Sénégal` }, label }) : undefined;
  };

  const handleAccept = async () => {
    setBusy('accept');
    await acceptMission(mission.id);
    setBusy(null);
  };

  const handleCollect = async (shopId: string) => {
    setBusy('collect');
    // Le livreur choisit l'ordre (28 déc. 2026) : la boutique peut être faite avant un fournisseur ; la livraison
    // démarre seule quand tout est collecté (rattrapage ci-dessus).
    setCollectingId(shopId);
    await collectParcel(mission.id, shopId, suppliersReady);
    setCollectingId(null);
    setBusy(null);
  };

  const handleComplete = async () => {
    if (deliveryCode.length !== 4) return;
    setBusy('deliver');
    setCodeError('');
    // Le serveur exige le statut « en livraison » : rattrapage silencieux
    // si le passage automatique n'a pas encore abouti.
    if (mission.step !== 'to_customer') {
      const started = await startDelivery(mission.id);
      if (started.error) {
        setBusy(null);
        setCodeError(started.error);
        return;
      }
    }
    const result = await completeDelivery(mission.id, deliveryCode);
    setBusy(null);
    if (result.error) setCodeError(result.error);
  };

  const openIncident = (target: IncidentTarget) => {
    setIncidentTarget(target);
    setIncidentReason('');
    setIncidentComment('');
    setIncidentError('');
  };

  const submitIncident = async () => {
    if (!incidentReason || !incidentTarget || incidentBusy) return;
    const incident: Incident = {
      phase: incidentTarget.phase,
      shopId: incidentTarget.phase === 'collection' ? incidentTarget.shopId : undefined,
      reason: incidentReason,
      comment: incidentComment || undefined,
      reportedAt: new Date().toISOString(),
    };
    setIncidentBusy(true);
    setIncidentError('');
    const { error } = await reportIncident(mission.id, incident);
    setIncidentBusy(false);
    if (error) { setIncidentError(error); return; }
    setIncidentTarget(null);
  };

  const header = (
    <div className="space-y-3">
      <button onClick={() => navigate('/driver')} className="-ml-1 flex min-h-[44px] items-center gap-1.5 px-1 text-sm text-ink/50 hover:text-ink">
        <ArrowLeft size={16} /> Accueil
      </button>
      <div>
        <h1 className="flex flex-wrap items-center gap-2 font-display text-xl font-semibold text-ink">
          Commande {mission.orderId}{mission.urgent && <UrgentBadge />}
        </h1>
        <p className="mt-0.5 text-xs text-ink/50">
          {collectCount} collecte{collectCount > 1 ? 's' : ''} · {mission.toHq ? 'à déposer au siège Ezial' : `livraison ${mission.destination ? `à ${mission.destination}` : 'au client'}`}
        </p>
      </div>
      <MissionGain missionId={mission.id} />
      {mission.incident && (
        <div className="flex items-start gap-2 rounded-lg border border-orange-200 bg-orange-50 p-3">
          <AlertTriangle size={16} className="mt-0.5 flex-shrink-0 text-orange-600" />
          <div>
            <p className="text-sm font-medium text-orange-700">Ezial est prévenu : {mission.incident.reason}</p>
            {mission.incident.comment && <p className="mt-0.5 text-xs text-orange-600">{mission.incident.comment}</p>}
          </div>
        </div>
      )}
    </div>
  );

  const incidentSheet = incidentTarget && (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40" onClick={() => setIncidentTarget(null)}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Signaler un problème"
        className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold text-ink">Signaler un problème</h2>
          <button onClick={() => setIncidentTarget(null)} aria-label="Fermer" className="flex h-11 w-11 items-center justify-center text-ink/40 hover:text-ink">
            <X size={20} />
          </button>
        </div>
        {incidentTarget.phase === 'collection' && (
          <p className="mb-3 text-xs text-ink/50">
            Chez {incidentTarget.name}
          </p>
        )}
        <div className="space-y-2">
          {(incidentTarget.phase === 'collection' ? collectionIncidentReasons : deliveryIncidentReasons).map((reason) => (
            <button
              key={reason}
              onClick={() => setIncidentReason(reason)}
              className={`min-h-[44px] w-full rounded-lg border p-3 text-left text-sm font-medium transition-all ${
                incidentReason === reason
                  ? 'border-burgundy bg-burgundy/5 text-burgundy'
                  : 'border-line bg-white text-ink/70 hover:border-ink/20'
              }`}
            >
              {reason}
            </button>
          ))}
        </div>
        <label className="mb-1.5 mt-4 block text-xs font-medium text-ink/60" htmlFor="incident-comment">Commentaire (optionnel)</label>
        <textarea
          id="incident-comment"
          className="input-field"
          rows={2}
          value={incidentComment}
          onChange={(e) => setIncidentComment(e.target.value)}
          placeholder="Ajouter un détail..."
        />
        {incidentError && <p className="mt-3 text-sm text-burgundy" role="alert">{incidentError}</p>}
        <button onClick={() => void submitIncident()} disabled={!incidentReason || incidentBusy} className="btn-primary mt-4 min-h-[52px] w-full text-base">
          {incidentBusy ? 'Envoi…' : 'Envoyer à Ezial'}
        </button>
      </div>
    </div>
  );

  // === Livrée : confirmation sur la même page ===
  if (isDelivered) {
    return (
      <div className="space-y-5">
        {header}
        <div className="card p-6 text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-green-50">
            <CheckCircle2 size={36} className="text-green-600" />
          </div>
          <h2 className="mt-4 font-display text-xl font-semibold text-ink">Livraison confirmée</h2>
          <p className="mt-1 text-sm text-ink/55">La commande {mission.orderId} est {mission.toHq ? 'déposée au siège' : 'livrée'}. Merci !</p>
          {mission.deliveredAt && (
            <p className="mt-1 text-xs text-ink/45">
              Le {new Date(mission.deliveredAt).toLocaleDateString('fr-FR', { timeZone: 'Africa/Dakar', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}
            </p>
          )}
        </div>
        <button onClick={() => navigate('/driver')} className="btn-primary min-h-[52px] w-full text-base">Retour à l'accueil</button>
        <button onClick={() => openIncident({ phase: 'delivery' })} className="min-h-[44px] w-full text-center text-sm text-ink/50 hover:text-burgundy">Commande retournée ou autre problème</button>
        {incidentSheet}
      </div>
    );
  }

  // === Mission disponible : résumé + un seul bouton ===
  if (!isAssigned) {
    return (
      <div className="space-y-5">
        {header}
        <div className="card divide-y divide-line">
          <div className="p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-ink/40">Livrer à</p>
            <p className="mt-1 flex items-center gap-1.5 text-base font-semibold text-ink"><MapPin size={16} className="text-burgundy" /> {mission.destination || 'Quartier non précisé'}</p>
            {mission.destinationAddress && <p className="mt-0.5 pl-[22px] text-sm text-ink/60">{mission.destinationAddress}</p>}
            {distanceKm != null && <p className="mt-1 pl-[22px] text-xs text-ink/50">Environ {formatDistanceKm(distanceKm)} à vol d'oiseau depuis la 1re collecte</p>}
          </div>
          {slotText && (
            <div className="p-4">
              <p className={`text-xs font-semibold uppercase tracking-wider ${mission.urgent ? 'text-burgundy-ruby' : 'text-ink/40'}`}>
                {mission.urgent ? 'Urgent : créneau à respecter' : 'Créneau souhaité, sans priorité'}
              </p>
              <p className="mt-1 flex items-center gap-1.5 text-sm text-ink"><Clock size={15} className="text-ink/40" /> {slotText}</p>
            </div>
          )}
          <div className="p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-ink/40">À récupérer{allItems.length > 0 ? ` : ${itemsCountLabel(allItems)}` : ''}</p>
            <ol className="mt-2 space-y-2">
              {mission.collections.map((c, i) => (
                <li key={c.shopId} className="flex items-start gap-2.5">
                  <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-burgundy/10 text-xs font-semibold text-burgundy">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-ink">{c.shopName}</p>
                    {(c.area || c.address) && <p className="text-xs text-ink/50">{[c.area, c.address].filter(Boolean).join(' · ')}</p>}
                    <DriverItemList items={itemsByPoint.get(c.shopId) ?? []} />
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
        {!mission.toHq && <p className="text-xs text-ink/45">Le téléphone du client s'affiche après acceptation.</p>}
        {/* Toujours visible au-dessus de la barre du bas, même sur petit écran. */}
        <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 -mx-4 bg-gradient-to-t from-cream via-cream/95 to-transparent px-4 pb-2 pt-4">
          <button onClick={() => void handleAccept()} disabled={busy !== null} className="btn-primary min-h-[52px] w-full text-base">
            {busy === 'accept' ? 'Acceptation…' : 'Accepter la livraison'}
          </button>
        </div>
      </div>
    );
  }

  // === Mission acceptée : check-list sur la même page ===
  return (
    <div className="space-y-5">
      {header}

      {/* Plusieurs collectes seulement : où j'en suis. */}
      {pointsTotal > 1 && (
        <div>
          <p className="text-sm font-semibold text-ink">{pointsDone}/{pointsTotal} récupérés{pointsDone < pointsTotal && <span className="font-normal text-ink/60"> · dans l'ordre de votre choix</span>}</p>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-ink/10">
            <div className="h-full rounded-full bg-green-600 transition-all" style={{ width: `${(pointsDone / pointsTotal) * 100}%` }} />
          </div>
        </div>
      )}

      {/* Avant de partir : la cliente est-elle prête à recevoir ? (Après les collectes, le bouton est dans « Livrer ».) */}
      {!allCollected && !mission.toHq && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-white px-4 py-3">
          <p className="min-w-0 text-sm text-ink">
            Avant de partir, appelez <span className="font-semibold">{mission.customerName.split(' ')[0] || 'le client'}</span>
            {!mission.customerPhone && <span className="block text-xs text-ink/50">Numéro indisponible : contactez Ezial.</span>}
          </p>
          {mission.customerPhone && <a href={telHref(mission.customerPhone)} className="btn-outline min-h-[44px] flex-shrink-0 px-4"><Phone size={16} /> Appeler</a>}
        </div>
      )}

      {supplierError && <p className="text-sm text-burgundy" role="alert">{supplierError}</p>}

      <ol className="space-y-3">
        {suppliersLoaded && points.map((p, i) => {
          if (p.kind === 'supplier') {
            const s = p.stop;
            return (
              <CollectCard
                key={p.id} number={i + 1} name={s.supplierName} place={supplierStopPlace(s)} phone={s.phone} slotText={s.slotText} instructions={s.instructions}
                items={s.items} done={s.status === 'picked_up'} showItemsWhenDone={!allCollected} busy={supplierBusyId === s.stopId} disabled={busy !== null || supplierBusyId !== null}
                onNavigate={collectNav(s.latitude, s.longitude, s.address, s.supplierName)}
                onCollect={() => void handleSupplierAction(s)}
                onIncident={() => openIncident({ phase: 'collection', shopId: viaSupplierIds[0] ?? mission.collections[0].shopId, name: s.supplierName })}
              />
            );
          }
          const c = p.shop;
          return (
            <CollectCard
              key={p.id} number={i + 1} name={c.shopName} place={[c.area, c.address].filter(Boolean).join(' · ')} phone={shopPhones[c.shopId]}
              items={itemsByPoint.get(c.shopId) ?? []} done={c.collected} showItemsWhenDone={!allCollected} notReady={routeStop(c.shopId)?.ready === false}
              busy={collectingId === c.shopId} disabled={busy !== null || supplierBusyId !== null}
              onNavigate={collectNav(c.latitude, c.longitude, c.address ?? '', c.shopName)}
              onCollect={() => void handleCollect(c.shopId)}
              onIncident={() => openIncident({ phase: 'collection', shopId: c.shopId, name: c.shopName })}
            />
          );
        })}

        {hubStop && !hubStop.done && (
          <li className="flex items-center justify-between gap-3 rounded-xl border border-line bg-white px-4 py-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-ink">Passer au siège Ezial</p>
              {route?.hub?.address && <p className="text-sm text-ink/60">{route.hub.address}</p>}
            </div>
            <button type="button" onClick={() => openNav(hubStop.lat, hubStop.lng, 'Siège Ezial')} className="btn-outline min-h-[44px] flex-shrink-0 px-4"><Navigation size={16} /> Itinéraire</button>
          </li>
        )}

        {/* Dernière étape : livrer au client (accordéon) */}
        <li ref={deliveryRef} className={`scroll-mt-20 rounded-xl border-2 ${allCollected ? 'border-burgundy bg-white' : 'border-line bg-white/60'}`}>
          <button
            onClick={() => allCollected && setDeliveryOpenChoice(!deliveryOpen)}
            disabled={!allCollected}
            aria-expanded={deliveryOpen}
            className="flex min-h-[52px] w-full items-center gap-3 px-4 py-3 text-left"
          >
            {allCollected
              ? <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-burgundy text-white"><MapPin size={13} /></span>
              : <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full border-2 border-ink/20 text-ink/40"><Lock size={11} /></span>}
            <span className="min-w-0 flex-1">
              <span className={`block text-sm font-semibold ${allCollected ? 'text-ink' : 'text-ink/50'}`}>{mission.toHq ? 'Déposer au siège Ezial' : `Livrer ${mission.destination ? `à ${mission.destination}` : 'au client'}`}</span>
              {!deliveryOpen && mission.destinationAddress && <span className="block truncate text-xs text-ink/50">{mission.destinationAddress}</span>}
            </span>
            {allCollected && <ChevronDown size={18} className={`flex-shrink-0 text-ink/40 transition-transform ${deliveryOpen ? 'rotate-180' : ''}`} />}
          </button>

          {deliveryOpen && (
            <div className="space-y-4 border-t border-line px-4 pb-4 pt-4">
              {/* Client (jamais pour un dépôt au siège) */}
              {!mission.toHq && <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs text-ink/45">Client</p>
                  <p className="truncate text-sm font-medium text-ink">{mission.customerName.split(' ')[0]}</p>
                  {mission.customerPhone && <p className="truncate text-sm text-ink/60">{mission.customerPhone}</p>}
                </div>
                {mission.customerPhone && (
                  <a href={telHref(mission.customerPhone)} className="btn-outline min-h-[44px] flex-shrink-0 px-4">
                    <Phone size={16} /> Appeler
                  </a>
                )}
              </div>}

              {/* Ce que contient le sac, visible jusqu'à la remise : les sacs n'ont pas toujours d'étiquette. */}
              {allItems.length > 0 && (
                <div>
                  <p className="text-xs text-ink/45">{mission.toHq ? `Colis de ${mission.customerName.split(' ')[0]}` : 'Dans le sac'} : {itemsCountLabel(allItems)}</p>
                  <DriverItemList items={allItems} />
                </div>
              )}

              {/* Adresse */}
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs text-ink/45">Adresse</p>
                  <p className="text-sm text-ink">{(mission.toHq ? [mission.destinationAddress] : [mission.destination, mission.destinationAddress]).filter(Boolean).join(' · ') || 'Non précisée'}</p>
                  {mission.destinationNotes && <p className="mt-0.5 break-words text-sm font-medium text-burgundy">{mission.destinationNotes}</p>}
                  {slotText && <p className={`mt-0.5 text-xs ${mission.urgent ? 'font-semibold text-burgundy-ruby' : 'text-ink/50'}`}>{mission.urgent ? 'Urgent · ' : ''}{slotText}</p>}
                </div>
                <button
                  onClick={() => openNav(mission.destinationLatitude, mission.destinationLongitude, mission.toHq ? 'Siège Ezial' : 'Client')}
                  disabled={!hasDestinationCoords}
                  className="flex min-h-[44px] flex-shrink-0 items-center gap-1.5 px-1 text-sm font-medium text-burgundy disabled:text-ink/30"
                >
                  <Navigation size={16} /> Itinéraire
                </button>
              </div>

              {/* Confirmation */}
              <div className="space-y-3 rounded-lg bg-cream/60 p-3">
                <div>
                  <label htmlFor="delivery-code" className="block text-sm font-medium text-ink">{mission.toHq ? 'Code donné par Ezial au siège' : 'Code donné par le client'}</label>
                  <input
                    id="delivery-code"
                    className="input-field mt-1.5 text-center font-mono text-lg tracking-[0.5em]"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={4}
                    placeholder="____"
                    value={deliveryCode}
                    onChange={(e) => { setDeliveryCode(e.target.value.replace(/\D/g, '')); setCodeError(''); }}
                  />
                </div>
                {codeError && <p className="text-sm text-burgundy" role="alert">{codeError}</p>}
                <button
                  onClick={() => void handleComplete()}
                  disabled={deliveryCode.length !== 4 || busy !== null}
                  className="btn-primary min-h-[52px] w-full text-base disabled:cursor-not-allowed"
                >
                  <CheckCircle2 size={18} /> {busy === 'deliver' ? 'Confirmation…' : mission.toHq ? 'Confirmer le dépôt' : 'Confirmer la livraison'}
                </button>
              </div>

              <button onClick={() => openIncident({ phase: 'delivery' })} className="min-h-[44px] w-full text-center text-sm text-ink/50 hover:text-burgundy">
                Signaler un problème
              </button>
            </div>
          )}
        </li>
      </ol>

      {incidentSheet}
      {navTarget && <NavigationAppPicker target={navTarget.point} label={navTarget.label} onClose={() => setNavTarget(null)} />}
    </div>
  );
}
