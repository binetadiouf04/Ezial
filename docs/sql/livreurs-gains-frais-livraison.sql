-- Gains des livreurs = frais de livraison de la course (décision de la personne : « part livreur = livraison »,
-- la collecte de 300 F ayant été abandonnée). 16 déc. 2026.
-- Avant : ensure_delivery_mission créait chaque mission avec driver_earning = 0, donc aucun gain ni solde livreur.
-- Après : driver_earning = orders.delivery_fee + orders.urgent_fee (prix de la course avant toute remise client :
-- une livraison offerte par un code promo est à la charge d'Ezial, jamais du livreur).
-- Les missions déjà créées mais pas encore terminées (gain à 0) reçoivent la même valeur ; les missions terminées
-- ne sont pas modifiées. Idempotent (repère « livreurs-gains »). Retour : livreurs-gains-frais-livraison-retour.sql.
begin;

do $patch$
declare v_def text; a text; b text;
begin
  v_def := replace(pg_get_functiondef('ezial_private.ensure_delivery_mission(uuid)'::regprocedure), E'\r', '');
  if position('livreurs-gains' in v_def) = 0 then
    a := $x$  values (p_order_id, 'available', 0)$x$;
    b := $x$  values (p_order_id, 'available',
          -- livreurs-gains : le livreur touche les frais de livraison de la course.
          (select greatest(coalesce(o.delivery_fee, 0) + coalesce(o.urgent_fee, 0), 0) from public.orders o where o.id = p_order_id))$x$;
    if (length(v_def) - length(replace(v_def, a, ''))) / length(a) <> 1 then
      raise exception 'ensure_delivery_mission a changé : repère introuvable. Rien n''a été modifié.';
    end if;
    execute replace(v_def, a, b);
  end if;
end $patch$;

update public.delivery_missions dm
   set driver_earning = greatest(coalesce(o.delivery_fee, 0) + coalesce(o.urgent_fee, 0), 0)
  from public.orders o
 where o.id = dm.order_id and coalesce(dm.driver_earning, 0) = 0
   and dm.status not in ('delivered', 'cancelled');

commit;

select position('livreurs-gains' in pg_get_functiondef('ezial_private.ensure_delivery_mission(uuid)'::regprocedure)) > 0 as gains_actifs;
