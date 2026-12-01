import { useState } from 'react';
import { Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import type { AdminOverview } from '@/lib/supabaseInternational';
import { categories } from '@/data/categories';
import { formatGrams, parseNumberField, parsePackagingRows, type PackagingRow } from '@/lib/adminInternationalCore';
import { ErrorNote, Field, SuccessNote, btnSm, btnSmPrimary, inputSm } from './ui';
import { useIntlSave } from './useIntlSave';

// Réglages › Poids : estimation du poids d'une commande (poids réel produit > contenance > type > sous-catégorie >
// catégorie > valeur par défaut) + emballage Ezial. Les commandes passées gardent le poids estimé à la commande.

type Reload = () => Promise<void>;

const catLabel = (id: string) => categories.find((c) => c.id === id)?.label ?? id;
const subLabel = (cat: string, sub: string) => (sub ? categories.find((c) => c.id === cat)?.subcategories.find((s) => s.id === sub)?.label ?? sub : '');

function CategorySelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <select className={inputSm} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Choisir…</option>
      {categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
    </select>
  );
}

function SubcategorySelect({ category, value, onChange }: { category: string; value: string; onChange: (v: string) => void }) {
  const subs = categories.find((c) => c.id === category)?.subcategories ?? [];
  return (
    <select className={inputSm} value={value} onChange={(e) => onChange(e.target.value)} disabled={subs.length === 0}>
      <option value="">Toute la catégorie</option>
      {subs.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
    </select>
  );
}

function DefaultsAndPackaging({ overview, reload }: { overview: AdminOverview; reload: Reload }) {
  const s = useIntlSave(reload);
  const [def, setDef] = useState(String(overview.weights.defaultItemG || ''));
  const [rows, setRows] = useState<PackagingRow[]>(overview.weights.packaging.map((p) => ({ name: p.name, weightG: String(p.weightG), maxContentG: p.maxContentG === null ? '' : String(p.maxContentG) })));
  const submit = () => {
    const d = parseNumberField(def, { label: 'Poids par défaut', min: 1, max: 50000, integer: true, required: true });
    if (!d.ok) return s.fail(d.error);
    const p = parsePackagingRows(rows);
    if (!p.ok) return s.fail(p.error);
    void s.save('weights', { defaultItemG: d.value, packaging: p.value }, 'Poids par défaut et emballages enregistrés.');
  };
  return (
    <div className="space-y-3">
      <Field label="Poids par défaut d’un article (g)" hint="Utilisé quand aucune règle ne s’applique"><input className={`${inputSm} w-32`} inputMode="numeric" value={def} onChange={(e) => setDef(e.target.value)} /></Field>
      <div className="space-y-2">
        <p className="text-xs text-ink/60">Formats d’emballage Ezial : le plus petit format dont le contenu maximum convient est ajouté au poids (vide = sans limite).</p>
        {rows.map((r, i) => (
          <div key={i} className="flex items-end gap-2">
            <Field label="Nom" className="flex-[2]"><input className={inputSm} value={r.name} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} /></Field>
            <Field label="Poids (g)" className="flex-1"><input className={inputSm} inputMode="numeric" value={r.weightG} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, weightG: e.target.value } : x)))} /></Field>
            <Field label="Contenu max (g)" className="flex-1"><input className={inputSm} inputMode="numeric" value={r.maxContentG} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, maxContentG: e.target.value } : x)))} /></Field>
            <button type="button" className="mb-1 rounded-full p-2 text-ink/45 hover:bg-ink/5" aria-label="Supprimer ce format" onClick={() => setRows(rows.filter((_, j) => j !== i))}><Trash2 size={15} /></button>
          </div>
        ))}
        <button type="button" className={btnSm} onClick={() => setRows([...rows, { name: '', weightG: '', maxContentG: '' }])}><Plus size={14} /> Ajouter un format</button>
      </div>
      <button className={btnSmPrimary} disabled={s.busy} onClick={submit}>{s.busy && <Loader2 size={14} className="animate-spin" />} Enregistrer</button>
      <ErrorNote message={s.error} /><SuccessNote message={s.done} />
    </div>
  );
}

const emptyRule = { category: '', subcategory: '', keyword: '', weightG: '', label: '' };

