// Notifications du téléphone : qui les a activées sur CET appareil, et que faire à l'ouverture.
// TypeScript pur, sans accès réseau ni DOM (testé par src/lib/pushDeviceCore.test.mjs).

const MAX_ACCOUNTS = 6;

/** Comptes mémorisés sur l'appareil. Accepte l'ancien format (un seul identifiant, sans crochets). */
export function parseAccounts(raw: string | null | undefined): string[] {
  const text = (raw ?? '').trim();
  if (!text) return [];
  if (!text.startsWith('[')) return [text];
  try {
    const list: unknown = JSON.parse(text);
    return Array.isArray(list) ? list.filter((v): v is string => typeof v === 'string' && v !== '').slice(0, MAX_ACCOUNTS) : [];
  } catch {
    return [];
  }
}

/** Le plus récent d'abord, sans doublon. */
export function withAccount(list: string[], userId: string): string[] {
  return [userId, ...list.filter((id) => id !== userId)].slice(0, MAX_ACCOUNTS);
}

export function withoutAccount(list: string[], userId: string): string[] {
  return list.filter((id) => id !== userId);
}

export interface DeviceState {
  permission: string;
  /** Ce compte a lui-même activé les notifications sur cet appareil. */
  activatedHere: boolean;
  /** L'appareil a encore une inscription auprès d'Apple / Google. */
  hasSubscription: boolean;
  /** Inscription enregistrée pour ce compte ; null = réponse inconnue (réseau). */
  registered: boolean | null;
}

/**
 * À l'ouverture : ne rien faire, mémoriser le compte (inscrit avant que la mémoire existe), rattacher
 * l'inscription existante, ou en recréer une (iOS peut l'effacer alors que l'autorisation reste donnée).
 * Jamais d'inscription pour un compte qui ne l'a pas demandé sur cet appareil.
 */
export function deviceAction(s: DeviceState): 'none' | 'remember' | 'save' | 'resubscribe' {
  if (s.permission !== 'granted') return 'none';
  if (s.hasSubscription && s.registered === true) return s.activatedHere ? 'none' : 'remember';
  if (!s.activatedHere) return 'none';
  if (!s.hasSubscription) return 'resubscribe';
  return s.registered === false ? 'save' : 'none';
}
