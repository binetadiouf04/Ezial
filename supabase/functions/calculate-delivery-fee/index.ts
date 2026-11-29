// Supabase Edge Function — the ONLY place that ever calls Google Routes
// API. Computes the real road distance for a cart's delivery route (shop
// -> shop -> ... -> client, in the exact order the shops appear in the
// cart — never re-optimized, so it stays comparable to create_order()'s
// own fixed-order Haversine distance) and the resulting fee, using the
// same calculate_delivery_fee() Postgres function the order itself uses —
// one formula, never duplicated. The frontend uses this for the live
// checkout estimate; create_order() only ever trusts the distance this
// returns after sanity-checking it against its own Haversine distance
// (see the migration), so a tampered or stale quote can never under-charge
// a delivery.
//
// GOOGLE_MAPS_SERVER_API_KEY never reaches the frontend — this is the only
// code that reads it.
//
// Deploy: supabase functions deploy calculate-delivery-fee
import { createClient } from 'npm:@supabase/supabase-js@2';
import { parseDeliveryFeeRequest } from '../_shared/guards.ts';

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
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

// A cart realistically spans a handful of shops at most — this is purely a
// sanity cap (reject obviously malformed/abusive requests before spending
// a Google call), not a real product limit.
const MAX_SHOPS = 6;
// Calculs Google (hors cache) autorisés par client et par heure.
const USER_HOURLY_ROUTE_CALLS = 40;
// How long a (shop set, rounded client point) result stays reusable —
// avoids a fresh Google call every time the customer nudges the map pin or
// re-renders the checkout page.
const CACHE_TTL_MINUTES = 15;

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function cacheKey(shopIds: string[], lat: number, lng: number): string {
  // Shop order matters for the route itself, but not for whether this
  // exact route was already priced — sorted here only for a stable cache
  // key, the real (unsorted) order is still what's sent to Routes API.
  return `${[...shopIds].sort().join(',')}|${round3(lat)},${round3(lng)}`;
}

interface ShopPoint { lat: number; lng: number }

