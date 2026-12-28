-- Commande sans compte (demande de la propriétaire, 28 déc. 2026).
-- Une cliente commande avec son nom, son téléphone et son adresse : Supabase lui ouvre une session « invitée » (anonyme),
-- propre à son appareil. Toutes les règles de sécurité (RLS, prix, stock, paiement) restent celles d'un compte.
-- 1. clé de suivi privée par commande ; 2. suivi public par lien privé ou par n° + téléphone ; 3. rattachement des commandes
-- au compte créé ensuite ; 4. codes promo réservés aux comptes ; 5. limites anti-abus ; 6. nettoyage.
-- Prérequis dans le tableau de bord : Authentication > Sign In / Providers > « Allow anonymous sign-ins ».
begin;

-- ------------------------------------------------------------------ aides
create or replace function ezial_private.is_guest(p_user uuid) returns boolean
language sql stable security definer set search_path to '' as $$
  select coalesce((select u.is_anonymous from auth.users u where u.id = p_user), false);
$$;
revoke all on function ezial_private.is_guest(uuid) from public;

-- Compteur d'essais par clé (commande, adresse réseau) : vrai tant que la limite n'est pas dépassée.
create or replace function ezial_private.hit_limit(p_key text, p_bucket text, p_max integer, p_seconds integer) returns boolean
language plpgsql security definer set search_path to '' as $$
declare v_used integer; v_id uuid := md5(p_bucket || ':' || coalesce(p_key, ''))::uuid;
begin
  insert into ezial_private.api_quotas as q (user_id, bucket, window_start, used) values (v_id, p_bucket, now(), 1)
  on conflict (user_id, bucket) do update
    set window_start = case when q.window_start <= now() - make_interval(secs => p_seconds) then now() else q.window_start end,
        used = case when q.window_start <= now() - make_interval(secs => p_seconds) then 1 else q.used + 1 end
  returning used into v_used;
  return v_used <= p_max;
end $$;
revoke all on function ezial_private.hit_limit(text, text, integer, integer) from public;

create or replace function ezial_private.request_ip() returns text
language plpgsql stable set search_path to '' as $$
declare h jsonb;
begin
  h := nullif(current_setting('request.headers', true), '')::jsonb;
  return nullif(coalesce(h->>'cf-connecting-ip', btrim(split_part(coalesce(h->>'x-forwarded-for', ''), ',', 1))), '');
exception when others then return null;
end $$;
revoke all on function ezial_private.request_ip() from public;

-- 9 derniers chiffres : « 77 123 45 67 », « +221771234567 » et « 00221 77… » sont le même numéro.
create or replace function ezial_private.phone_tail(p text) returns text
language sql immutable set search_path to '' as $$
  select case when length(d) >= 8 then right(d, 9) end from (select regexp_replace(coalesce(p, ''), '\D', '', 'g') d) x;
$$;
revoke all on function ezial_private.phone_tail(text) from public;

-- ------------------------------------------------------------------ 1. clé de suivi
create table if not exists ezial_private.order_tracking_keys (
  order_id uuid primary key references public.orders(id) on delete cascade,
  key text not null unique,
  created_at timestamptz not null default now()
);
revoke all on ezial_private.order_tracking_keys from public, anon, authenticated;

