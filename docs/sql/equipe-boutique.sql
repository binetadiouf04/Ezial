-- Équipe d'Ezial Boutique (demande de la personne, 25 déc. 2026) : la propriétaire du compte Ezial Boutique ajoute des
-- personnes et choisit ce que chacune voit (commandes, produits, réclamations, avis, finances). Pour les commandes, elle
-- choisit aussi les fournisseurs : tous, ou seulement certains (ex. Dame Golden seule, ou Dame Golden et un autre).
--
-- Sécurité : réservé à la boutique officielle (shops.is_official). L'accès est revérifié par la base à CHAQUE appel : un
-- retrait coupe l'accès tout de suite. Les commandes ne passent QUE par team_orders / team_order_advance : jamais le nom,
-- le téléphone, l'adresse du client ni les prix. Aucune règle d'accès existante n'est modifiée (règles ajoutées seulement).
-- Annuler une commande, régler la boutique, les moyens de versement et l'équipe restent réservés à la propriétaire.
-- Retour : equipe-boutique-retour.sql.

create table if not exists public.shop_members (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  display_name text not null check (length(btrim(display_name)) between 1 and 80),
  user_id uuid references auth.users(id) on delete cascade,
  sections text[] not null check (cardinality(sections) > 0 and sections <@ array['commandes','produits','reclamations','avis','finances']),
  all_suppliers boolean not null default true,
  supplier_ids uuid[] not null default '{}',
  no_supplier_items boolean not null default false,
  invited_by uuid not null,
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  revoked_at timestamptz
);
create unique index if not exists shop_members_email_active on public.shop_members (shop_id, email) where revoked_at is null;
create unique index if not exists shop_members_user_active on public.shop_members (user_id) where revoked_at is null and user_id is not null;
alter table public.shop_members enable row level security;
revoke all on table public.shop_members from public, anon, authenticated;

-- Articles d'un fournisseur déclarés prêts par un membre (commande avec plusieurs fournisseurs). '0…0' = sans fournisseur.
create table if not exists public.shop_member_ready (
  order_shop_id uuid not null references public.order_shops(id) on delete cascade,
  supplier_key uuid not null,
  marked_by uuid,
  marked_at timestamptz not null default now(),
  primary key (order_shop_id, supplier_key)
);
alter table public.shop_member_ready enable row level security;
revoke all on table public.shop_member_ready from public, anon, authenticated;

-- Accès -------------------------------------------------------------------------------------------------------------------
create or replace function ezial_private.team_member(p_uid uuid, p_section text) returns public.shop_members
language sql stable security definer set search_path = '' as $$
  select m from public.shop_members m join public.shops s on s.id = m.shop_id
   where p_uid is not null and m.user_id = p_uid and m.revoked_at is null and s.is_official
     and (p_section is null or p_section = any(m.sections)) limit 1;
$$;
revoke all on function ezial_private.team_member(uuid, text) from public, anon, authenticated;

create or replace function public.team_shop_ids(p_section text) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(m.shop_id), '{}'::uuid[]) from public.shop_members m join public.shops s on s.id = m.shop_id
   where m.user_id = (select auth.uid()) and m.revoked_at is null and s.is_official and p_section is not null and p_section = any(m.sections);
$$;
revoke all on function public.team_shop_ids(text) from public, anon;
grant execute on function public.team_shop_ids(text) to authenticated;

create or replace function ezial_private.assert_team_owner() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v uuid;
begin
  select s.id into v from public.shops s where s.is_official and s.owner_id = (select auth.uid());
  if v is null then raise exception 'Réservé au compte principal d''Ezial Boutique.' using errcode = 'P0001'; end if;
  return v;
end $$;
revoke all on function ezial_private.assert_team_owner() from public, anon, authenticated;

