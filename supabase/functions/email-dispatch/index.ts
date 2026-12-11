// Envoi des e-mails en file (public.email_outbox) par Resend — par exemple « Votre commande est arrivée » avec l'adresse
// et le numéro de récupération (docs/sql/international-9-retrait-annonce.sql).
// Appelée par Ezial Admin juste après la saisie d'une arrivée (session d'un membre de l'équipe : administrateur ou
// opérations, vérifié par la base), ou par une tâche planifiée avec la clé serveur.
// Secrets (Supabase › Edge Functions › Secrets) : RESEND_API_KEY (obligatoire), EMAIL_FROM (facultatif,
// défaut « Ezial <commandes@ezial.net> »). La clé ne quitte jamais le serveur.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { safeEqual } from '../_shared/guards.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const RESEND_API_KEY = (Deno.env.get('RESEND_API_KEY') ?? '').trim();
const EMAIL_FROM = (Deno.env.get('EMAIL_FROM') ?? 'Ezial <commandes@ezial.net>').trim();
const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

const BATCH = 20;
const MAX_ATTEMPTS = 5;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée.' }, 405);
  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader) return json({ error: 'Non authentifié.' }, 401);
  // Clé serveur (tâche planifiée) ou session d'un membre de l'équipe.
  const isService = SERVICE_ROLE_KEY !== '' && safeEqual(authHeader, `Bearer ${SERVICE_ROLE_KEY}`);
  if (!isService) {
    const asUser = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data: role } = await asUser.rpc('staff_access');
    if (role !== 'owner' && role !== 'admin' && role !== 'ops') return json({ error: 'Accès refusé.' }, 403);
  }

  const { count } = await admin.from('email_outbox').select('id', { count: 'exact', head: true }).eq('status', 'pending');
  if (!RESEND_API_KEY) return json({ configured: false, pending: count ?? 0 });

  // Réserve un lot (les lignes « sending » de plus de 10 minutes sont reprises).
  const stale = new Date(Date.now() - 10 * 60_000).toISOString();
  await admin.from('email_outbox').update({ status: 'pending' }).eq('status', 'sending').lt('created_at', stale);
  const { data: rows } = await admin.from('email_outbox').select('id, to_email, subject, text_body, html_body, attempts')
    .eq('status', 'pending').lt('attempts', MAX_ATTEMPTS).order('created_at').limit(BATCH);
  let sent = 0; let failed = 0;
  for (const row of rows ?? []) {
    const { data: claimed } = await admin.from('email_outbox').update({ status: 'sending', attempts: (row.attempts as number) + 1 })
      .eq('id', row.id).eq('status', 'pending').select('id');
    if (!claimed || claimed.length === 0) continue;
    let ok = false; let err = '';
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': `ezial-${row.id}` },
        body: JSON.stringify({ from: EMAIL_FROM, to: [row.to_email], subject: row.subject, text: row.text_body, html: row.html_body }),
      });
      ok = res.ok;
      if (!ok) { const b = await res.json().catch(() => null) as { message?: string } | null; err = `${res.status} ${b?.message ?? ''}`.trim().slice(0, 300); }
    } catch (e) {
      err = e instanceof Error ? e.message.slice(0, 300) : 'erreur réseau';
    }
    if (ok) { sent++; await admin.from('email_outbox').update({ status: 'sent', sent_at: new Date().toISOString(), last_error: null }).eq('id', row.id); }
    else {
      failed++;
      const final = (row.attempts as number) + 1 >= MAX_ATTEMPTS;
      await admin.from('email_outbox').update({ status: final ? 'failed' : 'pending', last_error: err }).eq('id', row.id);
    }
  }
  return json({ configured: true, sent, failed, pending: Math.max(0, (count ?? 0) - sent) });
});
