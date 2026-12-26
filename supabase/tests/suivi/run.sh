#!/usr/bin/env bash
# Banc LOCAL « suivi après livraison ». Prérequis : banc fournisseurs lancé (base ezial_fourn_test).
set -euo pipefail
cd "$(dirname "$0")"
export PGHOST="${PGHOST:-/tmp}" PGPORT="${PGPORT:-54555}" PGUSER="${PGUSER:-postgres}"
psql -qX -d postgres -c "drop database if exists ezial_suivi" -c "create database ezial_suivi template ezial_fourn_test" 2>/dev/null
P() { PGOPTIONS="-c client_min_messages=${LVL:-warning}" psql -qX -v ON_ERROR_STOP=1 -d ezial_suivi "$@"; }
P -f ../fournisseurs/19-shim-itineraire.sql
P -f 10-prerequis.sql
P -1 -f ../../../docs/sql/suivi-apres-livraison.sql
P -1 -f ../../../docs/sql/suivi-apres-livraison.sql
LVL=notice P -f 20-suivi.sql 2>&1 | grep -E "OK  |ERROR| at |WARNING" | sed 's/^psql:[^ ]* //'
