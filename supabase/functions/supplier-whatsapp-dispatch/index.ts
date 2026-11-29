// Envoi des demandes et du rappel unique aux fournisseurs (WhatsApp Cloud API). Appelée par pg_cron / pg_net uniquement.
// AUCUN ENVOI tant que : (1) l'interrupteur « envoi automatique » n'est pas allumé dans l'Admin (vérifié en base à chaque message),
// (2) les secrets Meta ne sont pas configurés. Sans secret, rien n'est réservé et l'état « non prêt » est enregistré.
// Secrets : SUPPLIER_DISPATCH_SECRET (en-tête x-webhook-secret), WHATSAPP_CLOUD_TOKEN, WHATSAPP_PHONE_NUMBER_ID,
//   WHATSAPP_TEMPLATE_SUPPLIER_REQUEST, WHATSAPP_TEMPLATE_SUPPLIER_REMINDER, WHATSAPP_TEMPLATE_LANGUAGE (défaut « fr »),
//   PUBLIC_MEDIA_BASE_URL (adresse publique des images produit). SUPABASE_* fournis automatiquement.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { buildTemplatePayload } from '../_shared/metaWhatsApp.ts';
import type { OutboundItem } from '../_shared/metaWhatsApp.ts';

const DISPATCH_SECRET = Deno.env.get('SUPPLIER_DISPATCH_SECRET') ?? '';
const TOKEN = Deno.env.get('WHATSAPP_CLOUD_TOKEN') ?? '';
const PHONE_ID = Deno.env.get('WHATSAPP_PHONE_NUMBER_ID') ?? '';
const CFG = {
  requestTemplate: Deno.env.get('WHATSAPP_TEMPLATE_SUPPLIER_REQUEST') ?? '',
  reminderTemplate: Deno.env.get('WHATSAPP_TEMPLATE_SUPPLIER_REMINDER') ?? '',
  language: Deno.env.get('WHATSAPP_TEMPLATE_LANGUAGE') ?? 'fr',
};
const MEDIA_BASE = (Deno.env.get('PUBLIC_MEDIA_BASE_URL') ?? '').replace(/\/$/, '');
const READY = Boolean(TOKEN && PHONE_ID && CFG.requestTemplate && CFG.reminderTemplate);

const supabase = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { persistSession: false, autoRefreshToken: false } });

function json(body: unknown, status = 200) { return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }); }
function safeEqual(a: string, b: string): boolean {
  const e = new TextEncoder(); const x = e.encode(a); const y = e.encode(b);
  let d = x.length ^ y.length; for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] ?? 0) ^ (y[i] ?? 0); return d === 0;
}

Deno.serve(async (req) => {
  if (!DISPATCH_SECRET) return json({ error: 'Service non configuré.' }, 503);
  if (!safeEqual(req.headers.get('x-webhook-secret') ?? '', DISPATCH_SECRET)) return json({ error: 'Unauthorized' }, 401);
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée.' }, 405);

  await supabase.rpc('supplier_record_dispatch', { p_ready: READY, p_error: READY ? null : 'Secrets WhatsApp absents : aucun envoi.' });
  if (!READY) return json({ ok: true, sent: 0, reason: 'not_configured' });

  const { data: jobs, error } = await supabase.rpc('supplier_outbound_claim', { p_limit: 10 });
  if (error) return json({ ok: false, error: 'Réservation impossible.' }, 500);
  const summary = { sent: 0, skipped: 0, retried: 0, failed: 0 };
  for (const job of (jobs ?? []) as Array<{ id: string }>) {
    const { data: ctx } = await supabase.rpc('supplier_outbound_context', { p_id: job.id });
    if (!ctx?.relevant) {
      await supabase.rpc('supplier_outbound_complete', { p_id: job.id, p_outcome: 'skipped', p_error: ctx?.reason ?? 'not_relevant' });
      summary.skipped++; continue;
    }
    const items = (ctx.items ?? []) as OutboundItem[];
    const first = items.find((i) => i.imagePath);
    const imageUrl = first?.imagePath && MEDIA_BASE ? `${MEDIA_BASE}/${String(first.imagePath).replace(/^\//, '')}` : null;
    const payload = buildTemplatePayload({ kind: ctx.kind, to: ctx.to, reference: ctx.reference, items }, CFG, imageUrl);
    try {
      const res = await fetch(`https://graph.facebook.com/v21.0/${PHONE_ID}/messages`, {
        method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body?.messages?.[0]?.id) {
        await supabase.rpc('supplier_outbound_complete', { p_id: job.id, p_outcome: 'sent', p_provider_message_id: body.messages[0].id });
        summary.sent++;
      } else {
        // 5xx et 429 : on réessaie ; le reste (numéro invalide, modèle refusé…) est définitif et alerte l'administration.
        const temporary = res.status >= 500 || res.status === 429;
        await supabase.rpc('supplier_outbound_complete', { p_id: job.id, p_outcome: temporary ? 'retry' : 'failed', p_error: `HTTP ${res.status} ${String(body?.error?.message ?? '').slice(0, 200)}` });
        if (temporary) summary.retried++; else summary.failed++;
      }
    } catch {
      // Résultat incertain (réseau) : on ne renvoie PAS à l'aveugle un message qui a pu partir.
      await supabase.rpc('supplier_outbound_complete', { p_id: job.id, p_outcome: 'failed', p_error: 'Réseau : résultat incertain, vérifier dans WhatsApp avant de relancer.' });
      summary.failed++;
    }
  }
  return json({ ok: true, ...summary });
});
