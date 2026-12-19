// Envoi des e-mails en file (public.email_outbox) par Resend — par exemple « Votre commande est arrivée » avec l'adresse
// et le numéro de récupération (docs/sql/international-9-retrait-annonce.sql).
// Appelée par Ezial Admin juste après la saisie d'une arrivée (session d'un membre de l'équipe : administrateur ou
// opérations, vérifié par la base), ou par une tâche planifiée avec la clé serveur.
// Secrets (Supabase › Edge Functions › Secrets) : RESEND_API_KEY (obligatoire), EMAIL_FROM (facultatif,
// défaut « Ezial <commandes@ezial.net> »). La clé ne quitte jamais le serveur.
// Réglage manquant ou refusé : la réponse nomme le paramètre exact (missing : RESEND_API_KEY ou EMAIL_FROM, message), et
// les e-mails restent en file sans consommer de tentative (canada-retrait-courriel.sql, 15 déc. 2026).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { safeEqual } from '../_shared/guards.ts';
import { reconcileSecret } from '../_shared/payments/vault.ts';
import { renderOutbox } from '../_shared/email/outbox.ts';
import { DEFAULT_EMAIL_FROM, emailConfigProblem, resendErrorProblem, type EmailProblem } from '../_shared/emailConfig.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const RESEND_API_KEY = (Deno.env.get('RESEND_API_KEY') ?? '').trim();
const EMAIL_FROM = ((Deno.env.get('EMAIL_FROM') ?? '').trim() || DEFAULT_EMAIL_FROM);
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
  // Secret partagé des tâches planifiées (même coffre que les autres envois automatiques) : e-mails de commande, passage de secours.
  const secretHeader = req.headers.get('x-webhook-secret') ?? '';
  let isSecret = false;
  if (secretHeader) {
    const expected = await reconcileSecret(admin, Deno.env.get('PAYMENTS_RECONCILE_SECRET'));
    isSecret = expected.length >= 24 && safeEqual(secretHeader, expected);
  }
  if (!authHeader && !isSecret) return json({ error: 'Non authentifié.' }, 401);
  // Secret partagé, clé serveur ou session d'un membre de l'équipe.
  const isService = isSecret || (SERVICE_ROLE_KEY !== '' && safeEqual(authHeader, `Bearer ${SERVICE_ROLE_KEY}`));
  if (!isService) {
    const asUser = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data: role } = await asUser.rpc('staff_access');
    if (role !== 'owner' && role !== 'admin' && role !== 'ops') return json({ error: 'Accès refusé.' }, 403);
  }

  const { count } = await admin.from('email_outbox').select('id', { count: 'exact', head: true }).eq('status', 'pending');
  const setup = emailConfigProblem(RESEND_API_KEY, EMAIL_FROM);
  if (setup) return json({ configured: false, missing: setup.param, message: setup.message, pending: count ?? 0 });

  // Réserve un lot (les lignes « sending » de plus de 10 minutes sont reprises).
  const stale = new Date(Date.now() - 10 * 60_000).toISOString();
  await admin.from('email_outbox').update({ status: 'pending' }).eq('status', 'sending').lt('created_at', stale);
  const { data: rows } = await admin.from('email_outbox').select('id, kind, to_email, subject, text_body, html_body, payload, attempts')
    .eq('status', 'pending').lt('attempts', MAX_ATTEMPTS).order('created_at').limit(BATCH);
  let sent = 0; let failed = 0; let problem: EmailProblem | null = null;
  for (const row of rows ?? []) {
    if (problem) break;
    const { data: claimed } = await admin.from('email_outbox').update({ status: 'sending', attempts: (row.attempts as number) + 1 })
      .eq('id', row.id).eq('status', 'pending').select('id');
    if (!claimed || claimed.length === 0) continue;
    let ok = false; let err = ''; let status = 0; let resendMessage = '';
    // Nouveau design (19 déc. 2026) : le message est composé ici à partir des données enregistrées par la base.
    let subject = row.subject as string; let html = row.html_body as string; let text = row.text_body as string;
    if (row.payload) {
      try {
        const r = renderOutbox(row.kind as string, row.payload as Record<string, unknown>);
        subject = r.subject; html = r.html; text = r.text;
      } catch (e) {
        failed++;
        await admin.from('email_outbox').update({ status: 'failed', last_error: `Composition impossible : ${e instanceof Error ? e.message : 'erreur'}`.slice(0, 300) }).eq('id', row.id);
        continue;
      }
    }
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': `ezial-${row.id}` },
        body: JSON.stringify({ from: EMAIL_FROM, to: [row.to_email], subject, text, html }),
      });
      ok = res.ok;
      if (!ok) {
        const b = await res.json().catch(() => null) as { message?: string } | null;
        status = res.status; resendMessage = b?.message ?? '';
        err = `${res.status} ${resendMessage}`.trim().slice(0, 300);
      }
    } catch (e) {
      err = e instanceof Error ? e.message.slice(0, 300) : 'erreur réseau';
    }
    if (!ok && status) problem = resendErrorProblem(status, resendMessage, EMAIL_FROM);
    if (ok) { sent++; await admin.from('email_outbox').update({ status: 'sent', sent_at: new Date().toISOString(), last_error: null }).eq('id', row.id); }
    else if (problem) {
      // Réglage refusé (clé ou adresse d'expédition) : l'e-mail reste en file, tentative non comptée.
      await admin.from('email_outbox').update({ status: 'pending', attempts: row.attempts as number, last_error: problem.message }).eq('id', row.id);
    } else {
      failed++;
      const final = (row.attempts as number) + 1 >= MAX_ATTEMPTS;
      await admin.from('email_outbox').update({ status: final ? 'failed' : 'pending', last_error: err }).eq('id', row.id);
    }
  }
  if (problem) return json({ configured: false, missing: problem.param, message: problem.message, sent, failed, pending: Math.max(0, (count ?? 0) - sent) });
  return json({ configured: true, sent, failed, pending: Math.max(0, (count ?? 0) - sent) });
});
