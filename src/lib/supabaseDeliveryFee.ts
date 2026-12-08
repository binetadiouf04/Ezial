import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from './supabaseClient';
import type { RouteStop } from '@/shared/deliveryRoute';

/** Devis de livraison locale (Dakar) enregistré par la fonction serveur calculate-delivery-fee. */
export interface DeliveryFeeQuote {
  quoteId: string;
  feeFcfa: number;
  totalMeters: number;
  usesHub: boolean;
  stops: RouteStop[];
  hubName: string | null;
}

/** Devis impossible : le prix reste à confirmer, avec une raison lisible. */
export interface DeliveryFeeToConfirm {
  toConfirm: true;
  message: string;
}

export type DeliveryFeeQuoteResult = DeliveryFeeQuote | DeliveryFeeToConfirm;

export const DELIVERY_QUOTE_UNAVAILABLE = 'Calcul d’itinéraire indisponible pour le moment.';

function toConfirm(message: unknown): DeliveryFeeToConfirm {
  return { toConfirm: true, message: typeof message === 'string' && message.trim() ? message.trim() : DELIVERY_QUOTE_UNAVAILABLE };
}

function isStop(value: unknown): value is RouteStop {
  if (!value || typeof value !== 'object') return false;
  const s = value as Partial<RouteStop>;
  return typeof s.seq === 'number'
    && (s.kind === 'pickup' || s.kind === 'hub' || s.kind === 'client')
    && Array.isArray(s.names)
    && typeof s.legMeters === 'number' && Number.isFinite(s.legMeters);
}

/** Lit une réponse réussie ; null si elle n'a pas la forme d'un devis exploitable. */
function parseQuote(data: unknown): DeliveryFeeQuote | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  if (typeof d.quoteId !== 'string' || !d.quoteId) return null;
  // Jamais de tarif sur 0 km ni de prix nul : un tel devis n'est pas utilisable.
  if (typeof d.feeFcfa !== 'number' || !Number.isFinite(d.feeFcfa) || d.feeFcfa <= 0) return null;
  if (typeof d.totalMeters !== 'number' || !Number.isFinite(d.totalMeters) || d.totalMeters <= 0) return null;
  const stops = Array.isArray(d.stops) ? d.stops.filter(isStop) : [];
  return {
    quoteId: d.quoteId,
    feeFcfa: d.feeFcfa,
    totalMeters: d.totalMeters,
    usesHub: d.usesHub === true,
    stops: stops.slice().sort((a, b) => a.seq - b.seq),
    hubName: typeof d.hubName === 'string' && d.hubName.trim() ? d.hubName.trim() : null,
  };
}

/**
 * Demande à la fonction serveur calculate-delivery-fee (seule à appeler Google Routes) le devis
 * de livraison du panier : itinéraire retenu, distance totale et prix (barème appliqué une seule
 * fois à la distance totale). Le prix facturé par create_order est exactement celui du devis,
 * référencé par quoteId. Sans devis, le prix reste « à confirmer » et la commande est bloquée.
 */
export async function fetchDeliveryFeeQuote(shopIds: string[], clientLat: number, clientLng: number, productIds: string[] = []): Promise<DeliveryFeeQuoteResult> {
  if (shopIds.length === 0) return toConfirm('Aucune boutique à livrer.');
  try {
    const { data, error } = await supabase.functions.invoke('calculate-delivery-fee', {
      body: { shopIds, productIds: [...new Set(productIds)].slice(0, 100), clientLat, clientLng },
    });
    if (error) {
      // Réponse non-2xx : le corps porte souvent { toConfirm, error } avec la raison.
      if (error instanceof FunctionsHttpError) {
        try {
          const body = await error.context.json();
          if (body && typeof body.error === 'string') return toConfirm(body.error);
        } catch { /* corps illisible : message générique */ }
      }
      return toConfirm(DELIVERY_QUOTE_UNAVAILABLE);
    }
    if (data && typeof data === 'object' && (data as { toConfirm?: unknown }).toConfirm === true) {
      return toConfirm((data as { error?: unknown }).error);
    }
    return parseQuote(data) ?? toConfirm(DELIVERY_QUOTE_UNAVAILABLE);
  } catch {
    return toConfirm(DELIVERY_QUOTE_UNAVAILABLE);
  }
}
