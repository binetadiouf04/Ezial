import { supabase } from './supabaseClient';

// Admin opérations et tickets de livraison (docs/sql/operations-1-acces-tickets.sql).
// Toutes les vérifications d'accès sont faites par la base à CHAQUE appel (compte principal, personne « opérations »,
// administrateur) : ce fichier n'appelle que les fonctions prévues pour le navigateur. Jamais de code secret de remise
// ni de donnée financière dans ces réponses.

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);
const num = (v: unknown): number | null => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const arr = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
function friendly(error: { code?: string; message?: string } | null, fallback: string): string {
  return error?.code === 'P0001' && error.message ? error.message : fallback;
}

// ─── Rôle de la personne connectée ───────────────────────────────────────────

/** owner = compte principal (ezialpro@hotmail.com) ; admin = autre administrateur ; ops = personne invitée (tickets). */
export type StaffRole = 'owner' | 'admin' | 'ops';

/** Rôle du personnel de la session ; accepte au passage une invitation en attente pour ce courriel confirmé. null = aucun. */
/** Rôle du personnel lu sur le serveur ; 'error' = lecture impossible, à ne jamais confondre avec « aucun rôle » (null). */
export async function readStaffRole(): Promise<StaffRole | null | 'error'> {
  const { data, error } = await supabase.rpc('staff_access');
  if (error) return 'error';
  const role = (data as { role?: unknown } | null)?.role;
  return role === 'owner' || role === 'admin' || role === 'ops' ? role : null;
}

// ─── Compte principal : gestion des accès opérations ───────────────────────────

export interface OpsInvitation { id: string; email: string; createdAt: string }
export interface OpsAccess { userId: string; email: string; since: string; lastSignInAt: string | null }

export async function fetchOpsAccess(): Promise<{ invitations: OpsInvitation[]; active: OpsAccess[] } | { error: string }> {
  const { data, error } = await supabase.rpc('owner_ops_list');
  if (error) return { error: friendly(error, 'Impossible de charger les accès.') };
  const v = (data ?? {}) as Record<string, unknown>;
  return {
    invitations: arr(v.invitations).map((i) => ({ id: String(i.id), email: String(i.email), createdAt: String(i.createdAt) })),
    active: arr(v.active).map((a) => ({ userId: String(a.userId), email: String(a.email), since: String(a.since), lastSignInAt: str(a.lastSignInAt) })),
  };
}

/** Enregistre l'invitation (base) et envoie le courriel (fonction serveur ops-invite). */
export async function inviteOps(email: string): Promise<{ error?: string; warning?: string; mode?: 'invite' | 'login_link' | 'recorded' }> {
  const { data, error } = await supabase.functions.invoke('ops-invite', { body: { email } });
  if (error) {
    let message = 'Invitation impossible.';
    try { const body = await (error as { context?: Response }).context?.json(); if (body?.error) message = String(body.error); } catch { /* message par défaut */ }
    return { error: message };
  }
  const v = (data ?? {}) as Record<string, unknown>;
  if (v.error) return { error: String(v.error) };
  return { mode: v.mode as 'invite' | 'login_link' | 'recorded', warning: str(v.warning) ?? undefined };
}

export async function cancelOpsInvitation(id: string): Promise<{ error?: string }> {
  const { error } = await supabase.rpc('owner_ops_cancel', { p_invitation_id: id });
  return error ? { error: friendly(error, 'Annulation impossible.') } : {};
}

export async function revokeOpsAccess(userId: string): Promise<{ error?: string }> {
  const { error } = await supabase.rpc('owner_ops_revoke', { p_user_id: userId });
  return error ? { error: friendly(error, 'Retrait impossible.') } : {};
}

// ─── Tickets de livraison ───────────────────────────────────────────────────────

