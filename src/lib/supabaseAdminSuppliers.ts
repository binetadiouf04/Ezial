import { supabase } from './supabaseClient';
import { isModuleMissing } from './supabaseFeatureDetect';
import { normalizeSupplierName } from './supplierName';
import { normalizeSenegalPhone, type SupplierForm, type PaymentChoice } from './supplierCore';

// Fiches fournisseurs d'Ezial Boutique (docs/sql/fournisseurs-1-structure.sql). Réservé à l'administration :
// la base impose l'accès (RLS), cette interface n'est qu'un confort. Jamais utilisé côté client.

export interface SupplierRow {
  id: string;
  name: string;
  phone: string | null;
  whatsappPhone: string | null;
  addressText: string | null;
  zone: string | null;
  neighborhood: string | null;
  latitude: number | null;
  longitude: number | null;
  pickupInstructions: string | null;
  preferredPaymentProvider: PaymentChoice | null;
  paymentPhone: string | null;
  paymentBeneficiaryName: string | null;
  paymentVerifiedAt: string | null;
  autoPaymentsEnabled: boolean;
  isActive: boolean;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SupplierListItem extends SupplierRow { productCount: number }

export interface SupplierProduct {
  productId: string; name: string; status: string; salePrice: number; cost: number | null; margin: number | null; costMissing: boolean;
}
export interface SupplierOrderLine {
  id: string; orderId: string; orderNumber: string | null; orderStatus: string | null; paymentStatus: string | null; productName: string | null;
  options: unknown; quantity: number; unitCost: number | null; lineCost: number | null; costMissing: boolean; createdAt: string;
}

const COLUMNS = 'id, name, phone, whatsapp_phone, address_text, zone, neighborhood, latitude, longitude, pickup_instructions, preferred_payment_provider, payment_phone, payment_beneficiary_name, payment_verified_at, auto_payments_enabled, is_active, notes, created_at, updated_at';

type Raw = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const num = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : Number(v));

function mapRow(r: Raw): SupplierRow {
  return {
    id: r.id as string,
    name: r.name as string,
    phone: str(r.phone),
    whatsappPhone: str(r.whatsapp_phone),
    addressText: str(r.address_text),
    zone: str(r.zone),
    neighborhood: str(r.neighborhood),
    latitude: num(r.latitude),
    longitude: num(r.longitude),
    pickupInstructions: str(r.pickup_instructions),
    preferredPaymentProvider: r.preferred_payment_provider === 'wave' || r.preferred_payment_provider === 'orange_money' || r.preferred_payment_provider === 'both' ? r.preferred_payment_provider : null,
    paymentPhone: str(r.payment_phone),
    paymentBeneficiaryName: str(r.payment_beneficiary_name),
    paymentVerifiedAt: str(r.payment_verified_at),
    autoPaymentsEnabled: Boolean(r.auto_payments_enabled),
    isActive: r.is_active !== false,
    notes: str(r.notes),
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
  };
}

function friendlyError(error: { code?: string; message?: string }, fallback: string): string {
  const m = error.message ?? '';
  if (error.code === '23505' || /suppliers_name_key/.test(m)) return 'Un fournisseur porte déjà ce nom.';
  if (/suppliers_name_check/.test(m)) return 'Nom invalide : 2 à 80 caractères, sans téléphone, e-mail ni lien.';
  if (/suppliers_geo_check/.test(m)) return 'Coordonnées GPS invalides : latitude ET longitude, dans les bornes.';
  if (/suppliers_auto_pay_complete_check/.test(m)) return 'Paiement automatique impossible : la fiche doit être active, avec moyen de paiement, numéro, bénéficiaire et vérification faite.';
  if (/suppliers_provider_check/.test(m)) return 'Moyen de paiement : Wave ou Orange Money.';
  if (error.code === '42501' || /row-level security|Accès refusé/i.test(m)) return 'Accès refusé : réservé à l’administration.';
  if (isModuleMissing(error)) return 'Le module Fournisseurs n’est pas encore installé en production.';
  return `${fallback}${m ? ` (${m})` : ''}`;
}

export type SuppliersListResult = { supported: false } | { supported: true; rows: SupplierListItem[]; error?: string };

export async function fetchSuppliers(): Promise<SuppliersListResult> {
  const { data, error } = await supabase.from('suppliers').select(COLUMNS).order('name');
  if (error) {
    if (isModuleMissing(error)) return { supported: false };
    return { supported: true, rows: [], error: friendlyError(error, 'Impossible de charger les fournisseurs.') };
  }
  const rows = ((data ?? []) as Raw[]).map(mapRow);
  // Nombre de produits par fournisseur : une seule requête, comptée ici.
  const counts = new Map<string, number>();
  const { data: links } = await supabase.from('product_suppliers').select('supplier_id').not('supplier_id', 'is', null);
  for (const l of (links ?? []) as { supplier_id: string }[]) counts.set(l.supplier_id, (counts.get(l.supplier_id) ?? 0) + 1);
  return { supported: true, rows: rows.map((r) => ({ ...r, productCount: counts.get(r.id) ?? 0 })) };
}

export async function fetchSupplier(id: string): Promise<{ row?: SupplierRow; error?: string }> {
  const { data, error } = await supabase.from('suppliers').select(COLUMNS).eq('id', id).maybeSingle();
  if (error) return { error: friendlyError(error, 'Impossible de charger la fiche.') };
  if (!data) return { error: 'Fournisseur introuvable.' };
  return { row: mapRow(data as Raw) };
}

