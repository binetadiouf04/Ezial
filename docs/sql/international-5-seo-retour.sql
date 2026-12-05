-- Retour arrière de international-5-seo.sql : supprime les textes SEO éditables (et leur contenu), les fonctions publiques
-- de sélection de produits, les fonctions Admin et les déclencheurs de reconstruction ajoutés sur la configuration
-- internationale ; rétablit international_public_info() telle qu'avant. Rejouable.
begin;

do $t$
declare r text;
begin
  foreach r in array array['international_settings', 'intl_countries', 'intl_cities', 'intl_pickup_points', 'intl_category_rules', 'intl_product_rules'] loop
    execute format('drop trigger if exists trg_mark_seo_catalog_changed on public.%I', r);
  end loop;
end $t$;

drop function if exists public.admin_intl_seo_save(text, jsonb);
drop function if exists public.admin_intl_seo_list();
drop function if exists public.international_public_product_countries(uuid);
drop function if exists public.international_public_products(text, integer);
drop function if exists ezial_private.intl_public_country_codes();
drop table if exists public.intl_seo_pages;

drop function if exists public.international_public_info();
create function public.international_public_info()
returns jsonb language sql stable security definer set search_path = '' as $function$
  select case when coalesce((select s.enabled from public.international_settings s where s.id), false)
              then jsonb_build_object('enabled', true,
                     'countries', (select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_array_elements(ezial_private.intl_destinations(false)) x where jsonb_array_length(x->'cities') > 0),
                     'categories', coalesce((select jsonb_agg(jsonb_build_object('country', r.country_code, 'category', r.category, 'subcategory', r.subcategory, 'eligible', r.eligible, 'note', r.note))
                                             from public.intl_category_rules r), '[]'::jsonb))
              else jsonb_build_object('enabled', false) end;
$function$;
revoke all on function public.international_public_info() from public;
grant execute on function public.international_public_info() to anon, authenticated;

commit;
