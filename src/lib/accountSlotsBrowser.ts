import { readProMarker } from '@/pro/proAuthMarker';
import { getStaffSpace } from './staffSpace';
import { connectedAccounts, createAccountStorage, isShopPath, type KeyStore } from './accountSlots';

// Branchement de src/lib/accountSlots.ts sur le navigateur. admin.ezial.net et livreur.ezial.net ont déjà leur
// propre stockage (autre domaine) : jamais concernés.

const memory = new Map<string, string>();
/** localStorage, ou mémoire si le navigateur le refuse (navigation privée, données bloquées). */
const safeStore: KeyStore = {
  getItem: (k) => { try { return window.localStorage.getItem(k); } catch { return memory.get(k) ?? null; } },
  setItem: (k, v) => { try { window.localStorage.setItem(k, v); } catch { memory.set(k, v); } },
  removeItem: (k) => { memory.delete(k); try { window.localStorage.removeItem(k); } catch { /* rien à faire */ } },
};

export const accountStorage: KeyStore = createAccountStorage(safeStore, {
  inShopArea: () => getStaffSpace() === null && isShopPath(window.location.pathname),
  shopOpenHere: () => getStaffSpace() === null && readProMarker()?.role === 'seller',
});

function accounts() {
  try { return connectedAccounts(window.localStorage, Object.keys(window.localStorage)); } catch { return { userIds: [], separateShop: false }; }
}

/** L'autre compte connecté sur cet appareil (boutique ou cliente), s'il y en a un. */
export function otherConnectedAccount(userId: string): string | null {
  return accounts().userIds.find((id) => id !== userId) ?? null;
}

/** Passer d'un espace à l'autre demande de relire la page : ce n'est pas le même compte. */
export function changesAccount(from: string, to: string): boolean {
  return isShopPath(from) !== isShopPath(to) && getStaffSpace() === null && accounts().separateShop;
}
