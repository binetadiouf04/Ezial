// Nombre de ronds par ligne de la grille « À découvrir » (tablette / ordinateur) : au plus `max` par ligne,
// réparti à parts égales entre les lignes pour ne jamais laisser une ligne presque vide.
export function balancedColumns(count: number, max: number): number {
  if (count <= 0) return max;
  const rows = Math.ceil(count / max);
  return Math.ceil(count / rows);
}
