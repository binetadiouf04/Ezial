-- ============================================================================
-- Admin opérations et tickets de livraison (demandes des 5 et 6 déc. 2026).
--
-- 1. Compte principal (propriétaire) : ezialpro@hotmail.com, seul à inviter et révoquer. Identifié par son user_id
--    (public.admin_owner), jamais par un texte saisi côté client. Ses droits d'administrateur restent inchangés.
-- 2. Personne qui aide (« opérations ») : invitée par courriel, liée à SON compte. Elle n'est JAMAIS ajoutée à
--    public.admins (qui ouvre tout l'Admin) : elle n'accède qu'aux fonctions ops_* ci-dessous, qui vérifient
--    l'accès à CHAQUE appel. Une révocation coupe donc l'accès immédiatement, même avec une session ouverte.
-- 3. Tickets de livraison : un ticket = une commande = un colis (décision du 5 déc. 2026). Liste, recherche
--    (n° de commande ou identifiant de colis), filtres « À préparer », « À récupérer », « En retard ou en incident ».
--    Détail : articles par boutique avec variantes et quantités, fournisseurs et lieux de collecte, destinataire,
--    destination, créneau, consignes, livreur ou GP, statut et dernier incident, données de l'étiquette.
--    Jamais de code secret de remise (delivery_code, pickup_code) ni de donnée financière.
-- 4. Statuts : GP par la même fonction que l'Admin (ezial_private.intl_set_status : étapes existantes, auteur et
--    date enregistrés, notifications) ; Dakar : étapes du livreur (code, photo) inchangées, consultation seule.
-- 5. Yóbbal GP : un groupage existant (intl_batches) reçoit l'envoi Yóbbal (parcelId, référence, date de départ,
--    destination). Un colis ne peut appartenir qu'à un seul envoi actif.
-- Retour arrière : operations-1-acces-tickets-retour.sql.
-- ============================================================================
begin;

-- 1. Propriétaire --------------------------------------------------------------------------------------------------------
create table if not exists public.admin_owner (
  id boolean primary key default true check (id),
  user_id uuid not null,
  updated_at timestamptz not null default now()
);
alter table public.admin_owner enable row level security;
revoke all on table public.admin_owner from public, anon, authenticated;
insert into public.admin_owner (id, user_id)
select true, u.id from auth.users u where lower(u.email) = 'ezialpro@hotmail.com'
on conflict (id) do nothing;

