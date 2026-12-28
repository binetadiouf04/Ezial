// Code pur (testé par paymentMethodsOpen.test.mjs).
export interface OpenPaymentMethods { wave: boolean; orangeMoney: boolean; /** Wave est ouvert mais refuse momentanément les paiements (disjoncteur) : il n'est plus proposé. */ waveUnavailable?: boolean }

/** Moyens à afficher, dans l'ordre de la liste fournie. */
export function visibleMethodIds(ids: string[], open: OpenPaymentMethods | null): string[] {
  if (!open) return ids.filter((id) => id !== 'wave');
  return ids.filter((id) => (id === 'wave' ? open.wave : id === 'orange_money' ? open.orangeMoney : true));
}

/**
 * Moyen coché : celui que la cliente a touché s'il est proposé, sinon le premier de la liste
 * (Wave, demande de la personne du 28 déc. 2026). Calculé à chaque affichage : la liste
 * incomplète du chargement (Wave encore inconnu) ne fige jamais Orange Money.
 */
export function selectedMethodId(shown: string[], chosen: string | null): string {
  if (chosen && shown.includes(chosen)) return chosen;
  return shown[0] ?? 'orange_money';
}
