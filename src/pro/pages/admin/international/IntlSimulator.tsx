import { useState } from 'react';
import { Calculator, Loader2, X } from 'lucide-react';
import {
  adminIntlSimulate, formatMoney,
  type AdminOverview, type BillingBasis, type BillingPricing, type BillingRounding, type SimulationInput, type SimulationResult,
} from '@/lib/supabaseInternational';
import {
  compareScenarios, formatGrams, formatKg, formatPercent, formatSignedXof, formatXof, marginTone, numToField, parseNumberField,
  parseTierText, parseWeightList,
} from '@/lib/adminInternationalCore';
import { ErrorNote, Field, Stat, btnSm, btnSmPrimary, inputSm } from './ui';

// Simulateur de rentabilité (admin_intl_simulate) : aucune écriture en base. Le résultat précédent est gardé pour comparer.

interface Scenario { title: string; result: SimulationResult }

const OVERRIDES = [
  ['customerRatePerKg', 'Tarif client / kg (devise)', false],
  ['customerFixed', 'Forfait client (devise)', false],
  ['customerFixedXof', 'Forfait client (FCFA)', true],
  ['minBillableKg', 'Minimum facturable client (kg)', false],
  ['supplierRatePerKg', 'Tarif GP / kg', false],
  ['internalCostXof', 'Coût interne / commande (FCFA)', true],
] as const;
type OverrideKey = typeof OVERRIDES[number][0];

function ResultCard({ s, other, onRemove }: { s: Scenario; other?: Scenario; onRemove: () => void }) {
  const r = s.result;
  const d = other ? compareScenarios(other.result, r) : null;
  return (
    <div className="card space-y-3 p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-semibold text-ink">{s.title}</p>
        <button onClick={onRemove} className="rounded-full p-1 text-ink/40 hover:bg-ink/5" aria-label="Retirer ce scénario"><X size={15} /></button>
      </div>
      <p className="text-xs text-ink/50">{r.orders} commande{r.orders > 1 ? 's' : ''} · {formatGrams(r.totalWeightG)} · 1 {r.currency} = {r.fxXofPerUnit.toLocaleString('fr-FR', { maximumFractionDigits: 4 })} FCFA</p>
      <dl className="grid grid-cols-2 gap-2">
        <Stat label="Recettes d’expédition" value={formatXof(r.revenueXof)} hint={`${formatMoney(r.revenueDisplay, r.currency)}${d ? ` · ${formatSignedXof(d.revenueXof)}` : ''}`} />
        <Stat label="Coût GP" value={formatXof(r.supplierCostXof)} hint={`${formatMoney(r.supplierCost, r.currency)} · ${formatKg(r.supplierBillableKg)} facturés${d ? ` · ${formatSignedXof(d.supplierCostXof)}` : ''}`} />
        <Stat label="Coûts internes" value={formatXof(r.internalCostXof)} hint={d ? formatSignedXof(d.internalCostXof) : undefined} />
        <Stat label="Marge" value={formatXof(r.marginXof)} tone={marginTone(r.marginXof)} hint={d ? `${formatSignedXof(d.marginXof)} par rapport à l’autre scénario` : undefined} />
        <Stat label="% de marge" value={formatPercent(r.marginPercent)} tone={marginTone(r.marginPercent)} />
        <Stat label="Seuil de rentabilité" value={r.breakEvenOrders === null ? 'Non atteint (≤ 500 colis)' : `${r.breakEvenOrders} colis`} hint="Au poids moyen simulé" />
      </dl>
    </div>
  );
}

