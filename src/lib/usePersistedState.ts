import { useCallback, useEffect, useRef, useState } from 'react';

// État d'une page de liste (onglet, tri, filtres) gardé pour la session : après une fiche produit puis « Retour », la boutique
// ou la catégorie se rouvre exactement dans le même état (avec le défilement restauré par historyScroll).
const PREFIX = 'ezial:ui:';

function read<T>(key: string, isValid: (v: unknown) => boolean, fallback: T): T {
  try {
    const raw = window.sessionStorage.getItem(PREFIX + key);
    if (raw === null) return fallback;
    const value = JSON.parse(raw) as unknown;
    return isValid(value) ? (value as T) : fallback;
  } catch { return fallback; }
}

export function usePersistedState<T>(key: string, initial: T, isValid: (v: unknown) => boolean): [T, (next: T | ((prev: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => (typeof window === 'undefined' ? initial : read(key, isValid, initial)));
  const keyRef = useRef(key);
  // La page est réutilisée pour une autre boutique / catégorie : on relit l'état de la nouvelle clé.
  useEffect(() => {
    if (keyRef.current === key) return;
    keyRef.current = key;
    setValue(read(key, isValid, initial));
  }, [key, initial, isValid]);
  useEffect(() => {
    try { window.sessionStorage.setItem(PREFIX + keyRef.current, JSON.stringify(value)); } catch { /* stockage indisponible : sans effet */ }
  }, [value]);
  const set = useCallback((next: T | ((prev: T) => T)) => setValue(next), []);
  return [value, set];
}
