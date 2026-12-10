// Tickets de livraison : données de l'étiquette 4 × 6 pouces et libellés français.
// TypeScript pur, sans accès réseau ni DOM (testé par src/lib/ticketLabel.test.mjs).
// Une commande = UN colis (décision de la personne) : « COLIS 1 / 1 ».
// Jamais de code secret de remise sur l'étiquette ; le QR code n'identifie que le colis et la commande.

import { labelDestination, labelQrPayload } from '../shared/shippingLabel.js';
import type { ShippingLabelData } from '../shared/shippingLabel.js';
import type { GpIncident, GpStatus, TicketDetail, TicketFilter, TicketPhase } from './supabaseOps';
import type { IntlArrival, PostForwardingDetails } from './supabaseInternational';

/** Ticket complété par intl_post_forwarding_details : adresse postale (envoi par la Poste), retrait annoncé à l'arrivée,
 * adresse et numéro de récupération saisis à l'arrivée. */
export type TicketWithPost = TicketDetail & {
  postForwarding?: Pick<PostForwardingDetails, 'address' | 'postalCode' | 'city' | 'fromCity'> | null;
  pickupOnArrival?: boolean;
  arrival?: Pick<IntlArrival, 'address' | 'phone' | 'note'> | null;
};

/** Texte affiché tant que l'adresse de récupération n'est pas connue (villes à retrait annoncé). */
export const ARRIVAL_PENDING_TEXT = 'Adresse communiquée à l’arrivée';

/** « Retrait à Paris » (ville inconnue : « Retrait à l'arrivée »). */
export function arrivalPickupTitle(city: string | null | undefined): string {
  const c = clean(city);
  return c ? `Retrait à ${c}` : 'Retrait à l’arrivée';
}

/** « Envoi La Poste depuis Paris » (ville de départ, sinon ville de la commande). */
export function postForwardingTitle(fromCity: string | null | undefined, city: string | null | undefined): string {
  const from = clean(fromCity) ?? clean(city);
  return from ? `Envoi La Poste depuis ${from}` : 'Envoi La Poste';
}

/** Adresse postale sur une ligne : « 12 rue X, 44000 Nantes ». */
export function postForwardingAddress(p: { address?: string | null; postalCode?: string | null; city?: string | null } | null | undefined): string | null {
  if (!p) return null;
  return clean([clean(p.address), clean([clean(p.postalCode), clean(p.city)].filter(Boolean).join(' '))].filter(Boolean).join(', '));
}

function clean(v: string | null | undefined): string | null {
  const s = String(v ?? '').replace(/\s+/g, ' ').trim();
  return s === '' ? null : s;
}

/** Données de l'étiquette d'un ticket (déterministes : une réimpression donne la même étiquette).
 * Envoi par la Poste : « Envoi La Poste depuis Paris » et l'adresse postale à la place du point de retrait
 * (la destination reste la ville de départ du GP, ex. « Paris · France »).
 * Adresse saisie à l'arrivée ou retrait annoncé : « Retrait à Paris » et l'adresse d'arrivée (sinon « Adresse communiquée
 * à l'arrivée ») ; l'adresse d'arrivée prime sur un éventuel point de retrait, comme dans la notification de la cliente. */
export function ticketLabelData(t: TicketWithPost): ShippingLabelData {
  const shops = [...new Set(t.shops.map((s) => clean(s.name)).filter((n): n is string => n !== null))];
  const base = {
    parcelIndex: 1,
    parcelCount: 1,
    recipientName: clean(t.recipient.name) ?? '',
    recipientPhone: clean(t.recipient.phone),
    parcelCode: clean(t.parcelCode) ?? clean(t.orderNumber) ?? '',
    orderNumber: clean(t.orderNumber),
    shopName: shops.length ? shops.join(', ') : null,
  };
  if (t.kind === 'gp') {
    const g = t.gp;
    const pp = g?.pickupPoint ?? null;
    const post = t.postForwarding ?? null;
    if (post) {
      return {
        ...base,
        kind: 'gp',
        destination: labelDestination('gp', g?.city ?? null, g?.country ?? null),
        pickupName: postForwardingTitle(post.fromCity, g?.city),
        pickupAddress: postForwardingAddress(post),
        postForwarding: true,
        gpContact: clean(g?.partner),
      };
    }
    const arrival = t.arrival && clean(t.arrival.address) ? t.arrival : null;
    if (arrival || t.pickupOnArrival) {
      return {
        ...base,
        kind: 'gp',
        destination: labelDestination('gp', g?.city ?? null, g?.country ?? null),
        pickupName: arrivalPickupTitle(g?.city),
        pickupAddress: arrival ? clean(arrival.address) : ARRIVAL_PENDING_TEXT,
        gpContact: clean([clean(g?.partner), clean(arrival?.phone)].filter(Boolean).join(' · ')),
      };
    }
    return {
      ...base,
      kind: 'gp',
      destination: labelDestination('gp', g?.city ?? null, g?.country ?? null),
      pickupName: clean(pp?.name),
      pickupAddress: clean([pp?.address, pp?.postalCode].map(clean).filter(Boolean).join(' ')),
      gpContact: clean([clean(g?.partner), clean(pp?.phone)].filter(Boolean).join(' · ')),
    };
  }
  return {
    ...base,
    kind: 'standard',
    destination: labelDestination('standard', t.recipient.neighborhood),
    address: clean(t.recipient.address),
    landmark: null,
    instructions: clean(t.recipient.notes),
  };
}

