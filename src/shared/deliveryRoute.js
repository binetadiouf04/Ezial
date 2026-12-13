// Itinéraire et prix de livraison locale (Dakar) — UNE seule logique, partagée par :
//   - la fonction serveur calculate-delivery-fee (devis client, distances routières Google) ;
//   - l'écran de commande (affichage des arrêts du devis) ;
//   - l'application livreur (arrêts numérotés, prochain point, reprise après collecte).
// La base revérifie le montant avec la même grille (ezial_private.delivery_fee_for_meters,
// docs/sql/livraison-itineraire-optimise.sql). Demande de la personne, 8 déc. 2026.
//
// Règles :
//  1. Un arrêt de collecte = une adresse distincte (plusieurs articles au même endroit = un seul arrêt).
//  2. Un seul point de collecte : point → client. Plusieurs points et passage au siège exigé :
//     points dans l'ordre optimisé → siège Ezial → client. Un point situé au siège est récupéré
//     lors du passage au siège, sans arrêt supplémentaire. Sans siège exigé : points → client.
//  3. L'ordre retenu minimise la distance routière totale (sens réel du déplacement) jusqu'à la
//     destination finale ; à égalité, ordre stable par clé d'adresse : le même panier saisi dans un
//     autre ordre donne exactement le même itinéraire et le même prix.
//  4. Le barème s'applique UNE fois à la distance totale, en mètres ; seul le montant est arrondi.
//  5. Le trajet du livreur jusqu'au premier retrait n'est jamais facturé.

/** Rayon (m) dans lequel un point de collecte est considéré « au siège ». */
export const HUB_MERGE_METERS = 60;
/** Nombre maximal de points à ordonner (au-delà : devis à confirmer). */
export const MAX_ROUTE_POINTS = 7;

/**
 * Barème client (13 déc. 2026), appliqué une seule fois à la distance totale (mètres entiers ou décimaux).
 * ≤ 1,2 km : 500 ; ≤ 2 km : 800 ; au-delà : 800 + (km − 2) × 100, arrondi au franc.
 * Renvoie null pour une distance absente, nulle ou invalide (jamais de tarif sur 0 km).
 * Même règle en base : ezial_private.delivery_fee_for_meters.
 */
export function deliveryFeeForMeters(meters) {
  if (typeof meters !== 'number' || !Number.isFinite(meters) || meters <= 0) return null;
  if (meters <= 1200) return 500;
  if (meters <= 2000) return 800;
  return Math.round(800 + ((meters - 2000) * 100) / 1000);
}

/** Collecte multi-boutiques (emballages) : +300 FCFA dès 2 boutiques. Même règle en base : ezial_private.multi_shop_collection_fee. */
export const MULTI_SHOP_COLLECTION_FCFA = 300;
export function multiShopCollectionFee(shopCount) {
  return shopCount > 1 ? MULTI_SHOP_COLLECTION_FCFA : 0;
}

/** Clé d'adresse stable (5 décimales ≈ 1 m). */
export function pointKey(lat, lng) {
  return `${Number(lat).toFixed(5)},${Number(lng).toFixed(5)}`;
}

function validCoord(lat, lng) {
  return typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng)
    && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 && !(lat === 0 && lng === 0);
}

export function haversineMeters(a, b) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/**
 * Regroupe les points de collecte bruts par adresse.
 * Entrée : [{ lat, lng, name, shopId?, supplierId? }] (un par boutique en stock / fournisseur).
 * Sortie triée par clé : [{ key, lat, lng, names[], shopIds[], supplierIds[] }], ou null si une adresse manque.
 */
