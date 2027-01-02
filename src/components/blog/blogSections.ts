// Page du blog « mélangée » (demande de la personne, 2 janv. 2027) : le dernier article en grand, puis une ligne à faire
// glisser par rubrique d'au moins 2 articles ; les autres articles restent en dessous, aucun n'est oublié.
interface SectionPost { id: string; category: { id: string } | null }
interface SectionCategory { id: string }

/** Articles lus pour composer la page ; les plus anciens restent dans « Tout voir ». */
export const BLOG_SECTIONS_FETCH = 60;
export const BLOG_ROW_MAX = 8;

export interface BlogSections<P, C> { featured: P; rows: { category: C; posts: P[] }[]; others: P[] }

/** null tant qu'aucune rubrique n'a 2 articles : la page garde alors sa liste simple. */
export function buildBlogSections<P extends SectionPost, C extends SectionCategory>(posts: P[], categories: C[]): BlogSections<P, C> | null {
  const [featured] = posts;
  if (!featured) return null;
  const rows: { category: C; posts: P[] }[] = [];
  for (const category of categories) {
    const all = posts.filter((p) => p.category?.id === category.id);
    if (all.length < 2) continue;
    // L'article du haut n'est répété dans sa ligne que si, sans lui, elle n'aurait plus qu'un article.
    const rest = all.filter((p) => p.id !== featured.id);
    rows.push({ category, posts: (rest.length >= 2 ? rest : all).slice(0, BLOG_ROW_MAX) });
  }
  if (rows.length === 0) return null;
  const inRows = new Set(rows.map((r) => r.category.id));
  const others = posts.filter((p) => p.id !== featured.id && !(p.category && inRows.has(p.category.id)));
  return { featured, rows, others };
}