function WeightRules({ overview, reload }: { overview: AdminOverview; reload: Reload }) {
  const s = useIntlSave(reload);
  const [f, setF] = useState(emptyRule);
  const submit = async () => {
    if (!f.category) return s.fail('Choisissez une catégorie.');
    const w = parseNumberField(f.weightG, { label: 'Poids', min: 1, max: 50000, integer: true, required: true });
    if (!w.ok) return s.fail(w.error);
    if (await s.save('weight_rule', { category: f.category, subcategory: f.subcategory, keyword: f.keyword.trim(), weightG: w.value, label: f.label.trim() }, 'Règle de poids enregistrée.')) setF(emptyRule);
  };
  const remove = (id: string, label: string) => { if (window.confirm(`Supprimer la règle « ${label} » ?`)) void s.save('weight_rule', { id, delete: true }, 'Règle supprimée.'); };
  return (
    <div className="space-y-3">
      <p className="text-xs text-ink/60">Le mot-clé est cherché dans le type de produit et le nom (sans accents) ; la règle la plus précise l’emporte. Même catégorie, sous-catégorie et mot-clé = modification.</p>
      <ul className="divide-y divide-line rounded-lg border border-line text-sm">
        {overview.weightRules.map((r) => (
          <li key={r.id} className="flex items-center justify-between gap-2 px-3 py-2">
            <span className="min-w-0">
              <span className="font-medium text-ink">{r.label}</span> · {formatGrams(r.weightG)}
              <span className="block text-xs text-ink/50">{catLabel(r.category)}{r.subcategory ? ` › ${subLabel(r.category, r.subcategory)}` : ''}{r.keyword ? ` · mot-clé « ${r.keyword} »` : ''}</span>
            </span>
            <span className="flex flex-shrink-0 gap-1">
              <button className="rounded-full p-2 text-ink/45 hover:bg-ink/5" aria-label={`Modifier ${r.label}`} onClick={() => setF({ category: r.category, subcategory: r.subcategory, keyword: r.keyword, weightG: String(r.weightG), label: r.label })}><Pencil size={14} /></button>
              <button className="rounded-full p-2 text-ink/45 hover:bg-ink/5" aria-label={`Supprimer ${r.label}`} onClick={() => remove(r.id, r.label)}><Trash2 size={14} /></button>
            </span>
          </li>
        ))}
        {overview.weightRules.length === 0 && <li className="px-3 py-2 text-ink/45">Aucune règle.</li>}
      </ul>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <Field label="Catégorie"><CategorySelect value={f.category} onChange={(v) => setF({ ...f, category: v, subcategory: '' })} /></Field>
        <Field label="Sous-catégorie"><SubcategorySelect category={f.category} value={f.subcategory} onChange={(v) => setF({ ...f, subcategory: v })} /></Field>
        <Field label="Mot-clé (facultatif)"><input className={inputSm} value={f.keyword} onChange={(e) => setF({ ...f, keyword: e.target.value })} placeholder="ex. robe longue" /></Field>
        <Field label="Poids (g)"><input className={inputSm} inputMode="numeric" value={f.weightG} onChange={(e) => setF({ ...f, weightG: e.target.value })} /></Field>
        <Field label="Libellé"><input className={inputSm} value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder="ex. Robe longue" /></Field>
      </div>
      <button className={btnSmPrimary} disabled={s.busy} onClick={() => void submit()}>{s.busy && <Loader2 size={14} className="animate-spin" />} Enregistrer la règle</button>
      <ErrorNote message={s.error} /><SuccessNote message={s.done} />
    </div>
  );
}

const emptyVolume = { category: '', keyword: '', ml: '', weightG: '', label: '' };

function VolumeRules({ overview, reload }: { overview: AdminOverview; reload: Reload }) {
  const s = useIntlSave(reload);
  const [f, setF] = useState(emptyVolume);
  const submit = async () => {
    if (!f.category) return s.fail('Choisissez une catégorie.');
    const ml = parseNumberField(f.ml, { label: 'Contenance', min: 1, max: 100000, integer: true, required: true });
    if (!ml.ok) return s.fail(ml.error);
    const w = parseNumberField(f.weightG, { label: 'Poids', min: 1, max: 50000, integer: true, required: true });
    if (!w.ok) return s.fail(w.error);
    if (await s.save('volume_rule', { category: f.category, keyword: f.keyword.trim(), ml: ml.value, weightG: w.value, label: f.label.trim() }, 'Règle de contenance enregistrée.')) setF(emptyVolume);
  };
  const remove = (id: string, label: string) => { if (window.confirm(`Supprimer « ${label} » ?`)) void s.save('volume_rule', { id, delete: true }, 'Règle supprimée.'); };
  return (
    <div className="space-y-3">
      <p className="text-xs text-ink/60">Poids selon la contenance (« 100 ml », « 1 L ») : interpolé entre les points d’une même série (catégorie + mot-clé), contenant et emballage compris.</p>
      <ul className="divide-y divide-line rounded-lg border border-line text-sm">
        {overview.volumeRules.map((r) => (
          <li key={r.id} className="flex items-center justify-between gap-2 px-3 py-2">
            <span className="min-w-0">
              <span className="font-medium text-ink">{r.label}</span> · {r.ml} ml → {formatGrams(r.weightG)}
              <span className="block text-xs text-ink/50">{catLabel(r.category)}{r.keyword ? ` · mot-clé « ${r.keyword} »` : ''}</span>
            </span>
            <span className="flex flex-shrink-0 gap-1">
              <button className="rounded-full p-2 text-ink/45 hover:bg-ink/5" aria-label={`Modifier ${r.label}`} onClick={() => setF({ category: r.category, keyword: r.keyword, ml: String(r.ml), weightG: String(r.weightG), label: r.label })}><Pencil size={14} /></button>
              <button className="rounded-full p-2 text-ink/45 hover:bg-ink/5" aria-label={`Supprimer ${r.label}`} onClick={() => remove(r.id, r.label)}><Trash2 size={14} /></button>
            </span>
          </li>
        ))}
        {overview.volumeRules.length === 0 && <li className="px-3 py-2 text-ink/45">Aucune règle.</li>}
      </ul>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <Field label="Catégorie"><CategorySelect value={f.category} onChange={(v) => setF({ ...f, category: v })} /></Field>
        <Field label="Mot-clé (facultatif)"><input className={inputSm} value={f.keyword} onChange={(e) => setF({ ...f, keyword: e.target.value })} placeholder="ex. brume" /></Field>
        <Field label="Contenance (ml)"><input className={inputSm} inputMode="numeric" value={f.ml} onChange={(e) => setF({ ...f, ml: e.target.value })} /></Field>
        <Field label="Poids (g)"><input className={inputSm} inputMode="numeric" value={f.weightG} onChange={(e) => setF({ ...f, weightG: e.target.value })} /></Field>
        <Field label="Libellé"><input className={inputSm} value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder="ex. Parfum 50 ml" /></Field>
      </div>
      <button className={btnSmPrimary} disabled={s.busy} onClick={() => void submit()}>{s.busy && <Loader2 size={14} className="animate-spin" />} Enregistrer la règle</button>
      <ErrorNote message={s.error} /><SuccessNote message={s.done} />
    </div>
  );
}

