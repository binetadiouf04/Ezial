// Détail lisible d'un événement de versement fournisseur. La base enregistre un objet ({ amount, provider… },
// { providerReference }, { error }) : l'afficher tel quel donnait « [object Object] » (audit du 28 déc. 2026).
export function payoutEventDetail(detail: unknown): string {
  if (typeof detail === 'string') return detail.trim();
  if (!detail || typeof detail !== 'object') return '';
  const d = detail as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  return [
    typeof d.amount === 'number' ? `${d.amount.toLocaleString('fr-FR').replace(/\s/g, ' ')} FCFA` : '',
    text(d.providerReference) && `réf. ${text(d.providerReference)}`,
    text(d.reference) && `réf. ${text(d.reference)}`,
    text(d.error) || text(d.reason) || text(d.note),
  ].filter(Boolean).join(' · ');
}
