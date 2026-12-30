-- Notification « Commande livrée » : « Bon shopping ! » n'avait pas de sens après une livraison (30 déc. 2026).
do $mig$
declare v_def text := replace(pg_get_functiondef('public.notify_customer_mission_status()'::regprocedure), E'\r', '');
  v_old text := 'Votre commande a été livrée. Bon shopping !';
  v_new text := 'Votre commande est bien arrivée. Merci pour votre confiance !';
begin
  if position(v_new in v_def) > 0 then return; end if;
  if length(v_def) - length(replace(v_def, v_old, '')) <> length(v_old) then raise exception 'notify_customer_mission_status a changé : rien n''a été modifié.'; end if;
  execute replace(v_def, v_old, v_new);
end $mig$;