/** Contenu du QR code de l'étiquette (identifiant du colis et n° de commande, aucune coordonnée). */
export function ticketQrPayload(t: Pick<TicketDetail, 'parcelCode' | 'orderNumber'>): string {
  return labelQrPayload(clean(t.parcelCode) ?? clean(t.orderNumber), clean(t.orderNumber));
}

// ─── Libellés ────────────────────────────────────────────────────────────────

export const TICKET_FILTERS: { id: TicketFilter; label: string }[] = [
  { id: 'all', label: 'Tous' },
  { id: 'to_prepare', label: 'À préparer' },
  { id: 'to_collect', label: 'À récupérer' },
  { id: 'late', label: 'En retard ou en incident' },
  { id: 'awaiting_payment', label: 'Paiement en attente' },
];

export function phaseLabel(phase: TicketPhase, kind: 'standard' | 'gp'): string {
  switch (phase) {
    case 'to_prepare': return 'À préparer';
    case 'to_collect': return 'À récupérer';
    case 'in_delivery': return kind === 'gp' ? 'En expédition' : 'En livraison';
    case 'done': return 'Terminé';
    case 'cancelled': return 'Annulé';
    case 'awaiting_payment': return 'Paiement en attente';
    default: return 'En cours';
  }
}

export function kindLabel(kind: 'standard' | 'gp'): string {
  return kind === 'gp' ? 'Expédition GP' : 'Livraison Dakar';
}

/** Statut de paiement lisible (valeurs réelles de orders.payment_status ; jamais « payé » sans confirmation). */
export function paymentStatusLabel(status: string, required: boolean): string {
  switch (status) {
    case 'paid': return 'Payé';
    case 'refunded': return 'Remboursé';
    case 'failed': return 'Paiement non abouti';
    default: return required ? 'Paiement en ligne en attente' : 'Paiement à la livraison';
  }
}

export const GP_STEPS: { key: GpStatus; label: string }[] = [
  { key: 'collecting', label: 'Collecte' },
  { key: 'handed_over', label: 'Remis au GP' },
  { key: 'in_transit', label: 'En transit' },
  { key: 'available', label: 'Disponible au point de retrait' },
  { key: 'picked_up', label: 'Récupéré par la cliente' },
];

export const GP_INCIDENTS: { key: GpIncident; label: string }[] = [
  { key: 'delayed', label: 'Retard' },
  { key: 'lost', label: 'Perdu' },
  { key: 'damaged', label: 'Endommagé' },
  { key: 'unclaimed', label: 'Non réclamé' },
  { key: 'customs', label: 'Douane' },
];

export function gpStatusLabel(status: string | null | undefined): string {
  return GP_STEPS.find((s) => s.key === status)?.label ?? (status ? status : '—');
}

export function gpIncidentLabel(incident: string | null | undefined): string | null {
  if (!incident) return null;
  if (incident === 'resolved') return 'Incident levé'; // valeur écrite dans l'historique quand un incident est levé
  return GP_INCIDENTS.find((s) => s.key === incident)?.label ?? incident;
}

/** Étape GP suivante (null à la dernière étape ou pour un statut inconnu). */
export function nextGpStep(status: string | null | undefined): { key: GpStatus; label: string } | null {
  const i = GP_STEPS.findIndex((s) => s.key === status);
  return i >= 0 && i < GP_STEPS.length - 1 ? GP_STEPS[i + 1] : null;
}

const MISSION_LABELS: Record<string, string> = {
  available: 'En attente d’un livreur',
  accepted: 'Acceptée par le livreur',
  picking_up: 'Collecte en cours',
  out_for_delivery: 'En livraison',
  delivered: 'Livrée',
  cancelled: 'Annulée',
};

export function missionStatusLabel(status: string): string {
  return MISSION_LABELS[status] ?? status;
}

const SHOP_STATUS_LABELS: Record<string, string> = {
  pending: 'En attente',
  confirmed: 'Commande reçue',
  preparing: 'En préparation',
  ready: 'Prête',
  ready_for_pickup: 'Prête',
  out_for_delivery: 'En livraison',
  delivered: 'Livrée',
  picked_up: 'Récupérée',
  cancelled: 'Annulée',
};

export function shopStatusLabel(status: string): string {
  return SHOP_STATUS_LABELS[status] ?? status;
}

/** Options d'un article : « Taille : M · Couleur : Noir » (valeurs non vides seulement). */
export function itemOptionsText(options: Record<string, unknown> | null | undefined): string {
  if (!options) return '';
  return Object.entries(options)
    .filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '')
    .map(([k, v]) => `${k} : ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
    .join(' · ');
}
