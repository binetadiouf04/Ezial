# Orange Money — versement des vendeurs par Cash-In

État au 29 nov. 2026 : le code est prêt et **éteint**. Rien n'est versé tant que les quatre verrous ci-dessous ne sont pas ouverts.
Source : documentation officielle « Orange Money API » v1.1.0 (section Cash In), reçue en PDF.

## Ce que fait le Cash-In
Crédite le portefeuille d'un numéro Orange Money depuis le portefeuille d'un **partenaire** (compte payeur : numéro à 9 chiffres + code PIN,
chiffré avec la clé publique d'Orange). Réponse `SUCCESS` ou `PENDING` ; l'état final est lu avec
`GET /api/eWallet/v1/transactions/{transactionId}/status` (au plus 24 h). Erreur `51` : en attente, ne pas renvoyer.

## Code (supabase/functions/_shared/payments/orange-money-payout.ts)
- Jeton : mêmes identifiants que l'encaissement (`ORANGE_MONEY_CLIENT_ID` / `ORANGE_MONEY_CLIENT_SECRET`).
- Clé publique : `GET /api/account/v1/publicKeys`, mise en cache, rechargée sur l'erreur `4003`.
- Versement : `POST` sur `ORANGE_MONEY_CASHIN_PATH` (défaut `/api/eWallet/v1/cashins`, **à confirmer** : l'adresse est coupée dans le PDF reçu).
- Référence envoyée à Orange : `ezp-` + 40 caractères de SHA-256 de la clé d'idempotence (≤ 50 caractères, déterministe).
- Résultats : `accepted` (n'est PAS un succès), `rejected` (refus certain : solde, numéro inexistant…), `uncertain` (réseau, 5xx, code 51 :
  rapproché, **jamais renvoyé**), `retryable_before_send` (401/403/404/405/429, clé 4003 persistante : rien n'a été traité).
- Plafond par versement : `ORANGE_MONEY_PAYOUT_MAX_FCFA` (100 000 FCFA par défaut), vérifié avant tout appel.
- Le solde du compte payeur n'est pas lu (adresse absente du PDF) : Orange refuse avec `2020` si les fonds manquent.
- Incertitudes à lever au premier essai réel : chiffrement RSA sous Deno (node:crypto, testé seulement sous Node), forme exacte de la réponse de `publicKeys`, remplissage RSA (`ORANGE_MONEY_PIN_PADDING` =
  `pkcs1` par défaut, ou `oaep`).

## Les quatre verrous (tous fermés aujourd'hui)
1. Secrets de la fonction Edge absents : `ORANGE_MONEY_PAYOUT_ENABLED`, `ORANGE_MONEY_PAYOUT_MSISDN`, `ORANGE_MONEY_PAYOUT_PIN`
   (saisis par la propriétaire dans Supabase → Edge Functions → Secrets, jamais dans le chat ni dans le dépôt).
2. `ORANGE_MONEY_PAYOUT_ENABLED` ≠ `true`.
3. Fonction `payouts-dispatch` non déployée et non planifiée (voir `docs/paiements-decaissements.md`).
4. `payment_settings.payouts_enabled = false`.

## Mise en route (plus tard, dans cet ordre)
1. Obtenir d'Orange l'activation du Cash-In sur l'application et le compte payeur ; confirmer l'adresse du Cash-In.
2. Saisir les secrets, avec `ORANGE_MONEY_PAYOUT_MAX_FCFA` bas, puis déployer `payouts-dispatch` et planifier la tâche.
3. Premier essai avec **un seul vendeur et un petit montant**, `payouts_enabled = true` ; relire le statut chez Orange.
4. Élargir ensuite.
