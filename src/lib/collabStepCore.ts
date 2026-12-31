// Colis offerts (COLLAB01) : étapes touchées par l'admin (docs/sql/suivi-collab.sql). Sans import : testé par node.
export interface CollabState { international: boolean; step: string }

const DAKAR = [
  { id: 'preparing', label: 'En préparation' },
  { id: 'ready', label: 'Prête' },
  { id: 'out_for_delivery', label: 'En route' },
  { id: 'delivered', label: 'Livrée' },
];
const INTERNATIONAL = [
  { id: 'collecting', label: 'En préparation' },
  { id: 'handed_over', label: 'Expédiée' },
  { id: 'in_transit', label: 'En route' },
  { id: 'available', label: 'Arrivée, à retirer' },
  { id: 'picked_up', label: 'Récupérée' },
];
export const collabSteps = (international: boolean) => (international ? INTERNATIONAL : DAKAR);

export function readCollabState(raw: unknown): CollabState | null {
  const r = raw as { international?: unknown; step?: unknown } | null;
  return r && typeof r === 'object' && typeof r.step === 'string' ? { international: r.international === true, step: r.step } : null;
}
