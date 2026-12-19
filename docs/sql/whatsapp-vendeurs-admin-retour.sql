-- Retour arrière de whatsapp-vendeurs-admin.sql (les anciennes définitions sont dans whatsapp-notifications.sql,
-- whatsapp-vendeur-24h.sql et la définition de production de dispatch_order_reminders / notify_user de l'époque).
-- Désactive seulement le nouveau comportement ; ne supprime aucune donnée.
update public.whatsapp_consents set opted_in = false, opted_out_at = now() where source = 'admin';
drop function if exists public.admin_set_seller_whatsapp(uuid, boolean);
drop function if exists public.admin_seller_whatsapp_flags();
-- notify_user : retire le garde-fou WhatsApp.
do $do$
declare v_def text; v_a int; v_b int;
begin
  v_def := pg_get_functiondef('public.notify_user(uuid,text,text,text,text,uuid,uuid,uuid,uuid)'::regprocedure);
  v_a := position('  if p_type in (''seller_new_order''' in v_def);
  v_b := position('  perform public.push_notify' in v_def);
  if v_a > 0 and v_b > v_a then execute substr(v_def, 1, v_a - 1) || substr(v_def, v_b); end if;
end $do$;
-- Les rappels 4 h / 24 h restent gérés par ezial_private.seller_order_reminders() (sans WhatsApp si plus de consentement).
