// Ezial International — taux de change automatiques (BCE).
//   POST /functions/v1/intl-fx-refresh — tâche planifiée « intl-fx-refresh » (chaque jour), secret partagé
//   payments_reconcile_secret (en-tête x-webhook-secret). Pour chaque devise non fixe de intl_fx_rates (CAD…),
//   lit le taux de référence BCE du jour et l'enregistre (intl_fx_record, clé serveur uniquement).
// L'euro reste à la parité fixe 655,957 FCFA. Un taux saisi par l'admin reste prioritaire (intl_fx).
// En cas d'échec, rien n'est enregistré : après 7 jours sans mise à jour, la destination n'est plus proposée
// tant qu'aucun taux n'est saisi par l'admin (jamais de taux codé en dur).

import { createClient } from 'npm:@supabase/supabase-js@2';
import { ECB_DAILY_URL, isStale, parseEcbDaily, xofPerUnit } from '../_shared/fxEcb.ts';
import { safeEqual } from '../_shared/payments/orange-money.ts';
import { reconcileSecret } from '../_shared/payments/vault.ts';

const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
  auth: { persistSession: false, autoRefreshToken: false },
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée.' }, 405);
  const expected = await reconcileSecret(admin, Deno.env.get('PAYMENTS_RECONCILE_SECRET'));
  if (expected.length < 24 || !safeEqual(req.headers.get('x-webhook-secret') ?? '', expected)) return json({ error: 'Non autorisé.' }, 401);

  const { data: rows, error } = await admin.from('intl_fx_rates').select('currency').eq('fixed', false);
  if (error) return json({ error: 'Lecture des devises impossible.' }, 500);
  const currencies = (rows ?? []).map((r: { currency: string }) => r.currency);
  if (currencies.length === 0) return json({ updated: [] });

  let xml = '';
  try {
    const res = await fetch(ECB_DAILY_URL, { headers: { Accept: 'application/xml' }, signal: AbortSignal.timeout(15000) });
    if (!res.ok) return json({ error: `BCE indisponible (${res.status}).` }, 502);
    xml = await res.text();
  } catch {
    return json({ error: 'BCE injoignable.' }, 502);
  }
  const ecb = parseEcbDaily(xml);
  if (isStale(ecb.date, new Date())) return json({ error: 'Publication BCE absente ou trop ancienne.', date: ecb.date }, 502);

  const updated: Record<string, number> = {};
  const skipped: string[] = [];
  for (const currency of currencies) {
    const value = xofPerUnit(currency, ecb.rates[currency]);
    if (value === null) { skipped.push(currency); continue; }
    const { error: recErr } = await admin.rpc('intl_fx_record', { p_currency: currency, p_xof_per_unit: value, p_source: `BCE ${ecb.date} (1 EUR = ${ecb.rates[currency]} ${currency})` });
    if (recErr) skipped.push(currency); else updated[currency] = value;
  }
  return json({ date: ecb.date, updated, skipped });
});
