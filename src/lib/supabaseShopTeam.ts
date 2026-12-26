import { supabase } from './supabaseClient';
import { resolveImageUrl } from './supabaseCatalog';
import { cleanSections, type TeamChoice, type TeamSection } from './shopTeamCore';

// Équipe d'Ezial Boutique (docs/sql/equipe-boutique.sql). Tout passe par des fonctions qui revérifient l'accès à chaque appel.

const friendly = (error: { code?: string; message?: string }, fallback: string) => (error.code === 'P0001' && error.message ? error.message : fallback);
const rows = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);

export interface TeamAccess { shopId: string; shopName: string; isOfficial: boolean; memberName: string; sections: TeamSection[] }

/** Accès d'équipe du compte connecté (accepte une invitation en attente). null = aucun ; { error } = vérification impossible. */
export async function fetchMyShopAccess(): Promise<TeamAccess | null | { error: true }> {
  const { data, error } = await supabase.rpc('my_shop_access');
  // Fonction absente (migration pas exécutée) : personne n'a d'accès d'équipe.
  if (error) return error.code === 'PGRST202' ? null : { error: true };
  const v = data as Record<string, unknown> | null;
  if (!v?.shopId) return null;
  return { shopId: String(v.shopId), shopName: String(v.shopName ?? ''), isOfficial: v.isOfficial === true, memberName: String(v.name ?? ''), sections: cleanSections(v.sections) };
}

export interface TeamMember extends TeamChoice { id: string; email: string; name: string; joined: boolean; lastSignInAt: string | null }
export interface TeamData { members: TeamMember[]; suppliers: { id: string; name: string }[]; withoutSupplier: number }

export async function fetchTeam(): Promise<TeamData | { error: string }> {
  const { data, error } = await supabase.rpc('team_list');
  if (error) return { error: friendly(error, 'Chargement impossible. Réessayez.') };
  const v = (data ?? {}) as Record<string, unknown>;
  return {
    members: rows(v.members).map((m) => ({
      id: String(m.id), email: String(m.email), name: String(m.name), joined: m.joined === true, lastSignInAt: (m.lastSignInAt as string | null) ?? null,
      sections: cleanSections(m.sections), allSuppliers: m.allSuppliers === true, supplierIds: (m.supplierIds as string[] | null) ?? [], noSupplierItems: m.noSupplierItems === true,
    })),
    suppliers: rows(v.suppliers).map((s) => ({ id: String(s.id), name: String(s.name) })),
    withoutSupplier: Number(v.withoutSupplier ?? 0),
  };
}

export async function inviteTeamMember(email: string, name: string, choice: TeamChoice): Promise<{ error?: string; mode?: string }> {
  const { data, error } = await supabase.functions.invoke('shop-team-invite', { body: { email, name, ...choice } });
  if (error) {
    let message = 'Invitation impossible. Réessayez.';
    try { const body = await (error as { context?: Response }).context?.json(); if (body?.error) message = String(body.error); } catch { /* message par défaut */ }
    return { error: message };
  }
  return { mode: String((data as Record<string, unknown> | null)?.mode ?? '') };
}

export async function updateTeamMember(id: string, c: TeamChoice): Promise<{ error?: string }> {
  const { error } = await supabase.rpc('team_update', { p_id: id, p_sections: c.sections, p_all_suppliers: c.allSuppliers, p_supplier_ids: c.supplierIds, p_no_supplier_items: c.noSupplierItems });
  return error ? { error: friendly(error, 'Enregistrement impossible. Réessayez.') } : {};
}

export async function removeTeamMember(id: string): Promise<{ error?: string }> {
  const { error } = await supabase.rpc('team_remove', { p_id: id });
  return error ? { error: friendly(error, 'Retrait impossible. Réessayez.') } : {};
}

export interface TeamOrderItem { id: string; productName: string; reference: string | null; supplier: string | null; imageUrl: string; selectedOptions: Record<string, string>; quantity: number; lineTotal: number; saleMode: string | null; waistCm: number | null }
export interface TeamOrder {
  orderShopId: string; orderNumber: string; createdAt: string; status: string; fulfillment: string; urgent: boolean; date: string | null; slot: string | null;
  giftWrap: boolean; giftMessage: string | null; otherItems: number; mineReady: boolean; items: TeamOrderItem[];
}

export async function fetchTeamOrders(): Promise<TeamOrder[] | { error: string }> {
  const { data, error } = await supabase.rpc('team_orders');
  if (error) return { error: friendly(error, 'Chargement impossible. Réessayez.') };
  return rows(data).map((o) => ({
    orderShopId: String(o.orderShopId), orderNumber: String(o.orderNumber ?? ''), createdAt: String(o.createdAt ?? ''), status: String(o.status), fulfillment: String(o.fulfillment ?? 'delivery'),
    urgent: o.urgent === true, date: (o.date as string | null) ?? null, slot: (o.slot as string | null) ?? null, giftWrap: o.giftWrap === true, giftMessage: (o.giftMessage as string | null) ?? null,
    otherItems: Number(o.otherItems ?? 0), mineReady: o.mineReady === true,
    items: rows(o.items).map((i) => ({
      id: String(i.id), productName: String(i.name ?? ''), reference: (i.reference as string | null) ?? null, supplier: (i.supplier as string | null) ?? null,
      imageUrl: i.image ? resolveImageUrl(String(i.image)) : '', selectedOptions: (i.options as Record<string, string> | null) ?? {}, quantity: Number(i.quantity ?? 0), lineTotal: 0,
      saleMode: (i.saleMode as string | null) ?? null, waistCm: i.waistCm === null || i.waistCm === undefined ? null : Number(i.waistCm),
    })),
  }));
}

export async function advanceTeamOrder(orderShopId: string, step: 'preparing' | 'ready'): Promise<{ error?: string; partial?: boolean }> {
  const { data, error } = await supabase.rpc('team_order_advance', { p_order_shop_id: orderShopId, p_step: step });
  if (error) return { error: friendly(error, 'Mise à jour impossible. Réessayez.') };
  return { partial: (data as { partial?: boolean } | null)?.partial === true };
}

/** Numéros des commandes que la lecture directe ne donne pas à un membre (Finances, Réclamations). */
export async function fetchTeamOrderNumbers(ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const { data } = await supabase.rpc('team_order_numbers', { p_ids: ids });
  return new Map(rows(data).map((r) => [String(r.id), String(r.order_number)]));
}