create or replace function ezial_private.is_admin_owner(p_uid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_uid is not null and exists (select 1 from public.admin_owner o where o.id and o.user_id = p_uid)
     and ezial_private.is_supplier_admin(p_uid);
$$;
revoke all on function ezial_private.is_admin_owner(uuid) from public, anon, authenticated;

create or replace function ezial_private.assert_admin_owner()
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not ezial_private.is_admin_owner((select auth.uid())) then raise exception 'Réservé au compte principal Ezial.' using errcode = 'P0001'; end if;
end; $$;
revoke all on function ezial_private.assert_admin_owner() from public, anon, authenticated;

-- 2. Opérations : accès et invitations -----------------------------------------------------------------------------------
create table if not exists public.ops_admins (
  user_id uuid primary key,
  email text not null,
  invited_by uuid,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid
);
alter table public.ops_admins enable row level security;
revoke all on table public.ops_admins from public, anon, authenticated;

create table if not exists public.ops_invitations (
  id uuid primary key default gen_random_uuid(),
  email text not null check (email = lower(btrim(email)) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  invited_by uuid not null,
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  accepted_by uuid,
  cancelled_at timestamptz
);
create unique index if not exists ops_invitations_pending_email on public.ops_invitations (email) where accepted_at is null and cancelled_at is null;
alter table public.ops_invitations enable row level security;
revoke all on table public.ops_invitations from public, anon, authenticated;

create or replace function ezial_private.is_ops_admin(p_uid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_uid is not null and (ezial_private.is_supplier_admin(p_uid)
    or exists (select 1 from public.ops_admins a where a.user_id = p_uid and a.revoked_at is null));
$$;
revoke all on function ezial_private.is_ops_admin(uuid) from public, anon, authenticated;

create or replace function ezial_private.assert_ops_admin()
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not ezial_private.is_ops_admin((select auth.uid())) then raise exception 'Accès refusé.' using errcode = 'P0001'; end if;
end; $$;
revoke all on function ezial_private.assert_ops_admin() from public, anon, authenticated;

-- Rôle de la personne connectée. Une invitation en attente pour SON courriel confirmé est acceptée ici
-- (premier passage après connexion) : l'invitation est liée au courriel invité, l'accès à son compte.
create or replace function public.staff_access()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid()); v_email text; v_inv public.ops_invitations;
begin
  if v_uid is null then return jsonb_build_object('role', null); end if;
  if ezial_private.is_admin_owner(v_uid) then return jsonb_build_object('role', 'owner'); end if;
  if ezial_private.is_supplier_admin(v_uid) then return jsonb_build_object('role', 'admin'); end if;
  if exists (select 1 from public.ops_admins a where a.user_id = v_uid and a.revoked_at is null) then return jsonb_build_object('role', 'ops'); end if;
  select lower(u.email) into v_email from auth.users u where u.id = v_uid and u.email_confirmed_at is not null;
  if v_email is null then return jsonb_build_object('role', null); end if;
  select * into v_inv from public.ops_invitations i where i.email = v_email and i.accepted_at is null and i.cancelled_at is null for update;
  if v_inv.id is null then return jsonb_build_object('role', null); end if;
  -- Un accès révoqué ne revient que par une nouvelle invitation (celle-ci) : on le réactive.
  insert into public.ops_admins (user_id, email, invited_by) values (v_uid, v_email, v_inv.invited_by)
  on conflict (user_id) do update set email = excluded.email, invited_by = excluded.invited_by, created_at = now(), revoked_at = null, revoked_by = null;
  update public.ops_invitations set accepted_at = now(), accepted_by = v_uid where id = v_inv.id;
  return jsonb_build_object('role', 'ops');
end; $$;
revoke all on function public.staff_access() from public, anon;
grant execute on function public.staff_access() to authenticated;

create or replace function public.owner_ops_list()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform ezial_private.assert_admin_owner();
  return jsonb_build_object(
    'invitations', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'email', i.email, 'createdAt', i.created_at) order by i.created_at desc)
                              from public.ops_invitations i where i.accepted_at is null and i.cancelled_at is null), '[]'::jsonb),
    'active', coalesce((select jsonb_agg(jsonb_build_object('userId', a.user_id, 'email', a.email, 'since', a.created_at,
                                 'lastSignInAt', (select u.last_sign_in_at from auth.users u where u.id = a.user_id)) order by a.created_at desc)
                         from public.ops_admins a where a.revoked_at is null), '[]'::jsonb));
end; $$;
revoke all on function public.owner_ops_list() from public, anon;
grant execute on function public.owner_ops_list() to authenticated;

