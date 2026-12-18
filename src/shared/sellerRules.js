// Règles de vente et d'hygiène des boutiques (demande de la propriétaire,
// 10 déc. 2026). Une seule source pour la page publique (conditions
// générales, section ci-dessous), pour la fenêtre d'acceptation d'Ezial Pro
// et pour la version acceptée en base.
//
// SELLER_RULES_VERSION doit rester identique à ezial_private.seller_rules_version()
// (docs/sql/regles-vendeurs-acceptation.sql). Changer la version oblige
// toutes les boutiques à accepter de nouveau.

export const SELLER_RULES_VERSION = '2026-12-10';
export const SELLER_RULES_UPDATED = '10 décembre 2026';

export const SELLER_RULES_HEADING = 'Vendeurs : règles de vente et d’hygiène';
// Ancre de la section (slugify du titre, src/shared/markdown.js).
export const SELLER_RULES_SECTION = 'vendeurs-regles-de-vente-et-d-hygiene';
export const SELLER_RULES_HREF = `/info/conditions-generales/?section=${SELLER_RULES_SECTION}`;

// Résumé affiché dans la fenêtre d'Ezial Pro : le texte complet fait foi.
export const SELLER_RULES_SUMMARY = [
  'Contrefaçons interdites pour les parfums et les cosmétiques : aucune copie d’une marque connue.',
  'Hygiène : parfums et cosmétiques neufs, non ouverts et non périmés ; lingerie jamais portée.',
  'Produits conformes à la description et aux photos.',
  'Stock réel : pas de précommande ni de produit « sur commande ».',
  'Parfum ou cosmétique contrefait signalé : retiré de la vente. En cas de récidive, la boutique peut être suspendue.',
];

export const SELLER_RULES_MARKDOWN = `## ${SELLER_RULES_HEADING}

Toute boutique qui vend sur Ezial accepte ces règles depuis son espace Ezial Pro. Elles protègent les acheteurs et assurent une concurrence loyale entre boutiques.

### Les contrefaçons sont-elles autorisées ?

Cela dépend du produit. Les contrefaçons sont interdites pour les parfums et les produits cosmétiques. Sont interdits :

- les copies de parfums ou de cosmétiques de marques connues ;
- les parfums et cosmétiques « inspirés de » vendus sous le nom ou le logo d’une marque ;
- les faux emballages, flacons ou étiquettes imitant une marque.

Pour les autres catégories (par exemple les sacs), cette interdiction ne s’applique pas.

Ezial peut retirer de la vente un parfum ou un cosmétique signalé comme contrefaçon. En cas de récidive, la boutique peut être suspendue.

### Règles de vente

- La description, les photos et le prix correspondent au produit livré.
- Le stock indiqué est réel : pas de précommande ni de produit « sur commande ».
- Les bijoux en or véritable ne sont pas autorisés.

### Règles d’hygiène

- Parfums, cosmétiques et soins : neufs, dans leur emballage d’origine, non ouverts et non périmés.
- Lingerie : neuve et jamais portée.`;