async function routesApiDistanceKm(shopPoints: ShopPoint[], client: ShopPoint): Promise<number> {
  const origin = shopPoints[0];
  const intermediates = shopPoints.slice(1);
  const res = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': GOOGLE_MAPS_SERVER_API_KEY,
      'X-Goog-FieldMask': 'routes.distanceMeters',
    },
    body: JSON.stringify({
      origin: { location: { latLng: { latitude: origin.lat, longitude: origin.lng } } },
      destination: { location: { latLng: { latitude: client.lat, longitude: client.lng } } },
      intermediates: intermediates.map((p) => ({ location: { latLng: { latitude: p.lat, longitude: p.lng } } })),
      travelMode: 'DRIVE',
      routingPreference: 'TRAFFIC_UNAWARE',
      // Never reordered — must stay the same fixed shop-then-client route
      // create_order() computes its own Haversine distance for, so the two
      // stay comparable.
      optimizeWaypointOrder: false,
    }),
  });
  if (!res.ok) throw new Error(`Routes API request failed: ${res.status}`);
  const data = await res.json();
  const meters = data?.routes?.[0]?.distanceMeters;
  if (typeof meters !== 'number' || meters <= 0) throw new Error('Routes API returned no usable distance.');
  return meters / 1000;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée.' }, 405);

  // Réservé aux clients connectés (le compte est obligatoire pour
  // commander) : l'identité vient du jeton de session, jamais du corps de la
  // requête. Un visiteur anonyme garde l'estimation affichée par le site.
  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader) return json({ error: 'Non authentifié.' }, 401);
  const asUser = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: authHeader } } });
  const { data: userData, error: userError } = await asUser.auth.getUser();
  if (userError || !userData.user) return json({ error: 'Non authentifié.' }, 401);
  const userId = userData.user.id;

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return json({ error: 'Requête invalide.' }, 400);
  }
  // Identifiants de boutique au format attendu, position dans la zone de
  // service : sinon aucun calcul n'est lancé.
  const parsed = parseDeliveryFeeRequest(raw, MAX_SHOPS);
  if ('error' in parsed) return json({ error: parsed.error }, 400);
  const { shopIds, productIds, clientLat, clientLng } = parsed;

  if (!GOOGLE_MAPS_SERVER_API_KEY) return json({ error: 'Service de livraison indisponible.' }, 500);

  // Shop coordinates are always re-read here, in the caller's requested
  // order — never trusted from the client, exactly like create_order()
  // itself never trusts client-supplied shop coordinates.
  const { data: shopRows, error: shopsError } = await admin
    .from('shops')
    .select('id, latitude, longitude')
    .in('id', shopIds)
    .eq('status', 'active');
  if (shopsError) return json({ error: 'Boutiques introuvables.' }, 500);

  const byId = new Map((shopRows ?? []).map((r) => [r.id as string, r]));
  for (const id of shopIds) {
    const row = byId.get(id);
    if (!row || row.latitude == null || row.longitude == null) {
      return json({ error: 'Position de boutique manquante.' }, 422);
    }
  }

  // Points de collecte réels (même règle que ezial_private.order_collection_points) :
  // la boutique si au moins un article est en stock chez elle, puis chaque fournisseur
  // une seule fois (par nom). Un fournisseur sans GPS retombe sur la boutique.
  // Sans liste de produits, ou en cas d'erreur de lecture : une étape par boutique (comportement d'avant).
  const supplierByProduct = new Map<string, { id: string; name: string; lat: number | null; lng: number | null }>();
  const shopByProduct = new Map<string, string>();
  if (productIds.length > 0) {
    const { data: prodRows } = await admin.from('products').select('id, shop_id').in('id', productIds);
    for (const p of prodRows ?? []) shopByProduct.set(p.id as string, p.shop_id as string);
    const { data: linkRows } = await admin
      .from('product_suppliers')
      .select('product_id, suppliers(id, name, latitude, longitude)')
      .in('product_id', productIds);
    for (const l of linkRows ?? []) {
      const s = (Array.isArray(l.suppliers) ? l.suppliers[0] : l.suppliers) as { id: string; name: string; latitude: number | null; longitude: number | null } | null;
      if (s) supplierByProduct.set(l.product_id as string, { id: s.id, name: s.name, lat: s.latitude, lng: s.longitude });
    }
  }
  const shopPoints: ShopPoint[] = [];
  const keyParts: string[] = [];
  for (const id of shopIds) {
    const row = byId.get(id)!;
    const shopPt = { lat: row.latitude as number, lng: row.longitude as number };
    const cartProducts = productIds.filter((pid) => shopByProduct.get(pid) === id);
    const hasStock = productIds.length === 0 || cartProducts.length === 0 || cartProducts.some((pid) => !supplierByProduct.has(pid));
    const suppliers = new Map<string, { name: string; lat: number | null; lng: number | null }>();
    for (const pid of cartProducts) {
      const s = supplierByProduct.get(pid);
      if (s) suppliers.set(s.id, s);
    }
    if (hasStock) { shopPoints.push(shopPt); keyParts.push(`s:${id}`); }
    const ordered = [...suppliers.entries()].sort((a, b) => a[1].name.toLowerCase().localeCompare(b[1].name.toLowerCase()) || a[0].localeCompare(b[0]));
    for (const [sid, s] of ordered) {
      const hasGps = s.lat != null && s.lng != null;
      shopPoints.push(hasGps ? { lat: s.lat as number, lng: s.lng as number } : shopPt);
      keyParts.push(`u:${sid}:${hasGps ? `${round3(s.lat as number)},${round3(s.lng as number)}` : 'shop'}`);
    }
  }

  const key = cacheKey(keyParts, clientLat, clientLng);
  const { data: cached } = await admin
    .from('delivery_fee_cache')
    .select('distance_km, computed_at')
    .eq('id', key)
    .maybeSingle();

  let distanceKm: number;
  const cacheIsFresh = cached && Date.now() - new Date(cached.computed_at as string).getTime() < CACHE_TTL_MINUTES * 60_000;
  if (cacheIsFresh) {
    distanceKm = cached!.distance_km as number;
  } else {
    // Seuls les calculs réellement envoyés à Google sont comptés : limite
    // par client et par heure (fonction consume_api_quota). Si la fonction
    // n'existe pas encore en base, le calcul reste autorisé.
    const { data: allowed, error: quotaError } = await admin.rpc('consume_api_quota', {
      p_user_id: userId, p_bucket: 'delivery_fee', p_max: USER_HOURLY_ROUTE_CALLS, p_window_seconds: 3600,
    });
    if (!quotaError && allowed === false) return json({ error: 'Trop de calculs de livraison. Réessayez plus tard.' }, 429);
    try {
      distanceKm = await routesApiDistanceKm(shopPoints, { lat: clientLat, lng: clientLng });
    } catch {
      return json({ error: 'Calcul de distance indisponible pour le moment.' }, 502);
    }
    await admin.from('delivery_fee_cache').upsert({ id: key, distance_km: distanceKm, computed_at: new Date().toISOString() });
    // Opportunistic cleanup — bounded cost, runs only on an actual cache
    // miss, keeps the table from growing unbounded without needing a
    // separate scheduled job.
    await admin.from('delivery_fee_cache').delete().lt('computed_at', new Date(Date.now() - 24 * 60 * 60_000).toISOString());
  }

  const { data: feeData, error: feeError } = await admin.rpc('calculate_delivery_fee', { distance_km: distanceKm });
  if (feeError || typeof feeData !== 'number') return json({ error: 'Calcul du tarif indisponible.' }, 500);

  // Frais de collecte supplémentaires (0 tant qu'aucune grille n'est validée) : même fonction que create_order.
  let extraFee = 0;
  const { data: extraData, error: extraError } = await admin.rpc('collection_extra_fee', { p_points: shopPoints.length });
  if (!extraError && typeof extraData === 'number') extraFee = extraData;

  return json({ distanceKm, feeFcfa: feeData + extraFee });
});
