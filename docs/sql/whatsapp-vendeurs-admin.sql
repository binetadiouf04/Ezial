-- Ezial — WhatsApp vendeurs, activé par l'administratrice (demande du 19 déc. 2026)
-- Règle : les clients n'ont plus aucun WhatsApp. Un vendeur reçoit ses notifications de commande sur WhatsApp
-- seulement si l'administratrice l'a activé pour lui (après qu'il le lui a demandé). Idempotent.
--  1. Commande à prendre en charge : message « nouvelle commande » au vendeur activé.
--  2. Rappel à 4 h : notification du téléphone (tous les vendeurs) + WhatsApp (vendeurs activés).
--  3. Rappel à 24 h : notification du téléphone + Admin prévenue (inchangé) + WhatsApp (vendeurs activés).
--     Le lien des rappels ouvre désormais la commande elle-même (l'ancien lien pointait sur un identifiant
--     de commande que la page vendeur ne reconnaît pas).
--  4. Vendeur activé : plus de notification du téléphone pour ces trois types, UNIQUEMENT quand le service
--     WhatsApp est réellement prêt (whatsapp_settings.provider_ready) ; la cloche reste alimentée.
--  5. Plus de messages WhatsApp acheteur (confirmation, en route) : plus créés, ceux en attente sont ignorés.
-- Retour : whatsapp-vendeurs-admin-retour.sql.

-- 1. Nouveau type de message (rappel à 4 h).
alter table public.whatsapp_notifications drop constraint if exists whatsapp_notifications_kind_check;
alter table public.whatsapp_notifications add constraint whatsapp_notifications_kind_check
  check (kind = any (array['buyer_order_confirmed','buyer_out_for_delivery','seller_new_order','seller_order_reminder','seller_reminder_4h']));

-- 2. Activation par l'administratrice (le consentement du vendeur = sa demande, source « admin »).
create or replace function public.admin_set_seller_whatsapp(p_shop_id uuid, p_enabled boolean)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare v_owner uuid; v_phone text;
begin
  if not exists (select 1 from public.admins a where a.user_id = auth.uid()) then
    raise exception 'Action réservée aux administrateurs.' using errcode = '42501';
  end if;
  select s.owner_id, s.phone into v_owner, v_phone from public.shops s where s.id = p_shop_id;
  if v_owner is null then raise exception 'Boutique introuvable.' using errcode = 'P0001'; end if;
  if coalesce(p_enabled, false) and ezial_private.normalize_whatsapp_phone(v_phone) is null then
    raise exception 'Le numéro de la boutique est absent ou invalide : impossible d’activer WhatsApp.' using errcode = 'P0001';
  end if;
  insert into public.whatsapp_consents (user_id, opted_in, opted_in_at, opted_out_at, source, updated_at)
  values (v_owner, coalesce(p_enabled, false), case when p_enabled then now() end, case when not coalesce(p_enabled, false) then now() end, 'admin', now())
  on conflict (user_id) do update set
    opted_in = excluded.opted_in,
    opted_in_at = case when excluded.opted_in then now() else public.whatsapp_consents.opted_in_at end,
    opted_out_at = case when not excluded.opted_in then now() else public.whatsapp_consents.opted_out_at end,
    source = 'admin', updated_at = now();
  if not coalesce(p_enabled, false) then
    update public.whatsapp_notifications set status = 'skipped', skip_reason = 'consent_withdrawn', recipient_phone = null, updated_at = now()
     where recipient_user_id = v_owner and status = 'pending';
  end if;
  return jsonb_build_object('shopId', p_shop_id, 'enabled', coalesce(p_enabled, false));
end $fn$;
revoke all on function public.admin_set_seller_whatsapp(uuid, boolean) from public, anon;
grant execute on function public.admin_set_seller_whatsapp(uuid, boolean) to authenticated;

-- Liste des boutiques dont le vendeur reçoit WhatsApp (lecture admin).
create or replace function public.admin_seller_whatsapp_flags()
returns jsonb language plpgsql stable security definer set search_path = '' as $fn$
begin
  if not exists (select 1 from public.admins a where a.user_id = auth.uid()) then
    raise exception 'Action réservée aux administrateurs.' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('shopId', s.id, 'enabled', true))
                     from public.shops s join public.whatsapp_consents c on c.user_id = s.owner_id and c.opted_in), '[]'::jsonb);
end $fn$;
revoke all on function public.admin_seller_whatsapp_flags() from public, anon;
grant execute on function public.admin_seller_whatsapp_flags() to authenticated;

