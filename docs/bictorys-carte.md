# Paiement par carte bancaire (Visa / Mastercard) — Bictorys

Bictorys sert **uniquement** au paiement par carte. Wave et Orange Money restent intégrés en direct, sans changement.
Le client saisit sa carte sur la **page de paiement sécurisée Bictorys** (3-D Secure compris) : Ezial ne reçoit ni ne stocke
aucune donnée bancaire.

Source : documentation officielle Bictorys (« Intégration », « Comprendre l'API de paiement »). Aucun endpoint ni
paramètre hors de cette documentation n'est utilisé.

## Ce qui est en place

| Élément | Emplacement |
| --- | --- |
| Appels API (création, statut, webhook, remboursement) | `supabase/functions/_shared/payments/bictorys.ts` |
| Orchestration (lancement, webhook, rapprochement) | `supabase/functions/_shared/payments/card.ts` |
| Fonction Edge (4 routes) | `supabase/functions/card-payments/index.ts` |
| Migration (exécutée en production le 30 nov. 2026) | `docs/sql/paiement-carte-bictorys.sql` (+ `-retour.sql`) |
| Tests simulés | `bictorys.test.ts` (dans `npm run test:security`), banc SQL `supabase/tests/fournisseurs/tests10` |
| Checkout (option affichée seulement si autorisée) | `src/pages/CheckoutPage.tsx`, `src/components/CardPayment.tsx` |
| Ezial Admin → Paiements → « Carte bancaire (Bictorys) » | `src/pro/pages/admin/AdminCardPayments.tsx` |
| Ezial Admin → Remboursements (moyen « Carte (dashboard Bictorys) ») | `src/pro/pages/admin/AdminRefunds.tsx` |

Routes de la fonction `card-payments` (déployée sans vérification JWT de la plateforme ; chaque route vérifie ses accès) :

- `POST …/functions/v1/card-payments/initiate` — client connecté ; crée la page Bictorys (montant relu en base).
- `POST …/functions/v1/card-payments/webhook` — **URL à saisir chez Bictorys** ; répond toujours 200.
- `POST …/functions/v1/card-payments/reconcile` — tâche planifiée `card-payments-reconcile` (toutes les 5 min).
- `POST …/functions/v1/card-payments/refund` — Ezial Admin ; remboursement total par API, éteint par défaut.

## Parcours

1. Le client choisit « Carte bancaire » (proposée seulement si la base l'autorise : API prête et vérifiée depuis moins d'une
   heure, **et** interrupteur Admin allumé, ou compte testeur de paiement).
2. La commande est « à payer en ligne » (même délai que pour Orange Money) : préparation et livraison restent bloquées.
3. `POST /pay/v1/charges?payment_type=card&payment_category=card` avec la clé publique ; le client est envoyé sur `link`.
4. Bictorys envoie le webhook : authenticité vérifiée (HMAC `X-Webhook-Signature` / `X-Webhook-Timestamp`, sinon
   `X-Secret-Key`), journalisation unique, puis vérification ponctuelle `GET /pay/v1/transactions/{id}/status`.
5. La base confirme par `payments_confirm` (contrôle du montant, double paiement, commande annulée) : règles existantes.
6. Refus / annulation : tentative close, le client peut réessayer jusqu'au délai. Abandon : commande annulée après le délai
   de grâce, stock remis (règle existante). Paiement tardif ou en double : anomalie dans Ezial Admin.

## Secrets (Supabase → Edge Functions → Secrets)

| Nom | Obligatoire | Valeur |
| --- | --- | --- |
| `BICTORYS_API_URL` | oui | `https://api.test.bictorys.com` (test) ou `https://api.bictorys.com` (production) |
| `BICTORYS_API_KEY` | oui | clé **publique** (`test_public-…` ou `public-…`) |
| `BICTORYS_WEBHOOK_SECRET` | oui | la « Secret Key » saisie dans Bictorys → Developers → Webhooks |
| `BICTORYS_PRIVATE_KEY` | non | clé privée, seulement pour le remboursement par API |
| `BICTORYS_REFUND_API_ENABLED` | non | `true` seulement après confirmation par Bictorys du remboursement par API |
| `BICTORYS_CHECKOUT_MODE` | non | `card` (défaut) ; `hosted` = page Bictorys sans `payment_type` (tous moyens) |

`PAYMENTS_RETURN_URL` / `PAYMENTS_CANCEL_URL` sont communs à Wave et Orange Money (défaut : page de la commande sur
www.ezial.net). Aucune variable n'est à ajouter dans Cloudflare.

## Activation

1. Saisir les trois secrets **de test** ; enregistrer l'URL du webhook et la même Secret Key dans le dashboard Bictorys
   (mode test). Dans les 5 minutes, Ezial Admin affiche « API Bictorys : prête (test) » et la carte est proposée aux
   seuls comptes testeurs : faire un paiement test réussi, un refusé, un abandonné.
2. Remplacer par les secrets **de production**, configurer le webhook de production, faire le micro-paiement de 500 FCFA
   de la checklist Bictorys.
3. Ezial Admin → Paiements → Carte bancaire : saisir les frais contractuels, puis allumer l'interrupteur (la base refuse tant
   que l'API de production n'est pas vérifiée).

## Remboursements

Une commande payée par carte crée un remboursement « manuel » (règle existante). L'administrateur rembourse depuis le
dashboard Bictorys (total ou partiel), puis « Marquer comme remboursé » avec le moyen « Carte (dashboard Bictorys) » et la
référence. Le remboursement total par API (`PUT /pay/v1/transactions/{id}/refund`) n'apparaît qu'une fois
`BICTORYS_PRIVATE_KEY` et `BICTORYS_REFUND_API_ENABLED=true` saisis.

## Retour arrière

`docs/sql/paiement-carte-bictorys-retour.sql` (uniquement si aucune commande « card » n'existe), puis supprimer la fonction
Edge `card-payments`.

## Fonds carte et trésorerie (décision du 1er déc. 2026)

Les paiements carte confirmés restent chez Bictorys jusqu'au reversement : ils ne sont **jamais** comptés comme trésorerie
disponible. Les versements vendeurs / fournisseurs et les remboursements ne partent que du solde réel des comptes Wave et
Orange Money. Ezial Admin → Paiements → Carte bancaire affiche : encaissé, frais (réels, sinon estimés), reversé à Ezial,
en attente de reversement (non disponible). Chaque virement reçu de Bictorys s'y enregistre (montant, date, référence).
Migration : `docs/sql/paiement-carte-bictorys-2-reversements.sql` (exécutée en production le 1er déc. 2026).

Décisions confirmées : Wave reste le moyen par défaut des fournisseurs « les deux » ; les remboursements carte restent
manuels en attendant la documentation officielle Bictorys ; la carte est destinée surtout à la diaspora.