-- Accès de la personne connectée. Une invitation en attente pour SON e-mail confirmé est acceptée ici.
create or replace function public.my_shop_access() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid()); v_email text; m public.shop_members; s public.shops;
begin
  if v_uid is null or exists (select 1 from public.shops x where x.owner_id = v_uid) then return null; end if;
  m := ezial_private.team_member(v_uid, null);
  if m.id is null then
    select lower(u.email) into v_email from auth.users u where u.id = v_uid and u.email_confirmed_at is not null;
    if v_email is null then return null; end if;
    select x.* into m from public.shop_members x join public.shops sh on sh.id = x.shop_id and sh.is_official
     where x.email = v_email and x.user_id is null and x.revoked_at is null for update of x;
    if m.id is null then return null; end if;
    -- Fiche nécessaire pour recevoir les notifications (aucun droit supplémentaire).
    insert into public.profiles (id, role, email) values (v_uid, 'customer', v_email) on conflict (id) do nothing;
    update public.shop_members set user_id = v_uid, accepted_at = now() where id = m.id returning * into m;
    perform ezial_private.audit('seller', 'team_member_joined', 'shop_member', m.id, '{}'::jsonb);
  end if;
  select * into s from public.shops where id = m.shop_id;
  return jsonb_build_object('shopId', s.id, 'shopName', s.name, 'isOfficial', s.is_official, 'name', m.display_name, 'sections', to_jsonb(m.sections));
end $$;
revoke all on function public.my_shop_access() from public, anon;
grant execute on function public.my_shop_access() to authenticated;

-- Gestion par la propriétaire -----------------------------------------------------------------------------------------------
create or replace function ezial_private.team_check(p_sections text[], p_all boolean, p_suppliers uuid[], p_none boolean) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(cardinality(p_sections), 0) = 0 then raise exception 'Choisissez au moins une page.' using errcode = 'P0001'; end if;
  if not p_sections <@ array['commandes','produits','reclamations','avis','finances'] then raise exception 'Page inconnue.' using errcode = 'P0001'; end if;
  if 'commandes' = any(p_sections) and not coalesce(p_all, false) and coalesce(cardinality(p_suppliers), 0) = 0 and not coalesce(p_none, false) then
    raise exception 'Choisissez au moins un fournisseur.' using errcode = 'P0001';
  end if;
  if exists (select 1 from unnest(coalesce(p_suppliers, '{}'::uuid[])) x where not exists (select 1 from public.suppliers s where s.id = x)) then
    raise exception 'Fournisseur introuvable.' using errcode = 'P0001';
  end if;
end $$;
revoke all on function ezial_private.team_check(text[], boolean, uuid[], boolean) from public, anon, authenticated;

create or replace function public.team_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_shop uuid := ezial_private.assert_team_owner();
begin
  return jsonb_build_object(
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'email', m.email, 'name', m.display_name, 'sections', to_jsonb(m.sections),
        'allSuppliers', m.all_suppliers, 'supplierIds', to_jsonb(m.supplier_ids), 'noSupplierItems', m.no_supplier_items, 'joined', m.user_id is not null,
        'lastSignInAt', (select u.last_sign_in_at from auth.users u where u.id = m.user_id)) order by m.created_at)
      from public.shop_members m where m.shop_id = v_shop and m.revoked_at is null), '[]'::jsonb),
    'suppliers', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by lower(s.name)) from public.suppliers s where s.is_active), '[]'::jsonb),
    'withoutSupplier', (select count(*) from public.products p where p.shop_id = v_shop and p.status = 'active'
        and not exists (select 1 from public.product_suppliers ps where ps.product_id = p.id and ps.supplier_id is not null)));
end $$;
revoke all on function public.team_list() from public, anon;
grant execute on function public.team_list() to authenticated;

