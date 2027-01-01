-- Collabs et jeux concours préparés par l'admin elle-même (demande de la personne, 1er janv. 2027).
-- Admin > « Collabs et concours » : créer le colis, ajouter ou enlever des articles, compléter l'adresse, annuler.
--  * Même circuit que COLLAB01 (docs/sql/code-collaboration.sql) : total à 0 F, jamais « payée », aucun versement, aucun livreur, hors chiffre d'affaires.
--  * Article du site : stock retiré, rendu si on l'enlève ou si on annule. « Je l'ai déjà » (stock épuisé) : variant_id reste vide, le stock n'est jamais touché.
--  * Article pas sur le site : nom libre et photo facultative. Note de préparation privée, jamais montrée sur la page de suivi.
-- Retour : docs/sql/colis-offerts-admin-retour.sql
begin;

create table if not exists ezial_private.gift_orders (
  order_id uuid primary key references public.orders(id) on delete cascade,
  kind text not null default 'collab' check (kind in ('collab', 'contest')),
  request_id uuid unique,
  created_by uuid,
  created_at timestamptz not null default now()
);
create table if not exists ezial_private.gift_item_notes (
  order_item_id uuid primary key references public.order_items(id) on delete cascade,
  note text not null check (char_length(note) between 1 and 120)
);
revoke all on table ezial_private.gift_orders, ezial_private.gift_item_notes from public, anon, authenticated;

create or replace function ezial_private.gift_search_text(p text) returns text language sql immutable set search_path = '' as $f$
  select translate(lower(coalesce(p, '')), 'àâäéèêëîïôöùûüç’', 'aaaeeeeiioouuuc''')
$f$;
revoke all on function ezial_private.gift_search_text(text) from public, anon, authenticated;

-- Commande offerte encore modifiable (verrouillée), sinon message clair.
create or replace function ezial_private.gift_editable(p_order uuid) returns public.orders language plpgsql security definer set search_path = '' as $f$
declare o public.orders;
begin
  select * into o from public.orders where id = p_order for update;
  if o.id is null or not ezial_private.promotion_is_collab(o.promotion_id) then raise exception 'Colis introuvable.' using errcode = 'P0001'; end if;
  if o.status = 'cancelled' then raise exception 'Ce colis est annulé.' using errcode = 'P0001'; end if;
  if o.status in ('out_for_delivery', 'delivered', 'picked_up') then raise exception 'Ce colis est déjà parti : il ne peut plus être modifié.' using errcode = 'P0001'; end if;
  return o;
end $f$;
revoke all on function ezial_private.gift_editable(uuid) from public, anon, authenticated;

create or replace function ezial_private.gift_recalc(p_order uuid) returns void language plpgsql security definer set search_path = '' as $f$
begin
  delete from public.order_shops s where s.order_id = p_order and not exists (select 1 from public.order_items i where i.order_shop_id = s.id);
  update public.order_shops s set subtotal = x.t, commission_amount = x.c, net_amount = x.t - x.c, promo_allocation = x.t, updated_at = now()
    from (select i.order_shop_id id, sum(i.line_total) t, sum(i.commission_amount) c from public.order_items i where i.order_id = p_order group by 1) x
   where s.id = x.id;
  update public.orders o set products_subtotal = x.brut, discount_amount = x.brut, promo_discount = x.net, updated_at = now()
    from (select round(coalesce(sum(coalesce(i.original_unit_price, i.unit_price) * i.quantity), 0))::integer brut, coalesce(sum(i.line_total), 0)::integer net
            from public.order_items i where i.order_id = p_order) x
   where o.id = p_order;
  if (select total_amount from public.orders where id = p_order) <> 0 then raise exception 'Le total du colis doit rester à 0 F.' using errcode = 'P0001'; end if;
end $f$;
revoke all on function ezial_private.gift_recalc(uuid) from public, anon, authenticated;

create or replace function ezial_private.gift_put_items(p_order uuid, p_items jsonb) returns void language plpgsql security definer set search_path = '' as $f$
declare e jsonb; p public.products; v public.product_variants; v_official uuid; v_shop uuid; v_os uuid; v_item uuid; v_qty numeric; v_note text; v_name text; v_photo text; v_owned boolean;
  v_price numeric; v_unit integer; v_rate numeric; v_uid uuid := (select auth.uid());
