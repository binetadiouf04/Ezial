-- Retour arrière de livreurs-retrait-om-auto.sql (idempotent).
drop function if exists public.driver_withdrawals_claim(integer, text);
drop function if exists public.driver_withdrawals_to_reconcile(integer, text);
