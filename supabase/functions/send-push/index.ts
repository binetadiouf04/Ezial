// Supabase Edge Function — sends a Web Push notification to every
// push_subscriptions row for a given user_id. Invoked by a Postgres
// trigger (see the migration this feature ships with) via net.http_post,
// never called directly by the frontend.
//
// Deploy: supabase functions deploy send-push --no-verify-jwt
// Secrets required (supabase secrets set ...):
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY   — from this feature's report
//   VAPID_SUBJECT                          — e.g. mailto:contact@ezial.net
//   PUSH_WEBHOOK_SECRET                    — shared secret checked below;
//                                             must match the value baked
//                                             into the trigger SQL
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY — to read push_subscriptions
//                                             (already available to every
//                                             Edge Function automatically)
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';
import { checkSharedSecret, parsePushPayload, normalizeVapidKey } from '../_shared/guards.ts';

const VAPID_SUBJECT = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:contact@ezial.net';
const PUSH_WEBHOOK_SECRET = Deno.env.get('PUSH_WEBHOOK_SECRET') ?? '';

// Clés nettoyées (collage depuis un iPad) et vérifiées ; une clé inutilisable ne fait plus
// planter la fonction au démarrage : elle répond 503, avec le diagnostic (jamais la clé) au journal.
const vapidPrivate = normalizeVapidKey(Deno.env.get('VAPID_PRIVATE_KEY'), 'private');
const vapidPublic = normalizeVapidKey(Deno.env.get('VAPID_PUBLIC_KEY'), 'public');
let vapidReady = false;
if (!vapidPrivate.ok) console.error(`VAPID_PRIVATE_KEY ${vapidPrivate.reason} : ${vapidPrivate.length} caractère(s) utiles.`);
if (!vapidPublic.ok) console.error(`VAPID_PUBLIC_KEY ${vapidPublic.reason} : ${vapidPublic.length} caractère(s) utiles.`);
if (vapidPrivate.ok && vapidPublic.ok) {
  try {
    webpush.setVapidDetails(VAPID_SUBJECT, vapidPublic.key, vapidPrivate.key);
    vapidReady = true;
  } catch (err) {
    console.error(`Clés VAPID refusées : ${(err as Error).message}`);
  }
}

const supabase = createClient(
  Deno.env.get('SUPABASE_URL') ?? '',
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
);

Deno.serve(async (req) => {
  // Appel serveur à serveur uniquement (déclencheur Postgres) : secret
  // partagé obligatoire. Sans secret configuré, la fonction refuse tout
  // appel plutôt que d'accepter un en-tête vide.
  const secretCheck = checkSharedSecret(req.headers.get('x-webhook-secret'), PUSH_WEBHOOK_SECRET);
  if (secretCheck === 'unconfigured') return new Response('Service unavailable', { status: 503 });
  if (secretCheck !== 'ok') return new Response('Unauthorized', { status: 401 });
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  if (!vapidReady) return new Response('Service unavailable', { status: 503 });

  let raw: unknown;
  try { raw = await req.json(); } catch { return new Response('Bad request', { status: 400 }); }
  const payloadIn = parsePushPayload(raw);
  if (!payloadIn) return new Response('Bad request', { status: 400 });
  const { userId, title, body, url } = payloadIn;

  const { data: subs, error } = await supabase
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth')
    .eq('user_id', userId);
  if (error) return new Response('Internal error', { status: 500 });

  const payload = JSON.stringify({ title, body, url });

  // Réponse du service de notifications (Apple, Google…) pour chaque appareil : gardée dans la réponse
  // (net._http_response, lisible par la base seulement) et au journal. Avant, un refus passait inaperçu.
  // Jamais l'adresse de l'appareil ni ses clés : seulement le début de l'identifiant de la ligne.
  const devices = await Promise.all((subs ?? []).map(async (sub) => {
    const device = String(sub.id).slice(0, 8);
    try {
      const res = await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        payload,
        // Priorité haute : une commande doit arriver tout de suite, même téléphone en veille.
        { urgency: 'high', timeout: 10_000 },
      );
      return { device, status: res.statusCode };
    } catch (err) {
      const e = err as { statusCode?: number; body?: string; message?: string } | null;
      const status = e?.statusCode ?? 0;
      const reason = String(e?.body || e?.message || '').slice(0, 120);
      // A 404/410 means the subscription is gone (uninstalled, permission
      // revoked...) — clean it up so future sends don't keep retrying it.
      if (status === 404 || status === 410) {
        await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
      }
      console.error(`Notification refusée (appareil ${device}) : ${status} ${reason}`);
      return { device, status, reason };
    }
  }));

  return new Response(JSON.stringify({ ok: true, devices }), { status: 200, headers: { 'Content-Type': 'application/json' } });
});