begin
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 40 then raise exception 'Ajoutez entre 1 et 40 articles.' using errcode = 'P0001'; end if;
  select id into v_official from public.shops where is_official order by created_at limit 1;
  for e in select value from jsonb_array_elements(p_items) loop
    p := null; v := null; v_photo := null;
    v_qty := case when coalesce(e->>'quantity', '') ~ '^\d{1,2}(\.5)?$' then (e->>'quantity')::numeric end;
    if v_qty is null or v_qty <= 0 then raise exception 'Quantité invalide.' using errcode = 'P0001'; end if;
    v_note := nullif(btrim(left(coalesce(e->>'note', ''), 120)), '');
    v_owned := coalesce(e->>'owned', '') = 'true';
    if coalesce(e->>'variantId', '') = '' then
      -- Article pas sur le site
      v_name := btrim(left(coalesce(e->>'name', ''), 120));
      if v_name = '' then raise exception 'Écrivez le nom de l’article.' using errcode = 'P0001'; end if;
      v_photo := nullif(e->>'photo', '');
      if v_photo is not null and v_photo !~ ('^' || v_uid::text || '/colis/[A-Za-z0-9._-]{1,120}$') then raise exception 'Photo invalide.' using errcode = 'P0001'; end if;
      v_shop := v_official;
    else
      select pv.* into v from public.product_variants pv where pv.id = (e->>'variantId')::uuid for update;
      if v.id is null then raise exception 'Article introuvable. Cherchez-le à nouveau.' using errcode = 'P0001'; end if;
      select x.* into p from public.products x where x.id = v.product_id;
      if not v_owned and v.stock < v_qty then raise exception 'Plus assez de stock pour « % » : il en reste %.', p.name, trim_scale(v.stock) using errcode = 'P0001'; end if;
      v_shop := p.shop_id;
    end if;
    select id into v_os from public.order_shops where order_id = p_order and shop_id = v_shop;
    if v_os is null then
      insert into public.order_shops (order_id, shop_id, fulfillment_type, status, route_sequence)
      values (p_order, v_shop, 'delivery', 'preparing', 1 + (select count(*) from public.order_shops where order_id = p_order)) returning id into v_os;
    end if;
    if v.id is null then
      insert into public.order_items (order_id, order_shop_id, shop_id, product_name, image_url, quantity, original_unit_price, unit_price, line_total, commission_rate, created_at)
      values (p_order, v_os, v_shop, v_name, v_photo, v_qty, 0, 0, 0, 0, clock_timestamp()) returning id into v_item;
    else
      v_price := coalesce(v.price, p.base_price);
      v_unit := case when coalesce(p.is_promo, false) and p.promo_price is not null and p.base_price > 0 and (p.promo_start is null or now() >= p.promo_start) and (p.promo_end is null or now() <= p.promo_end)
                     then round(v_price * p.promo_price::numeric / p.base_price) else v_price end;
      v_rate := case when v_shop = v_official then 0
                     when exists (select 1 from public.seller_subscriptions ss where ss.shop_id = v_shop and ss.plan = 'pro' and ss.pro_until > now()) then 0.08 else 0.10 end;
      insert into public.order_items (order_id, order_shop_id, shop_id, product_id, variant_id, product_name, product_reference, selected_options, quantity,
        original_unit_price, unit_price, discount_amount, line_total, commission_rate, commission_amount, created_at)
      values (p_order, v_os, v_shop, p.id, case when v_owned then null else v.id end, p.name, p.reference, coalesce(v.attributes, '{}'::jsonb), v_qty,
        v_price, v_unit, greatest(0, v_price - v_unit) * v_qty, round(v_unit * v_qty), v_rate, round(v_unit * v_qty * v_rate), clock_timestamp()) returning id into v_item;
      if v_owned then delete from public.order_supplier_lines where order_item_id = v_item;
      else update public.product_variants set stock = stock - v_qty, updated_at = now() where id = v.id; end if;
    end if;
    if v_note is not null then insert into ezial_private.gift_item_notes (order_item_id, note) values (v_item, v_note); end if;
  end loop;
  if (select count(*) from public.order_items where order_id = p_order) > 60 then raise exception 'Trop d’articles dans ce colis.' using errcode = 'P0001'; end if;
  perform ezial_private.gift_recalc(p_order);
