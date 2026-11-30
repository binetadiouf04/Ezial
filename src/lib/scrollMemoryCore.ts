// Mémoire du défilement d'une liste : on retrouve sa place en revenant d'une fiche (modification d'un produit après l'autre).
// Logique pure, testée par scrollMemoryCore.test.mjs ; le branchement navigateur est dans useScrollMemory.ts.
export interface ScrollStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const POS = 'ezial:scroll:pos:';
const BACK = 'ezial:scroll:back:';

function safe<T>(fn: () => T, fallback: T): T {
  try { return fn(); } catch { return fallback; }
}

/** Position courante de la liste (enregistrée au fil du défilement). */
export function savePosition(store: ScrollStore, key: string, y: number): void {
  if (!Number.isFinite(y) || y < 0) return;
  safe(() => store.setItem(POS + key, String(Math.round(y))), undefined);
}

/** À appeler au moment où l'on quitte la liste POUR une fiche : au retour, la place sera restaurée. */
export function markReturning(store: ScrollStore, key: string): void {
  safe(() => store.setItem(BACK + key, '1'), undefined);
}

/**
 * À l'ouverture de la liste : renvoie la position à restaurer si l'on revient d'une fiche, sinon null (arrivée normale : en haut).
 * Le drapeau de retour est consommé : un second affichage de la liste repart du haut.
 */
export function takeReturnPosition(store: ScrollStore, key: string): number | null {
  const back = safe(() => store.getItem(BACK + key), null);
  safe(() => store.removeItem(BACK + key), undefined);
  if (back !== '1') { safe(() => store.removeItem(POS + key), undefined); return null; }
  const raw = safe(() => store.getItem(POS + key), null);
  const y = raw === null ? NaN : Number(raw);
  return Number.isFinite(y) && y > 0 ? y : null;
}