export type TicketFilter = 'all' | 'to_prepare' | 'to_collect' | 'late' | 'awaiting_payment';
export type TicketPhase = 'cancelled' | 'awaiting_payment' | 'done' | 'to_prepare' | 'to_collect' | 'in_delivery';
export type TicketKind = 'standard' | 'gp';

export interface TicketSummary {
  orderId: string; orderNumber: string; parcelCode: string; createdAt: string; kind: TicketKind;
  fulfillment: string | null; paymentStatus: string; paymentRequired: boolean; orderStatus: string; phase: TicketPhase; lateOrIncident: boolean;
  destination: string | null; recipient: string; gpStatus: string | null; batchReference: string | null; yobbalReference: string | null; shops: string[];
}

export interface TicketItem { name: string; reference?: string | null; options: Record<string, unknown> | null; quantity: number; imageUrl?: string | null; waistCm?: number | null }
export interface TicketShop {
  orderShopId: string; shopId: string; name: string; phone: string | null; address: string | null; neighborhood: string | null;
  status: string; fulfillment: string | null; scheduledDate: string | null; scheduledWindow: string | null; items: TicketItem[];
}
export interface TicketSupplier {
  supplierId: string | null; name: string | null; phone: string | null; whatsapp: string | null; address: string | null; zone: string | null; neighborhood: string | null;
  instructions: string | null; latitude: number | null; longitude: number | null; slot: string | null; requestStatus: string | null; items: TicketItem[];
}
export interface TicketPickupPoint {
  name: string; address: string | null; postalCode: string | null; phone: string | null; whatsapp: string | null; hours: string | null; instructions: string | null;
  latitude: number | null; longitude: number | null; mapsUrl: string | null;
}
export interface TicketDetail {
  orderId: string; orderNumber: string; parcelCode: string; createdAt: string; kind: TicketKind; fulfillment: string | null;
  paymentStatus: string; paymentRequired: boolean; paymentMethod: string | null; orderStatus: string; phase: TicketPhase; lateOrIncident: boolean;
  recipient: { name: string; phone: string | null; neighborhood: string | null; address: string | null; notes: string | null; date: string | null; slot: string | null };
  shops: TicketShop[];
  suppliers: TicketSupplier[];
  delivery: { missionId: string; status: string; incident: string | null; acceptedAt: string | null; pickedUpAt: string | null; deliveredAt: string | null; hasProof: boolean; driver: string | null; driverPhone: string | null } | null;
  gp: {
    status: string; incident: string | null; statusAt: string | null; parcelCode: string | null; country: string | null; countryCode: string | null; city: string | null; partner: string | null;
    pickupPoint: TicketPickupPoint | null;
    batch: { id: string; reference: string; status: string; departureDate: string | null; yobbalReference: string | null; yobbalDepartureDate: string | null } | null;
    history: { status: string | null; incident: string | null; note: string | null; at: string; by: string | null }[];
  } | null;
}

const options = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const items = (v: unknown): TicketItem[] => arr(v).map((i) => ({
  name: String(i.name ?? 'Article'), reference: str(i.reference), options: options(i.options), quantity: num(i.quantity) ?? 1, imageUrl: str(i.imageUrl), waistCm: num(i.waistCm),
}));

export async function fetchTickets(filter: TicketFilter = 'all', search = ''): Promise<TicketSummary[] | { error: string }> {
  const { data, error } = await supabase.rpc('ops_tickets', { p_filter: filter, p_search: search.trim() || null, p_limit: 200 });
  if (error) return { error: friendly(error, 'Impossible de charger les tickets.') };
  return arr(data).map((t) => ({
    orderId: String(t.orderId), orderNumber: String(t.orderNumber ?? ''), parcelCode: String(t.parcelCode ?? t.orderNumber ?? ''), createdAt: String(t.createdAt),
    kind: t.kind === 'gp' ? 'gp' : 'standard', fulfillment: str(t.fulfillment), paymentStatus: String(t.paymentStatus ?? ''), paymentRequired: t.paymentRequired === true,
    orderStatus: String(t.orderStatus ?? ''), phase: String(t.phase ?? 'in_delivery') as TicketPhase, lateOrIncident: t.lateOrIncident === true,
    destination: str(t.destination), recipient: String(t.recipient ?? ''), gpStatus: str(t.gpStatus), batchReference: str(t.batchReference), yobbalReference: str(t.yobbalReference),
    shops: Array.isArray(t.shops) ? (t.shops as unknown[]).map(String) : [],
  }));
}

