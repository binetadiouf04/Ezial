// Invitation d'une personne « opérations » (tickets de livraison), par le compte principal Ezial uniquement.
// 1. La base enregistre l'invitation après avoir vérifié que l'appelant est le compte principal (owner_ops_invite,
//    session de l'appelant) : un autre compte reçoit « Réservé au compte principal Ezial. ».
// 2. Le courriel part par Supabase Auth : nouveau compte → lien d'invitation (la personne choisit son mot de passe) ;
//    compte existant → lien de connexion. L'accès n'est accordé qu'à la connexion de CE courriel confirmé
//    (staff_access), jamais par ce courriel lui-même.
// Appelée par le site (Ezial Admin › Administrateurs) avec la session du compte principal.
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

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée.' }, 405);
  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader) return json({ error: 'Non authentifié.' }, 401);
  const asUser = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false, autoRefreshToken: false } });

  let email = '';
  try { email = String((await req.json())?.email ?? '').trim().toLowerCase(); } catch { return json({ error: 'Requête invalide.' }, 400); }

  const { data, error } = await asUser.rpc('owner_ops_invite', { p_email: email });
  if (error) return json({ error: error.code === 'P0001' ? error.message : 'Invitation impossible.' }, 400);
  const invited = String((data as Record<string, unknown>)?.email ?? email);

  const redirectTo = `${SITE_URL}/`;
  const inv = await service.auth.admin.inviteUserByEmail(invited, { redirectTo });
  if (!inv.error) return json({ ok: true, email: invited, mode: 'invite' });

  // Compte déjà existant : lien de connexion (aucun compte créé).
  const anon = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const otp = await anon.auth.signInWithOtp({ email: invited, options: { shouldCreateUser: false, emailRedirectTo: redirectTo } });
  if (!otp.error) return json({ ok: true, email: invited, mode: 'login_link' });
  // L'invitation reste enregistrée : la personne peut se connecter avec son compte existant pour l'activer.
  return json({ ok: true, email: invited, mode: 'recorded', warning: 'Invitation enregistrée, mais le courriel n’a pas pu partir. La personne peut se connecter à Ezial Pro avec son compte pour activer son accès.' });
});
