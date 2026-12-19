-- Ezial — Relances vendeur à 4 h / 24 h / 48 h et annulation par l'administratrice (demande du 19 déc. 2026)
-- Règles :
--   • Nouvelle commande : notification du téléphone (WhatsApp à la place pour les vendeurs activés par l'Admin).
--   • 4 h sans prise en charge : notification du téléphone (+ WhatsApp pour les vendeurs activés).
--   • 24 h : notification du téléphone ET message WhatsApp pour TOUS les vendeurs (quel que soit leur réglage).
--   • 48 h : l'Admin est prévenue (plus à 24 h) : elle appelle la boutique ou annule la commande.
--   • Annulation par l'Admin : public.admin_cancel_order_shop (mêmes garde-fous que celle de la boutique : colis non récupéré,
--     vente non versée, stock remis, livreur et client prévenus, remboursement à faire), motif « boutique injoignable » possible.
-- Idempotent. Retour : commandes-48h-annulation-admin-retour.sql.

-- 1. Motif supplémentaire.
alter table public.order_shop_cancellations drop constraint if exists order_shop_cancellations_reason_check;
alter table public.order_shop_cancellations add constraint order_shop_cancellations_reason_check
  check (reason = any (array['out_of_stock','item_unavailable','other','seller_no_response']));

-- 2. Envoi WhatsApp au vendeur sans exiger son consentement (rappel de 24 h : message de service sur ses propres commandes).
create or replace function ezial_private.whatsapp_enqueue_seller_always(p_kind text, p_dedupe_key text, p_order_id uuid, p_order_shop_id uuid,
  p_shop_id uuid, p_user_id uuid, p_raw_phone text, p_validity interval)
returns void language plpgsql security definer set search_path = '' as $fn$
declare v_phone text; v_status text := 'pending'; v_reason text;
begin
  v_phone := ezial_private.normalize_whatsapp_phone(p_raw_phone);
  if v_phone is null then v_status := 'skipped'; v_reason := 'invalid_phone'; end if;
  insert into public.whatsapp_notifications
    (kind, dedupe_key, order_id, order_shop_id, shop_id, recipient_user_id, recipient_phone, recipient_masked, status, skip_reason, expires_at)
  values (p_kind, p_dedupe_key, p_order_id, p_order_shop_id, p_shop_id, p_user_id,
          case when v_status = 'pending' then v_phone end, ezial_private.mask_phone(v_phone), v_status, v_reason, now() + p_validity)
  on conflict (dedupe_key) do nothing;
end $fn$;
revoke all on function ezial_private.whatsapp_enqueue_seller_always(text, text, uuid, uuid, uuid, uuid, text, interval) from public, anon, authenticated;

-- 3. Relances vendeur.
create or replace function ezial_private.seller_order_reminders()
returns void language plpgsql security definer set search_path = '' as $fn$
declare r record;
begin
  -- 4 h : téléphone pour tous ; WhatsApp pour les vendeurs activés.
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

  -- 24 h : téléphone ET WhatsApp pour tous les vendeurs.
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
    perform ezial_private.whatsapp_enqueue_seller_always('seller_order_reminder', 'seller_order_reminder:' || r.order_shop_id, r.order_id, r.order_shop_id, r.shop_id,
      r.owner_id, r.phone, interval '12 hours');
    insert into public.reminders_sent (reminder_type, target_id) values ('seller_order_24h', r.order_shop_id);
  end loop;

  -- 48 h : l'Admin décide (appeler la boutique, annuler et rembourser, sanctionner).
  for r in
    select os.id as order_shop_id, os.shop_id, o.id as order_id, o.order_number, s.name as shop_name
      from public.order_shops os join public.orders o on o.id = os.order_id join public.shops s on s.id = os.shop_id
     where os.status = 'confirmed' and o.status <> 'cancelled'
       and (not coalesce(o.payment_required, false) or o.payment_status = 'paid')
       and o.created_at < now() - interval '48 hours' and o.created_at > now() - interval '14 days'
       and not exists (select 1 from public.reminders_sent rs where rs.reminder_type = 'seller_order_48h' and rs.target_id = os.id)
  loop
    perform public.notify_admins('seller_order_48h',
      'Commande ' || r.order_number || ' : la boutique ' || coalesce(r.shop_name, '') || ' n’a pas répondu depuis 48 h. Appelez-la ou annulez la commande.',
      '/pro/admin/commandes/' || r.order_id, r.order_id, null, null, r.shop_id);
    insert into public.reminders_sent (reminder_type, target_id) values ('seller_order_48h', r.order_shop_id);
  end loop;
