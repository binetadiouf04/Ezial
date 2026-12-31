// Montants d'une livraison montrés au livreur, seulement si l'administratrice l'a permis (fiche livreur > « Voir les montants »).
// C'est le serveur qui décide : sans permission, driver_mission_amounts() ne renvoie rien. Testé par missionAmountsCore.test.mjs.
export interface MissionAmounts { price: number; gain: number }

export function parseMissionAmounts(data: unknown): Map<string, MissionAmounts> {
  const out = new Map<string, MissionAmounts>();
  if (!Array.isArray(data)) return out;
  for (const row of data as Record<string, unknown>[]) {
    const price = Number(row?.delivery_price), gain = Number(row?.driver_gain);
    if (typeof row?.mission_id === 'string' && Number.isFinite(price) && Number.isFinite(gain)) out.set(row.mission_id, { price, gain });
  }
  return out;
}

const money = (n: number) => `${String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} FCFA`;

/** Prix et gain ; une seule fois le montant quand ils sont égaux (cas normal : le livreur touche toute la livraison). */
export function missionAmountsLabel(a: MissionAmounts): { gain: string; price: string } {
  return { gain: `Votre gain : ${money(a.gain)}`, price: a.price === a.gain ? 'Tout le prix de la livraison' : `Prix de la livraison : ${money(a.price)}` };
}
