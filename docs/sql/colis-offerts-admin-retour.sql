-- Retour arrière de colis-offerts-admin.sql. Les commandes déjà créées restent (colis offerts COLLAB01 ordinaires).
-- Les tables sont gardées : elles contiennent le type du colis et les notes de préparation.
begin;
drop function if exists public.admin_gift_create(uuid, text, jsonb, jsonb), public.admin_gift_update(uuid, text, jsonb), public.admin_gift_add_items(uuid, jsonb),
  public.admin_gift_remove_item(uuid), public.admin_gift_cancel(uuid), public.admin_gift_orders(), public.admin_gift_products(text);
drop function if exists ezial_private.gift_put_items(uuid, jsonb), ezial_private.gift_recalc(uuid), ezial_private.gift_editable(uuid), ezial_private.gift_person(jsonb), ezial_private.gift_search_text(text);
do $n$
begin
  execute replace(pg_get_functiondef('public.notify_seller_new_order()'::regprocedure), ' or ezial_private.order_is_collab(new.order_id)', '');
end $n$;
notify pgrst, 'reload schema';
commit;
