import { supabase } from './supabaseClient';

// « Soldes par moyen » (administration) : estimation faite à partir des données d'Ezial, pas le solde réel des comptes.
// Lecture seule, réservée aux administrateurs (docs/sql/admin-soldes-par-moyen.sql).
export type FlowProvider = 'orange_money' | 'wave';

export interface ProviderFlow {
  provider: FlowProvider;
  collected: number; collectedOrders: number; collectedSubscriptions: number; collectedCount: number;
  paidSellers: number; paidSuppliers: number; paidDrivers: number; refunds: number; paidTotal: number;
  pendingSellers: number; pendingSuppliers: number; pendingDrivers: number; pendingTotal: number;
  feesIn: number; feesOut: number; feesOutEstimated: boolean;
  balanceEstimate: number; afterPending: number;
}

export async function fetchProviderFlows(): Promise<{ flows: ProviderFlow[] } | { error: string }> {
  const { data, error } = await supabase.rpc('admin_provider_flows');
  if (error) {
    const missing = /Could not find the function|does not exist/i.test(error.message);
    return { error: missing ? 'Cet écran sera disponible après la mise à jour de la base.' : 'Chargement impossible pour le moment. Réessayez.' };
  }
  return { flows: (Array.isArray(data) ? data : []) as ProviderFlow[] };
}
