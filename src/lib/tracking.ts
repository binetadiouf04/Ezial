import {
  CONSENT_KEY, consentSignals, isPrivateArea, isSensitivePath, parseConsent, sanitizePath, toGa4, toMeta,
  type CommerceEvent, type ConsentState,
} from './trackingCore';

// Suivi Google Analytics 4 + pixel Meta. Les balises de base sont dans index.html (jamais sur admin / livreur) ; ce module envoie
// les pages vues et les événements de commerce. Règles : jamais dans l'espace vendeur (/pro), aucune donnée personnelle,
// adresses nettoyées (numéros de commande retirés), consentement respecté (Google Consent Mode v2 + consentement Meta).
// Tout est sans effet (jamais d'erreur) si une balise est absente ou bloquée.
const GA_ID = 'G-4X56TC92EV';
const STAFF_HOST = /^(admin|livreur)\./;

type Gtag = (...args: unknown[]) => void;
type Fbq = ((...args: unknown[]) => void) & { disablePushState?: boolean };
declare global { interface Window { gtag?: Gtag; fbq?: Fbq; dataLayer?: unknown[] } }

const active = (): boolean => typeof window !== 'undefined' && !STAFF_HOST.test(window.location.hostname);
const currentPath = (): string => (window.location.pathname.replace(/\/+$/, '') || '/') + window.location.search;

// ---------------------------------------------------------------- consentement

export function getConsent(): ConsentState | null {
  try { return parseConsent(window.localStorage.getItem(CONSENT_KEY)); } catch { return null; }
}

function applyConsent(c: ConsentState | null): void {
  if (!active()) return;
  try { window.gtag?.('consent', 'update', consentSignals(c)); } catch { /* sans effet */ }
  try { window.fbq?.('consent', c?.marketing === true ? 'grant' : 'revoke'); } catch { /* sans effet */ }
}

/** Enregistre le choix (« Accepter » = mesure d'audience + publicité ; « Refuser » = rien) et l'applique tout de suite. */
export function setConsent(accept: boolean): void {
  const state: ConsentState = { v: 1, analytics: accept, marketing: accept, at: new Date().toISOString() };
  try { window.localStorage.setItem(CONSENT_KEY, JSON.stringify(state)); } catch { /* stockage indisponible */ }
  applyConsent(state);
  window.dispatchEvent(new Event('ezial:consent-changed'));
  // Choix « accepter » donné après coup : la page courante compte tout de suite.
  if (accept) { lastPageKey = ''; trackPageView(currentPath()); }
}

export const openConsentEvent = 'ezial:consent-open';
export function openConsentChoices(): void { window.dispatchEvent(new Event(openConsentEvent)); }

// ---------------------------------------------------------------- envoi

function sendGa(name: string, params: Record<string, unknown>, location: string): void {
  try {
    window.gtag?.('event', name, { ...params, page_location: `${window.location.origin}${location}`, page_title: document.title });
  } catch { /* sans effet */ }
}

// Meta lit l'adresse réelle de la page : sur une page de commande ou de compte, l'adresse est remplacée UN INSTANT par sa version
// nettoyée (sans numéro de commande) pendant l'envoi.
function sendMeta(kind: 'track' | 'trackCustom', name: string, params: Record<string, unknown>, eventId?: string): void {
  const fbq = window.fbq;
  if (!fbq) return;
  const real = window.location.pathname + window.location.search + window.location.hash;
  const clean = sanitizePath(currentPath());
  const swap = isSensitivePath(real) && clean !== real;
  try {
    if (swap) window.history.replaceState(window.history.state, '', clean);
    if (eventId) fbq(kind, name, params, { eventID: eventId }); else fbq(kind, name, params);
  } catch { /* sans effet */ } finally {
    if (swap) { try { window.history.replaceState(window.history.state, '', real); } catch { /* sans effet */ } }
  }
}

let lastPageKey = '';

/** Page vue (adresse nettoyée). Appelée à chaque changement de page ; jamais dans l'espace vendeur. */
export function trackPageView(pathAndSearch: string): void {
  try { trackPageViewUnsafe(pathAndSearch); } catch { /* le suivi ne doit jamais gêner le site */ }
}

function trackPageViewUnsafe(pathAndSearch: string): void {
  if (!active()) return;
  const privateArea = isPrivateArea(pathAndSearch);
  (window as unknown as Record<string, unknown>)[`ga-disable-${GA_ID}`] = privateArea; // coupe tout envoi Google dans l'espace vendeur
  if (privateArea) { lastPageKey = ''; return; }
  const clean = sanitizePath(pathAndSearch);
  if (clean === lastPageKey) return; // même page : jamais deux fois de suite
  lastPageKey = clean;
  sendGa('page_view', {}, clean);
  if (!isSensitivePath(pathAndSearch)) sendMeta('track', 'PageView', {});
}

/** Événement de commerce : GA4 (noms officiels) + Meta (standard ou personnalisé). */
export function trackCommerce(event: CommerceEvent): void {
  try {
    if (!active() || isPrivateArea(currentPath())) return;
    const ga = toGa4(event);
    sendGa(ga.name, ga.params, sanitizePath(currentPath()));
    const meta = toMeta(event);
    sendMeta(meta.kind, meta.name, meta.params, meta.eventId);
  } catch { /* le suivi ne doit jamais gêner le site (ni afficher une page d'erreur) */ }
}

/** Un seul envoi par clé et par appareil (ex. achat d'une commande), même si la page est rouverte. */
export function trackOnce(key: string, event: CommerceEvent): void {
  const storageKey = `ezial-tracked:${key}`;
  try {
    if (window.localStorage.getItem(storageKey)) return;
    window.localStorage.setItem(storageKey, '1');
  } catch { /* stockage indisponible : on envoie quand même, une fois par chargement */ }
  trackCommerce(event);
}