export async function fetchTicket(orderId: string): Promise<TicketDetail | { error: string }> {
  const { data, error } = await supabase.rpc('ops_ticket', { p_order_id: orderId });
  if (error || !data) return { error: friendly(error, 'Ticket introuvable.') };
  const t = data as Record<string, unknown>;
  const r = (t.recipient ?? {}) as Record<string, unknown>;
  const d = t.delivery as Record<string, unknown> | null;
  const g = t.gp as Record<string, unknown> | null;
  const pp = g?.pickupPoint as Record<string, unknown> | null | undefined;
  const b = g?.batch as Record<string, unknown> | null | undefined;
  return {
    orderId: String(t.orderId), orderNumber: String(t.orderNumber ?? ''), parcelCode: String(t.parcelCode ?? t.orderNumber ?? ''), createdAt: String(t.createdAt),
    kind: t.kind === 'gp' ? 'gp' : 'standard', fulfillment: str(t.fulfillment), paymentStatus: String(t.paymentStatus ?? ''), paymentRequired: t.paymentRequired === true,
    paymentMethod: str(t.paymentMethod), orderStatus: String(t.orderStatus ?? ''), phase: String(t.phase ?? 'in_delivery') as TicketPhase, lateOrIncident: t.lateOrIncident === true,
    recipient: { name: String(r.name ?? ''), phone: str(r.phone), neighborhood: str(r.neighborhood), address: str(r.address), notes: str(r.notes), date: str(r.date), slot: str(r.slot) },
    shops: arr(t.shops).map((s) => ({
      orderShopId: String(s.orderShopId), shopId: String(s.shopId), name: String(s.name ?? ''), phone: str(s.phone), address: str(s.address), neighborhood: str(s.neighborhood),
      status: String(s.status ?? ''), fulfillment: str(s.fulfillment), scheduledDate: str(s.scheduledDate), scheduledWindow: str(s.scheduledWindow), items: items(s.items),
    })),
    suppliers: arr(t.suppliers).map((s) => ({
      supplierId: str(s.supplierId), name: str(s.name), phone: str(s.phone), whatsapp: str(s.whatsapp), address: str(s.address), zone: str(s.zone), neighborhood: str(s.neighborhood),
      instructions: str(s.instructions), latitude: num(s.latitude), longitude: num(s.longitude), slot: str(s.slot), requestStatus: str(s.requestStatus), items: items(s.items),
    })),
    delivery: d ? {
      missionId: String(d.missionId), status: String(d.status ?? ''), incident: str(d.incident), acceptedAt: str(d.acceptedAt), pickedUpAt: str(d.pickedUpAt), deliveredAt: str(d.deliveredAt),
      hasProof: d.hasProof === true, driver: str(d.driver), driverPhone: str(d.driverPhone),
    } : null,
    gp: g ? {
      status: String(g.status ?? ''), incident: str(g.incident), statusAt: str(g.statusAt), parcelCode: str(g.parcelCode), country: str(g.country), countryCode: str(g.countryCode),
      city: str(g.city), partner: str(g.partner),
      pickupPoint: pp ? {
        name: String(pp.name ?? ''), address: str(pp.address), postalCode: str(pp.postalCode), phone: str(pp.phone), whatsapp: str(pp.whatsapp), hours: str(pp.hours),
        instructions: str(pp.instructions), latitude: num(pp.latitude), longitude: num(pp.longitude), mapsUrl: str(pp.mapsUrl),
      } : null,
      batch: b ? { id: String(b.id), reference: String(b.reference ?? ''), status: String(b.status ?? ''), departureDate: str(b.departureDate), yobbalReference: str(b.yobbalReference), yobbalDepartureDate: str(b.yobbalDepartureDate) } : null,
      history: arr(g.history).map((h) => ({ status: str(h.status), incident: str(h.incident), note: str(h.note), at: String(h.at), by: str(h.by) })),
    } : null,
  };
}