create or replace function ezial_private.ensure_tracking_key(p_order uuid) returns text
language plpgsql security definer set search_path to '' as $$
declare v text;
begin
  insert into ezial_private.order_tracking_keys (order_id, key)
  values (p_order, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')) on conflict (order_id) do nothing;
  select key into v from ezial_private.order_tracking_keys where order_id = p_order;
  return v;
end $$;
revoke all on function ezial_private.ensure_tracking_key(uuid) from public;

create or replace function public.my_order_tracking_key(p_order_id uuid) returns text
language plpgsql security definer set search_path to '' as $$
begin
  if (select auth.uid()) is null or not exists (select 1 from public.orders o where o.id = p_order_id and o.customer_id = (select auth.uid())) then return null; end if;
  return ezial_private.ensure_tracking_key(p_order_id);
end $$;
revoke all on function public.my_order_tracking_key(uuid) from public, anon;
grant execute on function public.my_order_tracking_key(uuid) to authenticated;

-- ------------------------------------------------------------------ 2. suivi public
-- Avec la clé du lien privé : suivi complet, code de livraison et codes de retrait compris.
-- Avec n° + téléphone : état et contenu, JAMAIS les codes (le livreur connaît le numéro et le téléphone).
-- Réponse identique pour « commande inexistante » et « mauvais téléphone ».
create or replace function public.track_order(p_order_number text, p_key text default null, p_phone text default null) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare
  o public.orders; v_by_key boolean := false; v_ok boolean := false; v_no jsonb := jsonb_build_object('found', false);
  v_num text := upper(btrim(coalesce(p_order_number, ''))); v_mission text; v_code text; v_ip text := ezial_private.request_ip();
begin
  if v_num !~ '^EZI-\d{6}-\d{4,8}$' then return v_no; end if;
  if coalesce(p_key, '') ~ '^[0-9a-f]{64}$' then
    select ord.* into o from public.orders ord join ezial_private.order_tracking_keys k on k.order_id = ord.id
     where ord.order_number = v_num and k.key = p_key;
    v_by_key := o.id is not null; v_ok := v_by_key;
  elsif ezial_private.phone_tail(p_phone) is not null then
    if not ezial_private.hit_limit(v_num, 'suivi_commande', 10, 3600)
       or not ezial_private.hit_limit(coalesce(v_ip, 'inconnue'), 'suivi_adresse', 40, 3600) then
      return v_no || jsonb_build_object('limited', true);
    end if;
    select * into o from public.orders where order_number = v_num and ezial_private.phone_tail(phone) = ezial_private.phone_tail(p_phone);
    v_ok := o.id is not null;
  end if;
  if not v_ok then return v_no; end if;

  select m.status into v_mission from public.delivery_missions m where m.order_id = o.id order by m.created_at desc limit 1;
  if v_by_key and o.status <> 'cancelled' and (not coalesce(o.payment_required, false) or o.payment_status = 'paid')
     and not exists (select 1 from public.international_shipments s where s.order_id = o.id)
     and exists (select 1 from public.order_shops os where os.order_id = o.id and os.fulfillment_type = 'delivery') then
    v_code := ezial_private.ensure_delivery_code(o.id);
  end if;
  return jsonb_build_object('found', true, 'full', v_by_key,
    'orderNumber', o.order_number, 'createdAt', o.created_at, 'status', o.status, 'paymentStatus', o.payment_status,
    'paymentRequired', coalesce(o.payment_required, false), 'missionStatus', v_mission, 'firstName', case when v_by_key then o.first_name end,
    'neighborhood', o.neighborhood, 'deliveryDate', o.preferred_delivery_date, 'deliverySlot', o.preferred_delivery_slot,
    'subtotal', o.products_subtotal, 'discount', coalesce(o.discount_amount, 0), 'deliveryFee', coalesce(o.delivery_fee, 0),
    'deliveryDiscount', coalesce(o.delivery_discount, 0), 'urgentFee', coalesce(o.urgent_fee, 0), 'total', o.total_amount, 'deliveryCode', v_code,
    'international', (select jsonb_build_object('status', s.status, 'city', c.name) from public.international_shipments s left join public.intl_cities c on c.id = s.city_id where s.order_id = o.id),
    'shops', coalesce((select jsonb_agg(jsonb_build_object('name', sh.name, 'type', os.fulfillment_type, 'status', os.status,
        'address', case when os.fulfillment_type = 'pickup' then sh.address_text end, 'pickupCode', case when v_by_key then os.pickup_code end) order by os.route_sequence)
        from public.order_shops os join public.shops sh on sh.id = os.shop_id where os.order_id = o.id), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(jsonb_build_object('productId', i.product_id, 'name', i.product_name, 'options', i.selected_options, 'quantity', i.quantity, 'total', i.line_total) order by i.created_at, i.id)
        from public.order_items i where i.order_id = o.id), '[]'::jsonb));
end $$;
revoke all on function public.track_order(text, text, text) from public;
grant execute on function public.track_order(text, text, text) to anon, authenticated;

-- E-mails d'une commande invitée : les liens ouvrent le suivi privé (sans connexion) au lieu de « Mon compte ».
create or replace function ezial_private.trg_guest_mail_link() returns trigger
language plpgsql security definer set search_path to '' as $$
declare v_no text; v_customer uuid; v_url text;
begin
  if new.order_id is null or new.payload is null or not (new.payload ? 'url') then return new; end if;
  select order_number, customer_id into v_no, v_customer from public.orders where id = new.order_id;
  if v_no is null or not ezial_private.is_guest(v_customer) then return new; end if;
  v_url := 'https://www.ezial.net/suivi/' || v_no || '?cle=' || ezial_private.ensure_tracking_key(new.order_id);
  new.payload := new.payload || jsonb_build_object('url', v_url);
  if new.payload ? 'invoiceUrl' then new.payload := new.payload || jsonb_build_object('invoiceUrl', v_url); end if;
  return new;