export function supplierToForm(r: SupplierRow): SupplierForm {
  return {
    name: r.name,
    phone: r.phone ?? '',
    whatsappPhone: r.whatsappPhone ?? '',
    addressText: r.addressText ?? '',
    zone: r.zone ?? '',
    neighborhood: r.neighborhood ?? '',
    latitude: r.latitude === null ? '' : String(r.latitude),
    longitude: r.longitude === null ? '' : String(r.longitude),
    pickupInstructions: r.pickupInstructions ?? '',
    preferredPaymentProvider: r.preferredPaymentProvider ?? '',
    paymentPhone: r.paymentPhone ?? '',
    paymentBeneficiaryName: r.paymentBeneficiaryName ?? '',
    autoPaymentsEnabled: r.autoPaymentsEnabled,
    isActive: r.isActive,
    notes: r.notes ?? '',
    paymentVerified: r.paymentVerifiedAt !== null,
  };
}

const text = (v: string): string | null => { const t = v.trim(); return t === '' ? null : t; };
const phoneOrNull = (v: string): string | null => normalizeSenegalPhone(v);
const coord = (v: string): number | null => (v.trim() === '' ? null : Number(v.trim().replace(',', '.')));

// payment_verified_at / payment_verified_by ne sont JAMAIS envoyés ici : la base retire elle-même la vérification
// quand le moyen, le numéro ou le bénéficiaire changent ; seule markPaymentVerified la renseigne.
function formToColumns(f: SupplierForm) {
  return {
    name: normalizeSupplierName(f.name),
    phone: phoneOrNull(f.phone),
    whatsapp_phone: phoneOrNull(f.whatsappPhone),
    address_text: text(f.addressText),
    zone: text(f.zone),
    neighborhood: text(f.neighborhood),
    latitude: coord(f.latitude),
    longitude: coord(f.longitude),
    pickup_instructions: text(f.pickupInstructions),
    preferred_payment_provider: f.preferredPaymentProvider === '' ? null : f.preferredPaymentProvider,
    payment_phone: phoneOrNull(f.paymentPhone),
    payment_beneficiary_name: text(f.paymentBeneficiaryName),
    auto_payments_enabled: f.autoPaymentsEnabled,
    is_active: f.isActive,
    notes: text(f.notes),
  };
}

export async function createSupplier(f: SupplierForm): Promise<{ row?: SupplierRow; error?: string }> {
  const { data, error } = await supabase.from('suppliers').insert({ ...formToColumns(f), auto_payments_enabled: false }).select(COLUMNS).single();
  if (error) return { error: friendlyError(error, 'Impossible de créer le fournisseur.') };
  return { row: mapRow(data as Raw) };
}

export async function updateSupplier(id: string, f: SupplierForm): Promise<{ row?: SupplierRow; error?: string }> {
  const { data, error } = await supabase.from('suppliers').update(formToColumns(f)).eq('id', id).select(COLUMNS).single();
  if (error) return { error: friendlyError(error, 'Impossible d’enregistrer la fiche.') };
  return { row: mapRow(data as Raw) };
}

/** À faire après vérification des coordonnées de paiement par appel. */
export async function markPaymentVerified(id: string): Promise<{ row?: SupplierRow; error?: string }> {
  const { data: auth } = await supabase.auth.getUser();
  const userId = auth.user?.id;
  if (!userId) return { error: 'Session expirée : reconnectez-vous.' };
  const { data, error } = await supabase.from('suppliers')
    .update({ payment_verified_at: new Date().toISOString(), payment_verified_by: userId })
    .eq('id', id).select(COLUMNS).single();
  if (error) return { error: friendlyError(error, 'Impossible de marquer la vérification.') };
  return { row: mapRow(data as Raw) };
}

/** Activer ou désactiver (pas de suppression : l'historique des commandes référence la fiche). Désactiver coupe le paiement automatique. */
export async function setSupplierActive(id: string, active: boolean): Promise<{ row?: SupplierRow; error?: string }> {
  const patch = active ? { is_active: true } : { is_active: false, auto_payments_enabled: false };
  const { data, error } = await supabase.from('suppliers').update(patch).eq('id', id).select(COLUMNS).single();
  if (error) return { error: friendlyError(error, 'Impossible de modifier le statut.') };
  return { row: mapRow(data as Raw) };
}

export async function fetchSupplierProducts(supplierId: string): Promise<{ rows: SupplierProduct[]; error?: string }> {
  const { data, error } = await supabase.rpc('admin_supplier_products', { p_supplier_id: supplierId });
  if (error) return { rows: [], error: friendlyError(error, 'Impossible de charger les produits.') };
  return { rows: ((data ?? []) as SupplierProduct[]).map((p) => ({ ...p, salePrice: Number(p.salePrice), cost: num(p.cost), margin: num(p.margin) })) };
}

export async function fetchSupplierOrderLines(supplierId: string, limit = 100): Promise<{ rows: SupplierOrderLine[]; error?: string }> {
  const { data, error } = await supabase.rpc('admin_supplier_order_lines', { p_supplier_id: supplierId, p_limit: limit });
  if (error) return { rows: [], error: friendlyError(error, 'Impossible de charger les commandes.') };
  return { rows: ((data ?? []) as SupplierOrderLine[]).map((l) => ({ ...l, quantity: Number(l.quantity), unitCost: num(l.unitCost), lineCost: num(l.lineCost) })) };
}
