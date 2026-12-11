-- Retour arrière de wave-refus-tant-que-inactif.sql.
drop trigger if exists trg_a_require_wave_open on public.orders;
drop function if exists ezial_private.trg_orders_require_wave_open();
drop function if exists public.payment_methods_open();
