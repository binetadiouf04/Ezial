// Réponses WhatsApp des fournisseurs (Meta Cloud API). Déployée SANS vérification JWT (Meta n'en envoie pas) :
// la sécurité repose sur (1) le jeton de vérification pour l'abonnement (GET) et (2) la signature HMAC de CHAQUE notification (POST),
// contrôlée sur le corps brut AVANT toute lecture. Sans secret configuré, tout est refusé.
// Secrets : WHATSAPP_APP_SECRET (signature), WHATSAPP_WEBHOOK_VERIFY_TOKEN (abonnement). SUPABASE_* fournis automatiquement.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { parseMetaInbound, verifyMetaSignature } from '../_shared/metaWhatsApp.ts';
import { safeEqual } from '../_shared/guards.ts';

const APP_SECRET = Deno.env.get('WHATSAPP_APP_SECRET') ?? '';
const VERIFY_TOKEN = Deno.env.get('WHATSAPP_WEBHOOK_VERIFY_TOKEN') ?? '';
const MAX_BODY = 256 * 1024;

const supabase = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { persistSession: false, autoRefreshToken: false } });

function text(body: string, status = 200) { return new Response(body, { status, headers: { 'Content-Type': 'text/plain' } }); }

Deno.serve(async (req) => {
  const url = new URL(req.url);
  if (req.method === 'GET') {
    // Vérification d'abonnement Meta.
    if (!VERIFY_TOKEN) return text('Non configuré.', 503);
    if (url.searchParams.get('hub.mode') === 'subscribe' && safeEqual(url.searchParams.get('hub.verify_token') ?? '', VERIFY_TOKEN)) {
      return text(url.searchParams.get('hub.challenge') ?? '');
    }
    return text('Refusé.', 403);
  }
  if (req.method !== 'POST') return text('Méthode non autorisée.', 405);
  if (!APP_SECRET) return text('Non configuré.', 503);

  const raw = await req.text();
  if (raw.length > MAX_BODY) return text('Trop volumineux.', 413);
  if (!(await verifyMetaSignature(raw, req.headers.get('x-hub-signature-256'), APP_SECRET))) return text('Signature invalide.', 401);

  let payload: unknown;
  try { payload = JSON.parse(raw); } catch { return text('Requête invalide.', 400); }

  let failed = 0;
  for (const m of parseMetaInbound(payload)) {
    const { error } = await supabase.rpc('supplier_record_inbound', {
      p_provider_message_id: m.id, p_from_phone: m.from, p_body: m.text, p_interpretation: m.interpretation,
    });
    if (error) { failed++; console.error('[supplier-webhook] enregistrement refusé :', error.message); }
  }
  // 500 si un enregistrement a échoué : Meta renverra la notification (l'enregistrement est idempotent par identifiant de message).
  return failed > 0 ? text('Erreur temporaire.', 500) : text('ok');
});
