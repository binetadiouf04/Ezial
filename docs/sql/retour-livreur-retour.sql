-- Retour arrière de docs/sql/retour-livreur.sql. Republier d'abord une version du site sans « Accepter le retour ».
-- Arrêt d'urgence sans rien retirer : annuler le retour dans Livraisons > Pick up, ou couper l'envoi automatique (docs/sql/remboursements-automatiques-retour.sql).
-- Ensuite relancer docs/sql/pick-up.sql pour remettre driver_pickup_stop_done et admin_close_pickup sans remboursement.
drop function if exists public.admin_accept_return(uuid, uuid, integer, text, uuid), public.admin_claim_return_info(uuid), ezial_private.return_collected(uuid) cascade;
create or replace function public.notify_customer_claim_update() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare
  v_customer_id uuid;
  v_order_id uuid;
begin
  if new.changed_by_role = 'customer' then return new; end if;
  select order_id into v_order_id from public.order_claims where id = new.claim_id;
  select customer_id into v_customer_id from public.orders where id = v_order_id;
  if v_customer_id is null then return new; end if;
  perform public.notify_user(v_customer_id, 'claim_update', 'Mise à jour de votre demande',
    'Le statut de votre demande de retour/remboursement a changé.', '/compte/commandes', v_order_id, new.claim_id);
  return new;
end;
$$;
