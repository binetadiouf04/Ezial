-- Wave refusé tant qu'il n'est pas activé (11 déc. 2026).
-- Bug : Wave était proposé au checkout et accepté par la base alors que
-- l'encaissement Wave n'est pas actif (payment_settings.collections_enabled = false).
-- La commande partait sans paiement exigé (payment_required = false), était
-- confirmée et la boutique commençait à la préparer (commande EZI-261210-000067).
-- Correctif : une commande Wave est refusée tant que collections_enabled est éteint,
-- sauf pour un compte testeur ; quand Wave est actif, elle est « à payer » avec le
-- même délai qu'Orange Money. Fonction publique payment_methods_open() pour que
-- le site n'affiche que les moyens réellement ouverts.
-- Idempotent. Retour : wave-refus-tant-que-inactif-retour.sql.

create or replace function ezial_private.trg_orders_require_wave_open()
returns trigger language plpgsql security definer set search_path = '' as $$
declare s public.payment_settings;
begin
  if new.payment_method is distinct from 'wave' then return new; end if;
  select * into s from public.payment_settings where id;
  if not (coalesce(s.collections_enabled, false) or ezial_private.is_payment_tester(new.customer_id)) then
    raise exception 'Le paiement Wave n''est pas encore disponible. Choisissez Orange Money.' using errcode = 'P0001';
  end if;
  new.payment_required := true;
  new.payment_deadline := now() + make_interval(mins => coalesce(s.payment_window_minutes, 30));
  new.payment_grace_until := new.payment_deadline + make_interval(mins => coalesce(s.payment_grace_minutes, 15));
  return new;
end; $$;
revoke all on function ezial_private.trg_orders_require_wave_open() from public, anon, authenticated;

drop trigger if exists trg_a_require_wave_open on public.orders;
create trigger trg_a_require_wave_open before insert on public.orders
  for each row execute function ezial_private.trg_orders_require_wave_open();

create or replace function public.payment_methods_open()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'wave', coalesce(s.collections_enabled, false) or ezial_private.is_payment_tester((select auth.uid())),
    'orangeMoney', coalesce(s.orange_money_enabled, false) or ezial_private.is_payment_tester((select auth.uid())))
  from public.payment_settings s where s.id;
$$;
revoke all on function public.payment_methods_open() from public;
grant execute on function public.payment_methods_open() to anon, authenticated;