create or replace function public.team_invite(p_email text, p_name text, p_sections text[], p_all_suppliers boolean, p_supplier_ids uuid[], p_no_supplier_items boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_shop uuid := ezial_private.assert_team_owner(); v_email text := lower(btrim(coalesce(p_email, ''))); v_name text := left(btrim(coalesce(p_name, '')), 80); v_id uuid;
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Adresse e-mail invalide.' using errcode = 'P0001'; end if;
  if v_name = '' then raise exception 'Indiquez le nom de la personne.' using errcode = 'P0001'; end if;
  perform ezial_private.team_check(p_sections, p_all_suppliers, p_supplier_ids, p_no_supplier_items);
  if exists (select 1 from auth.users u join public.shops s on s.owner_id = u.id where lower(u.email) = v_email) then
    raise exception 'Cette adresse a déjà sa propre boutique sur Ezial : utilisez une autre adresse e-mail.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.shop_members m where m.shop_id = v_shop and m.email = v_email and m.revoked_at is null) then
    raise exception 'Cette personne est déjà dans votre équipe.' using errcode = 'P0001';
  end if;
  insert into public.shop_members (shop_id, email, display_name, sections, all_suppliers, supplier_ids, no_supplier_items, invited_by)
  values (v_shop, v_email, v_name, p_sections, coalesce(p_all_suppliers, false), coalesce(p_supplier_ids, '{}'), coalesce(p_no_supplier_items, false), (select auth.uid()))
  returning id into v_id;
  perform ezial_private.audit('seller', 'team_member_invited', 'shop_member', v_id, jsonb_build_object('sections', to_jsonb(p_sections), 'all_suppliers', p_all_suppliers, 'supplier_ids', to_jsonb(p_supplier_ids)));
  return jsonb_build_object('id', v_id, 'email', v_email);
end $$;
revoke all on function public.team_invite(text, text, text[], boolean, uuid[], boolean) from public, anon;
grant execute on function public.team_invite(text, text, text[], boolean, uuid[], boolean) to authenticated;

create or replace function public.team_update(p_id uuid, p_sections text[], p_all_suppliers boolean, p_supplier_ids uuid[], p_no_supplier_items boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_shop uuid := ezial_private.assert_team_owner();
begin
  perform ezial_private.team_check(p_sections, p_all_suppliers, p_supplier_ids, p_no_supplier_items);
  update public.shop_members set sections = p_sections, all_suppliers = coalesce(p_all_suppliers, false), supplier_ids = coalesce(p_supplier_ids, '{}'),
         no_supplier_items = coalesce(p_no_supplier_items, false)
   where id = p_id and shop_id = v_shop and revoked_at is null;
  if not found then raise exception 'Personne introuvable.' using errcode = 'P0001'; end if;
  perform ezial_private.audit('seller', 'team_member_updated', 'shop_member', p_id, jsonb_build_object('sections', to_jsonb(p_sections), 'all_suppliers', p_all_suppliers, 'supplier_ids', to_jsonb(p_supplier_ids)));
end $$;
revoke all on function public.team_update(uuid, text[], boolean, uuid[], boolean) from public, anon;
grant execute on function public.team_update(uuid, text[], boolean, uuid[], boolean) to authenticated;

create or replace function public.team_remove(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_shop uuid := ezial_private.assert_team_owner();
begin
  update public.shop_members set revoked_at = now() where id = p_id and shop_id = v_shop and revoked_at is null;
  if not found then raise exception 'Personne introuvable.' using errcode = 'P0001'; end if;
  perform ezial_private.audit('seller', 'team_member_removed', 'shop_member', p_id, '{}'::jsonb);
end $$;
revoke all on function public.team_remove(uuid) from public, anon;
grant execute on function public.team_remove(uuid) to authenticated;

-- Commandes vues par un membre ------------------------------------------------------------------------------------------------
create or replace function ezial_private.team_sees(m public.shop_members, p_supplier uuid) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(m.all_suppliers or (p_supplier is null and m.no_supplier_items) or (p_supplier is not null and p_supplier = any(m.supplier_ids)), false);
$$;
revoke all on function ezial_private.team_sees(public.shop_members, uuid) from public, anon, authenticated;

create or replace function public.team_orders() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare m public.shop_members := ezial_private.team_member((select auth.uid()), 'commandes');
begin
  if m.id is null then raise exception 'Accès refusé.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(x.j order by x.created_at desc) from (
    select os.created_at, jsonb_build_object(
      'orderShopId', os.id, 'orderNumber', o.order_number, 'createdAt', o.created_at, 'status', os.status, 'fulfillment', os.fulfillment_type,
      'urgent', coalesce(o.is_urgent, false), 'date', o.preferred_delivery_date, 'slot', o.preferred_delivery_slot,
      'giftWrap', coalesce(o.gift_wrap, false), 'giftMessage', case when o.is_gift then o.gift_message end,
      'otherItems', count(*) filter (where not i.mine), 'mineReady', coalesce(bool_and(i.done) filter (where i.mine), false),
      'items', jsonb_agg(jsonb_build_object('id', i.id, 'name', i.product_name, 'reference', i.product_reference, 'options', i.selected_options, 'quantity', i.quantity,
                 'waistCm', i.waist_cm, 'saleMode', i.sale_mode, 'supplier', i.supplier, 'image', i.image) order by i.product_name) filter (where i.mine)) j
    from public.order_shops os join public.orders o on o.id = os.order_id
    join lateral (
      select oi.id, oi.product_name, oi.product_reference, oi.selected_options, oi.quantity, oi.waist_cm, p.sale_mode, ps.supplier,
             ezial_private.team_sees(m, ps.supplier_id) mine,
             exists (select 1 from public.shop_member_ready r where r.order_shop_id = os.id and r.supplier_key = coalesce(ps.supplier_id, '00000000-0000-0000-0000-000000000000')) done,
             (select coalesce(nullif(pi.thumbnail_storage_path, ''), pi.storage_path) from public.product_images pi
               where pi.product_id = oi.product_id and coalesce(pi.media_type, 'image') = 'image' order by pi.is_primary desc, pi.sort_order limit 1) image
        from public.order_items oi left join public.products p on p.id = oi.product_id left join public.product_suppliers ps on ps.product_id = oi.product_id
       where oi.order_shop_id = os.id) i on true
    where os.shop_id = m.shop_id and os.created_at > now() - interval '120 days' and not public.order_is_unpaid(o.id)
    group by os.id, o.id having bool_or(i.mine)
    order by os.created_at desc limit 300) x), '[]'::jsonb);
