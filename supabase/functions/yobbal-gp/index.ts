// Yóbbal Pro — suivi GP, appelé par le site avec la session de la personne connectée (docs/yobbal-gp-api.md).
//   { action: 'track', orderId } : suivi de l'envoi Yóbbal d'UNE commande. La base vérifie que la commande
//     appartient à la cliente connectée (my_yobbal_parcel) avant tout appel à Yóbbal ; sinon 404, rien n'est renvoyé.
//   { action: 'list' } : envois Yóbbal (référence, destination, date de départ) pour l'association des colis,
//     réservé aux administrateurs (staff_is_admin).
// La clé GP LIVE est lue dans le coffre Supabase (fonction yobbal_gp_secret, réservée au serveur) ; elle ne quitte
// jamais le serveur et n'apparaît ni dans les réponses ni dans les journaux. Quota Yóbbal : 60 requêtes / minute.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { parseParcel, yobbalErrorMessage, UUID_RE, YOBBAL_GP_ORIGIN } from '../_shared/yobbalGp.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const service = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

async function gpKey(): Promise<string> {
  const { data, error } = await service.rpc('yobbal_gp_secret');
  if (!error && typeof data === 'string' && data.startsWith('ygp_live_')) return data.trim();
  return (Deno.env.get('YOBBAL_GP_API_KEY') ?? '').trim();
}

async function yobbal(path: string, key: string): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; status: number; body: unknown }> {
  const res = await fetch(`${YOBBAL_GP_ORIGIN}${path}`, { headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' } });
  let body: unknown = null;
  try { body = await res.json(); } catch { body = null; }
  if (!res.ok) return { ok: false, status: res.status, body };
  return { ok: true, body: (body ?? {}) as Record<string, unknown> };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée.' }, 405);
  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader) return json({ error: 'Non authentifié.' }, 401);
  // Client avec la session de l'appelant : les contrôles d'accès sont faits par la base (auth.uid()).
  const asUser = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: userData } = await asUser.auth.getUser();
  if (!userData?.user) return json({ error: 'Non authentifié.' }, 401);

  let input: Record<string, unknown> = {};
  try { input = await req.json(); } catch { return json({ error: 'Requête invalide.' }, 400); }
  const key = await gpKey();
  if (!key) return json({ error: 'Suivi Yóbbal non configuré.' }, 503);

  if (input.action === 'track') {
    const orderId = typeof input.orderId === 'string' ? input.orderId : '';
    if (!UUID_RE.test(orderId)) return json({ error: 'Commande invalide.' }, 400);
    const { data: link, error } = await asUser.rpc('my_yobbal_parcel', { p_order_id: orderId });
    if (error || !link) return json({ error: 'Commande introuvable.' }, 404);
    const parcelId = (link as Record<string, unknown>).parcelId;
    // Colis pas encore associé à un envoi Yóbbal : rien à demander.
    if (typeof parcelId !== 'string' || !UUID_RE.test(parcelId)) return json({ linked: false });
    const r = await yobbal(`/v1/gp/parcels/${parcelId}`, key);
    if (!r.ok) return json({ linked: true, error: yobbalErrorMessage(r.status, r.body).message }, r.status === 404 ? 200 : 502);
    const parcel = parseParcel(((r.body.data ?? {}) as Record<string, unknown>).parcel);
    if (!parcel) return json({ linked: true, error: 'Suivi Yóbbal indisponible.' }, 502);
    // Uniquement ce qui concerne le transport de SA commande (pas d'identifiant interne de l'envoi groupé).
    return json({ linked: true, reference: parcel.reference, departureDate: parcel.departureDate,
      destination: [parcel.destinationCity, parcel.destinationCountry].filter(Boolean).join(' · '),
      currentStatus: parcel.currentStatus, statuses: parcel.statuses });
  }

  if (input.action === 'list') {
    const { data: isAdmin } = await asUser.rpc('staff_is_admin');
    if (isAdmin !== true) return json({ error: 'Accès refusé.' }, 403);
    const parcels = [];
    for (let page = 1; page <= 2; page++) {
      const r = await yobbal(`/v1/gp/parcels?page=${page}&size=50`, key);
      if (!r.ok) { const e = yobbalErrorMessage(r.status, r.body); return json({ error: e.message, requestId: e.requestId }, 502); }
      const data = (r.body.data ?? {}) as Record<string, unknown>;
      for (const p of Array.isArray(data.parcels) ? data.parcels : []) { const parsed = parseParcel(p); if (parsed) parcels.push(parsed); }
      const meta = (data.meta ?? {}) as Record<string, unknown>;
      if (Number(meta.totalPages ?? 1) <= page) break;
    }
    return json({ parcels });
  }

  return json({ error: 'Action inconnue.' }, 400);
});
