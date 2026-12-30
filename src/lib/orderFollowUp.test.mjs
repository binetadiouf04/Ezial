// Oublis trouvés après les premières commandes (26 déc. 2026) : suivi après livraison, versements Wave, boutons sans effet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (f) => readFileSync(f, 'utf8');

test('commande livrée : la commande suit la course, sans jamais bloquer le livreur', () => {
  const sql = read('docs/sql/suivi-apres-livraison.sql');
  assert.match(sql, /after update of status on public\.delivery_missions/);
  assert.match(sql, /exception when others then[\s\S]{0,120}raise warning/);
  assert.match(sql, /order_is_unpaid\(new\.order_id\)/);
});

test('versements fournisseurs : « Envoyer » seulement si le site sait envoyer (Orange Money)', () => {
  const ui = read('src/pro/pages/admin/AdminSupplierPayouts.tsx');
  assert.match(ui, /canAuthorize = p\.status === 'pending_authorization' && p\.provider === 'orange_money'/);
  assert.match(ui, /J’ai déjà payé moi-même/);
  assert.match(read('docs/sql/suivi-apres-livraison.sql'), /set wave_payouts_enabled = false/);
});

test('remboursements automatiques : bouton seulement si l’envoi est allumé, et jamais de double remboursement', () => {
  const ui = read('src/pro/pages/admin/AdminRefunds.tsx');
  assert.match(ui, /canAuthorize = sendingOn && pending && r\.provider !== 'manual'/);
  assert.match(ui, /canManual = pending \|\| r\.status === 'uncertain' \|\| r\.status === 'failed'/); // jamais « à la main » pendant l'envoi
  assert.match(ui, /Ne le faites pas à la main/);
  const sql = read('docs/sql/remboursements-automatiques.sql');
  assert.match(sql, /if p_source = ''shop_cancellation'' and v_provider/); // une réclamation attend toujours un clic
  assert.match(sql, /interval ''5 minutes''/);
});

test('avis des vendeurs et livraisons en cours : vraies données', () => {
  assert.match(read('src/pro/pages/seller/SellerReviews.tsx'), /fetchSellerReviews\(sellerSupabaseShopId\)/);
  assert.match(read('src/lib/supabaseAdminData.ts'), /\.not\('status', 'in', '\(delivered,cancelled\)'\)/);
});

test('pixel Meta : pas d’erreur sur admin.ezial.net et livreur.ezial.net', () => {
  assert.match(read('index.html'), /if\(window\.fbq\)\{var c=null/);
});
