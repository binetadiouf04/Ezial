// Invitation d'une personne dans l'équipe d'Ezial Boutique, par la propriétaire du compte uniquement (docs/sql/equipe-boutique.sql).
// 1. La base enregistre l'invitation avec la session de l'appelante (team_invite) : tout autre compte est refusé.
// 2. Le courriel part par Supabase Auth : nouveau compte → lien d'invitation (choix du mot de passe) ; compte existant →
//    lien de connexion. L'accès n'est accordé qu'à la connexion de CET e-mail confirmé (my_shop_access), jamais par le courriel.
import { createClient } from 'npm:@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const SITE_URL = (Deno.env.get('PUBLIC_SITE_URL') ?? 'https://www.ezial.net').replace(/\/+$/, '');
const service = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}
const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 200) : []);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée.' }, 405);
  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader) return json({ error: 'Non authentifié.' }, 401);
  const asUser = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false, autoRefreshToken: false } });

  let body: Record<string, unknown> = {};
  try { body = (await req.json()) ?? {}; } catch { return json({ error: 'Requête invalide.' }, 400); }

  const { data, error } = await asUser.rpc('team_invite', {
    p_email: String(body.email ?? ''), p_name: String(body.name ?? ''), p_sections: list(body.sections),
    p_all_suppliers: body.allSuppliers === true, p_supplier_ids: list(body.supplierIds), p_no_supplier_items: body.noSupplierItems === true,
  });
  if (error) return json({ error: error.code === 'P0001' ? error.message : 'Invitation impossible.' }, 400);
  const invited = String((data as Record<string, unknown>)?.email ?? '');

  const redirectTo = `${SITE_URL}/`;
  const inv = await service.auth.admin.inviteUserByEmail(invited, { redirectTo });
  if (!inv.error) return json({ ok: true, email: invited, mode: 'invite' });

  // Compte déjà existant : lien de connexion (aucun compte créé).
  const anon = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const otp = await anon.auth.signInWithOtp({ email: invited, options: { shouldCreateUser: false, emailRedirectTo: redirectTo } });
  if (!otp.error) return json({ ok: true, email: invited, mode: 'login_link' });
  // L'invitation reste enregistrée : la personne peut se connecter avec son compte existant.
  return json({ ok: true, email: invited, mode: 'recorded' });
});
