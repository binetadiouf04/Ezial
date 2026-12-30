-- Retrait d'un livreur par Orange Money : l'argent part déjà automatiquement (livreurs-retrait-om-auto.sql), mais l'administration
-- recevait encore « à régler » (risque de payer deux fois). 30 déc. 2026. Même traitement que Wave : envoi immédiat, aucun message.
do $mig$
declare v_def text := replace(pg_get_functiondef('public.driver_request_withdrawal(integer,boolean,uuid)'::regprocedure), E'\r', '');
  v_old text := 'and m.provider = ''wave'' then perform ezial_private.kick_payouts_dispatch();';
  v_new text := 'and m.provider in (''wave'', ''orange_money'') then perform ezial_private.kick_payouts_dispatch();';
begin
  if position(v_new in v_def) > 0 then return; end if;
  if length(v_def) - length(replace(v_def, v_old, '')) <> length(v_old) then raise exception 'driver_request_withdrawal a changé : rien n''a été modifié.'; end if;
  execute replace(v_def, v_old, v_new);
end $mig$;