end $f$;
revoke all on function ezial_private.gift_put_items(uuid, jsonb) from public, anon, authenticated;

create or replace function ezial_private.gift_person(p jsonb) returns jsonb language plpgsql immutable set search_path = '' as $f$
declare r jsonb;
begin
  r := jsonb_build_object('first', btrim(left(coalesce(p->>'firstName', ''), 60)), 'last', btrim(left(coalesce(p->>'lastName', ''), 60)), 'phone', btrim(left(coalesce(p->>'phone', ''), 30)),
    'address', btrim(left(coalesce(p->>'address', ''), 250)), 'notes', btrim(left(coalesce(p->>'notes', ''), 250)));
  if r->>'first' = '' then raise exception 'Écrivez au moins le prénom.' using errcode = 'P0001'; end if;
  if r->>'phone' <> '' and (r->>'phone') !~ '^\+?[0-9 ().-]{7,30}$' then raise exception 'Numéro de téléphone invalide.' using errcode = 'P0001'; end if;
  return r;
end $f$;
revoke all on function ezial_private.gift_person(jsonb) from public, anon, authenticated;

create or replace function public.admin_gift_create(p_request_id uuid, p_kind text, p_person jsonb, p_items jsonb) returns uuid
language plpgsql security definer set search_path = '' as $f$
declare v_id uuid; v_promo uuid; v_owner uuid; h jsonb;
begin
  perform ezial_private.assert_admin();
  if p_request_id is null then raise exception 'Demande invalide.' using errcode = 'P0001'; end if;
  if coalesce(p_kind, '') not in ('collab', 'contest') then raise exception 'Choisissez Collab ou Jeu concours.' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_request_id::text, 0));
  select order_id into v_id from ezial_private.gift_orders where request_id = p_request_id;
  if v_id is not null then return v_id; end if;
  h := ezial_private.gift_person(p_person);
  select id into v_promo from public.promotions where code = 'COLLAB01';
  select owner_id into v_owner from public.shops where is_official order by created_at limit 1;
  if v_owner is null or not ezial_private.promotion_is_collab(v_promo) then raise exception 'Le code des colis offerts est introuvable.' using errcode = 'P0001'; end if;
  -- Insérée « à payer » puis passée en colis offert : même chemin que COLLAB01, donc aucune notification ni e-mail de vente.
  insert into public.orders (order_number, customer_id, first_name, last_name, phone, delivery_address, delivery_notes, payment_method, fulfillment_type)
  values ('EZI-' || to_char(clock_timestamp(), 'YYMMDD') || '-' || lpad(nextval('public.order_number_seq')::text, 6, '0'), v_owner, h->>'first', h->>'last',
    nullif(h->>'phone', ''), nullif(h->>'address', ''), nullif(h->>'notes', ''), 'wave', 'delivery') returning id into v_id;
  update public.orders set promo_code = 'COLLAB01', promotion_id = v_promo, total_amount = 0, updated_at = now() where id = v_id;
  insert into ezial_private.gift_orders (order_id, kind, request_id, created_by) values (v_id, p_kind, p_request_id, (select auth.uid()));
  perform ezial_private.gift_put_items(v_id, p_items);
  perform ezial_private.ensure_tracking_key(v_id);
  perform ezial_private.audit('admin', 'gift_created', 'order', v_id, jsonb_build_object('kind', p_kind, 'items', jsonb_array_length(p_items)));
  return v_id;
end $f$;

create or replace function public.admin_gift_update(p_order_id uuid, p_kind text, p_person jsonb) returns void
language plpgsql security definer set search_path = '' as $f$
declare h jsonb;
begin
  perform ezial_private.assert_admin();
  if coalesce(p_kind, '') not in ('collab', 'contest') then raise exception 'Choisissez Collab ou Jeu concours.' using errcode = 'P0001'; end if;
  perform ezial_private.gift_editable(p_order_id);
  h := ezial_private.gift_person(p_person);
  update public.orders set first_name = h->>'first', last_name = h->>'last', phone = nullif(h->>'phone', ''), delivery_address = nullif(h->>'address', ''),
    delivery_notes = nullif(h->>'notes', ''), updated_at = now() where id = p_order_id;
  insert into ezial_private.gift_orders (order_id, kind, created_by) values (p_order_id, p_kind, (select auth.uid())) on conflict (order_id) do update set kind = excluded.kind;
