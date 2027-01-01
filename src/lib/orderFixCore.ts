// Admin : corriger le nom, le téléphone ou la taille d'une commande (docs/sql/admin-corriger-commande.sql). Code pur ; la base revérifie tout.
export interface CustomerDraft { firstName: string; lastName: string; phone: string }

/** Seulement ce qui a changé ; null si rien n'a changé. */
export function customerChanges(before: CustomerDraft, after: CustomerDraft): Partial<CustomerDraft> | null {
  const c: Partial<CustomerDraft> = {};
  for (const k of ['firstName', 'lastName', 'phone'] as const) if (before[k].trim() !== after[k].trim()) c[k] = after[k].trim();
  return Object.keys(c).length > 0 ? c : null;
}

/** Le choix « taille » d'un article (Taille, Pointure…), sinon le premier choix ; null si l'article n'a aucun choix. */
export function sizeOption(options: Record<string, string>): string | null {
  const keys = Object.keys(options ?? {});
  return keys.find((k) => /taille|pointure/i.test(k)) ?? keys[0] ?? null;
}

export interface VariantChoice { id: string; label: string; stock: number; current: boolean }

/** Autres tailles et couleurs du produit, l'actuelle comprise. Les ruptures restent visibles mais ne se choisissent pas. */
export function variantChoices(rows: { id: string; attributes: Record<string, string> | null; stock: number | string | null }[], selected: Record<string, string>): VariantChoice[] {
  const same = (a: Record<string, string>) => Object.keys(a).length === Object.keys(selected).length && Object.entries(a).every(([k, v]) => selected[k] === v);
  return rows.map((r) => ({ id: r.id, label: Object.values(r.attributes ?? {}).join(' · ') || 'Unique', stock: Number(r.stock) || 0, current: same(r.attributes ?? {}) }));
}

/** Rappel après un changement d'article : la boutique ou le fournisseur prépare le sac. */
export function warnAfterItemChange(supplier: string | null, driverNotified: boolean): string {
  return `${supplier ? `Appelez ${supplier} pour changer l’article.` : 'La boutique est prévenue.'}${driverNotified ? ' Le livreur est prévenu.' : ''}`;
}