exception when others then
  raise warning 'Lien de suivi invité non ajouté (%): %', new.order_id, sqlerrm;
  return new;
end $$;
drop trigger if exists trg_guest_mail_link on public.email_outbox;
create trigger trg_guest_mail_link before insert on public.email_outbox for each row execute function ezial_private.trg_guest_mail_link();

-- ------------------------------------------------------------------ 3. commandes invitées -> compte
create table if not exists ezial_private.guest_claims (
  token_hash text primary key,
  guest_id uuid not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists guest_claims_guest_idx on ezial_private.guest_claims (guest_id);
revoke all on ezial_private.guest_claims from public, anon, authenticated;

-- Jeton secret remis à l'invitée elle-même (session en cours), à usage unique, valable 30 jours.
create or replace function public.create_guest_claim() returns text
language plpgsql security definer set search_path to '' as $$
declare v_uid uuid := (select auth.uid()); v_token text;
begin
  if v_uid is null or not ezial_private.is_guest(v_uid) then return null; end if;
  if (select count(*) from ezial_private.guest_claims g where g.guest_id = v_uid) >= 20 then
    delete from ezial_private.guest_claims g where g.guest_id = v_uid and g.token_hash in
      (select token_hash from ezial_private.guest_claims x where x.guest_id = v_uid order by created_at limit 10);
  end if;
  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into ezial_private.guest_claims (token_hash, guest_id, expires_at)
  values (encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), v_uid, now() + interval '30 days');
  return v_token;
end $$;
revoke all on function public.create_guest_claim() from public, anon;
grant execute on function public.create_guest_claim() to authenticated;

-- Appelée par le compte (jamais par une session invitée) : commandes, favoris et adresses de l'invitée passent sur ce compte.
create or replace function public.claim_guest_orders(p_token text) returns integer
language plpgsql security definer set search_path to '' as $$
declare v_uid uuid := (select auth.uid()); v_guest uuid; v_hash text; v_n integer;
begin
  if v_uid is null or coalesce(p_token, '') !~ '^[0-9a-f]{64}$' or ezial_private.is_guest(v_uid) then return 0; end if;
  v_hash := encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
  delete from ezial_private.guest_claims where token_hash = v_hash and expires_at > now() returning guest_id into v_guest;
  if v_guest is null or v_guest = v_uid or not ezial_private.is_guest(v_guest) then return 0; end if;

  perform set_config('ezial.guest_claim', 'on', true); -- seul passage autorisé par lock_order_shops_identity_columns
  update public.orders set customer_id = v_uid where customer_id = v_guest;
  get diagnostics v_n = row_count;
  update public.order_shops set customer_id = v_uid where customer_id = v_guest;
  update public.customer_refunds set customer_id = v_uid where customer_id = v_guest;
  update public.order_claims set customer_id = v_uid where customer_id = v_guest;
  update public.promotion_redemptions set customer_id = v_uid where customer_id = v_guest;
  update public.notifications set user_id = v_uid where user_id = v_guest;
  update public.customer_addresses set customer_id = v_uid where customer_id = v_guest;
  insert into public.favorites (user_id, product_id) select v_uid, f.product_id from public.favorites f where f.user_id = v_guest on conflict do nothing;
  update public.reviews r set user_id = v_uid where r.user_id = v_guest
     and not exists (select 1 from public.reviews x where x.user_id = v_uid and x.product_id = r.product_id);
  update public.product_availability_alerts a set user_id = v_uid where a.user_id = v_guest
     and not exists (select 1 from public.product_availability_alerts x where x.user_id = v_uid and x.product_id = a.product_id);
  update public.customer_profiles c set phone = coalesce(nullif(btrim(coalesce(c.phone, '')), ''), g.phone)
    from public.customer_profiles g where c.id = v_uid and g.id = v_guest;
  perform set_config('ezial.guest_claim', '', true);
  delete from ezial_private.guest_claims where guest_id = v_guest;
  return v_n;
end $$;
revoke all on function public.claim_guest_orders(text) from public, anon;
grant execute on function public.claim_guest_orders(text) to authenticated;

