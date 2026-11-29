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
P -c "create table tests.base_defs as select p.oid::regprocedure::text sig, md5(pg_get_functiondef(p.oid)) h from pg_proc p where p.pronamespace in ('public'::regnamespace, 'ezial_private'::regnamespace)" \
  -c "create table tests.base_cols as select table_name::text t, column_name::text c from information_schema.columns where table_schema = 'public'" >/dev/null
P -c "alter default privileges for role postgres in schema public grant execute on functions to anon, authenticated, service_role" \
  -c "alter default privileges for role postgres in schema public grant all on tables to anon, authenticated, service_role" >/dev/null

echo "== Migration, puis seconde application (idempotence)"
P -f $SQL/fournisseurs-1-structure.sql >/dev/null
P -f $SQL/fournisseurs-1-structure.sql >/dev/null
for t in tests/*.sql; do T "$t"; done
echo "== Retour arrière : refusé tant qu'une copie de coût existe"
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
echo
ok=$(grep -c "OK    :" "$LOGRES" || true); ko=$(grep -cE "ÉCHEC|ERROR" "$LOGRES" || true)
echo "Bilan : $ok vérifications OK, $ko échec(s) ou erreur(s)"
[ "$ko" -eq 0 ]
