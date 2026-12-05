# Yóbbal Pro — API GP (suivi des envois)

Résumé de la documentation officielle lue le 5 déc. 2026 : https://docs.pro.yobbal.com/gp/demarrer,
/gp/envois, /gp/envois/consulter, /gp/erreurs, /authentification. Toujours vérifier la page officielle avant une évolution.

- Origine : `https://api.pro.yobbal.com` (GP n'a pas de mode test ; clé `ygp_live_…`, module GP, LIVE uniquement).
- Authentification : `Authorization: Bearer ygp_live_…`, **depuis le serveur uniquement** (Edge Function Supabase),
  clé dans les secrets Supabase, jamais dans le navigateur, une URL, des logs ou le dépôt. Une clé PAY (`ypk_…`) est refusée.
- `GET /v1/gp/parcels?page=1&size=20` : envois réservés à notre nom, du plus récent au plus ancien (size ≤ 50, aucun filtre).
  Réponse : `data.parcels[]`, `data.meta { totalRows, totalPages, currentPage, pageSize }`.
- `GET /v1/gp/parcels/{parcelId}` : un envoi et `statuses[]` (ordre chronologique). `parcelId` = UUID (copié dans Yóbbal Pro → Envois) ;
  `reference` (ex. `YP-2026-1234`) = numéro lisible, champ différent.
- Un envoi expose : parcelId, reference, createdAt, departureDate, departureCountry, departureCity, destinationCountry,
  destinationCity, currentStatus (peut être null) ; le détail ajoute statuses. Statut : statusCode, statusName,
  statusPosition, statusIsTerminal, createdAt. `Cache-Control: no-store`.
- Afficher `statusName` sans coder de logique sur les noms (la liste peut évoluer) ; `statusIsTerminal` = statut final.
  Statuts connus : 1 HANDED_TO_YOBBAL, 2 PENDING_PROCESSING, 3 PICKED_UP_BY_CARRIER, 4 IN_TRANSIT,
  5 ARRIVED_IN_DESTINATION_COUNTRY, 6 READY_FOR_PICKUP, 7 PICKED_UP (final), 8 CANCELLED (final), 9 LOST (final).
- Erreurs : enveloppe `{ code, status: "error", requestId, error: { code, message } }` — 400 INVALID_PARCEL_ID / INVALID_PARCELS_QUERY,
  401 INVALID_API_KEY, 403 MERCHANT_UNAVAILABLE / MODULE_ACCESS_REQUIRED, 404 GP_ACCOUNT_NOT_LINKED / PARCEL_NOT_FOUND,
  429 RATE_LIMIT_EXCEEDED (respecter Retry-After), 503 GP_UNAVAILABLE. Conserver requestId pour le support.
- Quota : 60 requêtes / minute par entreprise (liste + détail, toutes clés GP). Lire au moment utile (ouverture de la page de suivi),
  jamais de sondage en boucle.
- Périmètre Ezial : Yóbbal GP pour la France, le Maroc et New York uniquement (le Canada passe par Keur Rassoul GP Cargo).
