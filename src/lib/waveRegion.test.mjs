import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { FunctionsClient } from '@supabase/functions-js';

const files = (dir) => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) ? [p] : []; });

test('aucun appel de fonction avec l’option « region » (en-tête x-region refusé par CORS : paiement bloqué par le navigateur)', () => {
  const bad = files('src').filter((f) => /\bFunctionRegion|functions\.invoke\([^;]*\bregion\s*:/.test(readFileSync(f, 'utf8')));
  assert.deepEqual(bad, []);
});

test('paiement Wave et abonnement : exécutés à Paris par l’adresse, sans en-tête hors de la liste autorisée', async () => {
  const query = /WAVE_REGION_QUERY = '([^']+)'/.exec(readFileSync('src/lib/supabaseWave.ts', 'utf8'))[1];
  assert.match(readFileSync('src/lib/supabaseWave.ts', 'utf8'), /invoke\(PAYMENT_INITIATE_FUNCTION \+ WAVE_REGION_QUERY/);
  assert.match(readFileSync('src/lib/supabaseSubscriptionPayment.ts', 'utf8'), /invoke\(SUBSCRIPTION_INITIATE_FUNCTION \+ WAVE_REGION_QUERY/);
  for (const fn of ['payment-initiate', 'subscription-payment-initiate']) {
    let seen;
    const client = new FunctionsClient('https://exemple.test/functions/v1', { headers: { Authorization: 'x', apikey: 'k' }, customFetch: async (url, init) => { seen = { url: String(url), init }; return new Response('{}', { headers: { 'Content-Type': 'application/json' } }); } });
    await client.invoke(fn + query, { body: { a: 1 } });
    const url = new URL(seen.url);
    assert.equal(url.pathname, `/functions/v1/${fn}`);
    assert.equal(url.searchParams.get('forceFunctionRegion'), 'eu-west-3');
    const allowed = /'Access-Control-Allow-Headers': '([^']+)'/.exec(readFileSync(`supabase/functions/${fn}/index.ts`, 'utf8'))[1].split(',').map((h) => h.trim());
    for (const h of Object.keys(seen.init.headers)) assert.ok(allowed.includes(h.toLowerCase()), `en-tête non autorisé : ${h}`);
  }
});
