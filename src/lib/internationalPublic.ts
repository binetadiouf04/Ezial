import { useEffect, useState } from 'react';
import type { PublicInternationalInfo } from './supabaseInternational';

// Données publiques d'Ezial International, partagées par le pied de page
// (lien affiché seulement si l'offre est activée) et la page /international.
// Une requête par chargement de page ; une offre désactivée (ou une erreur) est gardée
// 10 minutes seulement, pour ne pas interroger la base à chaque affichage du pied de page.
let cache: PublicInternationalInfo | null = null;
let disabledUntil = 0;
const DISABLED_TTL_MS = 10 * 60 * 1000;
let inFlight: Promise<PublicInternationalInfo> | null = null;

export function loadPublicInternationalInfo(): Promise<PublicInternationalInfo> {
  if (cache) return Promise.resolve(cache);
  if (Date.now() < disabledUntil) return Promise.resolve({ enabled: false, countries: [], categories: [], seo: {}, attributeRules: [] });
  if (!inFlight) {
    // Chargé à la demande : le code de l'international n'alourdit pas le premier affichage.
    inFlight = import('./supabaseInternational').then((m) => m.fetchPublicInternationalInfo())
      .then((info) => {
        if (info.enabled) cache = info;
        else disabledUntil = Date.now() + DISABLED_TTL_MS;
        return info;
      })
      .finally(() => { inFlight = null; });
  }
  return inFlight;
}

/** null pendant le chargement ; sinon les données (enabled: false si désactivée ou en cas d'erreur). */
export function usePublicInternationalInfo(): PublicInternationalInfo | null {
  const [info, setInfo] = useState<PublicInternationalInfo | null>(cache);
  useEffect(() => {
    let cancelled = false;
    void loadPublicInternationalInfo().then((value) => { if (!cancelled) setInfo(value); });
    return () => { cancelled = true; };
  }, []);
  return info;
}
