-- 1er janv. 2027 — Deux réglages de la fiche produit, faits par la vendeuse (demandes de la personne) :
--   1. « Pouvez-vous le faire livrer en 4 heures ? » : products.urgent_ok ; sinon « prêt sous N jours » : products.ready_days.
--      Livraison urgente refusée si un seul article de la commande n'est pas prêt ; jour de livraison jamais avant le délai.
--   2. « Un cadeau avec cet article ? » : products.gift_product_id. Un exemplaire par commande, tant qu'il en reste, à 0 F,
--      retiré du stock. Le cadeau ne change ni le prix, ni les frais, ni le trajet, et ne bloque jamais une commande.
-- Retour : cadeau-et-delai-retour.sql.
begin;
alter table public.products add column if not exists urgent_ok boolean not null default true;
alter table public.products add column if not exists ready_days smallint;
alter table public.products add column if not exists gift_product_id uuid references public.products(id) on delete set null;
alter table public.products drop constraint if exists products_ready_days_check;
alter table public.products add constraint products_ready_days_check check (ready_days is null or ready_days between 1 and 30);
create index if not exists products_gift_product_id_idx on public.products (gift_product_id) where gift_product_id is not null;

-- Cadeau : même boutique, et au même endroit que l'article (aucun arrêt de plus pour le livreur).
create or replace function ezial_private.products_gift_guard() returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  if new.gift_product_id is null then return new; end if;
  if new.gift_product_id = new.id or not exists (select 1 from public.products g where g.id = new.gift_product_id and g.shop_id = new.shop_id) then
    raise exception 'Choisissez un autre article de votre boutique comme cadeau.' using errcode = 'P0001'; end if;
  if (select s.supplier_id from public.product_suppliers s where s.product_id = new.gift_product_id)
     is distinct from (select s.supplier_id from public.product_suppliers s where s.product_id = new.id) then
    raise exception 'Ce cadeau n''est pas rangé au même endroit que l''article : choisissez-en un autre.' using errcode = 'P0001'; end if;
  return new;
end $$;
revoke all on function ezial_private.products_gift_guard() from public, anon, authenticated;
drop trigger if exists trg_products_gift_guard on public.products;
create trigger trg_products_gift_guard before insert or update of gift_product_id on public.products for each row execute function ezial_private.products_gift_guard();

-- Ajoute les cadeaux d'une commande. Une erreur ou un arrêt de plus : pas de cadeau, la commande passe quand même.
create or replace function ezial_private.add_order_gifts(p_order_id uuid) returns integer
language plpgsql security definer set search_path to '' as $$
declare g record; v public.product_variants; v_stops integer; n integer := 0;
begin
  if not exists (select 1 from public.order_items oi join public.products p on p.id = oi.product_id where oi.order_id = p_order_id and p.gift_product_id is not null)
     or ezial_private.order_is_collab(p_order_id) then return 0; end if;
  select count(*) into v_stops from ezial_private.order_collection_points(p_order_id);
  for g in select distinct on (gp.id) gp.id, gp.name, gp.reference, oi.order_shop_id, gp.shop_id
             from public.order_items oi join public.products p on p.id = oi.product_id
             join public.products gp on gp.id = p.gift_product_id and gp.shop_id = oi.shop_id and gp.status = 'active'
            where oi.order_id = p_order_id order by gp.id loop
    begin
      select * into v from public.product_variants where product_id = g.id and stock >= 1 order by stock desc, id limit 1 for update;
      continue when v.id is null;
      insert into public.order_items (order_id, order_shop_id, shop_id, product_id, variant_id, product_name, product_reference, image_url, selected_options,
        quantity, original_unit_price, unit_price, discount_amount, line_total, commission_rate, commission_amount)
      values (p_order_id, g.order_shop_id, g.shop_id, g.id, v.id, 'Cadeau offert : ' || g.name, g.reference,
        (select i.storage_path from public.product_images i where i.product_id = g.id and coalesce(i.media_type, 'image') = 'image' order by (i.is_primary is true) desc, i.sort_order limit 1),
        coalesce(v.attributes, '{}'::jsonb), 1, 0, 0, 0, 0, 0, 0);
      update public.product_variants set stock = stock - 1, updated_at = now() where id = v.id;
      if (select count(*) from ezial_private.order_collection_points(p_order_id)) > v_stops then raise exception 'arrêt supplémentaire'; end if;
      n := n + 1;
    exception when others then
      perform ezial_private.audit('system', 'gift_skipped', 'order', p_order_id, jsonb_build_object('gift', g.id, 'error', left(sqlerrm, 200)));
    end;
  end loop;
  return n;