end $$;
revoke all on function public.team_orders() from public, anon;
grant execute on function public.team_orders() to authenticated;

-- « Commencer » puis « Prête ». Avec plusieurs fournisseurs, la commande ne passe « prête » que lorsque TOUS les articles le sont.
create or replace function public.team_order_advance(p_order_shop_id uuid, p_step text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid()); m public.shop_members := ezial_private.team_member(v_uid, 'commandes'); os public.order_shops; v_left integer;
begin
  if m.id is null then raise exception 'Accès refusé.' using errcode = 'P0001'; end if;
  if p_step is null or p_step not in ('preparing', 'ready') then raise exception 'Étape inconnue.' using errcode = 'P0001'; end if;
  select * into os from public.order_shops where id = p_order_shop_id and shop_id = m.shop_id for update;
  if os.id is null or public.order_is_unpaid(os.order_id) or not exists (
       select 1 from public.order_items oi left join public.product_suppliers ps on ps.product_id = oi.product_id
        where oi.order_shop_id = os.id and ezial_private.team_sees(m, ps.supplier_id)) then
    raise exception 'Commande introuvable.' using errcode = 'P0001';
  end if;
  if os.status not in ('confirmed', 'preparing') then return jsonb_build_object('status', os.status, 'partial', false); end if;
  if os.status = 'confirmed' then update public.order_shops set status = 'preparing' where id = os.id; end if;
  if p_step = 'preparing' then return jsonb_build_object('status', 'preparing', 'partial', false); end if;

  insert into public.shop_member_ready (order_shop_id, supplier_key, marked_by)
  select distinct os.id, coalesce(ps.supplier_id, '00000000-0000-0000-0000-000000000000'::uuid), v_uid
    from public.order_items oi left join public.product_suppliers ps on ps.product_id = oi.product_id
   where oi.order_shop_id = os.id and ezial_private.team_sees(m, ps.supplier_id)
  on conflict do nothing;
  select count(*) into v_left from public.order_items oi left join public.product_suppliers ps on ps.product_id = oi.product_id
   where oi.order_shop_id = os.id and not exists (select 1 from public.shop_member_ready r where r.order_shop_id = os.id
          and r.supplier_key = coalesce(ps.supplier_id, '00000000-0000-0000-0000-000000000000'::uuid));
  if v_left > 0 then return jsonb_build_object('status', 'preparing', 'partial', true); end if;
  update public.order_shops set status = case when fulfillment_type = 'pickup' then 'ready_for_pickup' else 'ready' end where id = os.id returning status into os.status;
  perform ezial_private.audit('seller', 'team_order_ready', 'order_shop', os.id, jsonb_build_object('member', m.id));
  return jsonb_build_object('status', os.status, 'partial', false);
end $$;
revoke all on function public.team_order_advance(uuid, text) from public, anon;
grant execute on function public.team_order_advance(uuid, text) to authenticated;

-- Numéros de commande pour les pages Finances et Réclamations d'un membre (numéro seul).
create or replace function public.team_order_numbers(p_ids uuid[]) returns table (id uuid, order_number text)
language sql stable security definer set search_path = '' as $$
  select o.id, o.order_number from public.orders o
   where o.id = any(p_ids[1:1000]) and exists (select 1 from public.order_shops os where os.order_id = o.id
     and (os.shop_id = any(public.team_shop_ids('finances')) or os.shop_id = any(public.team_shop_ids('reclamations'))));
