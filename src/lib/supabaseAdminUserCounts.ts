import { supabase } from './supabaseClient';

// Compteur d'utilisateurs et d'inscriptions (administration) : lecture seule, réservée aux administrateurs
// (docs/sql/admin-inscriptions.sql).
export interface UserCounts {
  total: number; customers: number; sellers: number; drivers: number; unconfirmed: number;
  today: number; days7: number; days30: number; newCustomers7: number; newSellers7: number;
}

export async function fetchUserCounts(): Promise<UserCounts | null> {
  const { data, error } = await supabase.rpc('admin_user_counts');
  if (error || !data || typeof data !== 'object') return null;
  return data as UserCounts;
}
