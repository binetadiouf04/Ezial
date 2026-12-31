-- Admin : corriger le nom, le téléphone ou la taille d'une commande (demande de la personne, 31 déc. 2026).
-- Appliquée en production le 31 déc. 2026.
--  * Nom et téléphone : tant que la commande n'est ni livrée ni annulée. Un remboursement futur part vers le numéro corrigé.
--  * Article : autre variante du même produit AU MÊME PRIX (stock rendu et repris), ou taille écrite à la main quand elle
--    n'existe pas sur le site (aucun stock touché ; à confirmer avec la boutique). Refusé dès que l'article est récupéré.
--  * Jamais de changement de prix, de versement ni de gain. Livreur et boutique prévenus. Tout est journalisé.
-- Retour : drop function public.admin_update_order_customer(uuid, jsonb), public.admin_change_order_item(uuid, uuid, text, text);
create or replace function public.admin_update_order_customer(p_order_id uuid, p_changes jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.orders; m public.delivery_missions; v_first text; v_last text; v_phone text; v_gp boolean;
begin
  perform ezial_private.assert_admin();
  select * into o from public.orders where id = p_order_id for update;
  if o.id is null then raise exception 'Commande introuvable.' using errcode = 'P0001'; end if;
  v_gp := exists (select 1 from public.international_shipments s where s.order_id = o.id);
  if o.status in ('delivered', 'picked_up', 'cancelled') then raise exception 'Commande déjà terminée ou annulée : elle ne change plus.' using errcode = 'P0001'; end if;
  v_first := case when p_changes ? 'firstName' then btrim(p_changes->>'firstName') else o.first_name end;
  v_last := case when p_changes ? 'lastName' then btrim(p_changes->>'lastName') else o.last_name end;
  v_phone := o.phone;
  if p_changes ? 'phone' then
    v_phone := regexp_replace(coalesce(p_changes->>'phone', ''), '[\s().-]', '', 'g');
    v_phone := regexp_replace(v_phone, '^00', '+');
    if v_phone ~ '^7[0-9]{8}$' then v_phone := '+221' || v_phone; elsif v_phone ~ '^2217[0-9]{8}$' then v_phone := '+' || v_phone; end if;
    if v_phone !~ '^\+[1-9][0-9]{7,14}$' or (v_phone like '+221%' and v_phone !~ '^\+221[37][0-9]{8}$') then
      raise exception 'Numéro invalide : 9 chiffres pour le Sénégal, ou l''indicatif du pays avec +.' using errcode = 'P0001'; end if;
  end if;
  if coalesce(char_length(v_first), 0) not between 1 and 80 or coalesce(char_length(v_last), 0) not between 1 and 80 then
    raise exception 'Indiquez le prénom et le nom.' using errcode = 'P0001'; end if;
  if (v_first, v_last, v_phone) is not distinct from (o.first_name, o.last_name, o.phone) then return jsonb_build_object('changed', false); end if;
  update public.orders set first_name = v_first, last_name = v_last, phone = v_phone, updated_at = now() where id = o.id;
  perform ezial_private.audit('admin', 'order_customer_updated', 'order', o.id, jsonb_build_object(
    'before', jsonb_build_object('firstName', o.first_name, 'lastName', o.last_name, 'phone', o.phone), 'after', jsonb_build_object('firstName', v_first, 'lastName', v_last, 'phone', v_phone)));
  select * into m from public.delivery_missions where order_id = o.id and status not in ('cancelled', 'delivered') limit 1;
  if m.driver_id is not null and not v_gp then
    perform public.notify_user(m.driver_id, 'driver_mission_updated', 'Livraison ' || right(o.order_number, 3) || ' modifiée', 'Nom ou téléphone de la cliente corrigé.', '/pro/driver/livraisons/' || m.id, o.id, null, m.id, null);
  end if;
  return jsonb_build_object('changed', true, 'driverNotified', m.driver_id is not null and not v_gp);
end $$;

create or replace function public.admin_change_order_item(p_item_id uuid, p_variant_id uuid, p_option text, p_value text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare i public.order_items; os public.order_shops; o public.orders; m public.delivery_missions; v public.product_variants; v_new jsonb; v_owner uuid; v_text text; v_value text := btrim(coalesce(p_value, ''));
begin
  perform ezial_private.assert_admin();
  select o2.* into o from public.orders o2 join public.order_items i2 on i2.order_id = o2.id where i2.id = p_item_id for update of o2;
  if o.id is null then raise exception 'Article introuvable.' using errcode = 'P0001'; end if;
  select * into i from public.order_items where id = p_item_id for update;
  select * into os from public.order_shops where id = i.order_shop_id;
  if o.status in ('delivered', 'picked_up', 'out_for_delivery', 'cancelled') or os.status in ('delivered', 'picked_up', 'collected', 'cancelled') then
    raise exception 'Commande déjà partie, terminée ou annulée : l''article ne change plus.' using errcode = 'P0001'; end if;
  select * into m from public.delivery_missions where order_id = o.id and status <> 'cancelled' limit 1;
  if m.status in ('out_for_delivery', 'delivered')
     or exists (select 1 from public.supplier_pickup_stops s join public.supplier_request_lines rl on rl.request_id = s.supplier_request_id join public.order_supplier_lines l on l.id = rl.order_supplier_line_id where l.order_item_id = i.id and s.status = 'picked_up')
     or (not exists (select 1 from public.order_supplier_lines l where l.order_item_id = i.id) and exists (select 1 from public.delivery_stops d where d.mission_id = m.id and d.shop_id = i.shop_id and d.status = 'picked_up')) then
    raise exception 'Le livreur a déjà récupéré cet article.' using errcode = 'P0001'; end if;

  if p_variant_id is not null then
    if p_variant_id = i.variant_id then return jsonb_build_object('changed', false); end if;
    perform 1 from public.product_variants where id in (i.variant_id, p_variant_id) order by id for update;
    select * into v from public.product_variants where id = p_variant_id and product_id = i.product_id;
    if v.id is null then raise exception 'Cette taille n''existe pas pour ce produit.' using errcode = 'P0001'; end if;
    if coalesce(v.price, (select p.base_price from public.products p where p.id = i.product_id)) is distinct from i.original_unit_price then
      raise exception 'Le prix de cette taille est différent : annulez et refaites la commande.' using errcode = 'P0001'; end if;
    if v.stock < i.quantity then raise exception 'Plus de stock dans cette taille.' using errcode = 'P0001'; end if;
    update public.product_variants set stock = stock - i.quantity, updated_at = now() where id = v.id;
    update public.product_variants set stock = stock + i.quantity, updated_at = now() where id = i.variant_id;
    v_new := coalesce(v.attributes, '{}'::jsonb);
  else
    if coalesce(i.selected_options, '{}'::jsonb) ? coalesce(p_option, '') is not true then raise exception 'Choix inconnu pour cet article.' using errcode = 'P0001'; end if;
    if char_length(v_value) not between 1 and 30 then raise exception 'Écrivez la taille.' using errcode = 'P0001'; end if;
    v_new := i.selected_options || jsonb_build_object(p_option, v_value);
    if v_new = i.selected_options then return jsonb_build_object('changed', false); end if;
  end if;
  update public.order_items set selected_options = v_new, variant_id = coalesce(p_variant_id, variant_id) where id = i.id;
  perform ezial_private.audit('admin', 'order_item_changed', 'order', o.id, jsonb_build_object('item', i.id, 'before', i.selected_options, 'after', v_new, 'variant_before', i.variant_id, 'variant_after', coalesce(p_variant_id, i.variant_id)));

  v_text := i.product_name || ' : ' || (select string_agg(e.value, ', ') from jsonb_each_text(v_new) e) || ' (avant : ' || (select string_agg(e.value, ', ') from jsonb_each_text(i.selected_options) e) || ').';
  if not public.order_is_unpaid(o.id) then
    select owner_id into v_owner from public.shops where id = i.shop_id;
    if v_owner is not null then perform public.notify_user(v_owner, 'seller_order_updated', 'Commande ' || right(o.order_number, 3) || ' modifiée', v_text, '/pro/seller/commandes', o.id, null, null, i.shop_id); end if;
  end if;
  if m.driver_id is not null then
    perform public.notify_user(m.driver_id, 'driver_mission_updated', 'Livraison ' || right(o.order_number, 3) || ' modifiée', v_text, '/pro/driver/livraisons/' || m.id, o.id, null, m.id, null);
  end if;
  return jsonb_build_object('changed', true, 'driverNotified', m.driver_id is not null, 'supplier', (select l.supplier_name from public.order_supplier_lines l where l.order_item_id = i.id limit 1));
end $$;
revoke all on function public.admin_update_order_customer(uuid, jsonb), public.admin_change_order_item(uuid, uuid, text, text) from public, anon;
grant execute on function public.admin_update_order_customer(uuid, jsonb), public.admin_change_order_item(uuid, uuid, text, text) to authenticated, service_role;