export default function IntlSimulator({ overview }: { overview: AdminOverview }) {
  const cities = overview.countries.flatMap((c) => c.cities.map((ci) => ({ ...ci, countryName: c.name, currency: c.currency })));
  const [mode, setMode] = useState<'order' | 'batch'>('batch');
  const [cityId, setCityId] = useState(cities[0]?.id ?? '');
  const [weight, setWeight] = useState('800');
  const [orders, setOrders] = useState('10');
  const [avgWeight, setAvgWeight] = useState('800');
  const [weightList, setWeightList] = useState('');
  const [overrides, setOverrides] = useState<Record<OverrideKey, string>>({ customerRatePerKg: '', customerFixed: '', customerFixedXof: '', minBillableKg: '', supplierRatePerKg: '', internalCostXof: '' });
  const [billingOn, setBillingOn] = useState(false);
  const [billing, setBilling] = useState({ basis: 'cumulative' as BillingBasis, rounding: 'exact' as BillingRounding, minKg: '', pricing: 'per_kg' as BillingPricing, flatAmount: '', tiers: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [scenarios, setScenarios] = useState<Scenario[]>([]);

  const city = cities.find((c) => c.id === cityId);
  const partner = overview.partners.find((p) => p.id === city?.partnerId);

  const enableBilling = (on: boolean) => {
    setBillingOn(on);
    // Point de départ : les conditions actuelles du partenaire de la ville.
    if (on && partner) {
      setBilling({
        basis: partner.billingBasis, rounding: partner.billingRounding, minKg: numToField(partner.billingMinKg), pricing: partner.billingPricing,
        flatAmount: numToField(partner.flatAmount), tiers: partner.tiers.map((t) => `${numToField(t.fromKg)}:${numToField(t.ratePerKg)}`).join(' ; '),
      });
    }
  };

  const simulate = async () => {
    if (!city) { setError('Choisissez une destination.'); return; }
    const input: SimulationInput = { mode, cityId };
    if (mode === 'order') {
      const w = parseNumberField(weight, { label: 'Poids de la commande (g)', min: 1, max: 100000, integer: true, required: true });
      if (!w.ok) { setError(w.error); return; }
      input.weightG = w.value as number;
    } else {
      const list = parseWeightList(weightList);
      if (!list.ok) { setError(list.error); return; }
      if (list.value.length > 0) input.weightsG = list.value;
      else {
        const n = parseNumberField(orders, { label: 'Nombre de commandes', min: 1, max: 500, integer: true, required: true });
        if (!n.ok) { setError(n.error); return; }
        const a = parseNumberField(avgWeight, { label: 'Poids moyen (g)', min: 1, max: 100000, integer: true, required: true });
        if (!a.ok) { setError(a.error); return; }
        input.orders = n.value as number; input.avgWeightG = a.value as number;
      }
    }
    for (const [key, label, integer] of OVERRIDES) {
      const r = parseNumberField(overrides[key], { label, min: 0, max: 10000000, integer });
      if (!r.ok) { setError(r.error); return; }
      if (r.value !== null) input[key] = r.value;
    }
    if (billingOn) {
      const min = parseNumberField(billing.minKg, { label: 'Minimum GP (kg)', min: 0, max: 10000 });
      if (!min.ok) { setError(min.error); return; }
      const flat = parseNumberField(billing.flatAmount, { label: 'Forfait GP', min: 0, max: 10000000, required: billing.pricing === 'flat' });
      if (!flat.ok) { setError(flat.error); return; }
      const tiers = parseTierText(billing.tiers);
      if (!tiers.ok) { setError(tiers.error); return; }
      if (billing.pricing === 'tiered' && tiers.value.length === 0) { setError('Saisissez au moins un palier (ex. 0:12 ; 10:10).'); return; }
      input.billing = { basis: billing.basis, rounding: billing.rounding, minKg: min.value ?? 0, pricing: billing.pricing, tiers: tiers.value, ...(flat.value !== null ? { flatAmount: flat.value } : {}) };
    }
    setBusy(true); setError('');
    const res = await adminIntlSimulate(input);
    setBusy(false);
    if (res.error || !res.result) { setError(res.error ?? 'Simulation impossible.'); return; }
    const changed = OVERRIDES.filter(([k]) => overrides[k].trim() !== '').length + (billingOn ? 1 : 0);
    const what = mode === 'order' ? `commande de ${formatGrams(input.weightG ?? 0)}` : input.weightsG ? `${input.weightsG.length} colis (liste)` : `${input.orders} × ${formatGrams(input.avgWeightG ?? 0)}`;
    const title = `${city.name} · ${what}${changed ? ` · ${changed} paramètre${changed > 1 ? 's' : ''} modifié${changed > 1 ? 's' : ''}` : ''}`;
    // On garde le résultat précédent pour comparer deux scénarios côte à côte.
    setScenarios((prev) => [...prev.slice(-1), { title, result: res.result as SimulationResult }]);
  };

  const cur = city?.currency ?? 'EUR';
  return (
    <div className="space-y-4">
      <section className="card space-y-4 p-4">
        <p className="flex items-center gap-2 text-xs text-ink/55"><Calculator size={15} className="text-burgundy" /> Aucune donnée n’est modifiée : la simulation utilise les réglages actuels, sauf ce que vous remplacez ci-dessous.</p>
        <div className="flex gap-1.5" role="group" aria-label="Type de simulation">
          {([['order', 'Une commande'], ['batch', 'Un groupage']] as const).map(([id, label]) => (
            <button key={id} onClick={() => setMode(id)} aria-pressed={mode === id}
              className={`rounded-full border px-3.5 py-1.5 text-sm font-medium ${mode === id ? 'border-burgundy bg-burgundy text-white' : 'border-line bg-white text-ink/65 hover:text-ink'}`}>{label}</button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label="Destination" className="col-span-2">
            <select className={inputSm} value={cityId} onChange={(e) => setCityId(e.target.value)}>
              {cities.length === 0 && <option value="">Aucune ville configurée</option>}
              {cities.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.countryName}){c.enabled ? '' : ' · désactivée'}</option>)}
            </select>
          </Field>
          {mode === 'order' ? (
            <Field label="Poids de la commande (g)"><input className={inputSm} inputMode="numeric" value={weight} onChange={(e) => setWeight(e.target.value)} /></Field>
          ) : (
            <>
              <Field label="Nombre de commandes"><input className={inputSm} inputMode="numeric" value={orders} onChange={(e) => setOrders(e.target.value)} disabled={weightList.trim() !== ''} /></Field>
              <Field label="Poids moyen (g)"><input className={inputSm} inputMode="numeric" value={avgWeight} onChange={(e) => setAvgWeight(e.target.value)} disabled={weightList.trim() !== ''} /></Field>
              <Field label="Ou liste des poids (g), séparés par des espaces" className="col-span-2 sm:col-span-4" hint="Si la liste est remplie, elle remplace le nombre et le poids moyen.">
                <input className={inputSm} inputMode="numeric" value={weightList} onChange={(e) => setWeightList(e.target.value)} placeholder="ex. 650 800 1200 450" />
              </Field>
            </>
          )}
        </div>

        <details className="rounded-lg border border-line">
          <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-ink">Remplacer des tarifs (facultatif)</summary>
          <div className="grid grid-cols-2 gap-3 border-t border-line p-3 sm:grid-cols-3">
            {OVERRIDES.map(([key, label, integer]) => {
              const current = city ? (city as unknown as Record<string, number | null>)[key] : null;
              return (
                <Field key={key} label={label.replace('(devise)', `(${cur})`)} hint={current === null || current === undefined ? 'Actuel : non renseigné' : `Actuel : ${numToField(current)}`}>
                  <input className={inputSm} inputMode={integer ? 'numeric' : 'decimal'} value={overrides[key]} onChange={(e) => setOverrides({ ...overrides, [key]: e.target.value })} />
                </Field>
              );
            })}
          </div>
        </details>

        <details className="rounded-lg border border-line" open={billingOn}>
          <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-ink">Conditions du GP (facultatif)</summary>
          <div className="space-y-3 border-t border-line p-3">
            <label className="flex items-center gap-2 text-sm text-ink">
              <input type="checkbox" className="h-4 w-4 accent-burgundy" checked={billingOn} onChange={(e) => enableBilling(e.target.checked)} />
              Remplacer les conditions de {partner?.name ?? 'facturation du partenaire'}
            </label>
            {billingOn && (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <Field label="Base">
                  <select className={inputSm} value={billing.basis} onChange={(e) => setBilling({ ...billing, basis: e.target.value as BillingBasis })}>
                    <option value="cumulative">Poids cumulé</option><option value="per_parcel">Par colis</option>
                  </select>
                </Field>
                <Field label="Arrondi">
                  <select className={inputSm} value={billing.rounding} onChange={(e) => setBilling({ ...billing, rounding: e.target.value as BillingRounding })}>
                    <option value="exact">Poids exact</option><option value="ceil_kg">Kilogramme supérieur</option>
                  </select>
                </Field>
                <Field label="Minimum (kg)"><input className={inputSm} inputMode="decimal" value={billing.minKg} onChange={(e) => setBilling({ ...billing, minKg: e.target.value })} /></Field>
                <Field label="Tarification">
                  <select className={inputSm} value={billing.pricing} onChange={(e) => setBilling({ ...billing, pricing: e.target.value as BillingPricing })}>
                    <option value="per_kg">Au kg</option><option value="flat">Forfait</option><option value="tiered">Paliers</option>
                  </select>
                </Field>
                {billing.pricing === 'flat' && <Field label="Forfait (devise du GP)"><input className={inputSm} inputMode="decimal" value={billing.flatAmount} onChange={(e) => setBilling({ ...billing, flatAmount: e.target.value })} /></Field>}
                {billing.pricing === 'tiered' && <Field label="Paliers « kg:tarif » séparés par ;" className="col-span-2"><input className={inputSm} value={billing.tiers} onChange={(e) => setBilling({ ...billing, tiers: e.target.value })} placeholder="0:12 ; 10:10" /></Field>}
              </div>
            )}
          </div>
        </details>

        <ErrorNote message={error} />
        <div className="flex flex-wrap gap-2">
          <button className={btnSmPrimary} disabled={busy || !city} onClick={() => void simulate()}>{busy ? <Loader2 size={14} className="animate-spin" /> : <Calculator size={14} />} Simuler</button>
          {scenarios.length > 0 && <button className={btnSm} onClick={() => setScenarios([])}>Effacer les résultats</button>}
        </div>
      </section>

      {scenarios.length > 0 && (
        <div className={`grid gap-3 ${scenarios.length > 1 ? 'md:grid-cols-2' : ''}`}>
          {scenarios.map((s, i) => (
            <ResultCard key={`${i}-${s.title}`} s={{ ...s, title: scenarios.length > 1 ? `${i === 0 ? 'Scénario précédent' : 'Nouveau scénario'} — ${s.title}` : s.title }}
              other={scenarios.length > 1 ? scenarios[1 - i] : undefined} onRemove={() => setScenarios(scenarios.filter((_, j) => j !== i))} />
          ))}
        </div>
      )}
      {scenarios.length === 1 && <p className="text-[11px] text-ink/45">Modifiez un paramètre puis « Simuler » : ce résultat restera affiché à côté pour comparer.</p>}
    </div>
  );
}
