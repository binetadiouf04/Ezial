# Demandes aux fournisseurs et WhatsApp (phase 3) : état, configuration, repli manuel

## État (29 nov. 2026)
Tout est déployé et **éteint**. Aucun message ne part tant que : (1) les secrets Meta ne sont pas configurés, (2) l'interrupteur « envoi automatique » n'est pas allumé dans Admin > Demandes fournisseurs.
Sans WhatsApp, tout fonctionne à la main : l'Admin voit chaque demande, appelle le fournisseur, clique « J'ai contacté le fournisseur » (démarre les délais), puis « Confirmer disponibilité + créneau » ou « Produit indisponible ». À 4 h sans réponse, l'alerte apparaît (nom, téléphone cliquable, référence, produits, heures, temps écoulé).

## Règles de messages
- Deux messages sortants maximum par demande : la demande, puis un seul rappel 2 h après le premier envoi (jamais d'autre message, rien après 4 h : alerte Admin à la place).
- La demande contient : référence, produits (variante, quantité) et la photo du premier produit. Jamais de prix de vente, de nom ou téléphone du client, ni de bouton.
- Toute réponse annule le rappel. Les réponses sont conservées telles quelles (Admin) ; interprétation prudente FR/wolof (`supabase/functions/_shared/supplierReply.ts`) : seul un « oui » ou « non » net et sans réserve est pris en compte, tout le reste alerte l'Admin. Aucun effet financier.

## Ce que la personne doit faire côté Meta (blocage externe)
1. Compte Meta Business + application WhatsApp Cloud API + numéro vérifié.
2. Faire approuver deux modèles (langue `fr`) :
   - `ezial_demande_fournisseur` : en-tête image ; corps : « Nouvelle demande Ezial {{1}}. Produits : {{2}}. Merci de répondre OUI si tout est disponible (avec le créneau de collecte) ou NON. »
   - `ezial_rappel_fournisseur` : corps : « Rappel : la demande Ezial {{1}} attend votre réponse. Merci de répondre OUI ou NON. »
   Limite : un modèle ne porte qu'une image d'en-tête (celle du premier produit) ; les autres produits sont listés en texte. Photos multiples : modèle « carrousel » à étudier avec Meta.
3. Webhook Meta : URL `https://lkqezdrdbogtborgjvlw.supabase.co/functions/v1/supplier-whatsapp-webhook`, champ `messages`.
4. Secrets des fonctions (Supabase > Edge Functions > Secrets) : `WHATSAPP_APP_SECRET`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`, `SUPPLIER_DISPATCH_SECRET`, `WHATSAPP_CLOUD_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TEMPLATE_SUPPLIER_REQUEST`, `WHATSAPP_TEMPLATE_SUPPLIER_REMINDER`, `WHATSAPP_TEMPLATE_LANGUAGE` (défaut `fr`), `PUBLIC_MEDIA_BASE_URL` (adresse publique du stockage des images produit).
5. Planifier l'appel du service d'envoi chaque minute (pg_cron + pg_net, secret dans le coffre), comme pour `whatsapp-dispatch`, puis allumer l'interrupteur dans l'Admin.

## Fonctions et tables
Tables (RLS administration, aucune écriture directe) : `supplier_requests`, `supplier_request_lines`, `supplier_messages`, `supplier_outbound`, `admin_alerts`, `supplier_automation_settings`. Création des demandes : déclencheur sur `order_supplier_lines` (jamais bloquant). Maintenance chaque minute : `supplier_requests_maintenance()` (tâche `supplier-requests-maintenance`).
Fichiers : `docs/sql/fournisseurs-3-demandes.sql` (+ `-retour.sql`), banc `supabase/tests/fournisseurs/tests3`.
