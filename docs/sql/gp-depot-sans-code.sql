-- Commandes GP : le livreur dépose au siège sans code (demande de la personne, 31 déc. 2026).
-- Appliquée en production le 31 déc. 2026.
-- Tous les colis doivent être récupérés avant. Livraison à une cliente : code toujours obligatoire. Le gain du livreur ne change pas.
-- Retour : docs/sql/gp-depot-sans-code-retour.sql
do $m$
declare v_def text; v_anchor constant text := '  select * into c from ezial_private.delivery_codes where order_id = m.order_id for update;';
begin
  v_def := pg_get_functiondef('public.driver_complete_delivery(uuid,text,text)'::regprocedure);
  if v_def like '%dépôt GP sans code%' then return; end if;
  if position(v_anchor in v_def) = 0 then raise exception 'Texte attendu absent de driver_complete_delivery'; end if;
  execute replace(v_def, v_anchor, $a$  if ezial_private.is_gp_order(m.order_id) then -- dépôt GP sans code
    if exists (select 1 from public.delivery_stops s where s.mission_id = m.id and s.status <> 'picked_up') then
      raise exception 'Récupérez d''abord tous les colis.' using errcode = 'P0001';
    end if;
    perform set_config('ezial.delivery_confirmed_by_server', 'on', true);
    update public.delivery_missions set status = 'delivered', delivered_at = now(), proof_photo_path = p_proof_photo_path where id = m.id;
    perform ezial_private.audit('driver', 'gp_deposit_confirmed', 'delivery_mission', m.id, jsonb_build_object('order_id', m.order_id));
    return jsonb_build_object('delivered', true);
  end if;

$a$ || v_anchor);
end $m$;
