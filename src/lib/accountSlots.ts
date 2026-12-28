// Deux comptes ouverts en même temps sur le même appareil : l'espace boutique (/pro) et le compte cliente.
//
// Avant (28 déc. 2026) : une seule session par site. Se connecter comme cliente écrasait la session de la boutique,
// et l'inverse ; il fallait se reconnecter à chaque fois et la boutique ne recevait plus ses alertes.
//
// Principe : supabase-js garde sa clé de stockage habituelle (jamais changée : personne n'est déconnecté). Une 2e
// place, « …-boutique », n'est créée que lorsque DEUX comptes différents sont ouverts. Une session est toujours
// DÉPLACÉE, jamais copiée : deux copies du même jeton de renouvellement se feraient déconnecter par le serveur.
// Sans 2e place, tout fonctionne comme avant (un même compte peut acheter et vendre).
// TypeScript pur, sans accès réseau ni DOM (testé par src/lib/accountSlots.test.mjs).

export interface KeyStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface SlotEnv {
  /** Page de l'espace boutique (/pro) du site public. */
  inShopArea: () => boolean;
  /** Une boutique est ouverte sur cet appareil (repère de l'espace boutique). */
  shopOpenHere: () => boolean;
}

export const SHOP_SLOT_SUFFIX = '-boutique';
const TOKEN_KEY = /^sb-.+-auth-token$/;

export interface SlotSession { userId: string; sessionId: string | null }

function sessionIdOf(accessToken: unknown): string | null {
  if (typeof accessToken !== 'string') return null;
  const part = accessToken.split('.')[1];
  if (!part) return null;
  try {
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const claims = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='))) as { session_id?: unknown };
    return typeof claims.session_id === 'string' ? claims.session_id : null;
  } catch {
    return null;
  }
}

/** Compte et identifiant de session d'une valeur enregistrée par supabase-js ; null si illisible. */
export function readSlot(raw: string | null | undefined): SlotSession | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { access_token?: unknown; user?: { id?: unknown } | null } | null;
    const userId = v?.user?.id;
    return typeof userId === 'string' && userId ? { userId, sessionId: sessionIdOf(v?.access_token) } : null;
  } catch {
    return null;
  }
}

export function createAccountStorage(store: KeyStore, env: SlotEnv): KeyStore {
  const activeKey = (key: string): string => {
    const shopKey = key + SHOP_SLOT_SUFFIX;
    return env.inShopArea() && store.getItem(shopKey) !== null ? shopKey : key;
  };
  return {
    getItem: (key) => store.getItem(TOKEN_KEY.test(key) ? activeKey(key) : key),
    removeItem: (key) => store.removeItem(TOKEN_KEY.test(key) ? activeKey(key) : key),
    setItem: (key, value) => {
      if (!TOKEN_KEY.test(key)) { store.setItem(key, value); return; }
      const next = readSlot(value);
      if (!next) { store.setItem(activeKey(key), value); return; }
      const shopKey = key + SHOP_SLOT_SUFFIX;
      const mainRaw = store.getItem(key);
      const main = readSlot(mainRaw);
      const shop = readSlot(store.getItem(shopKey));
      // Renouvellement d'une session déjà ouverte : elle reste à sa place, même si la page a changé entre-temps.
      if (next.sessionId && next.sessionId === shop?.sessionId) { store.setItem(shopKey, value); return; }
      if (next.sessionId && next.sessionId === main?.sessionId) { store.setItem(key, value); return; }
      // Nouvelle connexion.
      if (env.inShopArea()) {
        const separate = shop !== null || (main !== null && main.userId !== next.userId);
        store.setItem(separate ? shopKey : key, value);
        return;
      }
      if (mainRaw && main && !shop && main.userId !== next.userId && env.shopOpenHere()) store.setItem(shopKey, mainRaw);
      store.setItem(key, value);
    },
  };
}

/** Comptes connectés sur cet appareil (au plus deux), et si la boutique a sa propre session. */
export function connectedAccounts(store: Pick<KeyStore, 'getItem'>, keys: string[]): { userIds: string[]; separateShop: boolean } {
  const ids = keys.filter((k) => TOKEN_KEY.test(k) || TOKEN_KEY.test(k.slice(0, -SHOP_SLOT_SUFFIX.length)))
    .map((k) => readSlot(store.getItem(k))?.userId).filter((id): id is string => Boolean(id));
  return { userIds: [...new Set(ids)], separateShop: keys.some((k) => k.endsWith(`-auth-token${SHOP_SLOT_SUFFIX}`)) };
}

/** Changement d'espace (site ↔ boutique) : à recharger seulement si les deux comptes sont séparés. */
export function isShopPath(route: string): boolean {
  const path = route.split('?')[0].split('#')[0];
  return path === '/pro' || path.startsWith('/pro/');
}
