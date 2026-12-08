// Supabase Edge Function — SEUL endroit qui appelle Google Routes (clé serveur, jamais côté site).
// Devis de livraison locale (Dakar), demande de la personne du 8 déc. 2026 :
//   1. points de collecte réels du panier (boutique en stock, fournisseurs), regroupés par adresse ;
//   2. distances ROUTIÈRES dans le sens réel du déplacement (matrice Google Routes) ;
//   3. ordre des collectes qui minimise la distance totale jusqu'au client, passage au siège Ezial
//      obligatoire dès qu'il y a plusieurs points (src/shared/deliveryRoute.js, même logique partout) ;
//   4. barème appliqué UNE fois à la distance totale ; devis enregistré (delivery_route_quotes)
//      et seul accepté par create_order (docs/sql/livraison-itineraire-optimise.sql).
// Adresse manquante ou service d'itinéraire en échec : aucun devis, « prix à confirmer » (jamais 0 km).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { parseDeliveryFeeRequest } from '../_shared/guards.ts';
import { groupPickupPoints, planRoute, routeNodes, type RawPickupPoint } from '../../../src/shared/deliveryRoute.js';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const GOOGLE_MAPS_SERVER_API_KEY = Deno.env.get('GOOGLE_MAPS_SERVER_API_KEY') ?? '';

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}
/** Devis impossible : le site affiche « prix de livraison à confirmer ». */
function toConfirm(reason: string, status = 200) {
  return json({ toConfirm: true, error: reason }, status);
}

const MAX_SHOPS = 6;
const USER_HOURLY_ROUTE_CALLS = 40;
/** Un devis identique récent (même client, mêmes adresses) est réutilisé sans nouvel appel Google. */
const REUSE_MINUTES = 15;

interface Node { id: string; lat: number; lng: number }

