# Ezial — règles de travail

Marketplace React + TypeScript + Vite + Tailwind, backend Supabase (projet `lkqezdrdbogtborgjvlw`), déployée sur Cloudflare Pages (`npm run build`, sortie `dist`). Toutes les réponses et tous les textes visibles par les utilisateurs sont en français.

## Bug de code ou problème de configuration : toujours trancher avant de corriger

Quand quelque chose échoue (build, déploiement, fonctionnalité), ne jamais supposer que c'est un bug de code. Suivre cet ordre :

1. **Lire le message d'erreur exact** (log de build, console), pas seulement le statut global.
2. **Vérifier le code dans le repo** : ce qui est réellement sur GitHub, fichiers de config commités (`.env*`, Wrangler, `_redirects`), noms de variables cohérents partout.
3. **Reproduire localement** avec exactement les mêmes conditions que la plateforme (mêmes variables présentes/absentes). Si la reproduction donne le même résultat, le comportement du code est établi.
4. **Vérifier les prérequis de la plateforme** (Cloudflare, Supabase, GitHub) : variables par environnement (Production ≠ Preview), domaines, réglages de build. S'appuyer sur la documentation officielle, pas sur la mémoire.
5. **Croiser avec des données réelles** quand c'est possible (logs Supabase, logs de build) plutôt que des hypothèses.
6. Conclure explicitement : « bug de code » ou « problème de configuration », avec la preuve. Ne corriger le code que si c'est le code.

## La personne travaille souvent sur tablette (iPad)

Quand une option, un menu ou un bouton attendu n'apparaît pas sur une capture d'écran, toujours évoquer que l'affichage tablette peut le masquer (exemple réel : le sélecteur Production/Preview de Cloudflare n'apparaît qu'en mode paysage). Proposer : passer en paysage, « Demander le site pour ordinateur » dans Safari, dézoomer, ou utiliser un ordinateur.

## Autonomie

Avancer sans attendre de validation sur tout ce qui est réversible et à portée (lecture, code, build, tests, commits et push sur la branche de travail). S'arrêter uniquement pour ce qui exige vraiment la personne : actions dans un dashboard externe auquel on n'a pas accès, décisions qui changent une règle établie, actions irréversibles.

**Consigne de la personne (21 nov. 2026) : quand elle demande un travail, le faire jusqu'au bout, publication comprise, sans demander d'accord ni d'autorisation pour commencer, déployer ou publier.** Ne lui poser des questions que sur de vraies décisions ou incertitudes (de préférence avant de commencer). Les migrations SQL restent données en texte pour qu'elle les exécute (règle ci-dessous).

Utiliser des sous-agents pour aller plus vite dès qu'une tâche se découpe en parties indépendantes (fichiers distincts), en parallèle. Garder la coordination : consignes précises, aucun commit par les sous-agents, relecture et tests de leur travail avant de l'annoncer.

## Règles permanentes

