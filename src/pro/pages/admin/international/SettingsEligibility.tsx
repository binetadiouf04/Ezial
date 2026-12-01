import { useState } from 'react';
import { Loader2, Pencil, Trash2 } from 'lucide-react';
import type { AdminOverview } from '@/lib/supabaseInternational';
import { categories } from '@/data/categories';
import { Badge, ErrorNote, Field, SuccessNote, btnSmPrimary, inputSm } from './ui';
import { useIntlSave } from './useIntlSave';

// Réglages › Éligibilité : quels produits peuvent partir, par pays (« * » = tous les pays).
// Ordre appliqué par le serveur : exception produit > sous-catégorie > catégorie > non expédiable ; règle du pays > règle « * ».

type Reload = () => Promise<void>;

const catLabel = (id: string) => categories.find((c) => c.id === id)?.label ?? id;
const subLabel = (cat: string, sub: string) => categories.find((c) => c.id === cat)?.subcategories.find((s) => s.id === sub)?.label ?? sub;

function CountrySelect({ overview, value, onChange }: { overview: AdminOverview; value: string; onChange: (v: string) => void }) {
  return (
    <select className={inputSm} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="*">Tous les pays</option>
      {overview.countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
    </select>
  );
}

const countryLabel = (overview: AdminOverview, code: string) => (code === '*' ? 'Tous les pays' : overview.countries.find((c) => c.code === code)?.name ?? code);

function CategoryRules({ overview, reload }: { overview: AdminOverview; reload: Reload }) {
  const s = useIntlSave(reload);
  const empty = { country: '*', category: '', subcategory: '', eligible: true, note: '' };
  const [f, setF] = useState(empty);
  const subs = categories.find((c) => c.id === f.category)?.subcategories ?? [];
  const submit = async () => {
    if (!f.category) return s.fail('Choisissez une catégorie.');
    if (await s.save('category_rule', { ...f, note: f.note.trim() }, 'Règle d’éligibilité enregistrée.')) setF(empty);
  };
  return (
    <div className="space-y-3">
      <ul className="divide-y divide-line rounded-lg border border-line text-sm">
        {overview.categoryRules.map((r) => (
          <li key={`${r.country}-${r.category}-${r.subcategory}`} className="flex items-center justify-between gap-2 px-3 py-2">
            <span className="min-w-0">
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-ink">{catLabel(r.category)}{r.subcategory ? ` › ${subLabel(r.category, r.subcategory)}` : ''}</span>
                {r.eligible ? <Badge tone="green">Expédiable</Badge> : <Badge tone="red">Exclu</Badge>}
              </span>
              <span className="block text-xs text-ink/50">{countryLabel(overview, r.country)}{r.note ? ` · ${r.note}` : ''}</span>
            </span>
            <button className="flex-shrink-0 rounded-full p-2 text-ink/45 hover:bg-ink/5" aria-label="Modifier cette règle"
              onClick={() => setF({ country: r.country, category: r.category, subcategory: r.subcategory, eligible: r.eligible, note: r.note ?? '' })}><Pencil size={14} /></button>
          </li>
        ))}
        {overview.categoryRules.length === 0 && <li className="px-3 py-2 text-ink/45">Aucune règle : aucun produit n’est expédiable.</li>}
      </ul>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Field label="Pays"><CountrySelect overview={overview} value={f.country} onChange={(v) => setF({ ...f, country: v })} /></Field>
        <Field label="Catégorie">
          <select className={inputSm} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value, subcategory: '' })}>
            <option value="">Choisir…</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </Field>
        <Field label="Sous-catégorie">
          <select className={inputSm} value={f.subcategory} onChange={(e) => setF({ ...f, subcategory: e.target.value })} disabled={subs.length === 0}>
            <option value="">Toute la catégorie</option>
            {subs.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
          </select>
        </Field>
        <Field label="Décision">
          <select className={inputSm} value={f.eligible ? 'yes' : 'no'} onChange={(e) => setF({ ...f, eligible: e.target.value === 'yes' })}>
            <option value="yes">Expédiable</option>
            <option value="no">Exclu</option>
          </select>
        </Field>
        <Field label="Note (publique : renvoyée avec les règles aux clients)" className="col-span-2 sm:col-span-4"><input className={inputSm} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="ex. Sous réserve des restrictions du transporteur" /></Field>
      </div>
      <button className={btnSmPrimary} disabled={s.busy} onClick={() => void submit()}>{s.busy && <Loader2 size={14} className="animate-spin" />} Enregistrer la règle</button>
      <ErrorNote message={s.error} /><SuccessNote message={s.done} />
    </div>
  );
}