end $f$;

create or replace function public.admin_gift_add_items(p_order_id uuid, p_items jsonb) returns void
language plpgsql security definer set search_path = '' as $f$
begin
  perform ezial_private.assert_admin();
  perform ezial_private.gift_editable(p_order_id);
  perform ezial_private.gift_put_items(p_order_id, p_items);
  perform ezial_private.audit('admin', 'gift_items_added', 'order', p_order_id, jsonb_build_object('items', p_items));
end $f$;

create or replace function public.admin_gift_remove_item(p_item_id uuid) returns void
language plpgsql security definer set search_path = '' as $f$
declare i public.order_items; v_order uuid;
begin
  perform ezial_private.assert_admin();
  select order_id into v_order from public.order_items where id = p_item_id;
  if v_order is null then return; end if;
  perform ezial_private.gift_editable(v_order);
  select * into i from public.order_items where id = p_item_id for update;
  if i.id is null then return; end if;
  if (select count(*) from public.order_items where order_id = i.order_id) = 1 then
    raise exception 'C’est le dernier article. Ajoutez-en un autre avant, ou annulez le colis.' using errcode = 'P0001';
  end if;
  if i.variant_id is not null then update public.product_variants set stock = stock + i.quantity, updated_at = now() where id = i.variant_id; end if;
  delete from public.order_items where id = i.id;
  perform ezial_private.gift_recalc(i.order_id);
  perform ezial_private.audit('admin', 'gift_item_removed', 'order', i.order_id, jsonb_build_object('name', i.product_name, 'variant', i.variant_id, 'quantity', i.quantity));
end $f$;

create or replace function public.admin_gift_cancel(p_order_id uuid) returns void
language plpgsql security definer set search_path = '' as $f$
declare o public.orders;
begin
  perform ezial_private.assert_admin();
  select * into o from public.orders where id = p_order_id;
  if o.status = 'cancelled' and ezial_private.promotion_is_collab(o.promotion_id) then return; end if;
  o := ezial_private.gift_editable(p_order_id);
  if exists (select 1 from public.international_shipments s where s.order_id = o.id and s.status <> 'collecting') then raise exception 'Ce colis est déjà parti.' using errcode = 'P0001'; end if;
  update public.product_variants v set stock = v.stock + x.q, updated_at = now()
    from (select variant_id, sum(quantity) q from public.order_items i join public.order_shops s on s.id = i.order_shop_id
           where i.order_id = o.id and i.variant_id is not null and s.status <> 'cancelled' group by 1) x where v.id = x.variant_id;
  perform set_config('ezial.seller_cancel', 'on', true); -- pas de message « commande annulée » aux boutiques
  update public.order_shops set status = 'cancelled', updated_at = now() where order_id = o.id and status <> 'cancelled';
  update public.orders set status = 'cancelled', stock_released_at = now(), updated_at = now() where id = o.id;
  perform set_config('ezial.seller_cancel', '', true);
  perform ezial_private.audit('admin', 'gift_cancelled', 'order', o.id, '{}'::jsonb);
end $f$;

