import { supabase } from './supabaseClient';

// Collections d'événements (Korité, Tabaski…) : lecture publique des collections ACTIVES, écriture réservée
// aux administrateurs (fonctions serveur, voir docs/sql/collections-evenements.sql). Jamais d'accès direct aux tables.
export interface HomeCollection { id: string; slug: string; title: string; subtitle: string | null; productIds: string[] }
export interface AdminCollection extends HomeCollection { active: boolean }

function parse(row: unknown): HomeCollection | null {
  if (!row || typeof row !== 'object') return null;
  const r = row as Record<string, unknown>;
  if (typeof r.id !== 'string' || typeof r.slug !== 'string' || typeof r.title !== 'string') return null;
  return {
    id: r.id, slug: r.slug, title: r.title,
    subtitle: typeof r.subtitle === 'string' && r.subtitle ? r.subtitle : null,
    productIds: Array.isArray(r.productIds) ? r.productIds.filter((x): x is string => typeof x === 'string') : [],
  };
}

export async function fetchActiveCollections(): Promise<HomeCollection[]> {
  const { data, error } = await supabase.rpc('public_active_collections');
  if (error || !Array.isArray(data)) return [];
  return data.map(parse).filter((c): c is HomeCollection => c !== null);
}

/** Une collection active par son adresse, même si elle n'est pas montrée sur l'accueil. */
export async function fetchCollectionBySlug(slug: string): Promise<HomeCollection | null> {
  const { data, error } = await supabase.rpc('public_collection', { p_slug: slug });
  return error ? null : parse(data);
}

export async function fetchAdminCollections(): Promise<{ items: AdminCollection[]; error?: string }> {
  const { data, error } = await supabase.rpc('admin_collections');
  if (error || !Array.isArray(data)) return { items: [], error: 'Impossible de charger les collections.' };
  const items = data.flatMap((row) => {
    const c = parse(row);
    return c ? [{ ...c, active: Boolean((row as Record<string, unknown>).active) }] : [];
  });
  return { items };
}

function message(error: { message?: string } | null, fallback: string): string {
  const m = error?.message ?? '';
  return m && !/^(permission|JWT|new row|duplicate)/i.test(m) && m.length < 160 ? m : fallback;
}

export async function saveCollection(input: { id: string | null; title: string; subtitle: string; slug: string; productIds: string[] }): Promise<{ id?: string; error?: string }> {
  const { data, error } = await supabase.rpc('admin_save_collection', {
    p_id: input.id, p_title: input.title, p_subtitle: input.subtitle || null, p_slug: input.slug, p_product_ids: input.productIds,
  });
  if (error) return { error: message(error, 'Enregistrement impossible. Réessayez.') };
  return { id: typeof data === 'string' ? data : input.id ?? undefined };
}

export async function setCollectionActive(id: string, active: boolean): Promise<{ error?: string }> {
  const { error } = await supabase.rpc('admin_set_collection_active', { p_id: id, p_active: active });
  return error ? { error: message(error, 'Changement impossible. Réessayez.') } : {};
}

export async function deleteCollection(id: string): Promise<{ error?: string }> {
  const { error } = await supabase.rpc('admin_delete_collection', { p_id: id });
  return error ? { error: message(error, 'Suppression impossible. Réessayez.') } : {};
}