-- ------------------------------------------------------------------ 5. limites des commandes invitées
create or replace function ezial_private.trg_guest_order_limits() returns trigger
language plpgsql security definer set search_path to '' as $$
declare v_ip text := ezial_private.request_ip();
begin
  if new.customer_id is null or not ezial_private.is_guest(new.customer_id) then return new; end if;
  if ezial_private.phone_tail(new.phone) is null then
    raise exception 'Numéro de téléphone invalide.' using errcode = 'P0001';
  end if;
  -- Une commande non payée garde le stock 45 minutes : au plus 3 en attente par personne ou par numéro.
  if (select count(*) from public.orders o where o.payment_required and o.payment_status not in ('paid', 'refunded') and o.status <> 'cancelled'
        and o.created_at > now() - interval '1 hour'
        and (o.customer_id = new.customer_id or ezial_private.phone_tail(o.phone) = ezial_private.phone_tail(new.phone))) >= 3 then
    raise exception 'Vous avez déjà 3 commandes à payer. Payez-en une, ou réessayez dans une heure.' using errcode = 'P0001';
  end if;
  if v_ip is not null and not ezial_private.hit_limit(v_ip, 'commande_invitee', 25, 3600) then
    raise exception 'Trop de commandes depuis cette connexion. Réessayez dans une heure ou connectez-vous.' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists a_guest_order_limits on public.orders;
create trigger a_guest_order_limits before insert on public.orders for each row execute function ezial_private.trg_guest_order_limits();

-- ------------------------------------------------------------------ 4. et comptes : fonctions existantes, retouchées sur place
do $mig$
declare d text; n text;
begin
  -- Une session invitée est toujours une cliente : jamais une boutique, quelles que soient les données envoyées.
  d := replace(pg_get_functiondef('public.handle_new_auth_user()'::regprocedure), chr(13), '');
  if position('is_anonymous' in d) = 0 then
    n := replace(d, E'begin\n  if v_role = ''customer'' then', E'begin\n  if coalesce(new.is_anonymous, false) then v_role := ''customer''; end if; -- commande sans compte\n  if v_role = ''customer'' then');
    if n = d then raise exception 'handle_new_auth_user a changé : rien n''a été modifié'; end if;
    execute n;
  end if;
  -- Codes promo réservés aux comptes (les prix de lot affichés sur la fiche restent ouverts à toutes).
  d := replace(pg_get_functiondef('ezial_private.promotion_compute(public.promotions,jsonb,uuid,integer,uuid,jsonb)'::regprocedure), chr(13), '');
  if position('is_guest' in d) = 0 then
    n := replace(d, E'  if p.audience = ''new_customers'' and (p_customer is null',
      E'  if p.kind <> ''lot'' and p_customer is not null and ezial_private.is_guest(p_customer) then -- commande sans compte\n    return v_fail || jsonb_build_object(''message'', ''Créez un compte gratuit pour utiliser un code promo.'');\n  end if;\n  if p.audience = ''new_customers'' and (p_customer is null');
    if n = d then raise exception 'promotion_compute a changé : rien n''a été modifié'; end if;
    execute n;
  end if;
  -- Verrou des parts de commande : la cliente ne change que lors du rattachement d'une commande invitée.
  d := replace(pg_get_functiondef('public.lock_order_shops_identity_columns()'::regprocedure), chr(13), '');
  if position('ezial.guest_claim' in d) = 0 then
    n := replace(d, 'or new.customer_id is distinct from old.customer_id then', 'or (new.customer_id is distinct from old.customer_id and coalesce(current_setting(''ezial.guest_claim'', true), '''') <> ''on'') then');
    if n = d then raise exception 'lock_order_shops_identity_columns a changé : rien n''a été modifié'; end if;
    execute n;
  end if;
  -- Compteurs de l'admin : les sessions invitées ne sont pas des comptes.
  d := replace(pg_get_functiondef('public.admin_user_counts()'::regprocedure), chr(13), '');
  if position('is_anonymous' in d) = 0 then
    n := replace(d, 'where not exists (select 1 from public.shops s', 'where not coalesce(u.is_anonymous, false) and not exists (select 1 from public.shops s');
    if n = d then raise exception 'admin_user_counts a changé : rien n''a été modifié'; end if;
    execute n;
  end if;
end $mig$;

-- ------------------------------------------------------------------ 6. nettoyage quotidien
create or replace function ezial_private.guest_cleanup() returns integer
language plpgsql security definer set search_path to '' as $$
declare v_n integer;
begin
  delete from ezial_private.guest_claims where expires_at < now();
  delete from ezial_private.api_quotas where bucket in ('suivi_commande', 'suivi_adresse', 'commande_invitee') and window_start < now() - interval '2 days';
  -- Sessions invitées de plus de 30 jours sans AUCUNE commande.
  delete from auth.users u where u.id in (
    select g.id from auth.users g where g.is_anonymous and g.created_at < now() - interval '30 days'
       and not exists (select 1 from public.orders o where o.customer_id = g.id) order by g.created_at limit 500);
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function ezial_private.guest_cleanup() from public;
select cron.schedule('guest-cleanup', '20 4 * * *', 'select ezial_private.guest_cleanup();');

commit;
