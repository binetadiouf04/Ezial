-- Retour arrière de gp-course-siege.sql : fonctions d'avant restaurées depuis la sauvegarde (collecte GP à 500 FCFA par boutique, aucune course).
-- Les courses déjà créées restent. À publier avec l'ancienne version du site.
begin;
drop function if exists public.international_quote(uuid, jsonb, uuid);
do $$
declare r record;
begin
  if (select count(*) from ezial_private.gp_course_sauvegarde) <> 17 then raise exception 'Sauvegarde incomplète : rien n''a été modifié.'; end if;
  for r in select def from ezial_private.gp_course_sauvegarde loop execute r.def; end loop;
end $$;
revoke all on function public.international_quote(uuid, jsonb) from public, anon;
grant execute on function public.international_quote(uuid, jsonb) to authenticated, service_role;
drop function if exists ezial_private.intl_quote_items(uuid, integer, jsonb, uuid, uuid);
create or replace function ezial_private.intl_quote_items(p_city_id uuid, p_weight_g integer, p_items jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare q jsonb; v_shops integer; v_per integer; v_collect integer;
begin
  q := ezial_private.intl_quote_cart(p_city_id, p_weight_g, ezial_private.intl_cart_has_perfume(p_items));
  if q is null then return null; end if;
  select count(distinct p.shop_id)::int into v_shops
    from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) it join public.products p on p.id = nullif(it->>'productId', '')::uuid;
  v_shops := greatest(coalesce(v_shops, 0), 1);
  v_per := coalesce((select s.collect_fee_per_shop_xof from public.international_settings s where s.id), 500);
  v_collect := v_shops * v_per;
  return q || jsonb_build_object('gpXof', (q->>'priceXof')::int, 'collectXof', v_collect, 'shopCount', v_shops, 'collectPerShopXof', v_per,
    'priceXof', (q->>'priceXof')::int + v_collect,
    'priceDisplay', round(((q->>'priceXof')::int + v_collect) / (q->>'fxXofPerUnit')::numeric, 2));
end; $$;
revoke all on function ezial_private.intl_quote_items(uuid, integer, jsonb) from public, anon, authenticated;
drop function if exists public.admin_gp_delivery_code(uuid), public.driver_availability(), public.driver_set_availability(boolean), public.admin_driver_availability();
commit;
