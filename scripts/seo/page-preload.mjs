// Vitesse : chaque page statique annonce au navigateur le code de SA page (fiche, boutique, catégorie…), chargé en même
// temps que le code principal au lieu d'être demandé après lui (un aller-retour réseau de moins, sensible sur téléphone).
// Sans fichier trouvé, rien n'est ajouté : la page fonctionne exactement comme avant.

const PAGE_OF_PATH = [
  [/^\/produit\//, 'ProductPage'],
  [/^\/boutique\//, 'ShopPage'],
  [/^\/boutiques\//, 'ShopsPage'],
  [/^\/categorie\//, 'CategoryPage'],
  [/^\/collection\//, 'CollectionPage'],
  [/^\/blog\/categorie\//, 'BlogCategoryPage'],
  [/^\/blog\/index\.html$/, 'BlogIndexPage'],
  [/^\/blog\//, 'BlogPostPage'],
];

export function pageNameFor(path) {
  return PAGE_OF_PATH.find(([pattern]) => pattern.test(path))?.[1] ?? null;
}

/** Fichiers JS à précharger pour une page : le sien et ceux qu'il importe directement, sans le code principal. */
export function chunksFor(pageName, files, readChunk) {
  const own = files.find((f) => new RegExp(`^${pageName}-[\\w-]{8}\\.js$`).test(f));
  if (!own) return [];
  const seen = new Set([own]);
  const queue = [own];
  while (queue.length > 0) {
    const code = readChunk(queue.shift());
    for (const [, name] of code.matchAll(/(?:from|import)\s*["']\.\/([\w.-]+\.js)["']/g)) {
      if (seen.has(name) || /^index-/.test(name) || !files.includes(name)) continue;
      seen.add(name);
      queue.push(name);
    }
  }
  return [...seen];
}

export function addPreloads(html, chunks) {
  if (chunks.length === 0) return html;
  const tags = chunks.map((f) => `<link rel="modulepreload" crossorigin href="/assets/${f}" />`).join('');
  return html.replace('</head>', () => `${tags}\n  </head>`);
}