async function routeMatrix(origins: Node[], destinations: Node[]): Promise<Map<string, number>> {
  const res = await fetch('https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': GOOGLE_MAPS_SERVER_API_KEY,
      'X-Goog-FieldMask': 'originIndex,destinationIndex,distanceMeters,condition',
    },
    body: JSON.stringify({
      origins: origins.map((n) => ({ waypoint: { location: { latLng: { latitude: n.lat, longitude: n.lng } } } })),
      destinations: destinations.map((n) => ({ waypoint: { location: { latLng: { latitude: n.lat, longitude: n.lng } } } })),
      travelMode: 'DRIVE',
      routingPreference: 'TRAFFIC_UNAWARE',
    }),
  });
  if (!res.ok) throw new Error(`Routes matrix ${res.status}`);
  const data = await res.json();
  const out = new Map<string, number>();
  for (const el of Array.isArray(data) ? data : []) {
    const o = origins[el?.originIndex ?? 0];
    const d = destinations[el?.destinationIndex ?? 0];
    if (!o || !d) continue;
    if (el.condition && el.condition !== 'ROUTE_EXISTS') continue;
    if (typeof el.distanceMeters === 'number' && el.distanceMeters >= 0) out.set(`${o.id}>${d.id}`, el.distanceMeters);
    // Même point d'origine et d'arrivée : Google peut omettre distanceMeters (0 m).
    else if (o.lat === d.lat && o.lng === d.lng) out.set(`${o.id}>${d.id}`, 0);
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée.' }, 405);

  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader) return json({ error: 'Non authentifié.' }, 401);
  const asUser = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: authHeader } } });
  const { data: userData, error: userError } = await asUser.auth.getUser();
  if (userError || !userData.user) return json({ error: 'Non authentifié.' }, 401);
  const userId = userData.user.id;

  let raw: unknown;
  try { raw = await req.json(); } catch { return json({ error: 'Requête invalide.' }, 400); }
  const parsed = parseDeliveryFeeRequest(raw, MAX_SHOPS);
  if ('error' in parsed) return toConfirm(parsed.error, 400);
  const { shopIds, productIds, clientLat, clientLng } = parsed;
  if (!GOOGLE_MAPS_SERVER_API_KEY) return toConfirm('Calcul d’itinéraire indisponible pour le moment.', 503);

  // Positions relues en base, jamais confiées au navigateur.
  const { data: shopRows, error: shopsError } = await admin.from('shops').select('id, name, latitude, longitude').in('id', shopIds).eq('status', 'active');
  if (shopsError) return toConfirm('Boutiques introuvables.', 500);
  const byId = new Map((shopRows ?? []).map((r) => [r.id as string, r]));
  for (const id of shopIds) {
    const row = byId.get(id);
    if (!row || row.latitude == null || row.longitude == null) return toConfirm('Adresse de retrait d’une boutique manquante.', 422);
  }

  // Points de collecte réels (même règle que ezial_private.order_collection_points) : la boutique si au moins un
  // article est en stock chez elle, puis chaque fournisseur ; un fournisseur sans GPS retombe sur la boutique.
  const supplierByProduct = new Map<string, { id: string; name: string; lat: number | null; lng: number | null }>();
  const shopByProduct = new Map<string, string>();
  if (productIds.length > 0) {
    const { data: prodRows } = await admin.from('products').select('id, shop_id').in('id', productIds);
    for (const p of prodRows ?? []) shopByProduct.set(p.id as string, p.shop_id as string);
    const { data: linkRows } = await admin.from('product_suppliers').select('product_id, suppliers(id, name, latitude, longitude)').in('product_id', productIds);
    for (const l of linkRows ?? []) {
      const s = (Array.isArray(l.suppliers) ? l.suppliers[0] : l.suppliers) as { id: string; name: string; latitude: number | null; longitude: number | null } | null;
      if (s) supplierByProduct.set(l.product_id as string, { id: s.id, name: s.name, lat: s.latitude, lng: s.longitude });
    }
  }
  const rawPoints: RawPickupPoint[] = [];
  for (const id of shopIds) {
    const row = byId.get(id)!;
    const shopPt = { lat: Number(row.latitude), lng: Number(row.longitude) };
    const cartProducts = productIds.filter((pid) => shopByProduct.get(pid) === id);
    const hasStock = productIds.length === 0 || cartProducts.length === 0 || cartProducts.some((pid) => !supplierByProduct.has(pid));
    if (hasStock) rawPoints.push({ ...shopPt, name: row.name as string, shopId: id });
    const suppliers = new Map<string, { name: string; lat: number | null; lng: number | null }>();
    for (const pid of cartProducts) { const s = supplierByProduct.get(pid); if (s) suppliers.set(s.id, s); }
    for (const [sid, s] of suppliers) {
      const hasGps = s.lat != null && s.lng != null;
      rawPoints.push({ lat: hasGps ? Number(s.lat) : shopPt.lat, lng: hasGps ? Number(s.lng) : shopPt.lng, name: s.name, supplierId: sid, shopId: hasGps ? undefined : id });
    }
  }
  const points = groupPickupPoints(rawPoints);
  if (!points) return toConfirm('Adresse de retrait manquante.', 422);

  const { data: hubRow } = await admin.from('delivery_hub_settings').select('name, address_text, latitude, longitude, hub_required').eq('id', true).maybeSingle();
  const hub = hubRow ? { lat: Number(hubRow.latitude), lng: Number(hubRow.longitude) } : null;
  const hubRequired = hubRow ? Boolean(hubRow.hub_required) : false;
  const client = { lat: clientLat, lng: clientLng };
  const pickupPoints = points.map((p) => ({ lat: p.lat, lng: p.lng }));
  const pickupSig = points.map((p) => p.key).join('|');

  // Devis identique récent : réutilisé tel quel (même prix, aucun appel Google).
  const since = new Date(Date.now() - REUSE_MINUTES * 60_000).toISOString();
  const { data: recent } = await admin.from('delivery_route_quotes')
    .select('id, pickup_points, client_lat, client_lng, uses_hub, stops, total_meters, fee_fcfa')
    .eq('user_id', userId).is('consumed_at', null).gt('created_at', since).gt('expires_at', new Date(Date.now() + 10 * 60_000).toISOString())
    .order('created_at', { ascending: false }).limit(5);
  for (const q of recent ?? []) {
    const sig = (q.pickup_points as { lat: number; lng: number }[]).map((p) => `${Number(p.lat).toFixed(5)},${Number(p.lng).toFixed(5)}`).sort().join('|');
    if (sig === pickupSig && Math.abs(Number(q.client_lat) - clientLat) < 0.00001 && Math.abs(Number(q.client_lng) - clientLng) < 0.00001) {
      return json({ quoteId: q.id, feeFcfa: q.fee_fcfa, totalMeters: q.total_meters, distanceKm: q.total_meters / 1000, usesHub: q.uses_hub, stops: q.stops, hubName: hubRow?.name ?? null });
    }
  }

  const { data: allowed, error: quotaError } = await admin.rpc('consume_api_quota', {
    p_user_id: userId, p_bucket: 'delivery_fee', p_max: USER_HOURLY_ROUTE_CALLS, p_window_seconds: 3600,
  });
  if (!quotaError && allowed === false) return toConfirm('Trop de calculs de livraison. Réessayez plus tard.', 429);

  const nodes = routeNodes(points, client, hub, hubRequired);
  let matrix: Map<string, number>;
  try {
    matrix = await routeMatrix(nodes.origins, nodes.destinations);
  } catch {
    return toConfirm('Calcul d’itinéraire indisponible pour le moment.', 502);
  }
  const plan = planRoute({ points, client, hub, hubRequired, dist: (a, b) => (a === b ? 0 : matrix.get(`${a}>${b}`) ?? null) });
  if (!plan) return toConfirm('Itinéraire introuvable pour cette adresse.', 422);

  const { data: quote, error: insertError } = await admin.from('delivery_route_quotes').insert({
    user_id: userId, client_lat: clientLat, client_lng: clientLng, pickup_points: pickupPoints,
    uses_hub: plan.usesHub, stops: plan.stops, total_meters: plan.totalMeters, fee_fcfa: plan.feeFcfa,
  }).select('id').single();
  if (insertError || !quote) return toConfirm('Prix de livraison à confirmer.', 500);
  // Nettoyage borné des devis anciens jamais utilisés.
  await admin.from('delivery_route_quotes').delete().is('consumed_at', null).lt('created_at', new Date(Date.now() - 2 * 24 * 3600_000).toISOString());

  return json({ quoteId: quote.id, feeFcfa: plan.feeFcfa, totalMeters: plan.totalMeters, distanceKm: plan.totalMeters / 1000, usesHub: plan.usesHub, stops: plan.stops, hubName: hubRow?.name ?? null });
});