create or replace function public.owner_ops_invite(p_email text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(btrim(coalesce(p_email, ''))); v_id uuid;
begin
  perform ezial_private.assert_admin_owner();
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Adresse courriel invalide.' using errcode = 'P0001'; end if;
  if exists (select 1 from public.ops_admins a join auth.users u on u.id = a.user_id where lower(u.email) = v_email and a.revoked_at is null) then
    raise exception 'Cette personne a déjà un accès opérations.' using errcode = 'P0001';
  end if;
  if exists (select 1 from auth.users u where lower(u.email) = v_email and ezial_private.is_supplier_admin(u.id)) then
    raise exception 'Ce compte est déjà administrateur.' using errcode = 'P0001';
  end if;
  select id into v_id from public.ops_invitations where email = v_email and accepted_at is null and cancelled_at is null;
  if v_id is null then
    insert into public.ops_invitations (email, invited_by) values (v_email, (select auth.uid())) returning id into v_id;
  end if;
  perform ezial_private.audit('admin', 'ops_invited', 'ops_invitation', v_id, jsonb_build_object('email', v_email));
  return jsonb_build_object('id', v_id, 'email', v_email);
end; $$;
revoke all on function public.owner_ops_invite(text) from public, anon;
grant execute on function public.owner_ops_invite(text) to authenticated;

create or replace function public.owner_ops_cancel(p_invitation_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform ezial_private.assert_admin_owner();
  update public.ops_invitations set cancelled_at = now() where id = p_invitation_id and accepted_at is null and cancelled_at is null;
  perform ezial_private.audit('admin', 'ops_invitation_cancelled', 'ops_invitation', p_invitation_id, '{}'::jsonb);
end; $$;
revoke all on function public.owner_ops_cancel(uuid) from public, anon;
grant execute on function public.owner_ops_cancel(uuid) to authenticated;

create or replace function public.owner_ops_revoke(p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform ezial_private.assert_admin_owner();
  update public.ops_admins set revoked_at = now(), revoked_by = (select auth.uid()) where user_id = p_user_id and revoked_at is null;
  perform ezial_private.audit('admin', 'ops_revoked', 'ops_admin', p_user_id, '{}'::jsonb);
end; $$;
revoke all on function public.owner_ops_revoke(uuid) from public, anon;
grant execute on function public.owner_ops_revoke(uuid) to authenticated;

-- 3. Tickets de livraison ---------------------------------------------------------------------------------------------------
-- Identifiant du colis (un colis par commande) : code GP s'il existe, sinon le numéro de commande. Stable : une
-- réimpression donne toujours le même identifiant et le même QR code.
create or replace function ezial_private.ticket_parcel_code(p_order uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select s.parcel_code from public.international_shipments s where s.order_id = o.id), o.order_number)
    from public.orders o where o.id = p_order;
$$;
revoke all on function ezial_private.ticket_parcel_code(uuid) from public, anon, authenticated;

-- Phase opérationnelle d'une commande (pour les filtres).
create or replace function ezial_private.ticket_phase(p_order uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when o.status = 'cancelled' then 'cancelled'
    when coalesce(o.payment_required, false) and o.payment_status <> 'paid' then 'awaiting_payment'
    when o.status in ('delivered', 'picked_up') or s.status = 'picked_up' then 'done'
    when exists (select 1 from public.order_shops os where os.order_id = o.id and os.status not in ('ready', 'ready_for_pickup', 'out_for_delivery', 'delivered', 'picked_up', 'cancelled')) then 'to_prepare'
    when (s.order_id is not null and s.status = 'collecting')
      or exists (select 1 from public.delivery_missions m where m.order_id = o.id and m.status in ('available', 'accepted', 'picking_up')) then 'to_collect'
    else 'in_delivery' end
  from public.orders o left join public.international_shipments s on s.order_id = o.id where o.id = p_order;
$$;
revoke all on function ezial_private.ticket_phase(uuid) from public, anon, authenticated;

create or replace function ezial_private.ticket_late_or_incident(p_order uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select s.incident is not null from public.international_shipments s where s.order_id = o.id), false)
      or exists (select 1 from public.delivery_missions m where m.order_id = o.id and m.incident is not null and m.status <> 'delivered')
      or (o.preferred_delivery_date is not null and o.preferred_delivery_date < (now() at time zone 'Africa/Dakar')::date
          and o.status not in ('delivered', 'picked_up', 'cancelled'))
  from public.orders o where o.id = p_order;
$$;
revoke all on function ezial_private.ticket_late_or_incident(uuid) from public, anon, authenticated;

create or replace function public.ops_tickets(p_filter text default 'all', p_search text default null, p_limit integer default 200)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_q text := nullif(lower(btrim(coalesce(p_search, ''))), '');
begin
  perform ezial_private.assert_ops_admin();
  return coalesce((select jsonb_agg(t order by t->>'createdAt' desc) from (
    select jsonb_build_object(
      'orderId', o.id, 'orderNumber', o.order_number, 'parcelCode', ezial_private.ticket_parcel_code(o.id),
      'createdAt', o.created_at, 'kind', case when s.order_id is not null then 'gp' else 'standard' end,
      'fulfillment', o.fulfillment_type, 'paymentStatus', o.payment_status, 'paymentRequired', coalesce(o.payment_required, false),
      'orderStatus', o.status, 'phase', ezial_private.ticket_phase(o.id), 'lateOrIncident', ezial_private.ticket_late_or_incident(o.id),
      'destination', case when s.order_id is not null then (select ci.name || ' · ' || co.name from public.intl_cities ci join public.intl_countries co on co.code = ci.country_code where ci.id = s.city_id)
                          else o.neighborhood end,
      'recipient', coalesce(nullif(s.recipient_name, ''), case when o.is_gift then o.gift_recipient_name end, btrim(coalesce(o.first_name, '') || ' ' || coalesce(o.last_name, ''))),
      'gpStatus', s.status, 'batchReference', (select b.reference from public.intl_batches b where b.id = s.batch_id),
      'yobbalReference', (select b.yobbal_reference from public.intl_batches b where b.id = s.batch_id),
      'shops', (select coalesce(jsonb_agg(distinct sh.name), '[]'::jsonb) from public.order_shops os join public.shops sh on sh.id = os.shop_id where os.order_id = o.id)
    ) t
    from public.orders o left join public.international_shipments s on s.order_id = o.id
    where o.created_at > now() - interval '120 days'
      and (v_q is null or lower(o.order_number) like '%' || v_q || '%' or lower(coalesce(s.parcel_code, '')) like '%' || v_q || '%')
      and case coalesce(p_filter, 'all')
            when 'to_prepare' then ezial_private.ticket_phase(o.id) = 'to_prepare'
            when 'to_collect' then ezial_private.ticket_phase(o.id) = 'to_collect'
            when 'late' then ezial_private.ticket_late_or_incident(o.id) and ezial_private.ticket_phase(o.id) not in ('done', 'cancelled')
            when 'awaiting_payment' then ezial_private.ticket_phase(o.id) = 'awaiting_payment'
            else true end
    order by o.created_at desc
    limit least(greatest(coalesce(p_limit, 200), 1), 500)) x(t)), '[]'::jsonb);
end; $$;
revoke all on function public.ops_tickets(text, text, integer) from public, anon;
grant execute on function public.ops_tickets(text, text, integer) to authenticated;

create or replace function public.ops_ticket(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare o public.orders; s public.international_shipments; m public.delivery_missions;
begin
  perform ezial_private.assert_ops_admin();
  select * into o from public.orders where id = p_order_id;
  if o.id is null then raise exception 'Commande introuvable.' using errcode = 'P0001'; end if;
  select * into s from public.international_shipments where order_id = o.id;
  select * into m from public.delivery_missions where order_id = o.id order by created_at desc limit 1;
  return jsonb_build_object(
    'orderId', o.id, 'orderNumber', o.order_number, 'parcelCode', ezial_private.ticket_parcel_code(o.id), 'createdAt', o.created_at,
    'kind', case when s.order_id is not null then 'gp' else 'standard' end, 'fulfillment', o.fulfillment_type,
    'paymentStatus', o.payment_status, 'paymentRequired', coalesce(o.payment_required, false), 'paymentMethod', o.payment_method,
    'orderStatus', o.status, 'phase', ezial_private.ticket_phase(o.id), 'lateOrIncident', ezial_private.ticket_late_or_incident(o.id),
    'recipient', jsonb_build_object(
      'name', coalesce(nullif(s.recipient_name, ''), case when o.is_gift then o.gift_recipient_name end, btrim(coalesce(o.first_name, '') || ' ' || coalesce(o.last_name, ''))),
      'phone', coalesce(nullif(s.recipient_phone, ''), case when o.is_gift then o.gift_recipient_phone end, o.phone),
      'neighborhood', o.neighborhood, 'address', o.delivery_address, 'notes', o.delivery_notes,
      'date', o.preferred_delivery_date, 'slot', o.preferred_delivery_slot),
    'shops', coalesce((select jsonb_agg(jsonb_build_object(
        'orderShopId', os.id, 'shopId', sh.id, 'name', sh.name, 'phone', sh.phone, 'address', sh.address_text, 'neighborhood', sh.neighborhood,
        'status', os.status, 'fulfillment', os.fulfillment_type, 'scheduledDate', os.scheduled_date, 'scheduledWindow', os.scheduled_window,
        'items', coalesce((select jsonb_agg(jsonb_build_object('name', oi.product_name, 'reference', oi.product_reference, 'options', oi.selected_options,
                                   'quantity', oi.quantity, 'imageUrl', oi.image_url, 'waistCm', oi.waist_cm) order by oi.created_at)
                             from public.order_items oi where oi.order_shop_id = os.id), '[]'::jsonb)) order by os.route_sequence nulls last, sh.name)
      from public.order_shops os join public.shops sh on sh.id = os.shop_id where os.order_id = o.id), '[]'::jsonb),
    'suppliers', coalesce((select jsonb_agg(jsonb_build_object(
        'supplierId', l.supplier_id, 'name', l.supplier_name, 'phone', l.supplier_phone, 'whatsapp', l.supplier_whatsapp,
        'address', l.pickup_address, 'zone', l.pickup_zone, 'neighborhood', l.pickup_neighborhood, 'instructions', l.pickup_instructions,
        'latitude', l.pickup_latitude, 'longitude', l.pickup_longitude,
        'slot', (select r.slot_text from public.supplier_requests r where r.order_id = o.id and r.supplier_id = l.supplier_id order by r.created_at desc limit 1),
        'requestStatus', (select r.status from public.supplier_requests r where r.order_id = o.id and r.supplier_id = l.supplier_id order by r.created_at desc limit 1),
        'items', l.items))
      from (select l.supplier_id, min(l.supplier_name) supplier_name, min(l.supplier_phone) supplier_phone, min(l.supplier_whatsapp) supplier_whatsapp,
                   min(l.pickup_address) pickup_address, min(l.pickup_zone) pickup_zone, min(l.pickup_neighborhood) pickup_neighborhood,
                   min(l.pickup_instructions) pickup_instructions, min(l.pickup_latitude) pickup_latitude, min(l.pickup_longitude) pickup_longitude,
                   jsonb_agg(jsonb_build_object('name', oi.product_name, 'options', oi.selected_options, 'quantity', l.quantity)) items
              from public.order_supplier_lines l join public.order_items oi on oi.id = l.order_item_id
             where l.order_id = o.id group by l.supplier_id) l), '[]'::jsonb),
    'delivery', case when m.id is null then null else jsonb_build_object(
        'missionId', m.id, 'status', m.status, 'incident', m.incident, 'acceptedAt', m.accepted_at, 'pickedUpAt', m.picked_up_at, 'deliveredAt', m.delivered_at,
        'hasProof', m.proof_photo_path is not null,
        'driver', (select btrim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')) from public.profiles p where p.id = m.driver_id),
        'driverPhone', (select p.phone from public.profiles p where p.id = m.driver_id)) end,
    'gp', case when s.order_id is null then null else jsonb_build_object(
        'status', s.status, 'incident', s.incident, 'statusAt', s.status_at, 'parcelCode', s.parcel_code,
        'country', (select co.name from public.intl_countries co where co.code = s.country_code), 'countryCode', s.country_code,
        'city', (select ci.name from public.intl_cities ci where ci.id = s.city_id),
        'partner', (select pa.name from public.intl_partners pa where pa.id = coalesce(s.partner_id, (select ci.partner_id from public.intl_cities ci where ci.id = s.city_id))),
        'pickupPoint', (select jsonb_build_object('name', pp.name, 'address', pp.address, 'postalCode', pp.postal_code, 'phone', pp.phone, 'whatsapp', pp.whatsapp,
                                                  'hours', pp.hours, 'instructions', pp.instructions, 'latitude', pp.latitude, 'longitude', pp.longitude, 'mapsUrl', pp.maps_url)
                          from public.intl_pickup_points pp where pp.id = s.pickup_point_id),
        'batch', (select jsonb_build_object('id', b.id, 'reference', b.reference, 'status', b.status, 'departureDate', b.departure_date,
                                            'yobbalReference', b.yobbal_reference, 'yobbalDepartureDate', b.yobbal_departure_date)
                    from public.intl_batches b where b.id = s.batch_id),
        'history', coalesce((select jsonb_agg(jsonb_build_object('status', e.status, 'incident', e.incident, 'note', e.note, 'at', e.created_at,
                                   'by', (select coalesce(nullif(btrim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')), ''), u.email)
                                            from auth.users u left join public.profiles p on p.id = u.id where u.id = e.actor)) order by e.created_at)
                               from public.intl_shipment_events e where e.order_id = o.id), '[]'::jsonb)) end);
end; $$;
revoke all on function public.ops_ticket(uuid) from public, anon;
grant execute on function public.ops_ticket(uuid) to authenticated;

-- Statut GP (étapes existantes : collecte, remis au GP, en transit, disponible, récupéré ; incidents). Même fonction que
-- l'Admin : contrôles (paiement, boutiques prêtes), notifications et historique avec auteur et date.
create or replace function public.ops_ticket_gp_update(p_order_id uuid, p_status text, p_incident text default null, p_clear_incident boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform ezial_private.assert_ops_admin();
  if p_status is not null and p_status not in ('collecting', 'handed_over', 'in_transit', 'available', 'picked_up') then raise exception 'Statut invalide.' using errcode = 'P0001'; end if;
  if p_incident is not null and p_incident not in ('delayed', 'lost', 'damaged', 'unclaimed', 'customs') then raise exception 'Incident invalide.' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.international_shipments s where s.order_id = p_order_id) then raise exception 'Ce ticket n''est pas une expédition GP.' using errcode = 'P0001'; end if;
  return jsonb_build_object('updated', ezial_private.intl_set_status(p_order_id, p_status, p_incident, coalesce(p_clear_incident, false), (select auth.uid())));
end; $$;
revoke all on function public.ops_ticket_gp_update(uuid, text, text, boolean) from public, anon;
grant execute on function public.ops_ticket_gp_update(uuid, text, text, boolean) to authenticated;

-- 4. Yóbbal GP : envoi associé à un groupage --------------------------------------------------------------------------------
alter table public.intl_batches
  add column if not exists yobbal_parcel_id uuid,
  add column if not exists yobbal_reference text,
  add column if not exists yobbal_departure_date timestamptz,
  add column if not exists yobbal_destination text;
create unique index if not exists intl_batches_yobbal_parcel on public.intl_batches (yobbal_parcel_id) where yobbal_parcel_id is not null;

-- Associe des colis d'une même ville à l'envoi Yóbbal choisi (données lues dans Yóbbal par la fonction serveur
-- yobbal-gp, jamais saisies à la main). Réutilise le groupage de cet envoi s'il existe, sinon en crée un avec les mêmes
-- contrôles que l'Admin. Un colis déjà dans un autre envoi actif est refusé.
create or replace function public.admin_intl_link_yobbal(p_order_ids uuid[], p_parcel jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_pid uuid; v_ref text := nullif(btrim(coalesce(p_parcel->>'reference', '')), ''); v_batch uuid; v_cities int; v_city uuid; v_bad text; v_created jsonb;
begin
  perform ezial_private.assert_admin();
  begin v_pid := (p_parcel->>'parcelId')::uuid; exception when others then v_pid := null; end;
  if v_pid is null or v_ref is null then raise exception 'Envoi Yóbbal invalide.' using errcode = 'P0001'; end if;
  if coalesce(array_length(p_order_ids, 1), 0) = 0 then raise exception 'Sélectionnez au moins un colis.' using errcode = 'P0001'; end if;
  select count(distinct s.city_id), min(s.city_id::text)::uuid into v_cities, v_city from public.international_shipments s where s.order_id = any (p_order_ids);
  if v_cities <> 1 then raise exception 'Sélectionnez des colis d''une même ville.' using errcode = 'P0001'; end if;
  select string_agg(o.order_number, ', ') into v_bad
    from public.international_shipments s join public.orders o on o.id = s.order_id join public.intl_batches b on b.id = s.batch_id
   where s.order_id = any (p_order_ids) and b.yobbal_parcel_id is not null and b.yobbal_parcel_id <> v_pid and s.status <> 'picked_up';
  if v_bad is not null then raise exception 'Colis déjà associés à un autre envoi Yóbbal : %.', v_bad using errcode = 'P0001'; end if;
  select id into v_batch from public.intl_batches where yobbal_parcel_id = v_pid;
  if v_batch is not null and exists (select 1 from public.intl_batches b where b.id = v_batch and b.city_id is distinct from v_city) then
    raise exception 'Cet envoi Yóbbal regroupe déjà une autre ville.' using errcode = 'P0001';
  end if;
  if v_batch is null then
    -- Colis déjà dans un même groupage (sans envoi Yóbbal) : ce groupage reçoit l'envoi ; sinon un nouveau groupage.
    select min(s.batch_id::text)::uuid into v_batch from public.international_shipments s where s.order_id = any (p_order_ids) and s.batch_id is not null
     having count(distinct s.batch_id) = 1 and count(*) filter (where s.batch_id is null) = 0;
    if v_batch is null then
      v_created := public.admin_intl_batch_create(p_order_ids);
      v_batch := (v_created->>'id')::uuid;
    end if;
  else
    select string_agg(o.order_number, ', ') into v_bad from public.international_shipments s join public.orders o on o.id = s.order_id
     where s.order_id = any (p_order_ids) and s.batch_id is not null and s.batch_id <> v_batch;
    if v_bad is not null then raise exception 'Colis déjà dans un autre groupage : %.', v_bad using errcode = 'P0001'; end if;
    update public.international_shipments s set batch_id = v_batch
     from public.orders o where o.id = s.order_id and s.order_id = any (p_order_ids) and s.batch_id is null and s.status = 'collecting' and o.payment_status = 'paid';
  end if;
  update public.intl_batches set yobbal_parcel_id = v_pid, yobbal_reference = v_ref,
         yobbal_departure_date = nullif(p_parcel->>'departureDate', '')::timestamptz,
         yobbal_destination = nullif(btrim(concat_ws(' · ', nullif(p_parcel->>'destinationCity', ''), nullif(p_parcel->>'destinationCountry', ''))), ''),
         carrier_reference = coalesce(carrier_reference, v_ref), updated_at = now()
   where id = v_batch;
  perform ezial_private.audit('admin', 'intl_batch_yobbal_linked', 'intl_batch', v_batch, jsonb_build_object('yobbalReference', v_ref, 'orders', to_jsonb(p_order_ids)));
  return jsonb_build_object('batchId', v_batch, 'yobbalReference', v_ref,
    'linked', (select count(*) from public.international_shipments where batch_id = v_batch and order_id = any (p_order_ids)));
end; $$;
revoke all on function public.admin_intl_link_yobbal(uuid[], jsonb) from public, anon;
grant execute on function public.admin_intl_link_yobbal(uuid[], jsonb) to authenticated;

-- Pour la fonction serveur de suivi : envoi Yóbbal d'une commande, seulement pour sa cliente (ou le personnel).
create or replace function public.my_yobbal_parcel(p_order_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('parcelId', b.yobbal_parcel_id, 'reference', b.yobbal_reference, 'shipmentStatus', s.status)
    from public.orders o join public.international_shipments s on s.order_id = o.id left join public.intl_batches b on b.id = s.batch_id
   where o.id = p_order_id and (o.customer_id = (select auth.uid()) or ezial_private.is_ops_admin((select auth.uid())));
$$;
revoke all on function public.my_yobbal_parcel(uuid) from public, anon;
grant execute on function public.my_yobbal_parcel(uuid) to authenticated;

-- Liste des envois Yóbbal (fonction serveur) : personnel seulement.
create or replace function public.staff_is_admin()
returns boolean language sql stable security definer set search_path = '' as $$ select ezial_private.is_supplier_admin((select auth.uid())); $$;
revoke all on function public.staff_is_admin() from public, anon;
grant execute on function public.staff_is_admin() to authenticated;

commit;

-- Contrôles (chaque ligne « ok » à true) :
select 'propriétaire enregistré (ezialpro@hotmail.com)' as controle, exists (select 1 from public.admin_owner) as ok
union all select 'accès opérations jamais dans public.admins', not exists (select 1 from public.ops_admins a join public.admins ad on ad.user_id = a.user_id)
union all select 'tables privées (aucun accès direct)', not has_table_privilege('authenticated', 'public.ops_admins', 'select') and not has_table_privilege('anon', 'public.ops_invitations', 'select');