$$;
revoke all on function public.team_order_numbers(uuid[]) from public, anon;
grant execute on function public.team_order_numbers(uuid[]) to authenticated;

-- Notifications : nouvelle commande et réclamation relayées aux membres concernés ; annulation aussi ------------------------------
create or replace function ezial_private.trg_team_relay() returns trigger
language plpgsql security definer set search_path = '' as $$
declare m public.shop_members;
begin
  begin
    for m in select x.* from public.shop_members x join public.shops s on s.id = x.shop_id
              where s.is_official and s.owner_id = new.user_id and s.id = new.shop_id and x.revoked_at is null and x.user_id is not null
                and case new.type when 'seller_new_order' then 'commandes' else 'reclamations' end = any(x.sections) loop
      if new.type = 'seller_new_order' and not exists (
           select 1 from public.order_items oi join public.order_shops os on os.id = oi.order_shop_id left join public.product_suppliers ps on ps.product_id = oi.product_id
            where os.order_id = new.order_id and os.shop_id = m.shop_id and ezial_private.team_sees(m, ps.supplier_id)) then continue; end if;
      perform public.notify_user(m.user_id, new.type, new.title, new.body, new.url, new.order_id, new.claim_id, null, new.shop_id);
    end loop;
  exception when others then raise warning 'relais équipe : %', sqlerrm;
  end;
  return null;
end $$;
revoke all on function ezial_private.trg_team_relay() from public, anon, authenticated;
drop trigger if exists trg_team_relay on public.notifications;
create trigger trg_team_relay after insert on public.notifications for each row
  when (new.type in ('seller_new_order', 'seller_new_claim')) execute function ezial_private.trg_team_relay();

create or replace function ezial_private.trg_team_order_cancelled() returns trigger
language plpgsql security definer set search_path = '' as $$
declare m public.shop_members; v_num text;
begin
  begin
    if public.order_is_unpaid(new.order_id) then return null; end if;
    delete from public.shop_member_ready where order_shop_id = new.id;
    select order_number into v_num from public.orders where id = new.order_id;
    for m in select x.* from public.shop_members x join public.shops s on s.id = x.shop_id
              where s.is_official and s.id = new.shop_id and x.revoked_at is null and x.user_id is not null and 'commandes' = any(x.sections)
                and exists (select 1 from public.order_items oi left join public.product_suppliers ps on ps.product_id = oi.product_id
                             where oi.order_shop_id = new.id and ezial_private.team_sees(x, ps.supplier_id)) loop
      perform public.notify_user(m.user_id, 'seller_order_cancelled', 'Commande annulée', 'La commande ' || coalesce(v_num, '') || ' est annulée : ne la préparez pas.',
        '/pro/seller/commandes', new.order_id, null, null, new.shop_id);
    end loop;
  exception when others then raise warning 'annulation équipe : %', sqlerrm;
  end;
  return null;
end $$;
revoke all on function ezial_private.trg_team_order_cancelled() from public, anon, authenticated;
drop trigger if exists trg_team_order_cancelled on public.order_shops;
create trigger trg_team_order_cancelled after update of status on public.order_shops for each row
  when (new.status = 'cancelled' and old.status is distinct from 'cancelled') execute function ezial_private.trg_team_order_cancelled();

-- Règles d'accès AJOUTÉES (aucune modifiée) -----------------------------------------------------------------------------------------
drop policy if exists team_products_select on public.products;
create policy team_products_select on public.products for select to authenticated using (shop_id = any ((select public.team_shop_ids('produits'))::uuid[]));
drop policy if exists team_products_insert on public.products;
create policy team_products_insert on public.products for insert to authenticated with check (shop_id = any ((select public.team_shop_ids('produits'))::uuid[]));
drop policy if exists team_products_update on public.products;
create policy team_products_update on public.products for update to authenticated using (shop_id = any ((select public.team_shop_ids('produits'))::uuid[]))
  with check (shop_id = any ((select public.team_shop_ids('produits'))::uuid[]));
