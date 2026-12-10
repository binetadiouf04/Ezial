// Fenêtre « Règles de vente et d'hygiène » d'Ezial Pro : décision pure (sans
// réseau), testée par sellerRulesCore.test.mjs. Le serveur
// (docs/sql/regles-vendeurs-acceptation.sql) décide de tout.

type RpcError = { code?: string; message?: string } | null | undefined;

/** La fonction serveur est-elle absente (migration pas encore exécutée) ? */
export function isSellerRulesRpcMissing(error: RpcError): boolean {
  if (!error) return false;
  if (error.code === 'PGRST202' || error.code === '42883') return true;
  return !error.code && /could not find the function/i.test(error.message ?? '');
}

/**
 * Faut-il afficher la fenêtre ? Seulement quand le serveur répond clairement
 * qu'une boutique de ce compte n'a pas accepté la version en vigueur.
 * Migration absente, erreur réseau, réponse illisible ou compte sans
 * boutique : jamais de fenêtre (rien n'est bloqué).
 */
export function shouldShowSellerRules(data: unknown, error: RpcError): boolean {
  if (error) return false;
  if (!data || typeof data !== 'object') return false;
  const d = data as { hasShop?: unknown; accepted?: unknown };
  return d.hasShop === true && d.accepted === false;
}
