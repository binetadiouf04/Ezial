-- BANC SEULEMENT : pour rejouer les anciens tests (écrits avant les devis), une commande SANS devis reçoit un
-- prix fixe de 800 FCFA. Le vrai contrôle des devis est testé dans tests19 AVANT ce remplacement, et rétabli après.
alter function ezial_private.order_route_apply(uuid, jsonb, numeric, numeric) rename to order_route_apply_reel;
create function ezial_private.order_route_apply(p_order_id uuid, p_payload jsonb, p_client_lat numeric, p_client_lng numeric)
returns numeric language plpgsql security definer set search_path = '' as $$
begin
  if p_payload ? 'deliveryQuoteId' then return ezial_private.order_route_apply_reel(p_order_id, p_payload, p_client_lat, p_client_lng); end if;
  return 800;
end; $$;
