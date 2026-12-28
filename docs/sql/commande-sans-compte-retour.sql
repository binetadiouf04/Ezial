-- Retour arrière de commande-sans-compte.sql. Les commandes passées restent intactes.
-- D'abord couper « Allow anonymous sign-ins » dans le tableau de bord (le site repropose alors la création de compte).
begin;
select cron.unschedule('guest-cleanup');
drop trigger if exists a_guest_order_limits on public.orders;
drop trigger if exists trg_guest_mail_link on public.email_outbox;
do $r$
declare d text;
begin
  d := pg_get_functiondef('ezial_private.promotion_compute(public.promotions,jsonb,uuid,integer,uuid,jsonb)'::regprocedure);
  execute replace(d, E'  if p.kind <> ''lot'' and p_customer is not null and ezial_private.is_guest(p_customer) then -- commande sans compte\n    return v_fail || jsonb_build_object(''message'', ''Créez un compte gratuit pour utiliser un code promo.'');\n  end if;\n', '');
end $r$;
drop function if exists public.track_order(text, text, text), public.my_order_tracking_key(uuid), public.create_guest_claim(), public.claim_guest_orders(text);
drop function if exists ezial_private.trg_guest_order_limits(), ezial_private.trg_guest_mail_link(), ezial_private.guest_cleanup(), ezial_private.ensure_tracking_key(uuid);
drop table if exists ezial_private.order_tracking_keys, ezial_private.guest_claims;
commit;
