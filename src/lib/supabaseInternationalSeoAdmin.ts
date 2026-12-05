import { supabase } from './supabaseClient';
import { isModuleMissing } from './supabaseFeatureDetect';

// Ezial Admin › International › Pages SEO : textes facultatifs des pages /livraison-internationale/ (international-5-seo.sql).
// Lecture et écriture par les fonctions admin_intl_seo_list / admin_intl_seo_save (admins seulement, jamais d'accès direct à la table).

export interface IntlSeoFaqItem { q: string; a: string }

/** Textes envoyés à la base : champ vide = texte automatique ; tout vide = retour complet aux textes automatiques. */
export interface IntlSeoPageData { title: string; description: string; h1: string; intro: string; faq: IntlSeoFaqItem[] }

export interface IntlSeoPage {
  key: string; // 'main' ou code pays à 2 lettres
  title: string | null;
  description: string | null;
  h1: string | null;
  intro: string | null;
  faq: IntlSeoFaqItem[];
  updatedAt: string | null;
}

export interface IntlSeoCountry { code: string; name: string; enabled: boolean; published: boolean }

export interface IntlSeoAdmin { enabled: boolean; countries: IntlSeoCountry[]; pages: IntlSeoPage[] }

const strOrNull = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const arr = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);

function friendly(error: { code?: string; message?: string }, fallback: string): string {
  if (error.code === 'P0001' && error.message) return error.message;
  return fallback;
}

export async function fetchIntlSeoAdmin(): Promise<{ supported: false } | { supported: true; data?: IntlSeoAdmin; error?: string }> {
  const { data, error } = await supabase.rpc('admin_intl_seo_list');
  if (error) {
    if (isModuleMissing(error)) return { supported: false };
    return { supported: true, error: friendly(error, 'Impossible de charger les textes des pages SEO.') };
  }
  const v = (data ?? {}) as Record<string, unknown>;
  return {
    supported: true,
    data: {
      enabled: v.enabled === true,
      countries: arr(v.countries).map((c) => ({ code: String(c.code ?? ''), name: String(c.name ?? c.code ?? ''), enabled: c.enabled === true, published: c.published === true })),
      pages: arr(v.pages).map((p) => ({
        key: String(p.key ?? ''), title: strOrNull(p.title), description: strOrNull(p.description), h1: strOrNull(p.h1), intro: strOrNull(p.intro),
        faq: arr(p.faq).map((f) => ({ q: String(f.q ?? ''), a: String(f.a ?? '') })), updatedAt: strOrNull(p.updatedAt),
      })),
    },
  };
}

export async function saveIntlSeoPage(key: string, page: IntlSeoPageData): Promise<{ error?: string; reset?: boolean }> {
  const { data, error } = await supabase.rpc('admin_intl_seo_save', { p_key: key, p_data: page });
  if (error) return { error: friendly(error, 'Enregistrement impossible.') };
  return { reset: (data as { reset?: unknown } | null)?.reset === true };
}