-- Liste complète (100 derniers) : personne, articles, notes, valeur, suivi, et où récupérer chaque article.
create or replace function public.admin_gift_orders() returns jsonb
language plpgsql security definer set search_path = '' as $f$
begin
  perform ezial_private.assert_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'number', o.order_number, 'kind', coalesce(g.kind, 'collab'), 'createdAt', o.created_at,
      'firstName', o.first_name, 'lastName', o.last_name, 'phone', o.phone, 'address', o.delivery_address, 'notes', o.delivery_notes,
      'step', public.admin_collab_step(o.id)->>'step', 'key', ezial_private.ensure_tracking_key(o.id),
      'international', exists (select 1 from public.international_shipments s where s.order_id = o.id),
      'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.product_name, 'photo', i.image_url, 'options', i.selected_options, 'quantity', i.quantity,
          'value', i.line_total, 'note', n.note, 'owned', i.product_id is not null and i.variant_id is null, 'offSite', i.product_id is null,
          'place', case when i.product_id is null or (i.variant_id is null) then null else coalesce(su.name, case when not coalesce(sh.is_official, false) then sh.name end) end)
          order by i.created_at, i.id)
        from public.order_items i left join ezial_private.gift_item_notes n on n.order_item_id = i.id left join public.shops sh on sh.id = i.shop_id
        left join public.product_suppliers ps on ps.product_id = i.product_id left join public.suppliers su on su.id = ps.supplier_id
       where i.order_id = o.id), '[]'::jsonb)) order by o.created_at desc)
    from (select x.* from public.orders x where x.promo_code = 'COLLAB01' and ezial_private.promotion_is_collab(x.promotion_id) order by x.created_at desc limit 100) o
    left join ezial_private.gift_orders g on g.order_id = o.id), '[]'::jsonb);
end $f$;

-- Recherche d'articles en vente (nom, référence ou boutique), avec le vrai stock.
create or replace function public.admin_gift_products(p_query text) returns jsonb
language plpgsql stable security definer set search_path = '' as $f$
declare w text[] := regexp_split_to_array(btrim(ezial_private.gift_search_text(left(p_query, 80))), '\s+');
begin
  perform ezial_private.assert_admin();
  if char_length(btrim(coalesce(p_query, ''))) < 2 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'name', q.name, 'reference', q.reference, 'shop', q.shop, 'price', q.price, 'stock', q.stock,
      'photos', (select jsonb_agg(jsonb_build_object('path', i.storage_path, 'color', i.color) order by (i.is_primary is true) desc, i.sort_order) from public.product_images i
                  where i.product_id = q.id and coalesce(i.media_type, 'image') = 'image'),
      'variants', (select jsonb_agg(jsonb_build_object('id', v.id, 'options', coalesce(v.attributes, '{}'::jsonb), 'stock', v.stock) order by v.created_at, v.id) from public.product_variants v where v.product_id = q.id))
      order by q.stock > 0 desc, q.name)
    from (select p.id, p.name, p.reference, s.name shop, case when coalesce(p.is_promo, false) and p.promo_price is not null and (p.promo_end is null or now() <= p.promo_end) then p.promo_price else p.base_price end price,
            (select coalesce(sum(v.stock), 0) from public.product_variants v where v.product_id = p.id) stock
            from public.products p join public.shops s on s.id = p.shop_id
           where p.status::text = 'active' and p.archived_at is null and s.status::text = 'active'
             and (select bool_and(strpos(ezial_private.gift_search_text(p.name || ' ' || coalesce(p.reference, '') || ' ' || s.name), x) > 0) from unnest(w) x)
           order by (select coalesce(sum(v.stock), 0) from public.product_variants v where v.product_id = p.id) > 0 desc, p.name limit 30) q), '[]'::jsonb);
end $f$;

-- Colis offert : la boutique n'est pas prévenue d'une « nouvelle commande » (elle ne l'était pas avec COLLAB01 non plus).
do $n$
declare d text := replace(pg_get_functiondef('public.notify_seller_new_order()'::regprocedure), E'\r', ''); a constant text := 'if public.order_is_unpaid(new.order_id) then return new; end if;';
begin
  if position('order_is_collab' in d) = 0 then
    if position(a in d) = 0 then raise exception 'notify_seller_new_order a changé. Rien n''a été modifié.'; end if;
    execute replace(d, a, 'if public.order_is_unpaid(new.order_id) or ezial_private.order_is_collab(new.order_id) then return new; end if;');
  end if;
end $n$;

do $g$
declare f text;
begin
  foreach f in array array['admin_gift_create(uuid,text,jsonb,jsonb)', 'admin_gift_update(uuid,text,jsonb)', 'admin_gift_add_items(uuid,jsonb)', 'admin_gift_remove_item(uuid)',
    'admin_gift_cancel(uuid)', 'admin_gift_orders()', 'admin_gift_products(text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $g$;
notify pgrst, 'reload schema';
commit;
