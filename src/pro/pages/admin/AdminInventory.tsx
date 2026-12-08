import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Download, Loader2, RefreshCw, Search } from 'lucide-react';
import { formatFCFA } from '../../data';
import { fetchInventory, savePurchaseCost } from '@/lib/supabaseInventory';
import { inventoryCsv, inventoryLine, inventorySummary, parseCostInput, CATEGORY_LABELS, type InventoryLine } from '@/shared/inventoryCore.js';

// Ezial Admin › Inventaire Ezial Boutique : toujours à jour (lu en base à chaque ouverture et sur « Actualiser »).
// Mêmes colonnes que le tableau de l'inventaire. Prix d'achat : prix fournisseur (modifiable dans Fournisseurs)
// ou saisi ici pour les produits sans fournisseur.

type Sort = 'category' | 'margin' | 'profit' | 'sold' | 'stock';
const SORT_LABELS: Record<Sort, string> = { category: 'Catégorie', margin: 'Marge la plus faible', profit: 'Bénéfice réalisé', sold: 'Ventes', stock: 'Stock' };

const pct = (m: number | null) => (m === null ? '—' : `${Math.round(m * 100)} %`);
const money = (n: number | null) => (n === null ? '—' : formatFCFA(n));

function CostCell({ line, onSaved }: { line: InventoryLine; onSaved: () => void }) {
  const [text, setText] = useState(line.ownCost === null ? '' : String(line.ownCost));
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [error, setError] = useState('');
  useEffect(() => { setText(line.ownCost === null ? '' : String(line.ownCost)); }, [line.ownCost]);

  if (!line.costEditable) {
    return (
      <span className="whitespace-nowrap" title="Prix fournisseur : modifiable dans Fournisseurs">
        {money(line.purchaseCost)}{line.purchaseCost !== null && <span className="ml-1 text-[11px] text-ink/45">fournisseur</span>}
      </span>
    );
  }
  const save = async () => {
    const parsed = parseCostInput(text);
    if (!parsed.ok) { setState('error'); setError('Montant entier en FCFA.'); return; }
    if (parsed.value === line.ownCost) return;
    setState('saving'); setError('');
    const res = await savePurchaseCost(line.id, parsed.value);
    if (res.error) { setState('error'); setError(res.error); return; }
    setState('saved'); onSaved();
  };
  return (
    <div className="min-w-[7.5rem]">
      <input
        id={`cost-${line.id}`}
        inputMode="numeric"
        aria-label={`Prix d’achat de ${line.name}`}
        className={`w-28 rounded-md border px-2 py-1 text-right text-sm ${state === 'error' ? 'border-burgundy' : 'border-ink/20'} ${text === '' ? 'bg-amber-50' : 'bg-white'}`}
        placeholder="À saisir"
        value={text}
        onChange={(e) => { setText(e.target.value); setState('idle'); }}
        onBlur={() => { void save(); }}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
      />
      {state === 'saving' && <p className="mt-0.5 text-[11px] text-ink/50">Enregistrement…</p>}
      {state === 'saved' && <p className="mt-0.5 text-[11px] text-emerald-700">Enregistré</p>}
      {state === 'error' && <p className="mt-0.5 text-[11px] text-burgundy">{error}</p>}
    </div>
  );
}