export type GpStatus = 'collecting' | 'handed_over' | 'in_transit' | 'available' | 'picked_up';
export type GpIncident = 'delayed' | 'lost' | 'damaged' | 'unclaimed' | 'customs';

/** Statut ou incident GP d'un ticket (mêmes étapes et contrôles que l'Admin ; auteur et date enregistrés). */
export async function updateTicketGp(orderId: string, patch: { status?: GpStatus; incident?: GpIncident; clearIncident?: boolean }): Promise<{ error?: string }> {
  const { error } = await supabase.rpc('ops_ticket_gp_update', {
    p_order_id: orderId, p_status: patch.status ?? null, p_incident: patch.incident ?? null, p_clear_incident: patch.clearIncident === true,
  });
  return error ? { error: friendly(error, 'Mise à jour impossible.') } : {};
}

// ─── Yóbbal GP ───────────────────────────────────────────────────────────────────

export interface YobbalStatus { code: string; name: string; position: number | null; terminal: boolean; at: string | null }
export interface YobbalParcel {
  parcelId: string; reference: string; createdAt: string | null; departureDate: string | null; departureCity: string | null; departureCountry: string | null;
  destinationCity: string | null; destinationCountry: string | null; currentStatus: YobbalStatus | null;
}

async function invokeYobbal(body: Record<string, unknown>): Promise<Record<string, unknown> | { error: string }> {
  const { data, error } = await supabase.functions.invoke('yobbal-gp', { body });
  if (error) {
    let message = 'Suivi Yóbbal indisponible.';
    try { const b = await (error as { context?: Response }).context?.json(); if (b?.error) message = String(b.error); } catch { /* message par défaut */ }
    return { error: message };
  }
  return (data ?? {}) as Record<string, unknown>;
}

/** Envois Yóbbal (administrateurs) : référence, destination, date de départ, dernier statut. */
export async function fetchYobbalParcels(): Promise<YobbalParcel[] | { error: string }> {
  const r = await invokeYobbal({ action: 'list' });
  if ('error' in r && typeof r.error === 'string') return { error: r.error };
  return arr((r as Record<string, unknown>).parcels) as unknown as YobbalParcel[];
}

/** Associe des colis d'une même ville à un envoi Yóbbal (en une action). */
export async function linkYobbalParcel(orderIds: string[], parcel: YobbalParcel): Promise<{ error?: string; linked?: number; batchId?: string }> {
  const { data, error } = await supabase.rpc('admin_intl_link_yobbal', { p_order_ids: orderIds, p_parcel: parcel });
  if (error) return { error: friendly(error, 'Association impossible.') };
  const v = (data ?? {}) as Record<string, unknown>;
  return { linked: num(v.linked) ?? 0, batchId: str(v.batchId) ?? undefined };
}

export type YobbalTracking =
  | { linked: false }
  | { linked: true; error: string }
  | { linked: true; reference: string; departureDate: string | null; destination: string; currentStatus: YobbalStatus | null; statuses: YobbalStatus[] };

/** Suivi Yóbbal d'une commande de la cliente connectée (vérifié par la base avant tout appel à Yóbbal). */
export async function fetchYobbalTracking(orderId: string): Promise<YobbalTracking | { error: string }> {
  const r = await invokeYobbal({ action: 'track', orderId });
  if (!('linked' in r)) return { error: typeof r.error === 'string' ? r.error : 'Suivi Yóbbal indisponible.' };
  return r as unknown as YobbalTracking;
}