-- 3. Commande payée et acceptée : message « nouvelle commande » aux vendeurs activés (plus rien pour l'acheteur).
create or replace function ezial_private.whatsapp_on_order_accepted(p_order_id uuid)
returns void language plpgsql security definer set search_path = '' as $fn$
declare v_order record; v_requires_paid boolean; r record;
begin
  select o.id, o.status, o.payment_status, o.payment_required into v_order from public.orders o where o.id = p_order_id;
  if v_order.id is null or v_order.status = 'cancelled' then return; end if;
  if v_order.payment_required and v_order.payment_status is distinct from 'paid' then return; end if;
  select s.confirmation_requires_paid into v_requires_paid from public.whatsapp_settings s where s.id;
  if coalesce(v_requires_paid, false) and v_order.payment_status is distinct from 'paid' then return; end if;
  for r in
    select os.id as order_shop_id, os.shop_id, sh.owner_id, sh.phone
      from public.order_shops os join public.shops sh on sh.id = os.shop_id
     where os.order_id = p_order_id and os.status is distinct from 'cancelled'
       and exists (select 1 from public.whatsapp_consents c where c.user_id = sh.owner_id and c.opted_in)
  loop
    perform ezial_private.whatsapp_enqueue('seller_new_order', 'seller_new_order:' || r.order_shop_id, p_order_id, r.order_shop_id, r.shop_id,
      r.owner_id, r.phone, interval '24 hours');
  end loop;
end $fn$;

-- « En route » acheteur : plus créé.
create or replace function ezial_private.trg_whatsapp_out_for_delivery()
returns trigger language plpgsql security definer set search_path = '' as $fn$
begin
  return new;
end $fn$;

update public.whatsapp_notifications
   set status = 'skipped', skip_reason = 'buyer_whatsapp_disabled', recipient_phone = null, updated_at = now()
 where kind in ('buyer_order_confirmed', 'buyer_out_for_delivery') and status in ('pending', 'sending');

-- 4. Rappels 4 h et 24 h aux vendeurs : une seule fonction, appelée par dispatch_order_reminders (toutes les 15 min).
create or replace function ezial_private.seller_order_reminders()
returns void language plpgsql security definer set search_path = '' as $fn$
declare r record;
begin
  -- 4 h : commande encore « confirmed » (pas prise en charge).
  for r in
    select os.id as order_shop_id, os.shop_id, o.id as order_id, o.order_number, s.owner_id, s.phone
      from public.order_shops os join public.orders o on o.id = os.order_id join public.shops s on s.id = os.shop_id
     where os.status = 'confirmed' and o.status <> 'cancelled'
       and (not coalesce(o.payment_required, false) or o.payment_status = 'paid')
       and o.created_at < now() - interval '4 hours' and o.created_at > now() - interval '72 hours'
       and not exists (select 1 from public.reminders_sent rs where rs.reminder_type = 'seller_order_4h' and rs.target_id = os.id)
  loop
    perform public.notify_user(r.owner_id, 'seller_order_reminder_4h', 'Commande à prendre en charge',
      'La commande ' || r.order_number || ' attend votre action depuis plus de 4 h.',
      '/pro/seller/commandes/' || r.order_shop_id, r.order_id, null, null, r.shop_id);
    if exists (select 1 from public.whatsapp_consents c where c.user_id = r.owner_id and c.opted_in) then
      perform ezial_private.whatsapp_enqueue('seller_reminder_4h', 'seller_reminder_4h:' || r.order_shop_id, r.order_id, r.order_shop_id, r.shop_id,
        r.owner_id, r.phone, interval '12 hours');
    end if;
    insert into public.reminders_sent (reminder_type, target_id) values ('seller_order_4h', r.order_shop_id);
  end loop;

  -- 24 h : toujours pas prise en charge (le vendeur, puis l'Admin, sont prévenus).
  for r in
    select os.id as order_shop_id, os.shop_id, o.id as order_id, o.order_number, s.owner_id, s.phone
      from public.order_shops os join public.orders o on o.id = os.order_id join public.shops s on s.id = os.shop_id
     where os.status = 'confirmed' and o.status <> 'cancelled'
       and (not coalesce(o.payment_required, false) or o.payment_status = 'paid')
       and o.created_at < now() - interval '24 hours' and o.created_at > now() - interval '72 hours'
       and not exists (select 1 from public.reminders_sent rs where rs.reminder_type = 'seller_order_24h' and rs.target_id = os.id)
  loop
    perform public.notify_user(r.owner_id, 'seller_order_reminder', 'Commande en attente',
      'La commande ' || r.order_number || ' attend votre action depuis plus de 24 h.',
      '/pro/seller/commandes/' || r.order_shop_id, r.order_id, null, null, r.shop_id);
    perform public.notify_admins('seller_order_reminder',
      'Commande ' || r.order_number || ' sans action du vendeur depuis 24h',
      '/pro/admin/commandes/' || r.order_id, r.order_id, null, null, r.shop_id);
    if exists (select 1 from public.whatsapp_consents c where c.user_id = r.owner_id and c.opted_in) then
      perform ezial_private.whatsapp_enqueue('seller_order_reminder', 'seller_order_reminder:' || r.order_shop_id, r.order_id, r.order_shop_id, r.shop_id,
        r.owner_id, r.phone, interval '12 hours');
    end if;
    insert into public.reminders_sent (reminder_type, target_id) values ('seller_order_24h', r.order_shop_id);
  end loop;
end $fn$;
revoke all on function ezial_private.seller_order_reminders() from public, anon, authenticated;

-- dispatch_order_reminders : la boucle « Vendeur 24h » est remplacée par l'appel ci-dessus (le reste est inchangé).
do $do$
declare v_def text; v_a int; v_b int;
begin
  v_def := pg_get_functiondef('public.dispatch_order_reminders()'::regprocedure);
  if position('ezial_private.seller_order_reminders' in v_def) > 0 then return; end if;
  v_a := position('-- Vendeur 24h' in v_def);
  v_b := position('-- Livreur 4h' in v_def);
  if v_a = 0 or v_b = 0 or v_b < v_a then
    raise exception 'dispatch_order_reminders a changé : migration arrêtée sans rien modifier.';
  end if;
  v_def := substr(v_def, 1, v_a - 1) || E'perform ezial_private.seller_order_reminders();\n\n  ' || substr(v_def, v_b);
  execute v_def;
end $do$;

-- Rappels de la file : plus de rappel 24 h calculé ici (il est créé ci-dessus) ; reprise des envois bloqués et expiration conservées.
create or replace function public.whatsapp_maintenance()
returns void language plpgsql security definer set search_path = '' as $fn$
begin
  update public.whatsapp_notifications set status = 'pending', locked_until = null, updated_at = now()
   where status = 'sending' and locked_until < now();
  update public.whatsapp_notifications set status = 'expired', recipient_phone = null, updated_at = now()
   where status = 'pending' and expires_at <= now();
end $fn$;

-- 5. Vendeur activé : pas de notification du téléphone pour les commandes quand WhatsApp est réellement prêt.
do $do$
declare v_def text; v_old text := E'  perform public.push_notify(p_user_id, p_title, p_body, p_url);';
begin
  v_def := pg_get_functiondef('public.notify_user(uuid,text,text,text,text,uuid,uuid,uuid,uuid)'::regprocedure);
  if position('whatsapp_consents' in v_def) > 0 then return; end if;
  if position(v_old in v_def) = 0 then raise exception 'notify_user a changé : migration arrêtée sans rien modifier.'; end if;
  v_def := replace(v_def, v_old, E'  if p_type in (''seller_new_order'', ''seller_order_reminder_4h'', ''seller_order_reminder'')\n'
    || E'     and coalesce((select s.provider_ready from public.whatsapp_settings s where s.id), false)\n'
    || E'     and exists (select 1 from public.whatsapp_consents c where c.user_id = p_user_id and c.opted_in) then\n'
    || E'    return;\n  end if;\n' || v_old);
  execute v_def;
end $do$;

-- 6. whatsapp_message_context : le rappel à 4 h est ignoré si la commande est déjà prise en charge ; les messages acheteur sont ignorés.
do $do$
declare v_def text; v_old text := $o$if n.kind = 'seller_order_reminder' and os.status <> 'confirmed' then$o$;
begin
  v_def := pg_get_functiondef('public.whatsapp_message_context(uuid)'::regprocedure);
  if position('seller_reminder_4h' in v_def) > 0 then return; end if;
  if position(v_old in v_def) = 0 then raise exception 'whatsapp_message_context a changé : arrêt.'; end if;
  v_def := replace(v_def, v_old, $n$if n.kind in ('seller_order_reminder', 'seller_reminder_4h') and os.status <> 'confirmed' then$n$);
  v_def := replace(v_def, $o$  if n.kind = 'buyer_order_confirmed' then$o$, $n$  if n.kind in ('buyer_order_confirmed', 'buyer_out_for_delivery') then
    return jsonb_build_object('relevant', false, 'reason', 'buyer_whatsapp_disabled');
  end if;

  if n.kind = 'buyer_order_confirmed' then$n$);
  execute v_def;
end $do$;
