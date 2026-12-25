// Équipe d'Ezial Boutique : pages accordables et règles d'affichage (sans réseau), testées par shopTeamCore.test.mjs.
// La base (docs/sql/equipe-boutique.sql) revérifie chaque accès ; ce fichier ne fait que masquer ce qui serait refusé.

export type TeamSection = 'commandes' | 'produits' | 'reclamations' | 'avis' | 'finances';

export const TEAM_SECTIONS: { key: TeamSection; label: string; hint: string }[] = [
  { key: 'commandes', label: 'Commandes', hint: 'Voir et préparer. Jamais le nom, le téléphone ni les prix.' },
  { key: 'produits', label: 'Produits', hint: 'Ajouter, modifier, supprimer. Voit aussi les prix d’achat.' },
  { key: 'reclamations', label: 'Réclamations', hint: 'Lire et répondre.' },
  { key: 'avis', label: 'Avis', hint: 'Lire.' },
  { key: 'finances', label: 'Finances', hint: 'Voir les ventes. Sans modifier.' },
];

const KEYS = TEAM_SECTIONS.map((s) => s.key);

export function cleanSections(value: unknown): TeamSection[] {
  return Array.isArray(value) ? KEYS.filter((k) => value.includes(k)) : [];
}

/** null = propriétaire (tout voir). Un membre n'ouvre que l'accueil et ses pages ; « produits/selection » reste à la propriétaire. */
export function canOpenSellerRoute(route: string, sections: TeamSection[] | null): boolean {
  const clean = route.split('?')[0];
  if (sections === null || clean === '/seller') return true;
  if (clean === '/seller/produits/selection') return false;
  const page = /^\/seller\/([^/]+)/.exec(clean)?.[1];
  return !!page && (sections as string[]).includes(page);
}

export interface TeamChoice { sections: TeamSection[]; allSuppliers: boolean; supplierIds: string[]; noSupplierItems: boolean }

/** Première chose à corriger avant d'enregistrer, sinon null. */
export function teamChoiceError(c: TeamChoice): string | null {
  if (c.sections.length === 0) return 'Choisissez au moins une page.';
  if (c.sections.includes('commandes') && !c.allSuppliers && c.supplierIds.length === 0 && !c.noSupplierItems) return 'Choisissez au moins un fournisseur.';
  return null;
}

/** « Commandes (Dame Golden, Dg Fashion) · Avis » */
export function teamChoiceSummary(c: TeamChoice, supplierNames: Map<string, string>): string {
  return TEAM_SECTIONS.filter((s) => c.sections.includes(s.key)).map((s) => {
    if (s.key !== 'commandes') return s.label;
    if (c.allSuppliers) return 'Commandes (tous les fournisseurs)';
    const names = c.supplierIds.map((id) => supplierNames.get(id) ?? 'fournisseur retiré');
    if (c.noSupplierItems) names.push('sans fournisseur');
    return `Commandes (${names.join(', ')})`;
  }).join(' · ');
}
