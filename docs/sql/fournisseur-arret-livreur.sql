-- Arrêt fournisseur toujours visible pour le livreur (28 déc. 2026, commande 87 : le livreur était envoyé à Ezial Boutique
-- alors que l'article était chez le fournisseur).
-- Cause : depuis « prête vaut confirmation » (25 déc.), la mission est créée avant la confirmation du fournisseur ;
-- ensure_supplier_mission() ne faisait alors plus rien et aucun arrêt fournisseur n'était ajouté.
--  1. add_supplier_stops() : ajoute les arrêts manquants à une mission pas encore partie en livraison.
--  2. ensure_supplier_mission() l'appelle quand la mission existe déjà.
--  3. driver_mission_route() : un fournisseur sans arrêt enregistré n'est plus affiché « Récupéré » avant le départ.
--  4. « En route » ne crée jamais de versement si la demande en a déjà eu un (quel que soit son état) : le versement
--     se fait à la « prête » ; restriction seulement, aucun nouveau versement possible.
-- Idempotent. Retour : fournisseur-arret-livreur-retour.sql.
create or replace function ezial_private.add_supplier_stops(p_order_id uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_mission uuid; v_order integer; v_n integer := 0; v_req record;
begin
  select m.id into v_mission from public.delivery_missions m
   where m.order_id = p_order_id and m.status in ('available', 'accepted', 'picking_up') order by m.created_at limit 1;
  if v_mission is null then return 0; end if;
  select greatest(coalesce((select max(stop_order) from public.delivery_stops where mission_id = v_mission), 0),
                  coalesce((select max(stop_order) from public.supplier_pickup_stops where mission_id = v_mission), 0)) into v_order;
  for v_req in select r.id, r.supplier_id from public.supplier_requests r
                where r.order_id = p_order_id and r.status = 'confirmed'
                  and not exists (select 1 from public.supplier_pickup_stops s where s.supplier_request_id = r.id)
                order by r.slot_start nulls last, r.created_at loop
    v_order := v_order + 1; v_n := v_n + 1;
    insert into public.supplier_pickup_stops (mission_id, supplier_request_id, supplier_id, stop_order)
    values (v_mission, v_req.id, v_req.supplier_id, v_order) on conflict (supplier_request_id) do nothing;
  end loop;
  return v_n;
end; $$;
revoke all on function ezial_private.add_supplier_stops(uuid) from public, anon, authenticated;

do $mig$
declare d text; a text; b text;
begin
  d := pg_get_functiondef('ezial_private.ensure_supplier_mission(uuid)'::regprocedure);
  if position('add_supplier_stops' in d) = 0 then
    a := 'if exists (select 1 from public.delivery_missions where order_id = p_order_id) then return null; end if;';
    if position(a in d) = 0 then raise exception 'marqueur introuvable (ensure_supplier_mission)'; end if;
    execute replace(d, a, 'if exists (select 1 from public.delivery_missions where order_id = p_order_id) then perform ezial_private.add_supplier_stops(p_order_id); return null; end if;');
  end if;

  d := pg_get_functiondef('public.driver_mission_route(uuid)'::regprocedure);
  if position('arret-enregistre' in d) = 0 then
    a := 'else (not exists (select 1 from public.delivery_stops ds';
    b := 'and (st->''supplierIds'') ? sp.supplier_id::text and sp.status <> ''picked_up'')) end,';
    if position(a in d) = 0 or position(b in d) = 0 then raise exception 'marqueur introuvable (driver_mission_route)'; end if;
    d := replace(d, a, 'else m.status in (''out_for_delivery'', ''delivered'') or ((exists (select 1 from public.delivery_stops ds where ds.mission_id = m.id and (st->''shopIds'') ? ds.shop_id::text)
                 or exists (select 1 from public.supplier_pickup_stops sp where sp.mission_id = m.id and (st->''supplierIds'') ? sp.supplier_id::text)) /* arret-enregistre */
                and not exists (select 1 from public.delivery_stops ds');
    execute d;
  end if;

  d := pg_get_functiondef('ezial_private.trg_supplier_stop_en_route()'::regprocedure);
  if position('supplier_payouts' in d) = 0 then
    a := 'perform ezial_private.create_supplier_payout(new.supplier_request_id);';
    if position(a in d) = 0 then raise exception 'marqueur introuvable (trg_supplier_stop_en_route)'; end if;
    execute replace(d, a, 'if not exists (select 1 from public.supplier_payouts p where p.supplier_request_id = new.supplier_request_id) then ' || a || ' end if;');
  end if;
end $mig$;
