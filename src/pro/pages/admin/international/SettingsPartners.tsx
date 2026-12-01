import { useState } from 'react';
import { ChevronDown, Loader2, Plus, Trash2 } from 'lucide-react';
import type { AdminOverview, AdminPartner, BillingBasis, BillingPricing, BillingRounding } from '@/lib/supabaseInternational';
import { formatMoney } from '@/lib/supabaseInternational';
import { numToField, parseNumberField, parseTierRows, type TierRow } from '@/lib/adminInternationalCore';
import { Badge, ErrorNote, Field, SuccessNote, btnSm, btnSmPrimary, inputSm } from './ui';
import { useIntlSave } from './useIntlSave';

// Réglages › Partenaires GP : contacts, devise, conditions de facturation (jamais visibles des clients ni des vendeurs).

type Reload = () => Promise<void>;

const BASIS_LABELS: Record<BillingBasis, string> = { cumulative: 'Poids cumulé du groupage', per_parcel: 'Par colis' };
const ROUNDING_LABELS: Record<BillingRounding, string> = { exact: 'Poids exact (proportionnel)', ceil_kg: 'Kilogramme supérieur' };
const PRICING_LABELS: Record<BillingPricing, string> = { per_kg: 'Tarif au kg (celui de la ville)', flat: 'Forfait', tiered: 'Paliers dégressifs' };

function blank(): Omit<AdminPartner, 'id'> {
  return {
    name: '', contactName: null, phone: null, email: null, currency: 'EUR', billingBasis: 'cumulative', billingRounding: 'exact', billingMinKg: 0,
    billingPricing: 'per_kg', flatAmount: null, tiers: [], allowsMultiDestination: false, terms: null, active: true,
  };
}

function PartnerForm({ partner, reload, onCreated }: { partner?: AdminPartner; reload: Reload; onCreated?: () => void }) {
  const s = useIntlSave(reload);
  const p = partner ?? { id: '', ...blank() };
  const [f, setF] = useState({
    name: p.name, contactName: p.contactName ?? '', phone: p.phone ?? '', email: p.email ?? '', currency: p.currency,
    billingBasis: p.billingBasis, billingRounding: p.billingRounding, billingMinKg: numToField(p.billingMinKg), billingPricing: p.billingPricing,
    flatAmount: numToField(p.flatAmount), allowsMultiDestination: p.allowsMultiDestination, terms: p.terms ?? '', active: p.active,
  });
  const [tiers, setTiers] = useState<TierRow[]>(p.tiers.length ? p.tiers.map((t) => ({ fromKg: numToField(t.fromKg), ratePerKg: numToField(t.ratePerKg) })) : [{ fromKg: '0', ratePerKg: '' }]);
  const text = (k: 'name' | 'contactName' | 'phone' | 'email' | 'currency' | 'billingMinKg' | 'flatAmount' | 'terms') =>
    ({ value: f[k], onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }) });

  const submit = async () => {
    if (f.name.trim().length < 2) return s.fail('Le nom du partenaire est obligatoire.');
    if (!/^[A-Za-z]{3}$/.test(f.currency.trim())) return s.fail('Devise invalide (code à 3 lettres).');
    if (f.email.trim() && !/^\S+@\S+\.\S+$/.test(f.email.trim())) return s.fail('Adresse e-mail invalide.');
    const min = parseNumberField(f.billingMinKg, { label: 'Minimum facturable', min: 0, max: 10000 });
    if (!min.ok) return s.fail(min.error);
    const flat = parseNumberField(f.flatAmount, { label: 'Forfait', min: 0, max: 10000000, required: f.billingPricing === 'flat' });
    if (!flat.ok) return s.fail(flat.error);
    // Les paliers ne sont lus que pour une tarification par paliers ; sinon ceux déjà enregistrés sont conservés.
    let tierValues = p.tiers;
    if (f.billingPricing === 'tiered') {
      const t = parseTierRows(tiers);
      if (!t.ok) return s.fail(t.error);
      if (t.value.length === 0) return s.fail('Ajoutez au moins un palier.');
      tierValues = t.value;
    }
    const ok = await s.save('partner', {
      id: p.id, name: f.name.trim(), contactName: f.contactName, phone: f.phone, email: f.email.trim(), currency: f.currency.trim().toUpperCase(),
      billingBasis: f.billingBasis, billingRounding: f.billingRounding, billingMinKg: min.value ?? 0, billingPricing: f.billingPricing,
      flatAmount: flat.value ?? '', tiers: tierValues, allowsMultiDestination: f.allowsMultiDestination, terms: f.terms, active: f.active,
    }, partner ? 'Partenaire enregistré.' : 'Partenaire ajouté.');
    if (ok && !partner) onCreated?.();
  };

  const cur = f.currency.trim().toUpperCase() || 'EUR';
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label="Nom"><input className={inputSm} {...text('name')} /></Field>
        <Field label="Contact"><input className={inputSm} {...text('contactName')} /></Field>
        <Field label="Téléphone"><input className={inputSm} type="tel" inputMode="tel" {...text('phone')} /></Field>
        <Field label="E-mail"><input className={inputSm} type="email" inputMode="email" {...text('email')} /></Field>
        <Field label="Devise de facturation"><input className={`${inputSm} uppercase`} maxLength={3} {...text('currency')} /></Field>
        <Field label="Base de facturation">
          <select className={inputSm} value={f.billingBasis} onChange={(e) => setF({ ...f, billingBasis: e.target.value as BillingBasis })}>
            {(Object.keys(BASIS_LABELS) as BillingBasis[]).map((k) => <option key={k} value={k}>{BASIS_LABELS[k]}</option>)}
          </select>
        </Field>
        <Field label="Arrondi">
          <select className={inputSm} value={f.billingRounding} onChange={(e) => setF({ ...f, billingRounding: e.target.value as BillingRounding })}>
            {(Object.keys(ROUNDING_LABELS) as BillingRounding[]).map((k) => <option key={k} value={k}>{ROUNDING_LABELS[k]}</option>)}
          </select>
        </Field>
        <Field label="Minimum facturable (kg)"><input className={inputSm} inputMode="decimal" {...text('billingMinKg')} /></Field>
        <Field label="Tarification" className="col-span-2">
          <select className={inputSm} value={f.billingPricing} onChange={(e) => setF({ ...f, billingPricing: e.target.value as BillingPricing })}>
            {(Object.keys(PRICING_LABELS) as BillingPricing[]).map((k) => <option key={k} value={k}>{PRICING_LABELS[k]}</option>)}
          </select>
        </Field>
        {f.billingPricing === 'flat' && <Field label={`Forfait (${cur}, par colis ou par groupage selon la base)`} className="col-span-2"><input className={inputSm} inputMode="decimal" {...text('flatAmount')} /></Field>}
      </div>

      {f.billingPricing === 'tiered' && (
        <div className="space-y-2 rounded-lg bg-cream/60 p-3">
          <p className="text-xs text-ink/60">Paliers : le tarif retenu est celui du palier le plus haut atteint par le poids facturable total.</p>
          {tiers.map((t, i) => (
            <div key={i} className="flex items-end gap-2">
              <Field label="À partir de (kg)" className="flex-1"><input className={inputSm} inputMode="decimal" value={t.fromKg} onChange={(e) => setTiers(tiers.map((x, j) => (j === i ? { ...x, fromKg: e.target.value } : x)))} /></Field>
              <Field label={`Tarif (${cur} / kg)`} className="flex-1"><input className={inputSm} inputMode="decimal" value={t.ratePerKg} onChange={(e) => setTiers(tiers.map((x, j) => (j === i ? { ...x, ratePerKg: e.target.value } : x)))} /></Field>
              <button type="button" className="mb-1 rounded-full p-2 text-ink/45 hover:bg-ink/5" aria-label="Supprimer le palier" onClick={() => setTiers(tiers.filter((_, j) => j !== i))}><Trash2 size={15} /></button>
            </div>
          ))}
          <button type="button" className={btnSm} onClick={() => setTiers([...tiers, { fromKg: '', ratePerKg: '' }])}><Plus size={14} /> Ajouter un palier</button>
        </div>
      )}

      <Field label="Conditions, restrictions de transport, indemnisation, documents (liens)">
        <textarea className={`${inputSm} min-h-[72px]`} {...text('terms')} />
      </Field>
      <div className="flex flex-wrap gap-4 text-sm text-ink">
        <label className="flex items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-burgundy" checked={f.allowsMultiDestination} onChange={(e) => setF({ ...f, allowsMultiDestination: e.target.checked })} /> Accepte plusieurs villes dans un groupage</label>
        <label className="flex items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-burgundy" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Partenaire actif</label>
      </div>
      <button className={btnSmPrimary} disabled={s.busy} onClick={() => void submit()}>{s.busy && <Loader2 size={14} className="animate-spin" />} {partner ? 'Enregistrer le partenaire' : 'Ajouter le partenaire'}</button>
      <ErrorNote message={s.error} /><SuccessNote message={s.done} />
    </div>
  );
}

