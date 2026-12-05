-- Retour arrière de international-7-exclusions-france.sql (rejouable).
begin;
do $patch$
declare v_def text := replace(pg_get_functiondef('public.international_public_info()'::regprocedure), E'\r', '');
  v_new text := $n$    'attributeRules', coalesce((select jsonb_agg(jsonb_build_object('country', r.country_code, 'category', r.category, 'attribute', r.attribute, 'value', r.value, 'eligible', r.eligible, 'priority', r.priority))
                                 from public.intl_attribute_rules r), '[]'::jsonb),
    'seo', coalesce(($n$;
begin
  if position(v_new in v_def) > 0 then execute replace(v_def, v_new, $o$    'seo', coalesce(($o$); end if;
end $patch$;
drop function if exists public.international_country_check(text, uuid[]);
create or replace function ezial_private.intl_product_eligible_in(p_product_id uuid, p_country text)
returns boolean language sql stable security definer set search_path = '' as $function$
  select coalesce(
    (select r.eligible from public.intl_product_rules r where r.product_id = p.id and r.country_code in (coalesce(p_country, '*'), '*') order by (r.country_code = '*') limit 1),
    (select r.eligible from public.intl_category_rules r where r.category = p.category and r.subcategory = coalesce(p.subcategory, '') and r.subcategory <> ''
        and r.country_code in (coalesce(p_country, '*'), '*') order by (r.country_code = '*') limit 1),
    (select r.eligible from public.intl_category_rules r where r.category = p.category and r.subcategory = ''
        and r.country_code in (coalesce(p_country, '*'), '*') order by (r.country_code = '*') limit 1),
    false)
  from public.products p where p.id = p_product_id;
$function$;
revoke all on function ezial_private.intl_product_eligible_in(uuid, text) from public, anon, authenticated;
drop table if exists public.intl_attribute_rules;
delete from public.intl_category_rules where country_code = 'FR' and category = 'sacs'
  and subcategory in ('sacs-a-main', 'sacs-bandouliere', 'sacs-a-dos', 'pochette') and note = 'Sacs exclus des expéditions vers la France';
commit;
