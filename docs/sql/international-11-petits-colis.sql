-- Ezial International v11 — prix des petits colis (demande de la propriétaire, 10 déc. 2026).
--  * Frais fixes supprimés : customer_fixed (devise) et customer_fixed_xof (FCFA) à 0 pour toutes les villes
--    (anciennes valeurs gardées dans ezial_private.intl_v11_frais_fixes pour le retour arrière).
--  * Colis de 500 g ou moins (poids estimé, emballage compris) SANS parfum : le prix du GP est divisé par deux.
--    Un article de la catégorie « parfums » dans le colis : prix normal.
--  * Le prix « à partir de » des destinations suit la même règle (petit colis sans parfum).
-- Retour : international-11-petits-colis-retour.sql.
begin;

create table if not exists ezial_private.intl_v11_sauvegarde (name text primary key, def text not null, saved_at timestamptz not null default now());
revoke all on table ezial_private.intl_v11_sauvegarde from public, anon, authenticated;
insert into ezial_private.intl_v11_sauvegarde (name, def)
select x.n, pg_get_functiondef(x.sig::regprocedure) from (values
  ('international_quote', 'public.international_quote(uuid,jsonb)'),
  ('create_international_order', 'public.create_international_order(jsonb)'),
  ('intl_destinations', 'ezial_private.intl_destinations(boolean)')) x(n, sig)
where position('intl_quote_cart' in pg_get_functiondef(x.sig::regprocedure)) = 0
on conflict (name) do nothing;

create table if not exists ezial_private.intl_v11_frais_fixes (city_id uuid primary key, customer_fixed numeric, customer_fixed_xof integer);
revoke all on table ezial_private.intl_v11_frais_fixes from public, anon, authenticated;
insert into ezial_private.intl_v11_frais_fixes (city_id, customer_fixed, customer_fixed_xof)
select id, customer_fixed, customer_fixed_xof from public.intl_cities on conflict (city_id) do nothing;
update public.intl_cities set customer_fixed = 0, customer_fixed_xof = 0 where customer_fixed <> 0 or customer_fixed_xof <> 0;

-- Le panier contient-il un parfum ?
create or replace function ezial_private.intl_cart_has_perfume(p_items jsonb) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) it
                   join public.products p on p.id = nullif(it->>'productId', '')::uuid
                  where p.category = 'parfums');
$$;
revoke all on function ezial_private.intl_cart_has_perfume(jsonb) from public, anon, authenticated;

-- Devis du colis : prix de intl_quote, divisé par deux pour un petit colis (≤ 500 g) sans parfum.
create or replace function ezial_private.intl_quote_cart(p_city_id uuid, p_weight_g integer, p_has_perfume boolean) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare q jsonb; v_half integer;
begin
  q := ezial_private.intl_quote(p_city_id, p_weight_g);
  if q is null then return null; end if;
  if coalesce(p_weight_g, 0) <= 500 and not coalesce(p_has_perfume, false) then
    v_half := round((q->>'priceXof')::numeric / 2)::integer;
    q := q || jsonb_build_object('priceXof', v_half, 'priceDisplay', round(v_half / (q->>'fxXofPerUnit')::numeric, 2), 'smallParcel', true);
  else
    q := q || jsonb_build_object('smallParcel', false);
  end if;
  return q;
end; $$;
revoke all on function ezial_private.intl_quote_cart(uuid, integer, boolean) from public, anon, authenticated;

do $$
declare v_def text; a text; b text;
begin
  v_def := replace(pg_get_functiondef('public.international_quote(uuid,jsonb)'::regprocedure), E'\r', '');
  if position('intl_quote_cart' in v_def) = 0 then
    a := $x$ezial_private.intl_quote(ci.id, (v_w->>'totalG')::int)$x$;
    b := $x$ezial_private.intl_quote_cart(ci.id, (v_w->>'totalG')::int, ezial_private.intl_cart_has_perfume(p_items))$x$;
    if (length(v_def) - length(replace(v_def, a, ''))) / length(a) <> 1 then raise exception 'international_quote a changé. Rien n''a été modifié.'; end if;
    execute replace(v_def, a, b);
  end if;

  v_def := replace(pg_get_functiondef('public.create_international_order(jsonb)'::regprocedure), E'\r', '');
  if position('intl_quote_cart' in v_def) = 0 then
    a := $x$ezial_private.intl_quote(v_city.id, (v_w->>'totalG')::int)$x$;
    b := $x$ezial_private.intl_quote_cart(v_city.id, (v_w->>'totalG')::int, ezial_private.intl_cart_has_perfume(v_items))$x$;
    if (length(v_def) - length(replace(v_def, a, ''))) / length(a) <> 1 then raise exception 'create_international_order a changé. Rien n''a été modifié.'; end if;
    execute replace(v_def, a, b);
  end if;

  v_def := replace(pg_get_functiondef('ezial_private.intl_destinations(boolean)'::regprocedure), E'\r', '');
  if position('intl_quote_cart' in v_def) = 0 then
    a := $x$ezial_private.intl_quote(ci.id, 0)$x$;
    b := $x$ezial_private.intl_quote_cart(ci.id, 0, false)$x$;
    if (length(v_def) - length(replace(v_def, a, ''))) / length(a) <> 2 then raise exception 'intl_destinations a changé. Rien n''a été modifié.'; end if;
    execute replace(v_def, a, b);
  end if;
end $$;

select 'frais fixes supprimés' as controle, not exists (select 1 from public.intl_cities where customer_fixed <> 0 or customer_fixed_xof <> 0) as ok
union all select 'devis du panier', position('intl_quote_cart' in pg_get_functiondef('public.international_quote(uuid,jsonb)'::regprocedure)) > 0
union all select 'commande', position('intl_quote_cart' in pg_get_functiondef('public.create_international_order(jsonb)'::regprocedure)) > 0
union all select 'prix « à partir de »', position('intl_quote_cart' in pg_get_functiondef('ezial_private.intl_destinations(boolean)'::regprocedure)) > 0;

commit;
