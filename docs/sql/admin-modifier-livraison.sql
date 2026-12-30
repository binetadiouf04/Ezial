-- Admin > Commande > « Modifier la livraison » (demande de la personne, 30 déc. 2026) : la cliente change de créneau ou d'adresse.
-- Réservé à l'administration, vérifié ici. Jamais touchés : prix payé, gain du livreur, téléphone de la commande (il reçoit les
-- remboursements ; une autre personne à appeler se met dans les instructions). Livreur et cliente prévenus, action journalisée.
-- Idempotent. Retour : drop function public.admin_update_order_delivery(uuid, jsonb);
create or replace function public.admin_update_order_delivery(p_order_id uuid, p_changes jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  o public.orders; m public.delivery_missions; v_now timestamp := now() at time zone 'Africa/Dakar'; v_today date := (now() at time zone 'Africa/Dakar')::date;
  v_date date; v_slot text; v_lat numeric; v_lng numeric; v_addr text; v_quartier text; v_notes text;
  v_when boolean; v_where boolean; v_text text;
begin
  perform ezial_private.assert_admin();
  if jsonb_typeof(p_changes) is distinct from 'object' then raise exception 'Demande invalide.' using errcode = 'P0001'; end if;
  select * into o from public.orders where id = p_order_id for update;
  if o.id is null then raise exception 'Commande introuvable.' using errcode = 'P0001'; end if;
  if o.fulfillment_type is distinct from 'delivery' or exists (select 1 from public.international_shipments s where s.order_id = o.id) then
    raise exception 'Cette commande n''a pas de livraison à domicile.' using errcode = 'P0001'; end if;
  select * into m from public.delivery_missions where order_id = o.id and status <> 'cancelled' order by created_at desc limit 1;
  if o.status in ('delivered', 'cancelled') or m.status = 'delivered' then
    raise exception 'Commande déjà livrée ou annulée : la livraison ne change plus.' using errcode = 'P0001'; end if;

  -- Une clé absente ne change rien ; jour et créneau vont ensemble (vides : « dès que possible »).
  v_date := o.preferred_delivery_date; v_slot := o.preferred_delivery_slot;
  if p_changes ? 'date' or p_changes ? 'slot' then
    begin v_date := nullif(btrim(p_changes->>'date'), '')::date; exception when others then raise exception 'Jour invalide.' using errcode = 'P0001'; end;
    v_slot := nullif(btrim(p_changes->>'slot'), '');
    if v_date is distinct from o.preferred_delivery_date or v_slot is distinct from o.preferred_delivery_slot then
      if (v_date is null) <> (v_slot is null) then raise exception 'Choisissez un jour et un créneau.' using errcode = 'P0001'; end if;
      if v_date is null and coalesce(o.is_urgent, false) then raise exception 'Livraison urgente payée : gardez un jour et un créneau.' using errcode = 'P0001'; end if;
      if v_slot not in ('13h–15h', '15h–18h', '18h–20h') then raise exception 'Créneau inconnu.' using errcode = 'P0001'; end if;
      if v_date < v_today or v_date > v_today + 30 then raise exception 'Choisissez un jour entre aujourd''hui et dans 30 jours.' using errcode = 'P0001'; end if;
      if v_now >= v_date + make_time(split_part(split_part(v_slot, '–', 2), 'h', 1)::integer, 0, 0) then
        raise exception 'Ce créneau est déjà passé.' using errcode = 'P0001'; end if;
    end if;
  end if;

  v_lat := o.delivery_latitude; v_lng := o.delivery_longitude;
  if p_changes ? 'lat' or p_changes ? 'lng' then
    begin v_lat := (p_changes->>'lat')::numeric; v_lng := (p_changes->>'lng')::numeric; exception when others then v_lat := null; end;
    -- Une position hors du Sénégal est une erreur de saisie.
    if v_lat is null or v_lng is null or v_lat not between 12 and 17 or v_lng not between -18 and -11 then
      raise exception 'Position hors du Sénégal : vérifiez le repère sur la carte.' using errcode = 'P0001'; end if;
  end if;
  v_addr := case when p_changes ? 'address' then nullif(btrim(left(p_changes->>'address', 300)), '') else o.delivery_address end;
  v_quartier := case when p_changes ? 'neighborhood' then nullif(btrim(left(p_changes->>'neighborhood', 80)), '') else o.neighborhood end;
  v_notes := case when p_changes ? 'notes' then nullif(btrim(left(p_changes->>'notes', 500)), '') else o.delivery_notes end;

  v_when := v_date is distinct from o.preferred_delivery_date or v_slot is distinct from o.preferred_delivery_slot;
  v_where := v_lat is distinct from o.delivery_latitude or v_lng is distinct from o.delivery_longitude
    or v_addr is distinct from o.delivery_address or v_quartier is distinct from o.neighborhood or v_notes is distinct from o.delivery_notes;
  if not v_when and not v_where then return jsonb_build_object('changed', false, 'driverNotified', false); end if;

  update public.orders set preferred_delivery_date = v_date, preferred_delivery_slot = v_slot, delivery_latitude = v_lat, delivery_longitude = v_lng,
    delivery_address = v_addr, neighborhood = v_quartier, delivery_notes = v_notes, updated_at = now() where id = o.id;
  if v_when then
    update public.order_shops set scheduled_date = v_date, scheduled_window = v_slot, updated_at = now() where order_id = o.id and fulfillment_type = 'delivery';
  end if;
  perform ezial_private.audit('admin', 'order_delivery_updated', 'order', o.id, jsonb_build_object(
    'before', jsonb_build_object('date', o.preferred_delivery_date, 'slot', o.preferred_delivery_slot, 'neighborhood', o.neighborhood, 'address', o.delivery_address, 'notes', o.delivery_notes, 'lat', o.delivery_latitude, 'lng', o.delivery_longitude),
    'after', jsonb_build_object('date', v_date, 'slot', v_slot, 'neighborhood', v_quartier, 'address', v_addr, 'notes', v_notes, 'lat', v_lat, 'lng', v_lng)));

  v_text := concat_ws(' ', case when v_when then coalesce('Créneau : ' || to_char(v_date, 'DD/MM') || ', ' || v_slot || '.', 'Créneau : dès que possible.') end,
                           case when v_where then 'Adresse ou instructions modifiées' || coalesce(' (' || v_quartier || ')', '') || '.' end);
  if m.driver_id is not null then
    perform public.notify_user(m.driver_id, 'driver_mission_updated', 'Livraison ' || right(o.order_number, 3) || ' modifiée', v_text, '/pro/driver/livraisons/' || m.id, o.id, null, m.id, null);
  end if;
  if o.customer_id is not null and o.payment_status = 'paid' then
    perform public.notify_user(o.customer_id, 'order_delivery_updated', 'Votre livraison a été modifiée', v_text, '/compte/commandes', o.id, null, null, null);
  end if;
  return jsonb_build_object('changed', true, 'driverNotified', m.driver_id is not null);
end $$;
revoke all on function public.admin_update_order_delivery(uuid, jsonb) from public, anon;
grant execute on function public.admin_update_order_delivery(uuid, jsonb) to authenticated;
