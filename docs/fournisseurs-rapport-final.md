# Automatisation fournisseurs, paiements et logistique : rapport final (29 nov. 2026)

Plan validé en six phases, réalisé avant le 12 déc. Tout ce qui touche à l'argent ou à un service externe non configuré est **éteint** (interrupteurs Admin, adaptateurs « non prêts »), avec un repli manuel pour chaque automatisation.

## 1. Ce qui est en production
| Phase | Contenu | Migration (exécutée en production, vérifiée) |
|---|---|---|
| 1 | Fiches fournisseurs, prix fournisseur privés, copie figée du coût par commande, page Admin Fournisseurs, champ « Prix fournisseur » | `fournisseurs-1-structure.sql` |
| 2 | Vrais points de collecte (adresse fournisseur, sinon boutique) dans le calcul des frais, journal logistique, frais de collecte supplémentaires à 0. Fonction Edge `calculate-delivery-fee` v27 | `fournisseurs-2-collecte.sql` + `livraison-tarification-production.sql` (versionnage) |
| 3 | Demandes fournisseur (une par fournisseur et par commande), rappel unique à 2 h, alerte Admin à 4 h, réponses conservées, interprétation FR/wolof prudente, webhook signé, envoi WhatsApp (éteint), page Admin « Demandes fournisseurs » | `fournisseurs-3-demandes.sql` ; fonctions Edge `supplier-whatsapp-webhook`, `supplier-whatsapp-dispatch` |
| 4 | Mission créée dès que tous les fournisseurs ont confirmé, arrêts fournisseur, départ interdit tant que tout n'est pas collecté et prêt, statut « En route vers le fournisseur » horodaté par le serveur, section « Fournisseurs à collecter » dans Ezial Livreur | `fournisseurs-4-missions.sql` |
| 5 | Versements fournisseurs : création au passage « en route », autorisation, envoi (éteint), rapprochement, « incertain » jamais renvoyé, paiement manuel avec référence, incidents et remboursements, page Admin « Versements fournisseurs » | `fournisseurs-5-versements.sql` ; code `supplier-payouts-dispatch` (non déployé, voir §4) |
| 6 | Suivi financier (CA, coûts d'achat, versé / restant, remboursements, marges brute et nette partielle tant que frais et coûts réels ne sont pas saisis), page Admin « Finance fournisseurs » | `fournisseurs-6-finance.sql` |

Chaque migration a son fichier `-retour.sql` (refusé tant qu'il y a des données à conserver) et son banc local.

## 2. Interrupteurs (tous éteints)
Admin > Demandes fournisseurs : envoi WhatsApp automatique, rappel à 2 h. Admin > Versements fournisseurs : paiements automatiques, Wave, Orange Money. Par fournisseur : « paiement automatique » (exige coordonnées vérifiées). Frais de collecte supplémentaires : `delivery_collection_settings` (éteint, 0 FCFA, aucune grille validée).
Un versement automatique exige : paiements automatiques ON + fournisseur de paiement ON + fournisseur autorisé et vérifié + adaptateur « prêt » + demande confirmée + livreur en route + paiement du client confirmé + prix connus + aucun incident ouvert + un seul versement vivant par demande.

## 3. Tests
- `tsc -b`, `eslint`, `npm run test:security` (tests unitaires, dont interprétation FR/wolof, signature Meta, versements avec adaptateurs simulés, cœur livreur), build complet avec prérendu.
- Banc `supabase/tests/fournisseurs/run.sh` (PostgreSQL local) : phases 1 à 6 appliquées deux fois, retours arrière, réapplication, non-régression des commandes et de la création de commande : **228 vérifications OK, 0 échec** au dernier passage. Bancs de non-régression : abonnement-om (302), orange-money, livraison-urgente (67), promotions (279), vendeur-annulation (185).
- **Non testé** : appels réels à Google Routes avec un fournisseur géolocalisé ; WhatsApp réel (Meta) ; Orange Cash-In réel ; Wave ; affichage navigateur des nouvelles pages Admin et de l'écran livreur ; parcours complet de bout en bout en production (aucune commande possible avant le 12 déc.).

## 4. Blocages externes (documentés, n'empêchent pas le déploiement)
1. **WhatsApp (Meta)** : compte Business, numéro vérifié, deux modèles approuvés (`docs/fournisseurs-whatsapp.md`), secrets de la fonction, webhook, planification de l'envoi. Une image d'en-tête par modèle (photo du premier produit) ; carrousel à étudier.
2. **Orange Cash-In** : autorisation de l'application, compte payeur, frais, plafonds. **Wave** : documentation des versements sortants non reçue (adaptateur « non configuré »).
3. **Déploiement de `supplier-payouts-dispatch`** et sa planification : à faire quand Orange Cash-In est autorisé (secret `SUPPLIER_PAYOUTS_DISPATCH_SECRET`, secrets Cash-In de `docs/orange-money/cash-in.md`).
4. **Grille de frais de collecte supplémentaires** : à valider après analyse du journal `order_logistics`.
5. Variables d'environnement de la fonction WhatsApp : `WHATSAPP_APP_SECRET`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`, `SUPPLIER_DISPATCH_SECRET`, `WHATSAPP_CLOUD_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TEMPLATE_SUPPLIER_REQUEST`, `WHATSAPP_TEMPLATE_SUPPLIER_REMINDER`, `WHATSAPP_TEMPLATE_LANGUAGE`, `PUBLIC_MEDIA_BASE_URL` (aucune valeur dans le dépôt).

## 5. Reste à faire côté personne avant le 12 déc.
- Saisir dans Admin > Fournisseurs : adresse de collecte + GPS, WhatsApp, prix fournisseur de chaque produit (sinon le prix manquant bloque le versement et alerte), puis passer une commande de test (testeurs de paiement) pour valider un parcours complet.
- Régénérer la clé secrète Orange, Supabase Pro, activer Orange Money pour tous au lancement (une ligne SQL).
- Interface non faite : réglage des frais de collecte supplémentaires et lecture du journal `order_logistics` dans l'Admin (données disponibles, lecture SQL).

## Compléments du 30 nov. 2026
- **Remboursements clients** (`docs/sql/remboursements-clients.sql`) : une file unique (réclamations approuvées et annulations de part payée), moyen de paiement initial, envoi automatique éteint ; fonction `refunds-dispatch` non déployée (Cash-In).
- **Moyen de paiement des fournisseurs** (`docs/sql/fournisseurs-7-moyen-paiement.sql`) : « Wave », « Orange Money » ou « Les deux » ; avec « Les deux », le fournisseur est payé par le moyen que l'acheteur a utilisé (Wave par défaut). Les vendeurs partenaires fonctionnaient déjà ainsi.
- **Vendeurs payés dès que la part est « prête »** (`docs/sql/vendeur-versement-a-la-preparation.sql`) : une part de livraison devient versable quand elle est marquée prête (paiement client confirmé, aucune réclamation ouverte), au lieu d'attendre la livraison. Inchangé : retrait en boutique, interrupteur de versement éteint, rythme des versements (une passe par jour et par boutique : une seconde commande prête le même jour part à la passe suivante).
- **Mémoire de position** des listes (admin, vendeur, livreur, acheteur) : retour à la même place après ouverture d'une fiche.
