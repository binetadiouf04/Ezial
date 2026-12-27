// Brouillon automatique du formulaire produit (Ezial Pro) — code pur, testé par
// src/lib/productDraftCore.test.mjs. Utilisé par src/pro/pages/seller/SellerProductForm.tsx.
//
// Le brouillon est un vrai produit en base (products.status = 'draft') : créé
// seulement quand le formulaire contient quelque chose (titre, description,
// prix ou média), puis mis à jour pendant la saisie et à la sortie. Son
// identifiant est mémorisé par boutique dans ce navigateur pour que « Ajouter
// un produit » reprenne le même brouillon au lieu d'en créer un second. Le
// quota de produits publiés ne s'applique jamais à un brouillon (la base ne
// compte que les produits publiés).

/** Délai après la dernière modification avant l'enregistrement automatique. */
export const DRAFT_AUTOSAVE_DELAY_MS = 1500;

export interface DraftContentInput {
  name: string;
  description: string;
  price: string;
  mediaCount: number;
}

/** Vrai dès qu'il y a de quoi garder : jamais de brouillon vide. */
export function hasMeaningfulDraftContent(input: DraftContentInput): boolean {
  if (input.name.trim() !== '' || input.description.trim() !== '') return true;
  if (input.mediaCount > 0) return true;
  const price = Number.parseInt(input.price, 10);
  return Number.isFinite(price) && price > 0;
}

/**
 * Ce qui bloque l'enregistrement. « Publier » exige tout ; un brouillon se
 * garde même incomplet. Seule exception : les bijoux en or véritable, que la
 * base refuse aussi en brouillon.
 */
export function blockingProductErrors(errors: Record<string, string>, status: 'draft' | 'published'): Record<string, string> {
  if (status === 'published') return errors;
  return errors.gold ? { gold: errors.gold } : {};
}

/**
 * L'enregistrement automatique ne touche qu'un produit nouveau (pas encore en
 * base) ou un brouillon : jamais un produit publié, désactivé ou signalé, dont
 * les modifications ne doivent partir qu'au clic sur « Enregistrer ».
 */
export function canAutosaveProduct(existingStatus: string | null): boolean {
  return existingStatus === null || existingStatus === 'draft';
}

/** Sérialisation stable (clés triées) : même contenu = même signature. */
export function draftSignature(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v !== undefined) out[key] = sortKeys(v);
    }
    return out;
  }
  return value;
}

export interface AutosaveDecisionInput {
  signature: string;
  lastSavedSignature: string | null;
  meaningful: boolean;
  allowed: boolean;
}

/** Faut-il enregistrer maintenant ? (rien de nouveau, rien à garder ou pas permis : non) */
export function shouldAutosave(input: AutosaveDecisionInput): boolean {
  if (!input.allowed || !input.meaningful) return false;
  if (input.lastSavedSignature === null) return false; // état de départ pas encore relevé
  return input.signature !== input.lastSavedSignature;
}

export type DraftSaveState = 'idle' | 'saving' | 'saved' | 'error';

/** Texte court de l'indicateur discret. */
export function draftStatusLabel(state: DraftSaveState): string {
  switch (state) {
    case 'saving': return 'Enregistrement…';
    case 'saved': return 'Brouillon enregistré';
    case 'error': return 'Brouillon non enregistré';
    default: return '';
  }
}

// --- Mémoire du brouillon en cours (par boutique, dans ce navigateur) -------

type ReadableStorage = { getItem(key: string): string | null };
type WritableStorage = ReadableStorage & { setItem(key: string, value: string): void; removeItem(key: string): void };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function draftMemoryKey(shopId: string): string {
  return `ezial:brouillon-produit:${shopId}`;
}

/** Identifiant du brouillon mémorisé pour cette boutique, ou null (stockage absent, bloqué ou valeur invalide). */
export function readRememberedDraftId(storage: ReadableStorage | null | undefined, shopId: string | null | undefined): string | null {
  if (!storage || !shopId) return null;
  try {
    const value = storage.getItem(draftMemoryKey(shopId));
    return value && UUID_RE.test(value) ? value : null;
  } catch {
    return null;
  }
}

export function rememberDraftId(storage: WritableStorage | null | undefined, shopId: string | null | undefined, productId: string): void {
  if (!storage || !shopId || !UUID_RE.test(productId)) return;
  try { storage.setItem(draftMemoryKey(shopId), productId); } catch { /* navigation privée, stockage plein : ignoré */ }
}

/** Oublie le brouillon mémorisé (seulement s'il s'agit de `onlyId` quand il est donné). */
export function forgetDraftId(storage: WritableStorage | null | undefined, shopId: string | null | undefined, onlyId?: string | null): void {
  if (!storage || !shopId) return;
  try {
    if (onlyId && storage.getItem(draftMemoryKey(shopId)) !== onlyId) return;
    storage.removeItem(draftMemoryKey(shopId));
  } catch { /* ignoré */ }
}

/** localStorage si disponible, sinon null (navigation privée, aperçu, accès refusé). */
export function safeLocalStorage(): WritableStorage | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

// --- Médias téléversés par l'enregistrement automatique ---------------------

export interface DraftMediaLike<F, E> {
  key: string;
  file?: F;
  existing?: E;
}

/**
 * Rattache aux éléments du formulaire les médias que l'enregistrement
 * automatique vient de téléverser : un élément devient « déjà en base »
 * seulement si c'est encore exactement le même fichier (pas recadré ni
 * remplacé entre-temps). Les éléments rattachés perdent leurs fichiers locaux,
 * comme un média chargé depuis la base.
 */
export function applyAttachedMedia<F, E, T extends DraftMediaLike<F, E>>(
  items: T[],
  attached: ReadonlyMap<string, { file: F; existing: E }>,
): T[] {
  let changed = false;
  const next = items.map((item) => {
    if (item.existing || !item.file) return item;
    const a = attached.get(item.key);
    if (!a || a.file !== item.file) return item;
    changed = true;
    return { ...item, existing: a.existing, file: undefined, originalFile: undefined, logoFile: undefined, coverFile: undefined, brandingOverlay: undefined } as T;
  });
  return changed ? next : items;
}

/**
 * Après un téléversement : un média supprimé, recadré ou remplacé pendant
 * l'envoi ne doit pas rester en base (sinon une photo retirée réapparaîtrait).
 */
export function isUploadStillWanted<F>(current: { key: string; file?: F }[], key: string, file: F): boolean {
  const item = current.find((i) => i.key === key);
  return Boolean(item && item.file === file);
}
