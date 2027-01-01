-- 1er janv. 2027 — « Prix par quantité » réglé par la vendeuse (demande de la personne : huiles 3 ml à 1 000, 3 pour 2 500,
-- 12 pour 9 500, senteurs mélangées). Dans la fiche produit : products.quantity_prices = [{"option":"Volume","value":"3 ml",
-- "qty":3,"price":2500}, …] (sans option : tout l'article).
--   * le serveur calcule tout (create_order et l'aperçu des codes) ; le site ne fait qu'afficher (src/lib/quantityPriceCore.ts) ;
--   * les lignes d'un même article, au même prix et aux mêmes lots, comptent ensemble ; jamais plus cher qu'à l'unité ;
--   * la remise est celle de la boutique : vente, commission et versement sont calculés sur le prix du lot, Ezial ne complète rien ;
--   * un article sans prix par quantité est calculé exactement comme avant.
-- Retour : prix-par-quantite-retour.sql.
begin;

create or replace function ezial_private.quantity_prices_ok(p jsonb) returns boolean
language plpgsql immutable set search_path to '' as $$
declare t jsonb;
begin
  if p is null then return true; end if;
  if jsonb_typeof(p) <> 'array' or jsonb_array_length(p) > 12 then return false; end if;
  for t in select * from jsonb_array_elements(p) loop
    if jsonb_typeof(t) <> 'object' or jsonb_typeof(t->'qty') is distinct from 'number' or jsonb_typeof(t->'price') is distinct from 'number' then return false; end if;
    if (t->>'qty')::numeric <> trunc((t->>'qty')::numeric) or (t->>'qty')::numeric not between 2 and 1000 then return false; end if;
    if (t->>'price')::numeric <> trunc((t->>'price')::numeric) or (t->>'price')::numeric not between 1 and 100000000 then return false; end if;
    if (t ? 'option') <> (t ? 'value') then return false; end if;
    if t ? 'option' and (jsonb_typeof(t->'option') <> 'string' or jsonb_typeof(t->'value') <> 'string'
       or char_length(t->>'option') not between 1 and 60 or char_length(t->>'value') not between 1 and 60) then return false; end if;
  end loop;
  return true;
end $$;
grant execute on function ezial_private.quantity_prices_ok(jsonb) to anon, authenticated, service_role;

alter table public.products add column if not exists quantity_prices jsonb;
alter table public.products drop constraint if exists products_quantity_prices_check;
alter table public.products add constraint products_quantity_prices_check check (ezial_private.quantity_prices_ok(quantity_prices));

-- Remise de lot par ligne. p_lines : [{"i":0,"product_id":…,"options":{…},"unit":1000,"qty":2}, …].
create or replace function ezial_private.quantity_price_discounts(p_lines jsonb) returns table (i integer, discount integer)
language plpgsql stable security definer set search_path to '' as $$
declare g record; c integer[]; n integer; k integer; t record; v_left integer; v_part integer; v_total integer;
begin
  for g in
    with l as (
      select (e->>'i')::integer as i, (e->>'product_id')::uuid as pid, round((e->>'unit')::numeric)::integer as unit, (e->>'qty')::numeric as qty,
             (select jsonb_agg(jsonb_build_object('q', (x->>'qty')::integer, 'p', (x->>'price')::integer) order by (x->>'qty')::integer, (x->>'price')::integer)
                from public.products pr, jsonb_array_elements(pr.quantity_prices) x
               where pr.id = (e->>'product_id')::uuid
                 and (not x ? 'option' or e->'options'->>(x->>'option') = x->>'value')) as tiers
        from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) e)
    select unit, tiers, sum(qty)::integer as units, array_agg(l.i order by l.i) as idx, array_agg(qty::integer order by l.i) as qtys
      from l where tiers is not null and unit > 0 and qty > 0 and qty = trunc(qty)
     group by pid, unit, tiers
  loop
    n := g.units;
    continue when n < 2 or n > 2000;
    c := array_fill(0, array[n + 1]);
    for k in 1..n loop
      c[k + 1] := c[k] + g.unit;
      for t in select (x->>'q')::integer q, (x->>'p')::integer p from jsonb_array_elements(g.tiers) x loop
        if t.q <= k then c[k + 1] := least(c[k + 1], c[k - t.q + 1] + t.p); end if;
      end loop;
    end loop;
    v_total := n * g.unit - c[n + 1];
    continue when v_total <= 0;
    v_left := v_total;
    for k in 1..array_length(g.idx, 1) loop
      v_part := case when k = array_length(g.idx, 1) then v_left else floor(v_total::numeric * g.qtys[k] / n)::integer end;
      v_left := v_left - v_part;
      i := g.idx[k]; discount := v_part;
      if v_part > 0 then return next; end if;
    end loop;
  end loop;
end $$;
revoke all on function ezial_private.quantity_price_discounts(jsonb) from public, anon, authenticated;

-- Commande : reporte la remise sur les lignes (total et commission) et renvoie la remise totale.
create or replace function ezial_private.apply_quantity_prices(p_order_id uuid) returns integer
language plpgsql security definer set search_path to '' as $$
declare v_ids uuid[]; v_total integer;
begin
  if not exists (select 1 from public.order_items oi join public.products p on p.id = oi.product_id where oi.order_id = p_order_id and p.quantity_prices is not null) then return 0; end if;
  select array_agg(id order by id) into v_ids from public.order_items where order_id = p_order_id;
  with d as (
    select * from ezial_private.quantity_price_discounts((select jsonb_agg(jsonb_build_object('i', array_position(v_ids, oi.id), 'product_id', oi.product_id,
      'options', coalesce(oi.selected_options, '{}'::jsonb), 'unit', oi.unit_price, 'qty', oi.quantity)) from public.order_items oi where oi.order_id = p_order_id))
  ), u as (
    update public.order_items oi set line_total = oi.line_total - d.discount, discount_amount = coalesce(oi.discount_amount, 0) + d.discount,
           commission_amount = round((oi.line_total - d.discount) * oi.commission_rate)
      from d where oi.id = v_ids[d.i] returning d.discount)
  select coalesce(sum(discount), 0)::integer into v_total from u;
  return v_total;
end $$;
revoke all on function ezial_private.apply_quantity_prices(uuid) from public, anon, authenticated;

do $do$
declare d text; n text; a text;
begin
  -- create_order : juste après les articles, avant les totaux des boutiques.
  d := pg_get_functiondef('public.create_order(jsonb)'::regprocedure);
  if position('apply_quantity_prices' in d) = 0 then
    a := E'for v_shop_key in\nselect jsonb_object_keys(v_shop_subtotals)\nloop\nupdate public.order_shops';
    if (length(d) - length(replace(d, a, ''))) <> length(a) or (length(d) - length(replace(d, 'v_urgent_fee integer := 0;', ''))) <> length('v_urgent_fee integer := 0;') then
      raise exception 'Repères de create_order introuvables : rien modifié.'; end if;
    n := replace(d, 'v_urgent_fee integer := 0;', E'v_qty_discount integer := 0; -- prix par quantité\nv_urgent_fee integer := 0;');
    n := replace(n, a, $x$-- Prix par quantité réglés par la boutique (docs/sql/prix-par-quantite.sql)
v_qty_discount := ezial_private.apply_quantity_prices(v_order.id);
if v_qty_discount > 0 then
v_discount_total := v_discount_total + v_qty_discount;
select jsonb_object_agg(x.shop_id::text, x.s), jsonb_object_agg(x.shop_id::text, x.c)
into v_shop_subtotals, v_shop_commissions
from (select oi.shop_id, sum(oi.line_total) s, sum(oi.commission_amount) c from public.order_items oi where oi.order_id = v_order.id group by oi.shop_id) x;
end if;

$x$ || a);
    execute n;
  end if;

  -- Aperçu des codes et offres : mêmes totaux de ligne que la commande.
  d := pg_get_functiondef('public.promotions_preview(jsonb)'::regprocedure);
  if position('quantity_price_discounts' in d) = 0 then
    if (length(d) - length(replace(d, 'select id, price into v_var', ''))) <> 2 * length('select id, price into v_var')
       or position('''line_total'', round(v_unit * v_qty), ''quantity'', v_qty,' in d) = 0 or position('  -- Frais estimés par le site' in d) = 0 then
      raise exception 'Repères de promotions_preview introuvables : rien modifié.'; end if;
    n := replace(d, 'select id, price into v_var', 'select id, price, attributes into v_var');
    n := replace(n, '''line_total'', round(v_unit * v_qty), ''quantity'', v_qty,',
      '''line_total'', round(v_unit * v_qty), ''quantity'', v_qty, ''i'', jsonb_array_length(v_lines), ''unit'', v_unit, ''qty'', v_qty, ''options'', coalesce(v_var.attributes, ''{}''::jsonb),');
    n := replace(n, '  -- Frais estimés par le site', $x$  -- Prix par quantité réglés par la boutique (docs/sql/prix-par-quantite.sql)
  select coalesce(jsonb_agg(case when q.discount is null then e else jsonb_set(e, '{line_total}', to_jsonb((e->>'line_total')::numeric - q.discount)) end order by (e->>'i')::integer), '[]'::jsonb)
    into v_lines from jsonb_array_elements(v_lines) e left join ezial_private.quantity_price_discounts(v_lines) q on q.i = (e->>'i')::integer;

  -- Frais estimés par le site$x$);
    execute n;
  end if;
end $do$;
commit;