- **Tests de régression à chaque ajout (demande de la personne, 26 nov. 2026)** : après tout ajout ou toute modification, lancer des tests de régression et pas seulement des tests de la nouveauté : `tsc -b`, lint, `npm run test:security`, build complet avec prérendu, et, si la base est touchée, le banc SQL concerné (`supabase/tests/<banc>/run.sh`, PostgreSQL local) qui rejoue aussi les parcours existants (commandes, paiements, abonnements). Ajouter un test pour chaque nouveau comportement, vérifier que les parcours voisins fonctionnent encore, et annoncer ce qui a été testé et ce qui ne l'a pas été.
- **Photos toujours réduites au téléversement (demande de la personne, 19 déc. 2026)** : toute image envoyée dans le stockage (produit, photo d'origine, avis, boutique, bannière, blog, preuves) est redimensionnée et recompressée avant l'envoi (`reduceImageForUpload` / `optimizeImageFile` dans `src/utils/imageOptimize.ts`, plafond 300 Ko visé). Ne jamais ajouter un chemin de téléversement qui envoie le fichier brut. Test : `src/lib/uploadReductionRule.test.mjs`.
- **Identité de l'entreprise : jamais en clair publiquement (demande de la personne, 19 déc. 2026)** : sur le site, dans les e-mails et dans les données structurées, le RCCM et le NINEA sont partiellement masqués (`COMPANY_PUBLIC` dans `src/shared/siteInfo.js`) et l'adresse est limitée à « Grand Yoff, Dakar, Sénégal ». Les valeurs complètes (`COMPANY`) ne servent qu'aux factures remises au client. Aucune mention d'entreprise dans le pied de page des e-mails.
- **E-mails : design validé le 19 déc. 2026** (`supabase/functions/_shared/email/`) : 6 e-mails seulement (commande confirmée avec facture, livrée, annulée, remboursement validé, colis GP expédié, colis GP arrivé et prêt à récupérer).
- Travailler sur la branche de développement. **Accord permanent de la personne (8 nov. 2026) : publier ses changements sans attendre son accord**, une fois typecheck, lint, build et tests passés, via une pull request fusionnée dans `main` (jamais de push direct sur `main`). Les règles sur les migrations SQL ci-dessous restent valables : une interface qui dépend d'une migration n'est publiée qu'après son exécution en production. Après chaque publication, dire à la personne ce qu'elle doit vérifier dans Cloudflare.
- `www.ezial.net` : ne pas modifier le DNS ni la configuration du domaine.
- Ne jamais contourner la RLS depuis le frontend ; la clé `service_role` ne doit jamais atteindre le frontend.
- Migrations SQL : les donner en texte brut dans la conversation pour que la personne les exécute ; ne jamais déployer une interface qui dépend d'une migration pas encore en production.
- Ne jamais inventer de contenu (avis, notes, stock, produits de démo) ; ne jamais supprimer de données sans avoir vérifié qu'il s'agit de données de test.
- Distinguer ce qui a été testé sur la branche/preview de ce qui est réellement en ligne ; ne jamais annoncer qu'un problème est résolu sans l'avoir vérifié.
- **Commandes ouvertes depuis le 6 déc. 2026 (demande de la personne)** : le blocage de prélancement « jusqu'au 12 décembre » est levé définitivement (`payment_settings.ordering_opens_at` = 6 déc. 2026). Ne jamais le rétablir ni repousser la date sans demande explicite. Les moyens de paiement non validés (Wave, carte, International) restent désactivés par leurs propres interrupteurs.
- **Lancement officiel reporté au 19 déc. 2026 (demande de la personne, 6 déc. 2026)** : le site reste ouvert et Orange Money utilisable dès maintenant ; les essais Ezial Plus (30 jours) et les accès offerts (3 ou 6 mois) sont actifs tout de suite mais leur durée se compte à partir du 19 déc. 2026 (`docs/sql/lancement-19-decembre.sql`, `LAUNCH_DATE_*` dans `src/shared/siteInfo.js`). Wave et carte bancaire restent désactivés tant que leurs API ne sont pas reçues.
- **Fournisseur (demande de la personne, 19 nov. 2026)** : le champ « Fournisseur » est réservé à Ezial Boutique (compte officiel, `shops.is_official`), jamais proposé aux autres vendeurs, et imposé par la base (RLS `product_suppliers`, verrou sur `is_official`). Son nom est affiché aux clients sur la fiche produit (fonction serveur `public_product_suppliers`, nom seulement, jamais de coordonnées). **Pas de précommande ni de produit « Sur commande »** : tout produit en vente est disponible selon son stock réel (`create_order` refuse au-delà).
- **Priorité de livraison (demande de la personne, 28 déc. 2026)** : seule la livraison urgente payée est prioritaire (en tête des listes livreurs et admin). Un créneau choisi sans ce supplément est un souhait, affiché « sans garantie », jamais une priorité.
- **Choix du paiement (demande de la personne, 28 déc. 2026)** : Wave en premier dans la liste, puis Orange Money, et **rien de coché d'avance** : la cliente choisit elle-même.
- **Commande sans compte (demande de la personne, 28 déc. 2026)** : même interface que pour les clientes avec compte ; seulement quelques lignes discrètes (copier le lien, créer un compte avec son intérêt en une phrase).
- **Rubriques vides : ne jamais les cacher dans les menus (demande de la personne, 28 déc. 2026)** : toutes les catégories et sous-catégories restent visibles, même sans produit. « Gift Box » s'affiche « Coffrets cadeaux ». « Parfums » réunit tous les parfums (`src/shared/subcategories.js`).
- **Textes du site : toujours optimisés SEO, AEO et GEO** (demande de la personne, 11 nov. 2026), pour tout texte visible ajouté ou réécrit sur le site :
  - SEO : un seul H1, titres H2/H3 hiérarchisés, `<title>` ≤ 60 caractères et description ≤ 160 avec les mots recherchés (« Sénégal », « Dakar », catégorie, « vendre / acheter en ligne »), URL canonique, page présente dans la version statique (`scripts/prerender-seo.mjs`) et le sitemap.
  - AEO : titres sous forme de questions réelles quand c'est pertinent, réponse directe dans la première phrase, FAQ balisée `FAQPage` lorsque la page répond à des questions.
  - GEO : phrases autonomes et factuelles, citables seules, qui nomment les entités (Ezial, Dakar, Sénégal, FCFA, chiffres tirés de `src/shared/plans.js` et `src/shared/siteInfo.js`) ; données structurées schema.org adaptées.
  - Jamais de bourrage de mots-clés ni d'affirmation non vérifiée (la règle « ne jamais inventer » prime).

## Identité visuelle (fournie par la personne, à respecter pour tout changement de design)

- Couleurs : bordeaux `#5A0D1E`, rouge rubis `#8C1024`, crème `#F8F3EE`, beige `#D8C6C2`.
- Typographies : le **logo « EZIAL » est en Playfair Display** (validé). Les titres et textes du site restent en Cormorant Garamond + Inter (la personne a refusé Playfair pour les écritures du site).
- Positionnement : « La marketplace sénégalaise qui rassemble vos boutiques préférées. » Promesse : Découvrir, Commander, Se faire livrer.
- Style : fonds bordeaux avec ondulations satinées, motif géométrique beige, icônes en trait fin, coins arrondis.
- **Logo : ne jamais ajouter le papillon.** Le logo reste le mot « EZIAL » seul ; le symbole papillon de la planche d'identité n'est pas utilisé (ni dans le logo, ni en favicon, ni en icône d'application) sans demande explicite.
  - **Exception demandée par la personne (18 nov. 2026) :** le symbole papillon-E (fichier fourni, `docs/identite/logo-ezial-source.png`) sert d'icône d'écran d'accueil iPhone / Android (`public/apple-touch-icon.png`, `public/icons/`, `public/manifest.webmanifest`, générés par `scripts/generate-app-icons.py`). Le logo du site et les en-têtes restent inchangés.
  - **Extension demandée par la personne (19 nov. 2026) :** le même symbole officiel (jamais redessiné, seulement recoloré) sert aussi de **favicon** (onglets, favoris, résultats de recherche : `public/favicon.ico`, `favicon-*.png`) et d'icône de l'application **Ezial Admin** (`admin.ezial.net`, couleurs inversées : papillon bordeaux sur fond crème, dans `public/icons/admin/` et `public/manifest-admin.webmanifest`, identité appliquée par `src/lib/pwaIdentity.ts`). Ezial Marketplace et Ezial Pro gardent leurs icônes. Toujours sans texte « EZIAL ».
  - **Extension demandée par la personne (19 nov. 2026) :** le même symbole officiel, en crème uni sur **fond rouge rubis `#8C1024`**, sert d'**image d'aperçu des liens** partagés (WhatsApp, iMessage, réseaux : `public/ezial-partage.png`, 1200×630, générée par `scripts/generate-app-icons.py --partage`, référencée par `og:image` / `twitter:image` dans `index.html`, `src/lib/seoHead.ts` et `scripts/prerender-seo.mjs`). Elle remplace l'image « Image indisponible » pour l'accueil et les pages sans photo ; l'aperçu d'un lien Admin garde l'icône Ezial Admin. Toujours sans texte.
  - **Ezial Livreur (demande de la personne, 21 nov. 2026) :** l'application installée depuis `livreur.ezial.net` a sa propre icône, fournie par la personne (livreur à scooter crème sur fond rouge, sans texte ni papillon, `docs/identite/icone-livreur-source.png`), jamais redessinée ; seul le pourtour est adapté (coins transparents, fond prolongé pour iPhone et pour l'icône adaptative). Fichiers : `public/icons/livreur/`, `public/manifest-livreur.webmanifest` (nom « Ezial Livreur », thème `#8C1024`), générés par `scripts/generate-livreur-icons.py`, identité appliquée par `src/lib/pwaIdentity.ts`. Marketplace, Pro et Admin gardent leurs icônes, favicons et manifestes.
- **Application installable (PWA), demandée le 18 nov. 2026** (remplace la décision « site web uniquement » du 7 nov.) : manifeste `standalone`, service worker limité aux notifications et à la page hors connexion (jamais de cache de données), mises à jour proposées par un bandeau et jamais imposées (pas pendant un paiement ou une commande). Détails : `docs/pwa-notifications.md`.
- Appliquée au site : `burgundy` = bordeaux `#5A0D1E` (`burgundy-ruby` = rouge rubis `#8C1024`), `cream` `#F8F3EE`, `beige` `#D8C6C2` ; `font-display` = Cormorant Garamond, `font-logo` = Playfair Display (logo seulement), texte en Inter (voir `tailwind.config.js` et `src/index.css`).
