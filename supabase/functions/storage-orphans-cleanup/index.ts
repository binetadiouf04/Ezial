// Nettoyage quotidien du stockage des photos (bucket product-images) : supprime les fichiers que plus aucune ligne ne
// référence (produit supprimé, photo remplacée, avis effacé, archive allégée). Demande de la personne, 20 déc. 2026 :
// « un produit supprimé ne doit plus prendre de place ». Appelée par pg_cron avec le secret partagé (x-webhook-secret).
// Sécurité : seuls les fichiers de plus de 24 h, rangés sous « <propriétaire>/<produit>/ » ou « reviews/ », et absents de
// product_images / review_images sont supprimés (voir public.storage_orphans). Les logos et bannières de boutique ne sont jamais touchés.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { safeEqual } from '../_shared/guards.ts';
import { reconcileSecret } from '../_shared/payments/vault.ts';

const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { persistSession: false, autoRefreshToken: false } });
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée.' }, 405);
  const secret = req.headers.get('x-webhook-secret') ?? '';
  const expected = await reconcileSecret(admin, Deno.env.get('PAYMENTS_RECONCILE_SECRET'));
  if (!secret || expected.length < 24 || !safeEqual(secret, expected)) return json({ error: 'Non authentifié.' }, 401);

  const { data, error } = await admin.rpc('storage_orphans', { p_min_age: '1 day' });
  if (error) return json({ ok: false, error: 'Lecture impossible.' }, 500);
  const files = (data ?? []) as { name: string; size: number }[];
  let removed = 0; let bytes = 0; let failed = 0;
  for (let i = 0; i < files.length; i += 100) {
    const batch = files.slice(i, i + 100);
    const { error: rmError } = await admin.storage.from('product-images').remove(batch.map((f) => f.name));
    if (rmError) { failed += batch.length; continue; }
    removed += batch.length; bytes += batch.reduce((s, f) => s + (f.size ?? 0), 0);
  }
  return json({ ok: failed === 0, found: files.length, removed, failed, freedMb: Math.round(bytes / 1048576) });
});
