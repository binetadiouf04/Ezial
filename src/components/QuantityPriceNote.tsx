import { Tag } from 'lucide-react';
import { formatFCFA, type Product } from '@/data/products';
import { tiersFor, tiersText } from '@/lib/quantityPriceCore';

/** Prix de lot réglés par la vendeuse, sur la fiche produit ; suit la contenance choisie. Le serveur recalcule à la commande. */
export default function QuantityPriceNote({ product, selected }: { product: Product; selected: Record<string, string> }) {
  const all = product.quantityPrices ?? [];
  if (all.length === 0) return null;
  // Tant que la contenance n'est pas choisie, on annonce chaque lot avec la sienne.
  const scopes = [...new Set(all.filter((t) => t.option && !selected[t.option]).map((t) => `${t.option}|${t.value}`))];
  const rows = [
    ...[tiersFor(all, selected)].filter((t) => t.length > 0).map((t) => ({ label: '', text: tiersText(t, formatFCFA) })),
    ...scopes.map((s) => { const [option, value] = s.split('|'); return { label: value, text: tiersText(tiersFor(all.filter((t) => t.option === option && t.value === value), { [option]: value }), formatFCFA) }; }),
  ];
  if (rows.length === 0) return null;
  const mixed = product.variants.filter((v) => v.values.length > 1 && !all.some((t) => t.option === v.name)).map((v) => v.name.toLowerCase());
  return (
    <div className="rounded-lg border border-burgundy/20 bg-burgundy/5 p-3 text-sm text-burgundy">
      <p className="flex items-center gap-2 font-semibold"><Tag size={16} aria-hidden="true" /> Moins cher par quantité</p>
      {rows.map((r) => <p key={r.label + r.text} className="mt-1">{r.label && <span className="font-medium">{r.label} : </span>}{r.text}</p>)}
      <p className="mt-0.5 text-xs text-burgundy/75">{mixed.includes('senteur') ? 'Vous pouvez mélanger les senteurs. ' : ''}Le prix s’applique tout seul dans votre panier.</p>
    </div>
  );
}