function ProductWeights({ overview, reload }: { overview: AdminOverview; reload: Reload }) {
  const s = useIntlSave(reload);
  const [reference, setReference] = useState('');
  const [weight, setWeight] = useState('');
  const submit = async () => {
    if (!reference.trim()) return s.fail('Saisissez la référence du produit.');
    const w = parseNumberField(weight, { label: 'Poids réel', min: 1, max: 50000, integer: true, required: true });
    if (!w.ok) return s.fail(w.error);
    if (await s.save('product_weight', { reference: reference.trim(), weightG: w.value }, 'Poids réel du produit enregistré.')) { setReference(''); setWeight(''); }
  };
  const remove = (productId: string, variantId: string | null, name: string) => {
    if (window.confirm(`Retirer le poids réel de « ${name} » ? L’estimation automatique reprend.`)) void s.save('product_weight', { productId, variantId: variantId ?? '', weightG: '' }, 'Poids réel retiré.');
  };
  return (
    <div className="space-y-3">
      <p className="text-xs text-ink/60">Le poids réel d’un produit (pesé, emballage du vendeur compris) remplace toute estimation pour les nouvelles commandes.</p>
      <ul className="divide-y divide-line rounded-lg border border-line text-sm">
        {overview.productWeights.map((r) => (
          <li key={r.id} className="flex items-center justify-between gap-2 px-3 py-2">
            <span className="min-w-0"><span className="font-medium text-ink">{r.name}</span> · {formatGrams(r.weightG)}<span className="block text-xs text-ink/50">Réf. {r.reference ?? '—'}{r.variantId ? ' · variante' : ''}</span></span>
            <button className="flex-shrink-0 rounded-full p-2 text-ink/45 hover:bg-ink/5" aria-label={`Retirer le poids de ${r.name}`} onClick={() => remove(r.productId, r.variantId, r.name)}><Trash2 size={14} /></button>
          </li>
        ))}
        {overview.productWeights.length === 0 && <li className="px-3 py-2 text-ink/45">Aucun poids réel renseigné.</li>}
      </ul>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Référence produit"><input className={`${inputSm} w-44`} value={reference} onChange={(e) => setReference(e.target.value)} autoCapitalize="characters" /></Field>
        <Field label="Poids réel (g)"><input className={`${inputSm} w-28`} inputMode="numeric" value={weight} onChange={(e) => setWeight(e.target.value)} /></Field>
        <button className={btnSmPrimary} disabled={s.busy} onClick={() => void submit()}>{s.busy && <Loader2 size={14} className="animate-spin" />} Enregistrer</button>
      </div>
      <ErrorNote message={s.error} /><SuccessNote message={s.done} />
    </div>
  );
}

export default function SettingsWeights({ overview, reload }: { overview: AdminOverview; reload: Reload }) {
  return (
    <div className="space-y-6">
      <div><h4 className="mb-2 text-sm font-semibold text-ink">Poids par défaut et emballages</h4><DefaultsAndPackaging overview={overview} reload={reload} /></div>
      <div><h4 className="mb-2 text-sm font-semibold text-ink">Poids standards par type de produit</h4><WeightRules overview={overview} reload={reload} /></div>
      <div><h4 className="mb-2 text-sm font-semibold text-ink">Règles de contenance</h4><VolumeRules overview={overview} reload={reload} /></div>
      <div><h4 className="mb-2 text-sm font-semibold text-ink">Poids réels par produit</h4><ProductWeights overview={overview} reload={reload} /></div>
    </div>
  );
}