drop policy if exists team_products_delete on public.products;
create policy team_products_delete on public.products for delete to authenticated using (shop_id = any ((select public.team_shop_ids('produits'))::uuid[]));
drop policy if exists team_variants_all on public.product_variants;
create policy team_variants_all on public.product_variants for all to authenticated
  using (product_id in (select p.id from public.products p where p.shop_id = any ((select public.team_shop_ids('produits'))::uuid[])))
  with check (product_id in (select p.id from public.products p where p.shop_id = any ((select public.team_shop_ids('produits'))::uuid[])));
drop policy if exists team_images_all on public.product_images;
create policy team_images_all on public.product_images for all to authenticated
  using (product_id in (select p.id from public.products p where p.shop_id = any ((select public.team_shop_ids('produits'))::uuid[])))
  with check (product_id in (select p.id from public.products p where p.shop_id = any ((select public.team_shop_ids('produits'))::uuid[])));
drop policy if exists team_product_suppliers_select on public.product_suppliers;
create policy team_product_suppliers_select on public.product_suppliers for select to authenticated
  using (product_id in (select p.id from public.products p where p.shop_id = any ((select public.team_shop_ids('produits'))::uuid[])));
drop policy if exists team_transactions_select on public.seller_transactions;
create policy team_transactions_select on public.seller_transactions for select to authenticated using (shop_id = any ((select public.team_shop_ids('finances'))::uuid[]));
drop policy if exists team_claims_select on public.order_claims;
create policy team_claims_select on public.order_claims for select to authenticated using (shop_id = any ((select public.team_shop_ids('reclamations'))::uuid[]));
drop policy if exists team_claim_events_select on public.order_claim_events;
create policy team_claim_events_select on public.order_claim_events for select to authenticated
  using (claim_id in (select c.id from public.order_claims c where c.shop_id = any ((select public.team_shop_ids('reclamations'))::uuid[])));
drop policy if exists team_claim_photos_select on storage.objects;
create policy team_claim_photos_select on storage.objects for select to authenticated
  using (bucket_id = 'secure-photos' and exists (select 1 from public.order_claims c where c.shop_id = any ((select public.team_shop_ids('reclamations'))::uuid[]) and name = any (c.photo_paths)));

-- Fonctions existantes : le membre autorisé passe comme la propriétaire, rien d'autre ne change -----------------------------------------
do $mig$
declare r record; d text; n text;
begin
  for r in select * from (values
    ('public.seller_delete_or_archive_product(uuid)', 'if not exists (select 1 from public.shops where id = v_shop_id and owner_id = auth.uid()) then',
     'if not exists (select 1 from public.shops where id = v_shop_id and owner_id = auth.uid()) and not (v_shop_id = any(public.team_shop_ids(''produits''))) then'),
    ('public.seller_respond_to_claim(uuid,text)', 'where c.id = p_claim_id and s.owner_id = auth.uid()',
     'where c.id = p_claim_id and (s.owner_id = auth.uid() or s.id = any(public.team_shop_ids(''reclamations'')))'),
    ('public.supplier_choices()', 'or exists (select 1 from public.shops s where s.is_official and s.owner_id = (select auth.uid()))',
     'or exists (select 1 from public.shops s where s.is_official and (s.owner_id = (select auth.uid()) or s.id = any(public.team_shop_ids(''produits''))))'),
    ('public.create_supplier_stub(text)', 'or exists (select 1 from public.shops s where s.is_official and s.owner_id = (select auth.uid()))',
     'or exists (select 1 from public.shops s where s.is_official and (s.owner_id = (select auth.uid()) or s.id = any(public.team_shop_ids(''produits''))))'),
    ('ezial_private.can_manage_supplier_product(uuid,uuid)', 's.is_official and s.owner_id = p_uid',
     's.is_official and (s.owner_id = p_uid or exists (select 1 from public.shop_members tm where tm.shop_id = s.id and tm.user_id = p_uid and tm.revoked_at is null and ''produits'' = any(tm.sections)))'),
    ('public.seller_finance_summary()', 'if v_shop is null then raise', 'if v_shop is null then v_shop := (public.team_shop_ids(''finances''))[1]; end if;
  if v_shop is null then raise')
  ) v(f, a, b) loop
    d := pg_get_functiondef(r.f::regprocedure);
    if position('team_shop_ids' in d) > 0 or position('shop_members' in d) > 0 then continue; end if;
    n := replace(d, r.a, r.b);
    if n = d then raise exception 'marqueur introuvable : %', r.f; end if;
    execute n;
  end loop;
end $mig$;
