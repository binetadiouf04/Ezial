// Code pur (testé par paymentMethodsOpen.test.mjs).
export interface OpenPaymentMethods { wave: boolean; orangeMoney: boolean; /** Wave est ouvert mais refuse momentanément les paiements (disjoncteur) : il n'est plus proposé. */ waveUnavailable?: boolean }

/** Moyens à afficher, dans l'ordre de la liste fournie. */
export function visibleMethodIds(ids: string[], open: OpenPaymentMethods | null): string[] {
  if (!open) return ids.filter((id) => id !== 'wave');
  return ids.filter((id) => (id === 'wave' ? open.wave : id === 'orange_money' ? open.orangeMoney : true));
}