end $$;
revoke all on function ezial_private.add_order_gifts(uuid) from public, anon, authenticated;

-- Pourquoi la livraison demandée est impossible (article pas encore prêt) ; null si tout va bien.
create or replace function ezial_private.order_ready_refusal(payload jsonb) returns text
language plpgsql stable security definer set search_path to '' as $$
declare p record; v_from date; v_label text;
begin
  select pr.name, pr.ready_days into p
    from jsonb_array_elements(case when jsonb_typeof(payload->'items') = 'array' then payload->'items' else '[]'::jsonb end) it
    join public.products pr on pr.id = nullif(it->>'productId', '')::uuid
   where not pr.urgent_ok and coalesce(payload->'shopFulfillments'->(pr.shop_id::text)->>'type', 'delivery') = 'delivery'
   order by pr.ready_days desc nulls last limit 1;
  if not found then return null; end if;
  v_label := case when p.ready_days is null then '' else ' (prêt sous ' || p.ready_days || case when p.ready_days > 1 then ' jours)' else ' jour)' end end;
  if payload->'urgentDelivery' = 'true'::jsonb then
    return 'Livraison urgente impossible avec « ' || p.name || ' »' || v_label || '. Choisissez la livraison normale.';
  end if;
  v_from := (now() at time zone 'Africa/Dakar')::date + greatest(coalesce(p.ready_days, 1), 1);
  if exists (select 1 from (select payload->>'preferredDeliveryDate' d union all
       select f.value->>'date' from jsonb_each(case when jsonb_typeof(payload->'shopFulfillments') = 'object' then payload->'shopFulfillments' else '{}'::jsonb end) f
        where coalesce(f.value->>'type', 'delivery') = 'delivery') x where nullif(btrim(x.d), '')::date < v_from) then
    return '« ' || p.name || ' » n''est pas encore prêt ce jour-là' || v_label || ' : choisissez un jour à partir du ' || ezial_private.fr_day_month(v_from::timestamptz) || '.';
  end if;
  return null;
end $$;
revoke all on function ezial_private.order_ready_refusal(jsonb) from public, anon, authenticated;

do $do$
declare d text; n text; a text;
begin
  d := pg_get_functiondef('ezial_private.order_urgent_fee(jsonb,boolean)'::regprocedure);
  if position('order_ready_refusal' in d) = 0 then
    a := '  -- Seul le booléen JSON true demande l''urgence';
    if (length(d) - length(replace(d, a, ''))) <> length(a) then raise exception 'Repère de order_urgent_fee introuvable : rien modifié.'; end if;
    execute replace(d, a, $x$  -- Articles qui demandent un délai (docs/sql/cadeau-et-delai.sql).
  if coalesce(p_needs_delivery, false) and coalesce(current_setting('ezial.intl_order', true), '') <> 'on' then
    v_reason := ezial_private.order_ready_refusal(payload);
    if v_reason is not null then raise exception '%', v_reason using errcode = 'P0001'; end if;
  end if;
$x$ || a);
  end if;
  d := pg_get_functiondef('public.create_order(jsonb)'::regprocedure);
  if position('add_order_gifts' in d) = 0 then
    a := E'select\ncoalesce(jsonb_agg(to_jsonb(os)), ''[]''::jsonb)\ninto v_shops_out';
    if (length(d) - length(replace(d, a, ''))) <> length(a) then raise exception 'Repère de create_order introuvable : rien modifié.'; end if;
    execute replace(d, a, E'perform ezial_private.add_order_gifts(v_order.id); -- cadeaux (docs/sql/cadeau-et-delai.sql)\n\n' || a);
  end if;
end $do$;

-- Articles confectionnés ou commandés (demande de la personne) : MaisonTeranga et le fournisseur Diwaanu Wakana.
update public.products set urgent_ok = false where shop_id = '16626714-33ca-4037-8da6-ef9e5ad59e4c'
   or id in (select product_id from public.product_suppliers where supplier_id = 'af6beccd-e2bc-4597-bc20-ddcc65bcdbad');
commit;
