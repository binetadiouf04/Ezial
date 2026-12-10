-- Ezial International v14 — frais de collecte à Dakar (demande de la propriétaire, 10 déc. 2026).
--  * Retrait GP : 500 FCFA par boutique du panier (récupération chez la boutique et dépôt chez le GP).
--    3 boutiques = 1 500 FCFA. Ajoutés aux frais d'expédition (devis, commande, prix « à partir de » = 1 boutique).
--  * Montant réglable : international_settings.collect_fee_per_shop_xof (500 par défaut).
-- Retour : international-14-collecte-retour.sql.
begin;

create table if not exists ezial_private.intl_v14_sauvegarde (name text primary key, def text not null, saved_at timestamptz not null default now());
revoke all on table ezial_private.intl_v14_sauvegarde from public, anon, authenticated;
insert into ezial_private.intl_v14_sauvegarde (name, def)
select x.n, pg_get_functiondef(x.sig::regprocedure) from (values
  ('international_quote', 'public.international_quote(uuid,jsonb)'),
  ('create_international_order', 'public.create_international_order(jsonb)'),
  ('intl_destinations', 'ezial_private.intl_destinations(boolean)')) x(n, sig)
where position('intl_quote_items' in pg_get_functiondef(x.sig::regprocedure)) = 0
on conflict (name) do nothing;

alter table public.international_settings add column if not exists collect_fee_per_shop_xof integer not null default 500
  check (collect_fee_per_shop_xof >= 0 and collect_fee_per_shop_xof <= 100000);

-- Devis complet du panier : prix GP (moitié prix des petits colis sans parfum) + collecte par boutique.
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

do $$
declare v_def text; a text; b text;
begin
  v_def := replace(pg_get_functiondef('public.international_quote(uuid,jsonb)'::regprocedure), E'\r', '');
  if position('intl_quote_items' in v_def) = 0 then
    a := $x$ezial_private.intl_quote_cart(ci.id, (v_w->>'totalG')::int, ezial_private.intl_cart_has_perfume(p_items))$x$;
    b := $x$ezial_private.intl_quote_items(ci.id, (v_w->>'totalG')::int, p_items)$x$;
    if (length(v_def) - length(replace(v_def, a, ''))) / length(a) <> 1 then raise exception 'international_quote a changé (1). Rien n''a été modifié.'; end if;
    v_def := replace(v_def, a, b);
    a := $x$'priceXof', v_q->'priceXof',$x$;
    b := $x$'priceXof', v_q->'priceXof', 'gpXof', v_q->'gpXof', 'collectXof', v_q->'collectXof', 'shopCount', v_q->'shopCount',$x$;
    if (length(v_def) - length(replace(v_def, a, ''))) / length(a) <> 1 then raise exception 'international_quote a changé (2). Rien n''a été modifié.'; end if;
    execute replace(v_def, a, b);
  end if;

  v_def := replace(pg_get_functiondef('public.create_international_order(jsonb)'::regprocedure), E'\r', '');
  if position('intl_quote_items' in v_def) = 0 then
    a := $x$ezial_private.intl_quote_cart(v_city.id, (v_w->>'totalG')::int, ezial_private.intl_cart_has_perfume(v_items))$x$;
    b := $x$ezial_private.intl_quote_items(v_city.id, (v_w->>'totalG')::int, v_items)$x$;
    if (length(v_def) - length(replace(v_def, a, ''))) / length(a) <> 1 then raise exception 'create_international_order a changé. Rien n''a été modifié.'; end if;
    execute replace(v_def, a, b);
  end if;

  v_def := replace(pg_get_functiondef('ezial_private.intl_destinations(boolean)'::regprocedure), E'\r', '');
  if position('intl_quote_items' in v_def) = 0 then
    a := $x$ezial_private.intl_quote_cart(ci.id, 0, false)$x$;
    b := $x$ezial_private.intl_quote_items(ci.id, 0, null)$x$;
    if (length(v_def) - length(replace(v_def, a, ''))) / length(a) <> 2 then raise exception 'intl_destinations a changé. Rien n''a été modifié.'; end if;
    execute replace(v_def, a, b);
  end if;
end $$;

select 'devis avec collecte' as controle, position('intl_quote_items' in pg_get_functiondef('public.international_quote(uuid,jsonb)'::regprocedure)) > 0 as ok
union all select 'commande avec collecte', position('intl_quote_items' in pg_get_functiondef('public.create_international_order(jsonb)'::regprocedure)) > 0
union all select 'prix « à partir de »', position('intl_quote_items' in pg_get_functiondef('ezial_private.intl_destinations(boolean)'::regprocedure)) > 0;

commit;
