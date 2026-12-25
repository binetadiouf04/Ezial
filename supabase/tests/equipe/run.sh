#!/usr/bin/env bash
# Banc LOCAL « Équipe d'Ezial Boutique ». Prérequis : le banc fournisseurs vient d'être lancé (base ezial_fourn_test).
# Usage : PGHOST=/tmp PGPORT=54555 PGUSER=postgres ./run.sh
set -euo pipefail
cd "$(dirname "$0")"
export PGHOST="${PGHOST:-/tmp}" PGPORT="${PGPORT:-54555}" PGUSER="${PGUSER:-postgres}"
SQL=../../../docs/sql
psql -qX -d postgres -c "drop database if exists ezial_equipe" -c "create database ezial_equipe template ezial_fourn_test" 2>/dev/null
P() { PGOPTIONS="-c client_min_messages=${LVL:-warning}" psql -qX -v ON_ERROR_STOP=1 -d ezial_equipe "$@"; }
P -f ../fournisseurs/19-shim-itineraire.sql
P -f 10-prerequis.sql
# Annulation par la boutique et garde des statuts : définitions de production.
sed -n '/^create or replace function ezial_private.guard_order_shop_status()/,/^\$function\$;/p;/^create or replace function public.seller_cancel_order_shop(/,/^grant execute on function public.seller_cancel_order_shop/p' $SQL/vendeur-annulation.sql | P -f -
P -c "create table tests.avant as select p.oid::regprocedure::text sig, md5(pg_get_functiondef(p.oid)) h from pg_proc p where p.pronamespace in ('public'::regnamespace, 'ezial_private'::regnamespace)" \
  -c "create table tests.regles as select schemaname, tablename, policyname, coalesce(qual,'')||coalesce(with_check,'') q from pg_policies"
P -1 -f $SQL/equipe-boutique.sql
P -1 -f $SQL/equipe-boutique.sql
LVL=notice P -f 20-equipe.sql 2>&1 | grep -E "OK  |ERROR|réclamation non|à PERFORM| at " | sed 's/^psql:[^ ]* //'
echo "Fonctions existantes modifiées (6 attendues) : $(P -tAc "select count(*) from tests.avant a join pg_proc p on p.oid::regprocedure::text = a.sig and p.pronamespace in ('public'::regnamespace, 'ezial_private'::regnamespace) where md5(pg_get_functiondef(p.oid)) <> a.h")"
echo "Règles d'accès existantes modifiées (0 attendue) : $(P -tAc "select count(*) from tests.regles r where not exists (select 1 from pg_policies p where p.schemaname = r.schemaname and p.tablename = r.tablename and p.policyname = r.policyname and coalesce(p.qual,'')||coalesce(p.with_check,'') = r.q)")"
P -f $SQL/equipe-boutique-retour.sql && P -f $SQL/equipe-boutique-retour.sql && echo "OK    : retour arrière rejoué deux fois"