function ProductRules({ overview, reload }: { overview: AdminOverview; reload: Reload }) {
  const s = useIntlSave(reload);
  const [f, setF] = useState({ reference: '', country: '*', eligible: false });
  const submit = async () => {
    if (!f.reference.trim()) return s.fail('Saisissez la référence du produit.');
    if (await s.save('product_rule', { reference: f.reference.trim(), country: f.country, eligible: f.eligible }, 'Exception enregistrée.')) setF({ ...f, reference: '' });
  };
  const remove = (productId: string, country: string, name: string) => {
    if (window.confirm(`Supprimer l’exception pour « ${name} » (${countryLabel(overview, country)}) ? La règle de sa catégorie s’applique de nouveau.`)) {
      void s.save('product_rule', { productId, country, eligible: null }, 'Exception supprimée.');
    }
  };
  return (
    <div className="space-y-3">
      <ul className="divide-y divide-line rounded-lg border border-line text-sm">
        {overview.productRules.map((r) => (
          <li key={`${r.country}-${r.productId}`} className="flex items-center justify-between gap-2 px-3 py-2">
            <span className="min-w-0">
              <span className="flex flex-wrap items-center gap-2"><span className="font-medium text-ink">{r.name}</span>{r.eligible ? <Badge tone="green">Expédiable</Badge> : <Badge tone="red">Exclu</Badge>}</span>
              <span className="block text-xs text-ink/50">Réf. {r.reference ?? '—'} · {countryLabel(overview, r.country)}</span>
            </span>
            <button className="flex-shrink-0 rounded-full p-2 text-ink/45 hover:bg-ink/5" aria-label={`Supprimer l’exception de ${r.name}`} onClick={() => remove(r.productId, r.country, r.name)}><Trash2 size={14} /></button>
          </li>
        ))}
        {overview.productRules.length === 0 && <li className="px-3 py-2 text-ink/45">Aucune exception.</li>}
      </ul>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Référence produit"><input className={`${inputSm} w-44`} value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} autoCapitalize="characters" /></Field>
        <Field label="Pays"><CountrySelect overview={overview} value={f.country} onChange={(v) => setF({ ...f, country: v })} /></Field>
        <Field label="Décision">
          <select className={inputSm} value={f.eligible ? 'yes' : 'no'} onChange={(e) => setF({ ...f, eligible: e.target.value === 'yes' })}>
            <option value="no">Exclu</option>
            <option value="yes">Expédiable</option>
          </select>
        </Field>
        <button className={btnSmPrimary} disabled={s.busy} onClick={() => void submit()}>{s.busy && <Loader2 size={14} className="animate-spin" />} Enregistrer</button>
      </div>
      <ErrorNote message={s.error} /><SuccessNote message={s.done} />
    </div>
  );
}

export default function SettingsEligibility({ overview, reload }: { overview: AdminOverview; reload: Reload }) {
  return (
    <div className="space-y-6">
      <p className="text-xs text-ink/55">Priorité : exception produit, puis sous-catégorie, puis catégorie ; une règle propre au pays l’emporte sur « Tous les pays ». Un produit sans règle n’est pas expédiable.</p>
      <div><h4 className="mb-2 text-sm font-semibold text-ink">Règles par catégorie</h4><CategoryRules overview={overview} reload={reload} /></div>
      <div><h4 className="mb-2 text-sm font-semibold text-ink">Exceptions par produit</h4><ProductRules overview={overview} reload={reload} /></div>
    </div>
  );
}
