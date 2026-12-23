import { createContext, useContext } from 'react';

// Boutique pour laquelle un administrateur saisit des produits (avec l'autorisation de la boutique, vérifiée par la base).
// Hors de ce contexte, le formulaire produit agit pour la boutique du vendeur connecté, comme toujours.
export interface ActingShop { shopId: string; shopName: string; isOfficial: boolean; backRoute: string }

export const ActingShopContext = createContext<ActingShop | null>(null);

export const useActingShop = (): ActingShop | null => useContext(ActingShopContext);