export default function AdminInventory() {
  const [lines, setLines] = useState<InventoryLine[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [missingOnly, setMissingOnly] = useState(false);
  const [sort, setSort] = useState<Sort>('category');

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetchInventory();
    setLines(res.rows.map(inventoryLine)); setError(res.error ?? ''); setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const summary = useMemo(() => inventorySummary(lines), [lines]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = lines.filter((l) => (!category || l.category === category)
      && (!missingOnly || l.purchaseCost === null)
      && (!q || l.name.toLowerCase().includes(q) || (l.reference ?? '').toLowerCase().includes(q) || (l.supplier ?? '').toLowerCase().includes(q)));
    const byNull = (a: number | null, b: number | null, dir: 1 | -1) => (a === null ? 1 : b === null ? -1 : (a - b) * dir);
    if (sort === 'margin') list.sort((a, b) => byNull(a.margin, b.margin, 1));
    else if (sort === 'profit') list.sort((a, b) => byNull(a.realizedProfit, b.realizedProfit, -1));
    else if (sort === 'sold') list.sort((a, b) => b.sold - a.sold);
    else if (sort === 'stock') list.sort((a, b) => Number(b.stock) - Number(a.stock));
    return list;
  }, [lines, query, category, missingOnly, sort]);

  const download = () => {
    const blob = new Blob([inventoryCsv(shown)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `inventaire-ezial-boutique-${new Date().toLocaleDateString('fr-CA')}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const categories = [...new Set(lines.map((l) => l.category))];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ink">Inventaire Ezial Boutique</h1>
          <p className="mt-1 text-sm text-ink/60">Toujours à jour : produits, promotions, stock et ventes sont lus directement sur le site.</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => { void load(); }} className="btn-outline inline-flex items-center gap-1.5 text-sm" disabled={loading}>
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} /> Actualiser
          </button>
          <button type="button" onClick={download} className="btn-primary inline-flex items-center gap-1.5 text-sm" disabled={lines.length === 0}>
            <Download size={15} /> Exporter (Excel)
          </button>
        </div>
      </div>

      {error && <p className="flex items-start gap-1.5 rounded-lg bg-burgundy/5 p-3 text-sm text-burgundy"><AlertCircle size={15} className="mt-0.5 flex-shrink-0" /> {error}</p>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="card p-4"><p className="text-xs text-ink/55">Produits</p><p className="mt-1 font-display text-xl font-semibold text-ink">{summary.count}</p></div>
        <button type="button" onClick={() => setMissingOnly((v) => !v)} className={`card p-4 text-left ${missingOnly ? 'ring-2 ring-burgundy/40' : ''}`}>
          <p className="text-xs text-ink/55">Prix d’achat à saisir</p>
          <p className="mt-1 font-display text-xl font-semibold text-ink">{summary.missingCost}</p>
          <p className="mt-1 text-xs text-ink/45">{missingOnly ? 'Afficher tout' : 'Voir seulement ceux-là'}</p>
        </button>
        <div className="card p-4"><p className="text-xs text-ink/55">Unités vendues</p><p className="mt-1 font-display text-xl font-semibold text-ink">{summary.unitsSold}</p></div>
        <div className="card p-4"><p className="text-xs text-ink/55">Bénéfice réalisé</p><p className="mt-1 font-display text-xl font-semibold text-ink">{formatFCFA(summary.realizedProfit)}</p>
          {summary.lowMargin > 0 && <p className="mt-1 text-xs text-amber-800">{summary.lowMargin} produit(s) à moins de 15 % de marge</p>}</div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-[14rem] flex-1">
          <Search size={15} className="absolute left-2.5 top-2.5 text-ink/40" aria-hidden="true" />
          <input id="inventory-search" className="w-full rounded-lg border border-ink/20 py-2 pl-8 pr-3 text-sm" placeholder="Produit, référence ou fournisseur" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <select id="inventory-category" className="rounded-lg border border-ink/20 px-3 py-2 text-sm" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">Toutes les catégories</option>
          {categories.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c] ?? c}</option>)}
        </select>
        <select id="inventory-sort" className="rounded-lg border border-ink/20 px-3 py-2 text-sm" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
          {(Object.keys(SORT_LABELS) as Sort[]).map((s) => <option key={s} value={s}>Trier : {SORT_LABELS[s]}</option>)}
        </select>
      </div>

      {loading && lines.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-ink/60"><Loader2 size={16} className="animate-spin" /> Chargement de l’inventaire…</p>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[1100px] text-sm">
            <thead className="bg-cream text-left text-xs text-ink/60">
              <tr>
                <th className="px-3 py-2">Référence</th><th className="px-3 py-2">Produit</th><th className="px-3 py-2">Catégorie</th>
                <th className="px-3 py-2 text-right">Prix de base</th><th className="px-3 py-2 text-right">Prix promo</th><th className="px-3 py-2">Promotion</th>
                <th className="px-3 py-2 text-right">Prix de vente actuel</th><th className="px-3 py-2">Fournisseur</th><th className="px-3 py-2 text-right">Prix d’achat</th>
                <th className="px-3 py-2 text-right">Bénéfice / unité</th><th className="px-3 py-2 text-right">Marge</th><th className="px-3 py-2 text-right">Stock</th>
                <th className="px-3 py-2 text-right">Ventes</th><th className="px-3 py-2 text-right">Bénéfice réalisé</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((l) => (
                <tr key={l.id} className="border-t border-ink/10 align-top">
                  <td className="whitespace-nowrap px-3 py-2 text-xs text-ink/60">{l.reference ?? '—'}</td>
                  <td className="px-3 py-2 font-medium text-ink">{l.name}{l.status !== 'active' && <span className="ml-1.5 rounded bg-ink/5 px-1.5 py-0.5 text-[11px] font-normal text-ink/55">hors ligne</span>}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-ink/70">{l.categoryLabel}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatFCFA(l.basePrice)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{money(l.promoPrice)}</td>
                  <td className={`px-3 py-2 text-xs ${l.promoState === 'ended' ? 'text-amber-800' : 'text-ink/65'}`}>{l.promoText}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-medium tabular-nums">{formatFCFA(l.salePrice)}</td>
                  <td className="px-3 py-2 text-ink/70">{l.supplier ?? '—'}</td>
                  <td className="px-3 py-2 text-right tabular-nums"><CostCell line={l} onSaved={() => { void load(); }} /></td>
                  <td className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${l.unitProfit !== null && l.unitProfit < 0 ? 'text-burgundy' : ''}`}>{money(l.unitProfit)}</td>
                  <td className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${l.margin !== null && l.margin < 0.15 ? 'font-medium text-amber-800' : ''}`}>{pct(l.margin)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{Number(l.stock)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{l.sold}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{money(l.realizedProfit)}</td>
                </tr>
              ))}
              {shown.length === 0 && <tr><td colSpan={14} className="px-3 py-6 text-center text-ink/55">Aucun produit ne correspond.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-ink/50">Bénéfice net = prix de vente actuel − prix d’achat (Ezial Boutique ne paie pas de commission), hors livraison, frais de paiement et emballage. Ventes : unités des commandes non annulées. Les prix fournisseurs se modifient dans Fournisseurs.</p>
    </div>
  );
}
