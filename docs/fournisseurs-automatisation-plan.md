# Automatisation fournisseurs, paiements et logistique : audit et plan (29 nov. 2026)

Audit en lecture seule du dépôt et de la base de production. Aucune modification de code ni de base n'a été faite pour cette demande.

## Ce qui existe déjà
- **Fournisseur** : un simple texte (2 à 80 caractères, sans téléphone ni lien) dans `product_suppliers(product_id, supplier, updated_at)`, réservé à la boutique officielle ; lu par les clients via `public_product_suppliers`. Aucune entité fournisseur, aucune page Admin.
- **Coût** : aucun prix fournisseur, aucune marge, aucun snapshot dans `order_items` / `order_shops` (seuls `commission_*` sont figés).
- **WhatsApp** : file d'envoi, consentement, déclencheurs, page Admin en lecture seule. Aucun adaptateur Meta, aucun webhook entrant, aucune table de messages reçus, aucune pièce jointe, aucun modèle approuvé. `whatsapp_notifications.order_id` est NOT NULL.
- **Missions** : une mission par commande, créée quand TOUTES les parts livrées sont `ready` ; le livreur s'auto-attribue. `delivery_stops` référence une boutique (`shop_id`), pas un fournisseur. Le statut `picking_up` existe dans la contrainte mais aucun code ne l'écrit. Incidents non persistés.
- **Frais de livraison** : `calculate_delivery_fee` (SQL, production seulement) : environ 100 FCFA/km, minimum 800, maximum 4 000. Point de départ = première boutique du panier (coordonnées `shops.latitude/longitude`), puis boutiques suivantes, puis client. Pas de « siège » codé en dur. Frais figés dans `orders.delivery_fee`.
- **Versements** : `seller_payouts` (vendeurs partenaires) et `payouts-dispatch` (non déployé), adaptateur Orange Cash-In prêt mais éteint. Rien pour les fournisseurs.

## Risques de régression relevés
- `create_order` est patché par remplacement de texte avec empreintes md5 : toute modification repart du texte de production.
- Fuites de coût : `order_items` est lu en `select('*')` par le client, le vendeur et l'admin ; `prerender-seo.mjs` lit `products` en `select('*')` avec la clé anon. Les coûts vont donc dans des **tables séparées à RLS admin**, jamais dans `products`, `product_variants` ni `order_items`.
- Un nouveau statut de mission oblige à modifier la contrainte, le trigger `lock_delivery_missions_identity_columns`, les libellés client, les notifications et les bancs de test.
- Le livreur écrit directement dans `delivery_missions` / `delivery_stops` : tout nouveau champ doit être autorisé dans les triggers de verrouillage.

## Informations manquantes (non inventées)
- **Wave versements sortants** : aucune documentation reçue. Endpoints, permissions, frais, plafonds inconnus.
- **Orange Cash-In** : autorisation de l'application, compte payeur (statut distributeur ?), alimentation, frais, plafonds, adresse exacte non confirmés.
- **WhatsApp Cloud API** : compte Meta Business, numéro vérifié, deux modèles (avec image en en-tête) à faire approuver.
- **Frais de collecte supplémentaires** : aucune grille validée.

## Plan par phases (chaque phase : migration non destructive, tests de régression, publication éteinte)
1. **Fournisseurs et coûts (sans argent)** : tables `suppliers` (identité, WhatsApp, adresse de collecte, GPS, instructions, paiement préféré, vérification, interrupteurs) et `supplier_product_costs` (par produit et variante) à RLS admin ; migration des 12 noms existants ; page Admin Fournisseurs ; champ « Prix fournisseur » obligatoire et marge brute dans la fiche produit ; snapshot du coût dans une table privée `order_supplier_lines` à la création de la commande.
2. **Point de collecte et frais** : point de collecte par produit (siège / fournisseur / vendeur), regroupement par fournisseur, adaptation de `create_order`, de `calculate-delivery-fee` et du miroir TypeScript ; frais de collecte supplémentaires configurables mais **à 0** tant qu'aucune grille n'est validée.
3. **Demandes fournisseur et WhatsApp** : table des demandes (statuts, horodatages d'envoi et de relance), alertes Admin à 4 h, saisie manuelle de la disponibilité et du créneau ; adaptateur Meta, deux modèles, webhook sécurisé (signature), stockage des messages entrants, interprétation prudente (règles FR/wolof, sinon intervention Admin, jamais d'effet financier automatique).
4. **Missions et Ezial Livreur** : arrêts de collecte fournisseur, statut explicite « En route vers le fournisseur » par arrêt, affichage de l'adresse, du créneau et de l'état du paiement fournisseur.
5. **Versements fournisseurs** : table `supplier_payouts` (référence unique, idempotence, unicité par ligne de commande, verrou), machine d'états (en attente, en cours, incertain, réussi, échoué), rapprochement, journal d'audit, incidents et remboursements fournisseurs, mode manuel avec référence ; adaptateurs Orange (Cash-In existant) et Wave (à documenter). **Tous les interrupteurs éteints.**
6. **Suivi financier** : chiffre d'affaires, coûts d'achat, frais de paiement, coûts logistiques, versé, restant dû, remboursements, marge brute et nette.

Chaque phase est testée avec les bancs SQL (`vendeur-annulation`, `orange-money`, `promotions`, `livraison-urgente`, `abonnement-om`) et `npm run test:security`.