end $fn$;
revoke all on function ezial_private.seller_order_reminders() from public, anon, authenticated;

-- 4. Annulation par l'administratrice : copie de seller_cancel_order_shop (texte de production relu) avec le contrôle « administrateur ».
do $do$
declare v_def text; v_orig text; n int;
  r text[][] := array[
    array['public.seller_cancel_order_shop(', 'public.admin_cancel_order_shop('],
    array['p_reason not in (''out_of_stock'', ''item_unavailable'', ''other'')', 'p_reason not in (''out_of_stock'', ''item_unavailable'', ''other'', ''seller_no_response'')'],
    array[E'  select s.* into os from public.order_shops s where s.id = p_order_shop_id;', E'  if not exists (select 1 from public.admins a where a.user_id = v_uid) then\n    raise exception ''Action réservée aux administrateurs.'' using errcode = ''42501'';\n  end if;\n\n  select s.* into os from public.order_shops s where s.id = p_order_shop_id;'],
    array['sh.id is null or sh.owner_id is distinct from v_uid or sh.status = ''deleted''', 'sh.id is null'],
    array['annulée par la boutique', 'annulée par Ezial'],
    array['''by'', ''seller''', '''by'', ''admin'''],
    array['when ''item_unavailable'' then ''article indisponible'' else', 'when ''item_unavailable'' then ''article indisponible'' when ''seller_no_response'' then ''la boutique est injoignable'' else'],
    array['ezial_private.audit(''seller'', ''order_shop_cancelled_by_seller''', 'ezial_private.audit(''admin'', ''order_shop_cancelled_by_admin'''],
    array['ezial_private.audit(''seller'', ''sale_cancelled''', 'ezial_private.audit(''admin'', ''sale_cancelled'''],
    array[E'  if v_refund then\n    perform public.notify_admins(''refund_to_make'',', E'  if sh.owner_id is not null then\n    perform public.notify_user(sh.owner_id, ''order_cancelled_by_admin'', ''Commande annulée par Ezial'',\n      ''La commande '' || coalesce(o.order_number, '''') || '' a été annulée par Ezial : '' || v_reason_label || ''. Le client est remboursé.'',\n      ''/pro/seller/commandes'', o.id, null, null, os.shop_id);\n  end if;\n\n  if v_refund then\n    perform public.notify_admins(''refund_to_make'',']
  ];
  i int;
begin
  if to_regprocedure('public.admin_cancel_order_shop(uuid,text,text)') is not null then return; end if;
  v_orig := pg_get_functiondef('public.seller_cancel_order_shop(uuid,text,text)'::regprocedure);
  v_def := v_orig;
  for i in 1 .. array_length(r, 1) loop
    if position(r[i][1] in v_def) = 0 then raise exception 'seller_cancel_order_shop a changé (motif % introuvable) : migration arrêtée sans rien modifier.', i; end if;
    v_def := replace(v_def, r[i][1], r[i][2]);
  end loop;
  execute v_def;
end $do$;
revoke all on function public.admin_cancel_order_shop(uuid, text, text) from public, anon;
grant execute on function public.admin_cancel_order_shop(uuid, text, text) to authenticated;
