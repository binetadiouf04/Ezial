// « Prix par quantité » réglé par la vendeuse (ex. huiles 3 ml : 3 pour 2 500, 12 pour 9 500, senteurs mélangées).
// Code pur, testé par quantityPriceCore.test.mjs. Le serveur refait EXACTEMENT ce calcul à la commande
// (docs/sql/prix-par-quantite.sql) : toute règle changée ici doit l'être là-bas.
export interface QuantityTier {
  /** Réservé à une option (« Volume » = « 3 ml ») ; absent : tout l'article. */
  option?: string; value?: string;
  qty: number; price: number;
}
export interface QuantityLine { productId: string; variants: Record<string, string>; unitPrice: number; quantity: number; tiers?: QuantityTier[] }

export const MAX_TIERS = 12;
export const MAX_TIER_QTY = 1000;
/** Au-delà, pas de prix de lot calculé (même plafond côté serveur). */
export const MAX_GROUP_UNITS = 2000;

const validInt = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max;

export function parseQuantityPrices(raw: unknown): QuantityTier[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((r): QuantityTier[] => {
    if (!r || typeof r !== 'object') return [];
    const t = r as Record<string, unknown>;
    const qty = Number(t.qty); const price = Number(t.price);
    if (!validInt(qty, 2, MAX_TIER_QTY) || !validInt(price, 1, 100_000_000)) return [];
    const scoped = typeof t.option === 'string' && typeof t.value === 'string' && t.option && t.value;
    return [scoped ? { option: t.option as string, value: t.value as string, qty, price } : { qty, price }];
  }).slice(0, MAX_TIERS);
}

/** Prix de lot valables pour une option choisie, du plus petit au plus grand lot. */
export function tiersFor(tiers: QuantityTier[] | undefined, variants: Record<string, string>): { qty: number; price: number }[] {
  return (tiers ?? []).filter((t) => !t.option || variants[t.option] === t.value)
    .map(({ qty, price }) => ({ qty, price })).sort((a, b) => a.qty - b.qty || a.price - b.price);
}

/** Meilleur prix pour n pièces : combinaison la moins chère de lots et de pièces seules. Jamais plus cher qu'à l'unité. */
export function bestTotal(n: number, unitPrice: number, tiers: { qty: number; price: number }[]): number {
  if (n > MAX_GROUP_UNITS) return n * unitPrice;
  const cost = [0];
  for (let i = 1; i <= n; i += 1) {
    let best = cost[i - 1] + unitPrice;
    for (const t of tiers) if (t.qty <= i) best = Math.min(best, cost[i - t.qty] + t.price);
    cost.push(best);
  }
  return cost[n];
}

/**
 * Remise de lot de chaque ligne du panier. Les lignes d'un même article, au même prix et aux mêmes lots,
 * comptent ensemble : 12 huiles de 6 senteurs différentes font bien une douzaine.
 */
export function quantityDiscounts(lines: QuantityLine[]): number[] {
  const out = lines.map(() => 0);
  const groups = new Map<string, { indexes: number[]; tiers: { qty: number; price: number }[] }>();
  lines.forEach((l, i) => {
    const tiers = tiersFor(l.tiers, l.variants);
    if (tiers.length === 0 || !Number.isInteger(l.quantity) || l.quantity <= 0 || !(l.unitPrice > 0)) return;
    const key = JSON.stringify([l.productId, l.unitPrice, tiers]);
    const g = groups.get(key) ?? { indexes: [], tiers };
    g.indexes.push(i);
    groups.set(key, g);
  });
  for (const { indexes, tiers } of groups.values()) {
    const unit = lines[indexes[0]].unitPrice;
    const n = indexes.reduce((s, i) => s + lines[i].quantity, 0);
    const total = n * unit - bestTotal(n, unit, tiers);
    if (total <= 0) continue;
    // Répartie selon les quantités ; la dernière ligne prend le reste, pour tomber juste au franc près.
    let left = total;
    indexes.forEach((i, k) => {
      const part = k === indexes.length - 1 ? left : Math.floor((total * lines[i].quantity) / n);
      out[i] = part;
      left -= part;
    });
  }
  return out;
}

/** « 3 pour 2 500 FCFA · 12 pour 9 500 FCFA ». */
export function tiersText(tiers: { qty: number; price: number }[], formatPrice: (n: number) => string): string {
  return tiers.map((t) => `${t.qty} pour ${formatPrice(t.price)}`).join(' · ');
}

/** Ligne saisie par la vendeuse. */
export interface TierDraft { key: string; value: string; qty: string; price: string }

/** Ce qui bloque l'enregistrement, en une phrase ; null si tout est bon. `unitPrice` : prix d'une pièce pour cette option (le plus bas). */
export function tierDraftError(d: TierDraft, unitPrice: number): string | null {
  const qty = Number(d.qty); const price = Number(d.price);
  if (!d.qty.trim() && !d.price.trim()) return null;
  if (!validInt(qty, 2, MAX_TIER_QTY)) return 'Nombre de pièces : 2 au minimum.';
  if (!validInt(price, 1, 100_000_000)) return `Indiquez le prix pour ${qty} pièces.`;
  if (unitPrice > 0 && price >= unitPrice * qty) return `${qty} pièces à l’unité coûtent déjà ${unitPrice * qty} FCFA : le prix du lot doit être plus bas.`;
  if (unitPrice > 0 && price < unitPrice) return `Le prix pour ${qty} pièces est plus bas que celui d’une seule. Écrivez le prix du lot entier.`;
  return null;
}

/** Lignes saisies → valeur enregistrée (lignes vides ou incomplètes ignorées, doublons : le dernier compte). */
export function tiersFromDrafts(drafts: TierDraft[], option: string | null, values: string[]): QuantityTier[] {
  const byKey = new Map<string, QuantityTier>();
  for (const d of drafts) {
    const scoped = option !== null && d.value !== '';
    if (scoped && !values.includes(d.value)) continue;
    const [tier] = parseQuantityPrices([{ qty: Number(d.qty), price: Number(d.price), ...(scoped ? { option, value: d.value } : {}) }]);
    if (tier) byKey.set(`${tier.value ?? ''}|${tier.qty}`, tier);
  }
  return [...byKey.values()].slice(0, MAX_TIERS);
}
