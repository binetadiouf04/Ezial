-- « Me prévenir quand il revient en stock » : un produit épuisé accepte maintenant une alerte
-- (jusqu'ici seulement les produits d'Ezial pas encore disponibles à une date).
-- La notification existe déjà : dès qu'une variante repasse en stock (> 0), le déclencheur
-- z_availability_alerts_restock appelle notify_availability_alerts (notification dans
-- l'application + Web Push), une seule fois par client et par produit.
-- Seule change subscribe_availability_alert : 'available' = commandable ET en stock.
-- Idempotent. Retour : alerte-retour-en-stock-retour.sql.
do $$
declare
  v_def text; v_new text;
  v_old constant text := E'  if v_until is null or v_until <= now() then return ''available''; end if;';
  v_rep constant text := E'  if (v_until is null or v_until <= now())\n     and exists (select 1 from public.product_variants v where v.product_id = p_product_id and v.stock > 0) then\n    return ''available'';\n  end if; -- alerte-retour-en-stock';
begin
  v_def := pg_get_functiondef('public.subscribe_availability_alert(uuid)'::regprocedure);
  if position('-- alerte-retour-en-stock' in v_def) > 0 then return; end if;
  if position(v_old in v_def) = 0 then
    raise exception 'subscribe_availability_alert : repère introuvable, migration non appliquée';
  end if;
  v_new := replace(v_def, v_old, v_rep);
  execute v_new;
end $$;
