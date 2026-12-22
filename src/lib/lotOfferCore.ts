// Offres de lot (prix dégressif par quantité, ex. soutiens-gorge : 2 pour 4 500, 6 pour 12 500) : fonctions pures
// testées par lotOfferCore.test.mjs. Le prix réel est TOUJOURS recalculé par le serveur à la commande ;
// ceci ne sert qu'à annoncer l'offre sur la fiche produit.
export interface LotTier { qty: number; price: number }
export interface LotOffer {
  id: string; name: string; unitPrice: number; tiers: LotTier[];
  targets: { type: 'product' | 'shop' | 'category' | 'subcategory'; ref: string }[];
}

export function parseLotOffers(data: unknown): LotOffer[] {
  if (!Array.isArray(data)) return [];
  const offers: LotOffer[] = [];
  for (const row of data) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    const tiers = Array.isArray(r.tiers) ? r.tiers.flatMap((t) => {
      const x = t as Record<string, unknown>;
      return Number.isFinite(Number(x?.qty)) && Number.isFinite(Number(x?.price)) && Number(x.qty) > 0 && Number(x.price) > 0
        ? [{ qty: Math.round(Number(x.qty)), price: Math.round(Number(x.price)) }] : [];
    }).sort((a, b) => a.qty - b.qty) : [];
    const targets = Array.isArray(r.targets) ? r.targets.flatMap((t) => {
      const x = t as Record<string, unknown>;
      return typeof x?.ref === 'string' && ['product', 'shop', 'category', 'subcategory'].includes(String(x.type))
        ? [{ type: x.type as LotOffer['targets'][number]['type'], ref: x.ref }] : [];
    }) : [];
    if (typeof r.id === 'string' && Number(r.unitPrice) > 0 && tiers.length > 0) {
      offers.push({ id: r.id, name: typeof r.name === 'string' ? r.name : '', unitPrice: Math.round(Number(r.unitPrice)), tiers, targets });
    }
  }
  return offers;
}

/** L'offre vise-t-elle ce produit ? Boutique officielle seulement, au prix de référence (comme le serveur). */
export function lotOfferFor(
  product: { id: string; shopId: string; category: string; subcategory: string; price: number },
  offers: LotOffer[], shopIsOfficial: boolean,
): LotOffer | null {
  if (!shopIsOfficial) return null;
  return offers.find((o) => o.unitPrice === Math.round(product.price) && o.targets.length > 0 && o.targets.some((t) =>
    (t.type === 'product' && t.ref === product.id) || (t.type === 'shop' && t.ref === product.shopId)
    || (t.type === 'category' && t.ref === product.category) || (t.type === 'subcategory' && t.ref === `${product.category}/${product.subcategory}`))) ?? null;
}

/** Phrase d'annonce : « 2 pour 4 500 FCFA · 3 pour 7 000 FCFA · 6 pour 12 500 FCFA » (le palier d'une seule pièce est omis). */
export function lotOfferText(offer: LotOffer, formatPrice: (n: number) => string): string {
  return offer.tiers.filter((t) => t.qty > 1).map((t) => `${t.qty} pour ${formatPrice(t.price)}`).join(' · ');
}