export function groupPickupPoints(raw) {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const byKey = new Map();
  for (const p of raw) {
    if (!p || !validCoord(p.lat, p.lng)) return null;
    const key = pointKey(p.lat, p.lng);
    const g = byKey.get(key) ?? { key, lat: Number(p.lat.toFixed(5)), lng: Number(p.lng.toFixed(5)), names: [], shopIds: [], supplierIds: [] };
    if (p.name && !g.names.includes(p.name)) g.names.push(p.name);
    if (p.shopId && !g.shopIds.includes(p.shopId)) g.shopIds.push(p.shopId);
    if (p.supplierId && !g.supplierIds.includes(p.supplierId)) g.supplierIds.push(p.supplierId);
    byKey.set(key, g);
  }
  for (const g of byKey.values()) { g.names.sort(); g.shopIds.sort(); g.supplierIds.sort(); }
  return [...byKey.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

function permutations(arr) {
  if (arr.length <= 1) return [arr.slice()];
  const out = [];
  arr.forEach((x, i) => {
    for (const rest of permutations([...arr.slice(0, i), ...arr.slice(i + 1)])) out.push([x, ...rest]);
  });
  return out;
}

/**
 * Nœuds dont il faut connaître les distances routières (origines → destinations),
 * pour un ensemble de points groupés. Sert à construire la matrice demandée à Google.
 * hub : { lat, lng } | null ; hubRequired : booléen.
 */
export function routeNodes(points, client, hub, hubRequired) {
  const usesHub = Boolean(hubRequired && hub && validCoord(hub.lat, hub.lng) && points.length >= 2);
  const atHub = usesHub ? points.filter((p) => haversineMeters(p, hub) <= HUB_MERGE_METERS) : [];
  const others = points.filter((p) => !atHub.includes(p));
  const origins = [...others.map((p) => ({ id: p.key, lat: p.lat, lng: p.lng }))];
  const destinations = [...others.map((p) => ({ id: p.key, lat: p.lat, lng: p.lng }))];
  if (usesHub) {
    origins.push({ id: 'hub', lat: hub.lat, lng: hub.lng });
    destinations.push({ id: 'hub', lat: hub.lat, lng: hub.lng });
  }
  destinations.push({ id: 'client', lat: client.lat, lng: client.lng });
  return { usesHub, atHub, others, origins, destinations };
}

/**
 * Choisit l'ordre des collectes et calcule le prix.
 * dist(fromId, toId) → mètres routiers (sens réel) ou null si inconnu. Ids : clé de point, 'hub', 'client'.
 * Renvoie { stops, totalMeters, feeFcfa (collecte comprise), collectionFcfa, usesHub } ou null (devis à confirmer).
 * stops : [{ seq, kind: 'pickup'|'hub'|'client', key, lat, lng, names, shopIds, supplierIds, legMeters }]
 *   legMeters = distance depuis l'arrêt précédent (0 pour le premier : le trajet du livreur jusqu'à lui
 *   n'est pas facturé).
 */
export function planRoute({ points, client, hub = null, hubRequired = true, dist }) {
  if (!Array.isArray(points) || points.length === 0 || points.length > MAX_ROUTE_POINTS) return null;
  if (!client || !validCoord(client.lat, client.lng) || typeof dist !== 'function') return null;
  const { usesHub, atHub, others } = routeNodes(points, client, hub, hubRequired);
  const leg = (a, b) => {
    const d = dist(a, b);
    return typeof d === 'number' && Number.isFinite(d) && d >= 0 ? d : null;
  };

  // Ordres candidats des points hors siège (triés par clé : départage stable).
  const sorted = [...others].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  let best = null;
  for (const perm of permutations(sorted)) {
    const ids = perm.map((p) => p.key);
    if (usesHub) ids.push('hub');
    ids.push('client');
    let total = 0;
    let ok = true;
    for (let i = 0; i < ids.length - 1; i++) {
      const d = leg(ids[i], ids[i + 1]);
      if (d === null) { ok = false; break; }
      total += d;
    }
    if (!ok) return null; // une distance manque : on ne devine pas
    const sig = ids.join('>');
    if (!best || total < best.total - 1e-6 || (Math.abs(total - best.total) <= 1e-6 && sig < best.sig)) {
      best = { perm, total, sig };
    }
  }
  if (!best || !(best.total > 0)) return null;
  const baseFee = deliveryFeeForMeters(best.total);
  if (baseFee === null) return null;
  const shopCount = new Set(points.flatMap((p) => p.shopIds ?? [])).size;
  const collectionFcfa = multiShopCollectionFee(shopCount);
  const feeFcfa = baseFee + collectionFcfa;

  const stops = [];
  let prev = null;
  const push = (s, id) => {
    const legMeters = prev === null ? 0 : leg(prev, id);
    stops.push({ seq: stops.length + 1, ...s, legMeters });
    prev = id;
  };
  for (const p of best.perm) {
    push({ kind: 'pickup', key: p.key, lat: p.lat, lng: p.lng, names: p.names, shopIds: p.shopIds, supplierIds: p.supplierIds }, p.key);
  }
  if (usesHub) {
    const merged = { names: [], shopIds: [], supplierIds: [] };
    for (const p of atHub) {
      merged.names.push(...p.names); merged.shopIds.push(...p.shopIds); merged.supplierIds.push(...p.supplierIds);
    }
    push({ kind: 'hub', key: 'hub', lat: hub.lat, lng: hub.lng, names: merged.names.sort(), shopIds: merged.shopIds.sort(), supplierIds: merged.supplierIds.sort() }, 'hub');
  }
  push({ kind: 'client', key: 'client', lat: client.lat, lng: client.lng, names: [], shopIds: [], supplierIds: [] }, 'client');
  return { stops, totalMeters: Math.round(best.total), feeFcfa, collectionFcfa, usesHub };
}

/**
 * Prochain point à rejoindre pour le livreur (le prix ne change jamais).
 * stops : arrêts du parcours de référence ; state : { done: Set<seq>, ready: Set<seq>, outForDelivery: bool }.
 *  - collectes faites : jamais redemandées ;
 *  - une collecte pas prête : on passe à la suivante prête, dans l'ordre de référence ;
 *  - toutes les collectes faites : siège (s'il est prévu), puis client.
 * Renvoie { seq, waiting } (waiting = aucune collecte restante n'est prête).
 */
export function nextRouteStop(stops, state) {
  const done = state?.done ?? new Set();
  const ready = state?.ready ?? new Set();
  const pending = stops.filter((s) => s.kind === 'pickup' && !done.has(s.seq));
  if (!state?.outForDelivery) {
    const nextReady = pending.find((s) => ready.has(s.seq));
    if (nextReady) return { seq: nextReady.seq, waiting: false };
    if (pending.length > 0) return { seq: pending[0].seq, waiting: true };
    const hub = stops.find((s) => s.kind === 'hub');
    if (hub && !done.has(hub.seq)) return { seq: hub.seq, waiting: false };
  }
  const client = stops.find((s) => s.kind === 'client');
  return { seq: client ? client.seq : stops.length, waiting: false };
}