function summary(p: AdminPartner): string {
  const pricing = p.billingPricing === 'flat' ? `forfait ${p.flatAmount === null ? '—' : formatMoney(p.flatAmount, p.currency)}`
    : p.billingPricing === 'tiered' ? `${p.tiers.length} palier${p.tiers.length > 1 ? 's' : ''}` : 'tarif au kg de la ville';
  return `${p.currency} · ${BASIS_LABELS[p.billingBasis].toLowerCase()} · ${pricing}${p.billingMinKg > 0 ? ` · min. ${p.billingMinKg} kg` : ''}`;
}

export default function SettingsPartners({ overview, reload }: { overview: AdminOverview; reload: Reload }) {
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  return (
    <div className="space-y-2">
      {overview.partners.map((p) => (
        <div key={p.id} className="rounded-lg border border-line">
          <button type="button" onClick={() => setOpen(open === p.id ? null : p.id)} aria-expanded={open === p.id} className="flex w-full items-center justify-between gap-3 p-3 text-left">
            <span className="min-w-0">
              <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">
                {p.name} {p.active ? <Badge tone="green">Actif</Badge> : <Badge>Inactif</Badge>}{p.allowsMultiDestination && <Badge tone="violet">Multi-villes</Badge>}
              </span>
              <span className="mt-0.5 block text-xs text-ink/50">{summary(p)}{p.contactName ? ` · ${p.contactName}` : ''}{p.phone ? ` · ${p.phone}` : ''}</span>
            </span>
            <ChevronDown size={16} className={`flex-shrink-0 text-ink/35 transition-transform ${open === p.id ? 'rotate-180' : ''}`} />
          </button>
          {open === p.id && <div className="border-t border-line p-3"><PartnerForm partner={p} reload={reload} /></div>}
        </div>
      ))}
      {overview.partners.length === 0 && <p className="text-sm text-ink/50">Aucun partenaire GP enregistré.</p>}
      {adding ? (
        <div className="rounded-lg border border-dashed border-line p-3">
          <PartnerForm reload={reload} onCreated={() => setAdding(false)} />
        </div>
      ) : (
        <button className={btnSm} onClick={() => setAdding(true)}><Plus size={14} /> Ajouter un partenaire GP</button>
      )}
    </div>
  );
}
