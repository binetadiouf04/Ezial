#!/usr/bin/env bash
# Banc de test LOCAL « Fournisseurs, phase 1 » : PostgreSQL jetable, aucune connexion à la production.
# État de départ = banc orange-money (schéma simplifié + migrations Orange Money 1 à 6) + 10-production.sql de CE banc
# (product_suppliers et public_product_suppliers tels qu'en production). Déroulé : migration appliquée deux fois (idempotence),
# reprise des fournisseurs existants, droits et RLS, fonctions, copie du coût dans les commandes, non-régression des commandes,
# retour arrière (refusé tant qu'une copie de coût existe), comparaison avec l'état de départ.
# Usage : PGHOST=/tmp PGPORT=54555 PGUSER=postgres ./run.sh
set -euo pipefail
cd "$(dirname "$0")"
LOGRES=$(mktemp)
exec > >(tee "$LOGRES") 2>&1
export PGHOST="${PGHOST:-/tmp}" PGPORT="${PGPORT:-54555}" PGUSER="${PGUSER:-postgres}"
export DB=ezial_fourn_test
SQL=../../../docs/sql
OM=../orange-money
psql -qX -v ON_ERROR_STOP=1 -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null 2>&1
P() { PGOPTIONS="-c client_min_messages=notice" psql -qX -v ON_ERROR_STOP=1 -d $DB "$@" 2>&1 | { grep -v "NOTICE:  truncate cascades\|skipping" || true; } ; }
T() { echo "-- $1"; P -f "$1" 2>&1 | grep -E "OK|ÉCHEC|ERROR" || true; }
for f in $OM/00-scaffold.sql $OM/10-baseline.sql $OM/11-baseline-remplacees.sql $OM/12-baseline-autres.sql $OM/20-fixtures.sql $OM/14-vault-simule.sql \
         $SQL/orange-money-1-structure.sql $SQL/orange-money-2-commandes.sql $SQL/orange-money-3-stock.sql $SQL/orange-money-4-verification.sql \
         $SQL/orange-money-5-testeurs.sql $SQL/orange-money-6-cles-coffre.sql 10-production.sql; do
  out=$(P -f "$f") || { echo "ÉCHEC : chargement de $f"; echo "$out" | head -8; exit 1; }
done
# Migration supplémentaire optionnelle appliquée deux fois sur la base (ex. EXTRA_SQL=../../../docs/sql/performance-montee-en-charge.sql).
if [ -n "${EXTRA_SQL:-}" ]; then P -f "$EXTRA_SQL" >/dev/null; P -f "$EXTRA_SQL" >/dev/null; echo "== EXTRA_SQL appliquée deux fois : $EXTRA_SQL"; fi
P -c "create table tests.base_defs as select p.oid::regprocedure::text sig, md5(pg_get_functiondef(p.oid)) h from pg_proc p where p.pronamespace in ('public'::regnamespace, 'ezial_private'::regnamespace)" \
  -c "create table tests.base_cols as select table_name::text t, column_name::text c from information_schema.columns where table_schema = 'public'" >/dev/null
P -c "alter default privileges for role postgres in schema public grant execute on functions to anon, authenticated, service_role" \
  -c "alter default privileges for role postgres in schema public grant all on tables to anon, authenticated, service_role" >/dev/null

