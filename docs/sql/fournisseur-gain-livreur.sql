-- Mission créée par la confirmation d'un fournisseur AVANT la « prête » : le livreur touche les frais de livraison, comme pour
-- toutes les autres missions (livreurs-gains-frais-livraison.sql). Elle était créée avec un gain de 0. Aucune commande réelle touchée.
-- Idempotent.
do $mig$
declare d text; a text := 'values (p_order_id, ''available'', 0) returning id into v_mission;';
begin
  d := pg_get_functiondef('ezial_private.ensure_supplier_mission(uuid)'::regprocedure);
  if position('o.urgent_fee' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'marqueur introuvable'; end if;
  execute replace(d, a, 'values (p_order_id, ''available'', (select greatest(coalesce(o.delivery_fee, 0) + coalesce(o.urgent_fee, 0), 0) from public.orders o where o.id = p_order_id)) returning id into v_mission;');
end $mig$;