echo "== Migration, puis seconde application (idempotence)"
P -f $SQL/fournisseurs-1-structure.sql >/dev/null
P -f $SQL/fournisseurs-1-structure.sql >/dev/null
for t in tests/*.sql; do T "$t"; done
echo "== Retour arrière de la phase 1 : refusé tant qu'une copie de coût existe"
out=$(P -f $SQL/fournisseurs-1-structure-retour.sql || true)
if grep -q "Retour arrière refusé" <<<"$out" && [ "$(P -tA -c "select to_regclass('public.suppliers') is not null")" = "t" ]; then echo "OK    : retour arrière refusé tant qu'une copie de coût existe"; else echo "ÉCHEC : retour arrière non refusé"; echo "$out" | head -4; fi
P -c "select tests.reset()" >/dev/null
P -c "delete from public.order_supplier_lines; delete from public.orders" >/dev/null
P -f $SQL/fournisseurs-1-structure-retour.sql >/dev/null
P -f $SQL/fournisseurs-1-structure-retour.sql >/dev/null
echo "OK    : retour arrière rejoué deux fois sans erreur"
bad=$(P -tA -c "select count(*) from (select sig from tests.base_defs except select p.oid::regprocedure::text from pg_proc p where p.pronamespace in ('public'::regnamespace, 'ezial_private'::regnamespace)) x")
chg=$(P -tA -c "select count(*) from tests.base_defs b join pg_proc p on p.oid::regprocedure::text = b.sig and p.pronamespace in ('public'::regnamespace, 'ezial_private'::regnamespace) where md5(pg_get_functiondef(p.oid)) <> b.h")
cols=$(P -tA -c "select count(*) from (select t, c from tests.base_cols except select table_name::text, column_name::text from information_schema.columns where table_schema = 'public') x")
extra=$(P -tA -c "select count(*) from (select table_name::text, column_name::text from information_schema.columns where table_schema = 'public' except select t, c from tests.base_cols) x")
if [ "$bad" = "0" ] && [ "$chg" = "0" ] && [ "$cols" = "0" ] && [ "$extra" = "0" ]; then echo "OK    : après retour arrière, fonctions et colonnes identiques à l'état de départ"; else echo "ÉCHEC : retour arrière incomplet (fonctions manquantes $bad, modifiées $chg, colonnes manquantes $cols, en trop $extra)"; fi
echo "== Réapplication après retour arrière"
P -f $SQL/fournisseurs-1-structure.sql >/dev/null
echo "OK    : migration réappliquée après retour arrière"
echo "== Phase 2 : tarification (définitions de production) puis points de collecte, appliquée deux fois"
P -c "drop function if exists public.haversine_km(numeric, numeric, numeric, numeric); drop function if exists public.calculate_delivery_fee(numeric); drop table if exists public.delivery_pricing_settings cascade" >/dev/null
P -f $SQL/livraison-tarification-production.sql >/dev/null
P -c "create table tests.base2_defs as select p.oid::regprocedure::text sig, md5(regexp_replace(pg_get_functiondef(p.oid), '\\s+', ' ', 'g')) h from pg_proc p where p.pronamespace in ('public'::regnamespace, 'ezial_private'::regnamespace)" >/dev/null
P -f $SQL/fournisseurs-2-collecte.sql >/dev/null
P -f $SQL/fournisseurs-2-collecte.sql >/dev/null
for t in tests2/*.sql; do T "$t"; done
P -f $SQL/fournisseurs-2-collecte-retour.sql >/dev/null
P -f $SQL/fournisseurs-2-collecte-retour.sql >/dev/null
chg2=$(P -tA -c "select count(*) from tests.base2_defs b join pg_proc p on p.oid::regprocedure::text = b.sig and p.pronamespace in ('public'::regnamespace, 'ezial_private'::regnamespace) where md5(regexp_replace(pg_get_functiondef(p.oid), '\\s+', ' ', 'g')) <> b.h")
miss2=$(P -tA -c "select count(*) from (select sig from tests.base2_defs except select p.oid::regprocedure::text from pg_proc p where p.pronamespace in ('public'::regnamespace, 'ezial_private'::regnamespace)) x")
if [ "$chg2" = "0" ] && [ "$miss2" = "0" ] && [ "$(P -tA -c "select to_regclass('public.order_logistics') is null")" = "t" ]; then echo "OK    : retour arrière de la phase 2 rejoué deux fois, create_order identique à l'état de départ"; else echo "ÉCHEC : retour arrière de la phase 2 incomplet (modifiées $chg2, manquantes $miss2)"; fi
P -f $SQL/fournisseurs-2-collecte.sql >/dev/null
echo "OK    : phase 2 réappliquée après retour arrière"
echo "== Phase 3 : demandes aux fournisseurs et alertes, appliquée deux fois"
P -f 11-prerequis-phase3.sql >/dev/null
P -f $SQL/fournisseurs-3-demandes.sql >/dev/null
P -f $SQL/fournisseurs-3-demandes.sql >/dev/null
for t in tests3/*.sql; do T "$t"; done
out=$(P -f $SQL/fournisseurs-3-demandes-retour.sql || true)
if grep -q "Retour arrière refusé" <<<"$out" && [ "$(P -tA -c "select to_regclass('public.supplier_requests') is not null")" = "t" ]; then echo "OK    : retour arrière de la phase 3 refusé tant que des messages ou alertes existent"; else echo "ÉCHEC : retour arrière de la phase 3 non refusé"; fi
P -c "delete from public.admin_alerts; delete from public.supplier_messages; update public.supplier_requests set status = 'to_send'" >/dev/null
P -f $SQL/fournisseurs-3-demandes-retour.sql >/dev/null
P -f $SQL/fournisseurs-3-demandes-retour.sql >/dev/null
if [ "$(P -tA -c "select to_regclass('public.supplier_requests') is null and to_regclass('public.admin_alerts') is null and not exists (select 1 from pg_trigger where tgname = 'z_supplier_request_from_line')")" = "t" ]; then echo "OK    : retour arrière de la phase 3 rejoué deux fois, rien ne reste"; else echo "ÉCHEC : retour arrière de la phase 3 incomplet"; fi
P -f $SQL/fournisseurs-3-demandes.sql >/dev/null
echo "OK    : phase 3 réappliquée après retour arrière"
echo "== Phase 4 : missions anticipées et arrêts fournisseur, appliquée deux fois"
P -f $SQL/fournisseurs-4-missions.sql >/dev/null
P -c "do \$\$ begin execute replace(pg_get_functiondef('tests.reset()'::regprocedure), 'public.delivery_missions, public.delivery_stops;', 'public.delivery_missions, public.delivery_stops cascade;'); end \$\$" >/dev/null
P -f $SQL/fournisseurs-4-missions.sql >/dev/null
P -f $SQL/fournisseurs-4-missions.sql >/dev/null
for t in tests4/*.sql; do T "$t"; done
out=$(P -f $SQL/fournisseurs-4-missions-retour.sql || true)
if grep -q "Retour arrière refusé" <<<"$out" && [ "$(P -tA -c "select to_regclass('public.supplier_pickup_stops') is not null")" = "t" ]; then echo "OK    : retour arrière de la phase 4 refusé tant que des arrêts sont traités"; else echo "ÉCHEC : retour arrière de la phase 4 non refusé"; fi
P -c "update public.supplier_pickup_stops set status = 'pending'" >/dev/null
P -f $SQL/fournisseurs-4-missions-retour.sql >/dev/null
P -f $SQL/fournisseurs-4-missions-retour.sql >/dev/null
if [ "$(P -tA -c "select to_regclass('public.supplier_pickup_stops') is null and not exists (select 1 from pg_trigger where tgname in ('a_guard_supplier_mission_departure', 'z_supplier_request_confirmed'))")" = "t" ]; then echo "OK    : retour arrière de la phase 4 rejoué deux fois, rien ne reste"; else echo "ÉCHEC : retour arrière de la phase 4 incomplet"; fi
P -f $SQL/fournisseurs-4-missions.sql >/dev/null
echo "OK    : phase 4 réappliquée après retour arrière"
echo "== Phase 5 : versements fournisseurs (interrupteurs éteints), appliquée deux fois"
P -f $SQL/fournisseurs-5-versements.sql >/dev/null
P -f $SQL/fournisseurs-5-versements.sql >/dev/null
P -c "do \$\$ begin execute replace(pg_get_functiondef('tests.reset()'::regprocedure), 'truncate public.orders cascade;', 'truncate public.orders, public.supplier_payouts cascade;'); end \$\$" >/dev/null 2>&1 || true
for t in tests5/*.sql; do T "$t"; done
echo "== Phase 6 : suivi financier, appliquée deux fois"
P -f $SQL/fournisseurs-6-finance.sql >/dev/null
P -f $SQL/fournisseurs-6-finance.sql >/dev/null
for t in tests6/*.sql; do T "$t"; done
P -c "delete from public.order_finance_entries" >/dev/null
P -f $SQL/fournisseurs-6-finance-retour.sql >/dev/null
P -f $SQL/fournisseurs-6-finance-retour.sql >/dev/null
if [ "$(P -tA -c "select to_regclass('public.order_finance_entries') is null and to_regprocedure('public.admin_supplier_finance(timestamptz,timestamptz)') is null")" = "t" ]; then echo "OK    : retour arrière de la phase 6 rejoué deux fois, rien ne reste"; else echo "ÉCHEC : retour arrière de la phase 6 incomplet"; fi
P -f $SQL/fournisseurs-6-finance.sql >/dev/null
echo "OK    : phase 6 réappliquée après retour arrière"
echo "== Moyen de paiement des fournisseurs : celui de l'acheteur, appliqué deux fois"
P -f $SQL/fournisseurs-7-moyen-paiement.sql >/dev/null
P -f $SQL/fournisseurs-7-moyen-paiement.sql >/dev/null
for t in tests8/*.sql; do T "$t"; done
P -c "update public.suppliers set preferred_payment_provider = null, auto_payments_enabled = false where preferred_payment_provider = 'both'" >/dev/null
P -f $SQL/fournisseurs-7-moyen-paiement-retour.sql >/dev/null
P -f $SQL/fournisseurs-7-moyen-paiement-retour.sql >/dev/null
if [ "$(P -tA -c "select to_regprocedure('ezial_private.supplier_provider_for_order(uuid,uuid)') is null and pg_get_constraintdef((select oid from pg_constraint where conname = 'suppliers_provider_check' and conrelid = 'public.suppliers'::regclass)) not like '%both%'")" = "t" ]; then echo "OK    : retour arrière du moyen de paiement rejoué deux fois, rien ne reste"; else echo "ÉCHEC : retour arrière du moyen de paiement incomplet"; fi
P -f $SQL/fournisseurs-7-moyen-paiement.sql >/dev/null
echo "OK    : moyen de paiement réappliqué après retour arrière"
out=$(P -f $SQL/fournisseurs-5-versements-retour.sql || true)
if grep -q "Retour arrière refusé" <<<"$out" && [ "$(P -tA -c "select to_regclass('public.supplier_payouts') is not null")" = "t" ]; then echo "OK    : retour arrière de la phase 5 refusé tant que des versements existent"; else echo "ÉCHEC : retour arrière de la phase 5 non refusé"; fi
P -c "alter table public.supplier_payouts disable trigger a_supplier_payouts_guard; delete from public.supplier_payout_events; delete from public.supplier_payouts; delete from public.supplier_incidents; alter table public.supplier_payouts enable trigger a_supplier_payouts_guard" >/dev/null
P -f $SQL/fournisseurs-5-versements-retour.sql >/dev/null
P -f $SQL/fournisseurs-5-versements-retour.sql >/dev/null
if [ "$(P -tA -c "select to_regclass('public.supplier_payouts') is null and not exists (select 1 from pg_trigger where tgname = 'z_supplier_stop_en_route')")" = "t" ]; then echo "OK    : retour arrière de la phase 5 rejoué deux fois, rien ne reste"; else echo "ÉCHEC : retour arrière de la phase 5 incomplet"; fi
P -f $SQL/fournisseurs-5-versements.sql >/dev/null
echo "OK    : phase 5 réappliquée après retour arrière"
echo "== Remboursements clients, appliqués deux fois"
P -f 12-prerequis-remboursements.sql >/dev/null
P -f $SQL/remboursements-clients.sql >/dev/null
P -f $SQL/remboursements-clients-retour.sql >/dev/null
P -f $SQL/remboursements-clients.sql >/dev/null
P -f $SQL/remboursements-clients.sql >/dev/null
for t in tests7/*.sql; do T "$t"; done
out=$(P -f $SQL/remboursements-clients-retour.sql || true)
if grep -q "Retour arrière refusé" <<<"$out" && [ "$(P -tA -c "select to_regclass('public.customer_refunds') is not null")" = "t" ]; then echo "OK    : retour arrière des remboursements refusé tant que des remboursements existent"; else echo "ÉCHEC : retour arrière des remboursements non refusé"; fi
P -c "alter table public.customer_refunds disable trigger a_customer_refunds_guard; delete from public.customer_refund_events; delete from public.customer_refunds; alter table public.customer_refunds enable trigger a_customer_refunds_guard" >/dev/null
P -f $SQL/remboursements-clients-retour.sql >/dev/null
P -f $SQL/remboursements-clients-retour.sql >/dev/null
if [ "$(P -tA -c "select to_regclass('public.customer_refunds') is null and not exists (select 1 from pg_trigger where tgname in ('z_refund_from_claim','z_refund_from_cancellation','z_refund_legacy_done'))")" = "t" ]; then echo "OK    : retour arrière des remboursements rejoué deux fois, rien ne reste"; else echo "ÉCHEC : retour arrière des remboursements incomplet"; fi
P -f $SQL/remboursements-clients.sql >/dev/null
echo "OK    : remboursements réappliqués après retour arrière"
echo "== Vendeurs : versable dès « prête », appliqué deux fois"
P -c "create table if not exists tests.base_refresh as select pg_get_functiondef('ezial_private.refresh_order_shop_eligibility(uuid)'::regprocedure) as def" >/dev/null
P -f $SQL/vendeur-versement-a-la-preparation.sql >/dev/null
P -f $SQL/vendeur-versement-a-la-preparation.sql >/dev/null
for t in tests9/*.sql; do T "$t"; done
P -f $SQL/vendeur-versement-a-la-preparation-retour.sql >/dev/null
P -f $SQL/vendeur-versement-a-la-preparation-retour.sql >/dev/null
if [ "$(P -tA -c "select replace(pg_get_functiondef('ezial_private.refresh_order_shop_eligibility(uuid)'::regprocedure), chr(13), '') = replace(def, chr(13), '') from tests.base_refresh")" = "t" ]; then echo "OK    : retour arrière du versement à la préparation rejoué deux fois, fonction identique à la production d'origine"; else echo "ÉCHEC : retour arrière du versement à la préparation incomplet"; fi
P -f $SQL/vendeur-versement-a-la-preparation.sql >/dev/null
echo "OK    : versement à la préparation réappliqué après retour arrière"
echo "== Paiement par carte (Bictorys), appliqué deux fois"
P -c "create table if not exists tests.base_carte as select pg_get_functiondef('public.create_order(jsonb)'::regprocedure) as co, pg_get_functiondef('public.admin_record_manual_refund(uuid,text,text)'::regprocedure) as mr, (select md5(string_agg(md5(pg_get_functiondef(p.oid)), '' order by p.proname)) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('payments_confirm','payments_fail','payments_create_transaction','payments_record_verification','orders_finalize_unpaid','payments_set_pending','payments_record_event')) as pay" >/dev/null
P -f $SQL/paiement-carte-bictorys.sql >/dev/null
P -f $SQL/paiement-carte-bictorys.sql >/dev/null
P -f $SQL/paiement-carte-bictorys-2-reversements.sql >/dev/null
P -f $SQL/paiement-carte-bictorys-2-reversements.sql >/dev/null
if [ "$(P -tA -c "select (select md5(string_agg(md5(pg_get_functiondef(p.oid)), '' order by p.proname)) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('payments_confirm','payments_fail','payments_create_transaction','payments_record_verification','orders_finalize_unpaid','payments_set_pending','payments_record_event')) = pay from tests.base_carte")" = "t" ]; then echo "OK    : règles de paiement Wave / Orange Money inchangées par la migration carte"; else echo "ÉCHEC : une fonction de paiement existante a été modifiée"; fi
for t in tests10/*.sql; do T "$t"; done
echo "== Non-régression après la migration carte : bancs remboursements et vendeurs rejoués"
for t in tests7/*.sql tests9/*.sql; do T "$t"; done
P -c "select tests.reset()" -c "truncate public.order_shop_cancellations" -c "alter table public.customer_refunds disable trigger a_customer_refunds_guard; delete from public.customer_refund_events; delete from public.customer_refunds; alter table public.customer_refunds enable trigger a_customer_refunds_guard" >/dev/null
P -c "truncate public.card_settlements" >/dev/null
P -f $SQL/paiement-carte-bictorys-2-reversements-retour.sql >/dev/null
P -f $SQL/paiement-carte-bictorys-2-reversements-retour.sql >/dev/null
P -f $SQL/paiement-carte-bictorys-retour.sql >/dev/null
P -f $SQL/paiement-carte-bictorys-retour.sql >/dev/null
if [ "$(P -tA -c "select replace(pg_get_functiondef('public.create_order(jsonb)'::regprocedure), chr(13), '') = replace(co, chr(13), '') and replace(pg_get_functiondef('public.admin_record_manual_refund(uuid,text,text)'::regprocedure), chr(13), '') = replace(mr, chr(13), '') and to_regclass('public.card_payment_settings') is null and not exists (select 1 from pg_trigger where tgname = 'trg_a_set_card_payment') from tests.base_carte")" = "t" ]; then echo "OK    : retour arrière de la carte rejoué deux fois, fonctions identiques à l'état de départ"; else echo "ÉCHEC : retour arrière de la carte incomplet"; fi
P -f $SQL/paiement-carte-bictorys.sql >/dev/null
P -f $SQL/paiement-carte-bictorys-2-reversements.sql >/dev/null
echo "OK    : paiement par carte réappliqué après retour arrière"
echo "== International (Retrait GP) : create_order remis dans son état EXACT de production, migration appliquée deux fois"
P -f 13-prerequis-international.sql >/dev/null
P -f $SQL/lancement-livraison-urgente.sql >/dev/null
P -f $SQL/fournisseurs-2-collecte.sql >/dev/null
P -f $SQL/paiement-carte-bictorys.sql >/dev/null
P -f $SQL/paiement-carte-bictorys-2-reversements.sql >/dev/null
P -f 14-create-order-promotions.sql >/dev/null
PROD_CO=290ace6b022ef5984eaff3350a9ad4c3
co() { P -tA -c "select md5(replace(prosrc, E'\\r', '')) from pg_proc where oid = 'public.create_order(jsonb)'::regprocedure"; }
if [ "$(co)" = "$PROD_CO" ]; then echo "OK    : create_order du banc identique à la production (empreinte $PROD_CO)"; else echo "ÉCHEC : create_order du banc différent de la production ($(co))"; fi
P -c "create table if not exists tests.base_intl as select pg_get_functiondef('ezial_private.ensure_delivery_mission(uuid)'::regprocedure) as dm, pg_get_functiondef('ezial_private.ensure_supplier_mission(uuid)'::regprocedure) as sm" >/dev/null
P -f $SQL/international-1-retrait-gp.sql >/dev/null
P -f $SQL/international-1-retrait-gp.sql >/dev/null
echo "== Non-régression après l'international : carte, remboursements et vendeurs rejoués avec la vraie create_order"
for t in tests10/*.sql tests7/*.sql tests9/*.sql; do T "$t"; done
for t in tests11/*.sql; do T "$t"; done
out=$(P -f $SQL/international-1-retrait-gp-retour.sql || true)
if grep -q "Retour arrière refusé" <<<"$out"; then echo "OK    : retour arrière de l'international refusé tant que des commandes Retrait GP existent"; else echo "ÉCHEC : retour arrière de l'international non refusé"; fi
P -c "delete from public.intl_shipment_events; delete from public.international_shipments; delete from public.intl_batches" >/dev/null
P -f $SQL/international-1-retrait-gp-retour.sql >/dev/null
P -f $SQL/international-1-retrait-gp-retour.sql >/dev/null
if [ "$(co)" = "$PROD_CO" ] && [ "$(P -tA -c "select pg_get_functiondef('ezial_private.ensure_delivery_mission(uuid)'::regprocedure) = dm and pg_get_functiondef('ezial_private.ensure_supplier_mission(uuid)'::regprocedure) = sm and to_regclass('public.international_shipments') is null from tests.base_intl")" = "t" ]; then echo "OK    : retour arrière de l'international rejoué deux fois, create_order et missions identiques à la production"; else echo "ÉCHEC : retour arrière de l'international incomplet"; fi
P -f $SQL/international-1-retrait-gp.sql >/dev/null
echo "OK    : international réappliqué après retour arrière"
echo "== International v2 (tarif au poids, Canada, groupages, simulateur) : migration appliquée deux fois sur la v1"
CO_V1=$(co)
P -f $SQL/international-2-tarification-poids.sql >/dev/null
P -f $SQL/international-2-tarification-poids.sql >/dev/null
if [ "$(co)" = "$CO_V1" ] && [ "$CO_V1" = "69c33686de99c94d468234d04d04cc86" ]; then echo "OK    : la v2 ne modifie pas create_order (empreinte v1 de production)"; else echo "ÉCHEC : la v2 modifie create_order"; fi
for t in tests10/*.sql tests7/*.sql tests9/*.sql tests12/*.sql; do T "$t"; done
out=$(P -f $SQL/international-2-tarification-poids-retour.sql || true)
if grep -q "Retour arrière refusé" <<<"$out"; then echo "OK    : retour arrière de la v2 refusé tant que des commandes Retrait GP existent"; else echo "ÉCHEC : retour arrière de la v2 non refusé"; fi
P -c "delete from public.intl_shipment_events; delete from public.international_shipments; delete from public.intl_batches" >/dev/null
P -f $SQL/international-2-tarification-poids-retour.sql >/dev/null
P -f $SQL/international-2-tarification-poids-retour.sql >/dev/null
if [ "$(co)" = "$PROD_CO" ] && [ "$(P -tA -c "select pg_get_functiondef('ezial_private.ensure_delivery_mission(uuid)'::regprocedure) = dm and pg_get_functiondef('ezial_private.ensure_supplier_mission(uuid)'::regprocedure) = sm and to_regclass('public.international_shipments') is null and to_regclass('public.intl_partners') is null and to_regclass('public.intl_fx_rates') is null from tests.base_intl")" = "t" ]; then echo "OK    : retour arrière de la v2 rejoué deux fois, create_order et missions identiques à la production"; else echo "ÉCHEC : retour arrière de la v2 incomplet"; fi
P -f $SQL/international-1-retrait-gp.sql >/dev/null
P -f $SQL/international-2-tarification-poids.sql >/dev/null
echo "OK    : international v1 + v2 réappliqué après retour arrière"
echo "== Vendeurs : versement instantané dès « prête » (livraison et retrait), appliqué deux fois"
P -f 15-prerequis-versements-vendeurs.sql >/dev/null
P -f $SQL/vendeur-versement-instantane.sql >/dev/null
P -f $SQL/vendeur-versement-instantane.sql >/dev/null
for t in tests10/*.sql tests7/*.sql tests12/*.sql tests13/*.sql; do T "$t"; done
P -f $SQL/vendeur-versement-instantane-retour.sql >/dev/null
P -f $SQL/vendeur-versement-instantane-retour.sql >/dev/null
for t in tests9/*.sql; do T "$t"; done
if [ "$(P -tA -c "select position('vendeur-versement-instantane' in pg_get_functiondef('ezial_private.refresh_order_shop_eligibility(uuid)'::regprocedure)) = 0 and not exists (select 1 from pg_trigger where tgname = 'trg_z_dispatch_instant_payouts') and (select payout_frequency = 'daily' from public.payment_settings where id)")" = "t" ]; then echo "OK    : retour arrière du versement instantané rejoué deux fois (règle « prête » d'origine rétablie)"; else echo "ÉCHEC : retour arrière du versement instantané incomplet"; fi
P -f $SQL/vendeur-versement-instantane.sql >/dev/null
echo "OK    : versement instantané réappliqué après retour arrière"
echo "== International v4 : États-Unis, Maroc, complétude, marge par expédition, appliqué deux fois"
P -f $SQL/international-4-destinations.sql >/dev/null
P -f $SQL/international-4-destinations.sql >/dev/null
for t in tests12/*.sql tests14/*.sql; do T "$t"; done
P -c "delete from public.intl_shipment_events; delete from public.international_shipments where country_code in ('US', 'MA'); delete from public.intl_batches where country_code in ('US', 'MA')" >/dev/null
P -f $SQL/international-4-destinations-retour.sql >/dev/null
P -f $SQL/international-4-destinations-retour.sql >/dev/null
if [ "$(P -tA -c "select to_regprocedure('ezial_private.intl_city_missing(uuid)') is null and not exists (select 1 from public.intl_countries where code in ('US', 'MA'))")" = "t" ]; then echo "OK    : retour arrière de la v4 rejoué deux fois"; else echo "ÉCHEC : retour arrière de la v4 incomplet"; fi
for t in tests12/*.sql; do T "$t"; done
P -f $SQL/international-4-destinations.sql >/dev/null
echo "OK    : v4 réappliquée après retour arrière"
echo "== International v5 : pages SEO livraison internationale, appliqué deux fois"
P -f 16-prerequis-seo-international.sql >/dev/null
P -f $SQL/international-5-seo.sql >/dev/null
P -f $SQL/international-5-seo.sql >/dev/null
for t in tests12/*.sql tests14/*.sql tests15/*.sql; do T "$t"; done
P -f $SQL/international-5-seo-retour.sql >/dev/null
P -f $SQL/international-5-seo-retour.sql >/dev/null
if [ "$(P -tA -c "select to_regclass('public.intl_seo_pages') is null and to_regprocedure('public.international_public_products(text,integer)') is null and not exists (select 1 from pg_trigger where tgname = 'trg_mark_seo_catalog_changed' and tgrelid = 'public.intl_cities'::regclass) and (select (public.international_public_info()) ? 'enabled')")" = "t" ]; then echo "OK    : retour arrière de la v5 rejoué deux fois"; else echo "ÉCHEC : retour arrière de la v5 incomplet"; fi
for t in tests12/*.sql; do T "$t"; done
P -f $SQL/international-5-seo.sql >/dev/null
echo "OK    : v5 réappliquée après retour arrière"
echo "== International v6 : points de retrait complets (WhatsApp, GPS, Google Maps), appliqué deux fois"
P -f $SQL/international-6-points-retrait.sql >/dev/null
P -f $SQL/international-6-points-retrait.sql >/dev/null
for t in tests12/*.sql tests15/*.sql tests16/*.sql; do T "$t"; done
P -f $SQL/international-6-points-retrait-retour.sql >/dev/null
P -f $SQL/international-6-points-retrait-retour.sql >/dev/null
if [ "$(P -tA -c "select not exists (select 1 from information_schema.columns where table_name = 'intl_pickup_points' and column_name = 'whatsapp') and position('mapsUrl' in pg_get_functiondef('ezial_private.intl_destinations(boolean)'::regprocedure)) = 0 and position('WhatsApp' in pg_get_functiondef('ezial_private.intl_set_status(uuid,text,text,boolean,uuid)'::regprocedure)) = 0")" = "t" ]; then echo "OK    : retour arrière de la v6 rejoué deux fois"; else echo "ÉCHEC : retour arrière de la v6 incomplet"; fi
for t in tests12/*.sql; do T "$t"; done
P -f $SQL/international-6-points-retrait.sql >/dev/null
echo "OK    : v6 réappliquée après retour arrière"
echo "== International v7 : exclusions France (sacs, sneakers), appliqué deux fois"
P -f $SQL/international-7-exclusions-france.sql >/dev/null
P -f $SQL/international-7-exclusions-france.sql >/dev/null
for t in tests12/*.sql tests15/*.sql tests16/*.sql tests17/*.sql; do T "$t"; done
P -f $SQL/international-7-exclusions-france-retour.sql >/dev/null
P -f $SQL/international-7-exclusions-france-retour.sql >/dev/null
if [ "$(P -tA -c "select to_regclass('public.intl_attribute_rules') is null and to_regprocedure('public.international_country_check(text,uuid[])') is null and position('attributeRules' in pg_get_functiondef('public.international_public_info()'::regprocedure)) = 0")" = "t" ]; then echo "OK    : retour arrière de la v7 rejoué deux fois"; else echo "ÉCHEC : retour arrière de la v7 incomplet"; fi
for t in tests12/*.sql; do T "$t"; done
P -f $SQL/international-7-exclusions-france.sql >/dev/null
echo "OK    : v7 réappliquée après retour arrière"
echo "== Admin opérations et tickets de livraison, appliqué deux fois"
P -f 18-prerequis-operations.sql >/dev/null
P -f $SQL/operations-1-acces-tickets.sql >/dev/null
P -f $SQL/operations-1-acces-tickets.sql >/dev/null
for t in tests12/*.sql tests16/*.sql tests17/*.sql tests18/*.sql; do T "$t"; done
P -f $SQL/operations-1-acces-tickets-retour.sql >/dev/null
P -f $SQL/operations-1-acces-tickets-retour.sql >/dev/null
if [ "$(P -tA -c "select to_regclass('public.ops_admins') is null and to_regprocedure('public.ops_tickets(text,text,integer)') is null and not exists (select 1 from information_schema.columns where table_name = 'intl_batches' and column_name = 'yobbal_parcel_id')")" = "t" ]; then echo "OK    : retour arrière des opérations rejoué deux fois"; else echo "ÉCHEC : retour arrière des opérations incomplet"; fi
for t in tests12/*.sql; do T "$t"; done
P -f $SQL/operations-1-acces-tickets.sql >/dev/null
echo "OK    : opérations réappliquées après retour arrière"
echo "== Itinéraire optimisé et prix unique de livraison, appliqué deux fois"
P -f $SQL/livraison-itineraire-optimise.sql >/dev/null
P -f $SQL/livraison-itineraire-optimise.sql >/dev/null
for t in tests19/*.sql; do T "$t"; done
P -f 19-shim-itineraire.sql >/dev/null
for t in tests4/*.sql tests12/*.sql tests18/*.sql; do T "$t"; done
P -f 19-shim-itineraire-fin.sql >/dev/null
P -f $SQL/livraison-itineraire-optimise-retour.sql >/dev/null
P -f $SQL/livraison-itineraire-optimise-retour.sql >/dev/null
if [ "$(P -tA -c "select to_regclass('public.order_delivery_routes') is null and position('order_route_apply' in pg_get_functiondef('public.create_order(jsonb)'::regprocedure)) = 0 and position('delivery_fee_for_meters' in pg_get_functiondef('public.calculate_delivery_fee(numeric)'::regprocedure)) = 0")" = "t" ]; then echo "OK    : retour arrière de l'itinéraire rejoué deux fois, create_order et barème d'avant rétablis"; else echo "ÉCHEC : retour arrière de l'itinéraire incomplet"; fi
for t in tests12/*.sql; do T "$t"; done
P -f $SQL/livraison-itineraire-optimise.sql >/dev/null
for t in tests19/*.sql; do T "$t"; done
echo "OK    : itinéraire réappliqué après retour arrière"
echo "== Inventaire Ezial Boutique, appliqué deux fois"
P -c "alter table public.products add column if not exists archived_at timestamptz" >/dev/null   # colonne de production absente du banc
P -f $SQL/inventaire-ezial-boutique.sql >/dev/null
P -f $SQL/inventaire-ezial-boutique.sql >/dev/null
for t in tests20/*.sql; do T "$t"; done
P -c "insert into public.product_purchase_costs (product_id, unit_cost) values ('00000000-0000-4000-8000-0000000000e9', 900)" >/dev/null
out=$(P -f $SQL/inventaire-ezial-boutique-retour.sql 2>&1 || true)
if grep -q "Retour arrière refusé" <<<"$out"; then echo "OK    : retour arrière de l'inventaire refusé tant que des prix d'achat existent"; else echo "ÉCHEC : retour arrière de l'inventaire non refusé"; fi
P -c "delete from public.product_purchase_costs" >/dev/null
P -f $SQL/inventaire-ezial-boutique-retour.sql >/dev/null
P -f $SQL/inventaire-ezial-boutique-retour.sql >/dev/null
if [ "$(P -tA -c "select to_regclass('public.product_purchase_costs') is null and to_regprocedure('public.admin_inventory()') is null")" = "t" ]; then echo "OK    : retour arrière de l'inventaire rejoué deux fois"; else echo "ÉCHEC : retour arrière de l'inventaire incomplet"; fi
P -f $SQL/inventaire-ezial-boutique.sql >/dev/null
for t in tests20/*.sql; do T "$t"; done
echo "== International v8 : envoi par la Poste depuis Paris, appliqué deux fois"
P -f $SQL/international-8-envoi-poste.sql >/dev/null
P -f $SQL/international-8-envoi-poste.sql >/dev/null
for t in tests21/*.sql tests12/*.sql tests16/*.sql; do T "$t"; done
P -f $SQL/international-8-envoi-poste-retour.sql >/dev/null
P -f $SQL/international-8-envoi-poste-retour.sql >/dev/null
if [ "$(P -tA -c "select position('v_post' in pg_get_functiondef('public.create_international_order(jsonb)'::regprocedure)) = 0 and not exists (select 1 from information_schema.columns where table_name = 'international_shipments' and column_name = 'post_forwarding')")" = "t" ]; then echo "OK    : retour arrière de la v8 rejoué deux fois, create_international_order d'avant rétabli"; else echo "ÉCHEC : retour arrière de la v8 incomplet"; fi
for t in tests12/*.sql; do T "$t"; done
P -f $SQL/international-8-envoi-poste.sql >/dev/null
for t in tests21/*.sql; do T "$t"; done
echo "== International v9 : retrait annoncé à l'arrivée et e-mail, appliqué deux fois"
P -f $SQL/international-9-retrait-annonce.sql >/dev/null
P -f $SQL/international-9-retrait-annonce.sql >/dev/null
for t in tests22/*.sql; do T "$t"; done
# Parcours d'avant rejoués avec le retrait annoncé désactivé (points de retrait exigés comme avant)
P -c "update public.intl_cities set pickup_on_arrival = false where country_code = 'FR'" >/dev/null
for t in tests12/*.sql tests16/*.sql; do T "$t"; done
P -c "update public.intl_cities set pickup_on_arrival = true where country_code = 'FR'" >/dev/null
P -f $SQL/international-9-retrait-annonce-retour.sql >/dev/null
P -f $SQL/international-9-retrait-annonce-retour.sql >/dev/null
if [ "$(P -tA -c "select to_regclass('public.email_outbox') is null and position('pickup_on_arrival' in pg_get_functiondef('public.create_international_order(jsonb)'::regprocedure)) = 0 and position('arrival_address' in pg_get_functiondef('ezial_private.intl_set_status(uuid,text,text,boolean,uuid)'::regprocedure)) = 0")" = "t" ]; then echo "OK    : retour arrière de la v9 rejoué deux fois, fonctions d'avant rétablies"; else echo "ÉCHEC : retour arrière de la v9 incomplet"; fi
for t in tests21/*.sql; do T "$t"; done
P -f $SQL/international-9-retrait-annonce.sql >/dev/null
for t in tests22/*.sql; do T "$t"; done
echo "== International v10 : Retrait GP payable par Wave, Orange Money ou carte, appliqué deux fois"
P -f $SQL/international-10-paiements.sql >/dev/null
P -f $SQL/international-10-paiements.sql >/dev/null
for t in tests23/*.sql tests22/*.sql; do T "$t"; done
P -f $SQL/international-10-paiements-retour.sql >/dev/null
P -f $SQL/international-10-paiements-retour.sql >/dev/null
if [ "$(P -tA -c "select position('card_payment_open' in pg_get_functiondef('ezial_private.intl_open(uuid)'::regprocedure)) > 0 and position('orange_money' in pg_get_functiondef('public.create_international_order(jsonb)'::regprocedure)) = 0")" = "t" ]; then echo "OK    : retour arrière de la v10 rejoué deux fois, carte de nouveau exigée"; else echo "ÉCHEC : retour arrière de la v10 incomplet"; fi
for t in tests22/*.sql; do T "$t"; done
P -f $SQL/international-10-paiements.sql >/dev/null
for t in tests23/*.sql; do T "$t"; done
echo "== Règles vendeurs : acceptation versionnée, appliquée deux fois"
P -f $SQL/regles-vendeurs-acceptation.sql >/dev/null
P -f $SQL/regles-vendeurs-acceptation.sql >/dev/null
for t in tests24/*.sql; do T "$t"; done
P -f $SQL/regles-vendeurs-acceptation-retour.sql >/dev/null
P -f $SQL/regles-vendeurs-acceptation-retour.sql >/dev/null
if [ "$(P -tA -c "select to_regclass('public.seller_rules_acceptances') is null and to_regprocedure('public.accept_seller_rules(text)') is null and to_regprocedure('public.my_seller_rules_status()') is null and to_regprocedure('ezial_private.seller_rules_version()') is null")" = "t" ]; then echo "OK    : retour arrière des règles vendeurs rejoué deux fois"; else echo "ÉCHEC : retour arrière des règles vendeurs incomplet"; fi
for t in tests23/*.sql; do T "$t"; done
P -f $SQL/regles-vendeurs-acceptation.sql >/dev/null
for t in tests24/*.sql; do T "$t"; done
echo "OK    : règles vendeurs réappliquées après retour arrière"
echo "== International v11 : petits colis à moitié prix, frais fixes supprimés, appliqué deux fois"
P -f $SQL/international-11-petits-colis.sql >/dev/null
P -f $SQL/international-11-petits-colis.sql >/dev/null
for t in tests25/*.sql tests23/*.sql tests22/*.sql; do T "$t"; done
P -f $SQL/international-11-petits-colis-retour.sql >/dev/null
P -f $SQL/international-11-petits-colis-retour.sql >/dev/null
if [ "$(P -tA -c "select to_regprocedure('ezial_private.intl_quote_cart(uuid,integer,boolean)') is null and position('intl_quote_cart' in pg_get_functiondef('public.create_international_order(jsonb)'::regprocedure)) = 0")" = "t" ]; then echo "OK    : retour arrière de la v11 rejoué deux fois"; else echo "ÉCHEC : retour arrière de la v11 incomplet"; fi
P -f $SQL/international-11-petits-colis.sql >/dev/null
for t in tests25/*.sql; do T "$t"; done
echo "== International v12 : poids estimés, appliqué deux fois"
P -f $SQL/international-12-poids.sql >/dev/null
P -f $SQL/international-12-poids.sql >/dev/null
for t in tests26/*.sql tests25/*.sql tests23/*.sql; do T "$t"; done
P -f $SQL/international-12-poids-retour.sql >/dev/null
P -f $SQL/international-12-poids-retour.sql >/dev/null
if [ "$(P -tA -c "select position('r.weight_g end desc' in pg_get_functiondef('ezial_private.intl_item_weight(uuid,uuid)'::regprocedure)) = 0 and not exists (select 1 from public.intl_weight_rules where keyword = 'abaya')")" = "t" ]; then echo "OK    : retour arrière de la v12 rejoué deux fois"; else echo "ÉCHEC : retour arrière de la v12 incomplet"; fi
P -f $SQL/international-12-poids.sql >/dev/null
for t in tests26/*.sql; do T "$t"; done
echo "== International v13 : style africain / modeste = lourd, appliqué deux fois"
P -f $SQL/international-13-style-lourd.sql >/dev/null
P -f $SQL/international-13-style-lourd.sql >/dev/null
for t in tests26/*.sql tests25/*.sql; do T "$t"; done
P -f $SQL/international-13-style-lourd-retour.sql >/dev/null
P -f $SQL/international-13-style-lourd-retour.sql >/dev/null
if [ "$(P -tA -c "select position('''Style''' in pg_get_functiondef('ezial_private.intl_item_weight(uuid,uuid)'::regprocedure)) = 0")" = "t" ]; then echo "OK    : retour arrière de la v13 rejoué deux fois"; else echo "ÉCHEC : retour arrière de la v13 incomplet"; fi
P -f $SQL/international-13-style-lourd.sql >/dev/null
for t in tests26/*.sql; do T "$t"; done
echo "== International v14 : 500 FCFA de collecte par boutique, appliqué deux fois"
P -f $SQL/international-14-collecte.sql >/dev/null
P -f $SQL/international-14-collecte.sql >/dev/null
for t in tests27/*.sql tests26/*.sql tests23/*.sql tests22/*.sql; do T "$t"; done
P -f $SQL/international-14-collecte-retour.sql >/dev/null
P -f $SQL/international-14-collecte-retour.sql >/dev/null
if [ "$(P -tA -c "select to_regprocedure('ezial_private.intl_quote_items(uuid,integer,jsonb)') is null and position('intl_quote_cart' in pg_get_functiondef('public.create_international_order(jsonb)'::regprocedure)) > 0")" = "t" ]; then echo "OK    : retour arrière de la v14 rejoué deux fois"; else echo "ÉCHEC : retour arrière de la v14 incomplet"; fi
for t in tests25/*.sql; do T "$t"; done
P -f $SQL/international-14-collecte.sql >/dev/null
for t in tests27/*.sql; do T "$t"; done
echo "== International v15 : code de test = expédition GP offerte, appliqué deux fois"
P -f $SQL/international-15-code-test-gp.sql >/dev/null
P -f $SQL/international-15-code-test-gp.sql >/dev/null
for t in tests27/*.sql tests28/*.sql tests23/*.sql; do T "$t"; done
P -f $SQL/international-15-code-test-gp-retour.sql >/dev/null
P -f $SQL/international-15-code-test-gp-retour.sql >/dev/null
if [ "$(P -tA -c "select position('order_has_test_code' in pg_get_functiondef('public.create_international_order(jsonb)'::regprocedure)) = 0")" = "t" ]; then echo "OK    : retour arrière de la v15 rejoué deux fois"; else echo "ÉCHEC : retour arrière de la v15 incomplet"; fi
P -f $SQL/international-15-code-test-gp.sql >/dev/null
for t in tests27/*.sql; do T "$t"; done
echo "== Signalements de boutiques, appliqué deux fois"
P -f $SQL/signalements-boutiques.sql >/dev/null
P -f $SQL/signalements-boutiques.sql >/dev/null
for t in tests29/*.sql; do T "$t"; done
P -f $SQL/signalements-boutiques-retour.sql >/dev/null
P -f $SQL/signalements-boutiques-retour.sql >/dev/null
if [ "$(P -tA -c "select to_regclass('public.shop_reports') is null")" = "t" ]; then echo "OK    : retour arrière des signalements rejoué deux fois"; else echo "ÉCHEC : retour arrière des signalements incomplet"; fi
P -f $SQL/signalements-boutiques.sql >/dev/null
echo "== Wave refusé tant qu'il n'est pas activé, appliqué deux fois"
P -f $SQL/wave-refus-tant-que-inactif.sql >/dev/null
P -f $SQL/wave-refus-tant-que-inactif.sql >/dev/null
for t in tests30/*.sql; do T "$t"; done
P -f $SQL/wave-refus-tant-que-inactif-retour.sql >/dev/null
P -f $SQL/wave-refus-tant-que-inactif-retour.sql >/dev/null
if [ "$(P -tA -c "select to_regprocedure('public.payment_methods_open()') is null")" = "t" ]; then echo "OK    : retour arrière Wave rejoué deux fois"; else echo "ÉCHEC : retour arrière Wave incomplet"; fi
P -f $SQL/wave-refus-tant-que-inactif.sql >/dev/null
for t in tests27/*.sql tests28/*.sql; do T "$t"; done
echo "== Barème de livraison de décembre, appliqué deux fois"
P -f $SQL/livraison-bareme-decembre.sql >/dev/null
P -f $SQL/livraison-bareme-decembre.sql >/dev/null
for t in tests31/*.sql; do T "$t"; done
P -f $SQL/livraison-bareme-decembre-retour.sql >/dev/null
P -f $SQL/livraison-bareme-decembre-retour.sql >/dev/null
if [ "$(P -tA -c "select ezial_private.delivery_fee_for_meters(4000) = 1025")" = "t" ]; then echo "OK    : retour arrière du barème rejoué deux fois"; else echo "ÉCHEC : retour arrière du barème incomplet"; fi

P -f $SQL/livraison-bareme-decembre.sql >/dev/null
echo "== Zones des livreurs, appliqué deux fois"
P -f $SQL/livreurs-zones.sql >/dev/null
P -f $SQL/livreurs-zones.sql >/dev/null
for t in tests32/*.sql; do T "$t"; done
P -f $SQL/livreurs-zones-retour.sql >/dev/null
P -f $SQL/livreurs-zones-retour.sql >/dev/null
if [ "$(P -tA -c "select to_regprocedure('public.driver_zone_allows(uuid,numeric,numeric)') is null and not exists (select 1 from information_schema.columns where table_name = 'profiles' and column_name = 'delivery_zone')")" = "t" ]; then echo "OK    : retour arrière des zones rejoué deux fois"; else echo "ÉCHEC : retour arrière des zones incomplet"; fi
P -f $SQL/livreurs-zones.sql >/dev/null
echo "== Quotas 15 / 45 et versements automatiques, appliqués deux fois"
P -f 20-prerequis-quotas-versements.sql >/dev/null
P -c "create table if not exists tests.qv_base as select p.oid::regprocedure::text sig, md5(replace(pg_get_functiondef(p.oid),E'\r','')) h from pg_proc p where p.oid in ('public.enforce_product_limit()'::regprocedure,'public.choose_published_products(uuid[])'::regprocedure,'public.process_subscription_expirations()'::regprocedure,'public.admin_end_premium_grant(uuid,text)'::regprocedure,'public.admin_grant_premium(uuid,integer,text)'::regprocedure,'public.request_seller_payout(uuid)'::regprocedure,'public.record_seller_payout(uuid,integer)'::regprocedure)" >/dev/null
P -f $SQL/quotas-produits-15-45.sql >/dev/null
P -f $SQL/versements-automatiques-vendeurs.sql >/dev/null
P -c "insert into public.admin_notifications (type, title) values ('seller_payout_request', 'Q33 ancienne demande')" >/dev/null
P -f $SQL/quotas-produits-15-45.sql >/dev/null
P -f $SQL/versements-automatiques-vendeurs.sql >/dev/null
for t in tests33/*.sql; do T "$t"; done
P -f $SQL/quotas-produits-15-45-retour.sql >/dev/null; P -f $SQL/versements-automatiques-vendeurs-retour.sql >/dev/null
P -f $SQL/quotas-produits-15-45-retour.sql >/dev/null; P -f $SQL/versements-automatiques-vendeurs-retour.sql >/dev/null
if [ "$(P -tA -c "select (select count(*) from tests.qv_base b join pg_proc p on p.oid::regprocedure::text = b.sig where md5(replace(pg_get_functiondef(p.oid),E'\r','')) <> b.h) = 0 and to_regclass('public.seller_transactions_one_sale_per_part') is null")" = "t" ]; then echo "OK    : retour arrière quotas et versements rejoué deux fois"; else echo "ÉCHEC : retour arrière quotas / versements incomplet"; fi
P -f $SQL/quotas-produits-15-45.sql >/dev/null
P -f $SQL/versements-automatiques-vendeurs.sql >/dev/null
echo "== Brouillons : adresse du produit qui suit le nom, appliqué deux fois"
P -f 35-prerequis-slug-produits.sql >/dev/null
P -f $SQL/brouillon-produit-slug-retour.sql >/dev/null
P -f $SQL/brouillon-produit-slug.sql >/dev/null
P -f $SQL/brouillon-produit-slug.sql >/dev/null
for t in tests35/*.sql; do T "$t"; done
P -f $SQL/brouillon-produit-slug-retour.sql >/dev/null
P -f $SQL/brouillon-produit-slug-retour.sql >/dev/null
if [ "$(P -tA -c "select position('UPDATE OF slug ON' in (select pg_get_triggerdef(oid) from pg_trigger where tgname = 'trg_set_product_slug')) > 0")" = "t" ]; then echo "OK    : retour arrière des brouillons rejoué deux fois"; else echo "ÉCHEC : retour arrière des brouillons incomplet"; fi
P -f $SQL/brouillon-produit-slug.sql >/dev/null
echo "== Tendances : point de départ et interactions réelles, appliqué deux fois"
P -f 20-prerequis-tendances.sql >/dev/null
P -f $SQL/tendances-point-de-depart.sql >/dev/null
P -f $SQL/tendances-point-de-depart.sql >/dev/null
for t in tests38/*.sql; do T "$t"; done
P -f $SQL/tendances-point-de-depart-retour.sql >/dev/null
P -f $SQL/tendances-point-de-depart-retour.sql >/dev/null
if [ "$(P -tA -c "select to_regclass('public.trending_settings') is null and to_regclass('public.product_interactions') is null and position('trending_settings' in pg_get_functiondef('public.product_popularity()'::regprocedure)) = 0")" = "t" ]; then echo "OK    : retour arrière des tendances rejoué deux fois"; else echo "ÉCHEC : retour arrière des tendances incomplet"; fi
P -f $SQL/tendances-point-de-depart.sql >/dev/null
echo "== Stock propre d'Ezial au 21 décembre, appliqué deux fois"
P -f $SQL/stock-ezial-21-decembre.sql >/dev/null
P -f $SQL/stock-ezial-21-decembre.sql >/dev/null
for t in tests39/*.sql tests38/*.sql; do T "$t"; done
P -f $SQL/stock-ezial-21-decembre-retour.sql >/dev/null
P -f $SQL/stock-ezial-21-decembre-retour.sql >/dev/null
if [ "$(P -tA -c "select to_regclass('public.product_availability_alerts') is null and to_regprocedure('ezial_private.order_items_available_guard()') is null and not exists (select 1 from information_schema.columns where table_name = 'products' and column_name = 'available_from')")" = "t" ]; then echo "OK    : retour arrière du stock Ezial rejoué deux fois"; else echo "ÉCHEC : retour arrière du stock Ezial incomplet"; fi
P -f $SQL/stock-ezial-21-decembre.sql >/dev/null
for t in tests39/*.sql; do T "$t"; done
echo "== Canada sans point de retrait, parcours e-mail, appliqué deux fois"
P -f $SQL/canada-retrait-courriel.sql >/dev/null
P -f $SQL/canada-retrait-courriel.sql >/dev/null
for t in tests37/*.sql tests22/*.sql tests23/*.sql tests27/*.sql; do T "$t"; done
P -f $SQL/canada-retrait-courriel-retour.sql >/dev/null
P -f $SQL/canada-retrait-courriel-retour.sql >/dev/null
if [ "$(P -tA -c "select position('country_code = ''CA''' in pg_get_functiondef('public.create_international_order(jsonb)'::regprocedure)) = 0 and not exists (select 1 from pg_trigger where tgname = 'intl_shipments_canada_sans_point')")" = "t" ]; then echo "OK    : retour arrière Canada rejoué deux fois"; else echo "ÉCHEC : retour arrière Canada incomplet"; fi
P -f $SQL/canada-retrait-courriel.sql >/dev/null
echo "== Codes en pourcentage sur prix normal (campagnes telles qu'en production), appliqué deux fois"
P -f 36-prerequis-promotions.sql >/dev/null
P -f $SQL/promotions-1-structure.sql >/dev/null
P -f $SQL/promotions-2-commande.sql >/dev/null
P -f $SQL/promotions-4-code-test.sql >/dev/null
P -f $SQL/promo-pourcentage-prix-normal.sql >/dev/null
P -f $SQL/promo-pourcentage-prix-normal.sql >/dev/null
for t in tests36/*.sql tests30/*.sql tests31/*.sql tests32/*.sql; do T "$t"; done
P -f $SQL/promo-pourcentage-prix-normal-retour.sql >/dev/null
P -f $SQL/promo-pourcentage-prix-normal-retour.sql >/dev/null
if [ "$(P -tA -c "select md5(replace(pg_get_functiondef('ezial_private.promotion_compute(public.promotions,jsonb,uuid,integer,uuid,jsonb)'::regprocedure),E'\r','')) = '8fa5f4e557a8b43d6a0a5c22fda1298e'")" = "t" ]; then echo "OK    : retour arrière des codes en pourcentage = production"; else echo "ÉCHEC : retour arrière des codes en pourcentage incomplet"; fi
P -f $SQL/promo-pourcentage-prix-normal.sql >/dev/null
echo "== Wave Payout : vendeurs, fournisseurs, livreurs, reversements (wave-2-versements.sql), appliqué deux fois"
P -f 42-prerequis-wave-versements.sql >/dev/null
WAVE2_FN="select md5(string_agg(md5(replace(pg_get_functiondef(p.oid), chr(13), '')), '' order by p.oid::regprocedure::text)) from pg_proc p where p.oid in ('public.payouts_prepare_due()'::regprocedure, 'public.payouts_claim_batch(integer)'::regprocedure, 'public.payouts_record_result(uuid,text,text,text)'::regprocedure, 'public.supplier_payout_claim(text[],integer)'::regprocedure, 'ezial_private.supplier_payout_blockers(uuid)'::regprocedure)"
P -c "create table if not exists tests.base_wave2 as select ($WAVE2_FN) as h" >/dev/null
P -f $SQL/wave-2-versements.sql >/dev/null
P -f $SQL/wave-2-versements.sql >/dev/null
for t in tests42/*.sql tests43/*.sql tests44/*.sql tests45/*.sql; do T "$t"; done
P -c "delete from public.payout_recoveries; delete from public.driver_withdrawals; delete from public.driver_payout_methods" >/dev/null
P -f $SQL/wave-2-versements-retour.sql >/dev/null
P -f $SQL/wave-2-versements-retour.sql >/dev/null
if [ "$(P -tA -c "select ($WAVE2_FN) = h and to_regclass('public.driver_withdrawals') is null and not exists (select 1 from information_schema.columns where table_name = 'payment_settings' and column_name = 'wave_payouts_enabled') from tests.base_wave2")" = "t" ]; then echo "OK    : retour arrière Wave Payout rejoué deux fois, fonctions identiques à la production"; else echo "ÉCHEC : retour arrière Wave Payout incomplet"; fi
P -f $SQL/wave-2-versements.sql >/dev/null
echo "OK    : Wave Payout réappliqué après retour arrière"
echo "== Gains des livreurs = frais de livraison, appliqué deux fois"
P -f $SQL/livreurs-gains-frais-livraison.sql >/dev/null
P -f $SQL/livreurs-gains-frais-livraison.sql >/dev/null
for t in tests46/*.sql; do T "$t"; done
P -f $SQL/livreurs-gains-frais-livraison-retour.sql >/dev/null
P -f $SQL/livreurs-gains-frais-livraison-retour.sql >/dev/null
if [ "$(P -tA -c "select position('livreurs-gains' in pg_get_functiondef('ezial_private.ensure_delivery_mission(uuid)'::regprocedure)) = 0")" = "t" ]; then echo "OK    : retour arrière des gains livreurs rejoué deux fois"; else echo "ÉCHEC : retour arrière des gains livreurs incomplet"; fi
P -f $SQL/livreurs-gains-frais-livraison.sql >/dev/null
echo "== Tendances : visiteurs non connectés comptés, appliqué deux fois"
P -f $SQL/tendances-visiteurs.sql >/dev/null
P -f $SQL/tendances-visiteurs.sql >/dev/null
for t in tests47/*.sql; do T "$t"; done
P -f $SQL/tendances-visiteurs-retour.sql >/dev/null
P -f $SQL/tendances-visiteurs-retour.sql >/dev/null
if [ "$(P -tA -c "select to_regprocedure('public.record_product_interaction(uuid,text)') is not null and to_regprocedure('public.record_product_interaction(uuid,text,text)') is null")" = "t" ]; then echo "OK    : retour arrière des visiteurs rejoué deux fois"; else echo "ÉCHEC : retour arrière des visiteurs incomplet"; fi
P -f $SQL/tendances-visiteurs.sql >/dev/null
echo "== Wave : testeurs, commande « à payer », rapprochement de secours, appliqué deux fois"
P -f $SQL/wave-testeurs-encaissement.sql >/dev/null
P -f $SQL/wave-testeurs-encaissement.sql >/dev/null
for t in tests48/*.sql; do T "$t"; done
P -f $SQL/wave-testeurs-encaissement-retour.sql >/dev/null
P -f $SQL/wave-testeurs-encaissement-retour.sql >/dev/null
if [ "$(P -tA -c "select position('wave-testeurs' in pg_get_functiondef('public.payments_create_transaction(uuid,text,uuid)'::regprocedure)) = 0 and to_regprocedure('public.payments_reconcile_candidates_wave(integer)') is null")" = "t" ]; then echo "OK    : retour arrière Wave testeurs rejoué deux fois"; else echo "ÉCHEC : retour arrière Wave testeurs incomplet"; fi
P -f $SQL/wave-testeurs-encaissement.sql >/dev/null
echo "== Retrait GP : cadeau, appliqué deux fois"
P -f $SQL/gp-cadeau.sql >/dev/null
P -f $SQL/gp-cadeau.sql >/dev/null
for t in tests49/*.sql; do T "$t"; done
P -f $SQL/gp-cadeau-retour.sql >/dev/null
P -f $SQL/gp-cadeau-retour.sql >/dev/null
if [ "$(P -tA -c "select position('gp-cadeau' in pg_get_functiondef('public.create_international_order(jsonb)'::regprocedure)) = 0")" = "t" ]; then echo "OK    : retour arrière du cadeau GP rejoué deux fois"; else echo "ÉCHEC : retour arrière du cadeau GP incomplet"; fi
P -f $SQL/gp-cadeau.sql >/dev/null
echo "== Paiement manuel des vendeuses, appliqué deux fois"
P -f $SQL/paiement-manuel-vendeurs.sql >/dev/null
P -f $SQL/paiement-manuel-vendeurs.sql >/dev/null
for t in tests50/*.sql; do T "$t"; done
P -f $SQL/paiement-manuel-vendeurs-retour.sql >/dev/null
P -f $SQL/paiement-manuel-vendeurs-retour.sql >/dev/null
if [ "$(P -tA -c "select to_regprocedure('public.admin_pay_shop_manually(uuid,text,text,text)') is null and to_regprocedure('public.admin_sellers_owed()') is null")" = "t" ]; then echo "OK    : retour arrière du paiement manuel rejoué deux fois"; else echo "ÉCHEC : retour arrière du paiement manuel incomplet"; fi
P -f $SQL/paiement-manuel-vendeurs.sql >/dev/null
echo "== Retraits livreurs : Wave ou Orange Money, appliqué deux fois"
P -f $SQL/livreurs-retrait-orange-money.sql >/dev/null
P -f $SQL/livreurs-retrait-orange-money.sql >/dev/null
for t in tests51/*.sql; do T "$t"; done
P -f $SQL/livreurs-retrait-orange-money-retour.sql >/dev/null
P -f $SQL/livreurs-retrait-orange-money-retour.sql >/dev/null
if [ "$(P -tA -c "select to_regprocedure('public.driver_submit_payout_method(text,text)') is null and position('driver-om' in pg_get_functiondef('public.driver_request_withdrawal(integer,boolean,uuid)'::regprocedure)) = 0")" = "t" ]; then echo "OK    : retour arrière des retraits Orange Money rejoué deux fois"; else echo "ÉCHEC : retour arrière des retraits Orange Money incomplet"; fi
P -f $SQL/livreurs-retrait-orange-money.sql >/dev/null
echo "== Alerte retour en stock (produit épuisé), appliquée deux fois"
P -f $SQL/alerte-retour-en-stock.sql >/dev/null
P -f $SQL/alerte-retour-en-stock.sql >/dev/null
for t in tests52/*.sql; do T "$t"; done
P -f $SQL/alerte-retour-en-stock-retour.sql >/dev/null
P -f $SQL/alerte-retour-en-stock-retour.sql >/dev/null
if [ "$(P -tA -c "select position('alerte-retour-en-stock' in pg_get_functiondef('public.subscribe_availability_alert(uuid)'::regprocedure)) = 0")" = "t" ]; then echo "OK    : retour arrière de l'alerte retour en stock rejoué deux fois"; else echo "ÉCHEC : retour arrière de l'alerte retour en stock"; fi
P -f $SQL/alerte-retour-en-stock.sql >/dev/null
echo "== Retraits livreurs Orange Money : envoi automatique, appliqué deux fois"
P -f $SQL/livreurs-retrait-om-auto.sql >/dev/null
P -f $SQL/livreurs-retrait-om-auto.sql >/dev/null
for t in tests53/*.sql; do T "$t"; done
P -f $SQL/livreurs-retrait-om-auto-retour.sql >/dev/null
P -f $SQL/livreurs-retrait-om-auto-retour.sql >/dev/null
if [ "$(P -tA -c "select to_regprocedure('public.driver_withdrawals_claim(integer,text)') is null and to_regprocedure('public.driver_withdrawals_claim(integer)') is not null")" = "t" ]; then echo "OK    : retour arrière du retrait livreur Orange Money automatique rejoué deux fois"; else echo "ÉCHEC : retour arrière du retrait livreur Orange Money automatique"; fi
P -f $SQL/livreurs-retrait-om-auto.sql >/dev/null
echo "== Soldes par moyen (admin), appliqué deux fois"
P -f $SQL/admin-soldes-par-moyen.sql >/dev/null
P -f $SQL/admin-soldes-par-moyen.sql >/dev/null
for t in tests54/*.sql; do T "$t"; done
P -f $SQL/admin-soldes-par-moyen-retour.sql >/dev/null
P -f $SQL/admin-soldes-par-moyen-retour.sql >/dev/null
if [ "$(P -tA -c "select to_regprocedure('public.admin_provider_flows()') is null")" = "t" ]; then echo "OK    : retour arrière des soldes par moyen rejoué deux fois"; else echo "ÉCHEC : retour arrière des soldes par moyen"; fi
P -f $SQL/admin-soldes-par-moyen.sql >/dev/null
echo "== Compteur d'utilisateurs (admin), appliqué deux fois"
P -f $SQL/admin-inscriptions.sql >/dev/null
P -f $SQL/admin-inscriptions.sql >/dev/null
for t in tests55/*.sql; do T "$t"; done
P -f $SQL/admin-inscriptions-retour.sql >/dev/null
P -f $SQL/admin-inscriptions-retour.sql >/dev/null
if [ "$(P -tA -c "select to_regprocedure('public.admin_user_counts()') is null")" = "t" ]; then echo "OK    : retour arrière du compteur d'utilisateurs rejoué deux fois"; else echo "ÉCHEC : retour arrière du compteur d'utilisateurs"; fi
P -f $SQL/admin-inscriptions.sql >/dev/null
echo "== E-mails de commande (facture, livraison, colis GP expédié), appliqué deux fois"
P -f $SQL/courriels-commande.sql >/dev/null
P -f $SQL/courriels-commande.sql >/dev/null
for t in tests56/*.sql; do T "$t"; done
P -f $SQL/courriels-commande-retour.sql >/dev/null
P -f $SQL/courriels-commande-retour.sql >/dev/null
if [ "$(P -tA -c "select to_regprocedure('ezial_private.enqueue_order_email(uuid,text)') is null and not exists (select 1 from pg_trigger where tgname = 'z_order_mails')")" = "t" ]; then echo "OK    : retour arrière des e-mails de commande rejoué deux fois"; else echo "ÉCHEC : retour arrière des e-mails de commande"; fi
P -f $SQL/courriels-commande.sql >/dev/null
echo "== Appareils de beauté : poids estimé pour le devis GP, appliqué deux fois"
P -f $SQL/appareils-beaute.sql >/dev/null
P -f $SQL/appareils-beaute.sql >/dev/null
if [ "$(P -tA -c "select count(*) = 1 and min(weight_g) = 800 from public.intl_weight_rules where category = 'beaute' and subcategory = 'appareils-beaute'")" = "t" ]; then echo "OK    : poids d'un appareil de beauté : 800 g (une seule règle)"; else echo "ÉCHEC : règle de poids des appareils de beauté"; fi
P -f $SQL/appareils-beaute-retour.sql >/dev/null
P -f $SQL/appareils-beaute-retour.sql >/dev/null
if [ "$(P -tA -c "select count(*) = 0 from public.intl_weight_rules where subcategory = 'appareils-beaute'")" = "t" ]; then echo "OK    : retour arrière des appareils de beauté rejoué deux fois"; else echo "ÉCHEC : retour arrière des appareils de beauté"; fi
P -f $SQL/appareils-beaute.sql >/dev/null
echo
ok=$(grep -c "OK    :" "$LOGRES" || true); ko=$(grep -cE "ÉCHEC|ERROR" "$LOGRES" || true)
echo "Bilan : $ok vérifications OK, $ko échec(s) ou erreur(s)"
[ "$ko" -eq 0 ]
