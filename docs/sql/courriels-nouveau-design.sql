-- Ezial — E-mails transactionnels au nouveau design (validé le 19 déc. 2026).
-- Principe : la base enregistre les DONNÉES du message (colonne payload) ; la fonction email-dispatch compose le HTML
-- (supabase/functions/_shared/email/). Six e-mails : commande confirmée (avec facture), livrée, annulée, remboursement
-- validé, colis GP expédié, colis GP arrivé. Plus aucune mention d'entreprise (RCCM, NINEA, adresse) dans les e-mails.
-- Idempotent. Retour : courriels-nouveau-design-retour.sql.

alter table public.email_outbox add column if not exists payload jsonb;
alter table public.email_outbox add column if not exists dedupe_key text;
create unique index if not exists email_outbox_dedupe_key_idx on public.email_outbox (dedupe_key) where dedupe_key is not null;

-- Adresse de l'acheteur (e-mail de la commande, sinon celui du compte).
create or replace function ezial_private.order_mail_recipient(p_order uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when x.e ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then x.e end
    from (select coalesce(nullif(btrim(o.email), ''), (select u.email from auth.users u where u.id = o.customer_id)) as e
            from public.orders o where o.id = p_order) x;
$$;
revoke all on function ezial_private.order_mail_recipient(uuid) from public, anon, authenticated;

-- 1. Commande confirmée / livrée.
create or replace function ezial_private.enqueue_order_email(p_order uuid, p_kind text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  o public.orders; s public.international_shipments; v_to text; v_city text; v_country text; v_deliv integer; v_disc integer;
  v_items jsonb; v_payload jsonb; v_link text; v_name text; v_delivery jsonb := null; v_tracker text; v_pay text; v_logo text; v_subject text;
begin
  if p_kind not in ('order_confirmed', 'order_delivered') then return false; end if;
  select * into o from public.orders where id = p_order;
  if o.id is null then return false; end if;
  v_to := ezial_private.order_mail_recipient(p_order);
  if v_to is null then return false; end if;
  select * into s from public.international_shipments where order_id = p_order;
  if p_kind = 'order_delivered' and s.order_id is not null then return false; end if;  -- colis GP : e-mails d'expédition et d'arrivée
  v_link := 'https://www.ezial.net/compte/commande/' || o.order_number;
  v_name := coalesce(nullif(btrim(o.first_name), ''), 'cliente');

  if p_kind = 'order_delivered' then
    v_payload := jsonb_build_object('orderNumber', o.order_number, 'url', v_link);
    v_subject := 'Commande ' || o.order_number || ' livrée';
  else
    v_pay := case o.payment_method when 'orange_money' then 'Orange Money' when 'wave' then 'Wave' when 'card' then 'Carte bancaire' else coalesce(o.payment_method, '') end;
    v_logo := case o.payment_method when 'orange_money' then 'orange-money' when 'wave' then 'wave' else null end;
    select coalesce(jsonb_agg(jsonb_build_object(
             'shop', coalesce(sh.name, ''), 'name', oi.product_name, 'options', x.opt,
             'qty', replace(trim_scale(oi.quantity)::text, '.', ','), 'price', oi.line_total,
             'imageUrl', (select 'https://lkqezdrdbogtborgjvlw.supabase.co/storage/v1/object/public/product-images/' || coalesce(pi.thumbnail_storage_path, pi.storage_path)
                            from public.product_images pi where pi.product_id = oi.product_id and coalesce(pi.media_type, 'image') = 'image'
                            order by pi.is_primary desc, pi.sort_order limit 1)) order by sh.name, oi.created_at), '[]'::jsonb)
      into v_items
      from public.order_items oi
      left join public.shops sh on sh.id = oi.shop_id
      cross join lateral (select case when jsonb_typeof(oi.selected_options) = 'object'
        then (select string_agg(t.k || ' : ' || t.v, ' · ') from jsonb_each_text(oi.selected_options) as t(k, v)) end as opt) x
     where oi.order_id = p_order;

    v_deliv := greatest(coalesce(o.delivery_fee, 0) - coalesce(o.delivery_discount, 0), 0);
    v_disc := greatest(0, coalesce(o.products_subtotal, 0) + v_deliv + coalesce(o.gift_wrap_fee, 0) + coalesce(o.urgent_fee, 0) - coalesce(o.total_amount, 0));
    if s.order_id is not null then
      v_tracker := 'gp';
      select ci.name, c.name into v_city, v_country from public.intl_cities ci join public.intl_countries c on c.code = ci.country_code where ci.id = s.city_id;
      v_delivery := jsonb_build_object('name', coalesce(nullif(btrim(s.recipient_name), ''), v_name), 'addressRaw', '', 'phone', s.recipient_phone,
        'mode', 'Retrait à ' || coalesce(v_city, '') || case when v_country is not null then ' (' || v_country || ')' else '' end,
        'eta', case when s.min_days is not null and s.max_days is not null then s.min_days || ' à ' || s.max_days || ' jours' end);
    elsif o.fulfillment_type = 'delivery' then
      v_tracker := 'delivery';
      v_delivery := jsonb_build_object('name', btrim(coalesce(o.first_name, '') || ' ' || coalesce(o.last_name, '')),
        'addressRaw', btrim(coalesce(o.delivery_address, '') || case when nullif(btrim(coalesce(o.neighborhood, '')), '') is not null then ', ' || btrim(o.neighborhood) else '' end),
        'phone', o.phone, 'mode', 'Livraison à domicile', 'note', nullif(btrim(coalesce(o.delivery_notes, '')), ''));
    else
      v_tracker := 'none';
    end if;
    v_payload := jsonb_build_object('firstName', v_name, 'orderNumber', o.order_number, 'url', v_link, 'invoiceUrl', v_link, 'createdAt', o.created_at,
      'trackerKind', v_tracker, 'items', v_items, 'subtotal', coalesce(o.products_subtotal, 0), 'promoCode', nullif(btrim(coalesce(o.promo_code, '')), ''), 'promoDiscount', v_disc,
      'delivery', v_deliv, 'deliveryOffered', (v_deliv = 0 and coalesce(o.delivery_fee, 0) > 0), 'urgentFee', coalesce(o.urgent_fee, 0), 'giftWrapFee', coalesce(o.gift_wrap_fee, 0),
      'total', coalesce(o.total_amount, 0), 'payment', jsonb_build_object('label', v_pay, 'logo', v_logo), 'delivery_', v_delivery);
    v_subject := 'Commande ' || o.order_number || ' confirmée';
  end if;

  insert into public.email_outbox (kind, to_email, subject, text_body, html_body, order_id, payload)
  values (p_kind, v_to, v_subject, v_subject, '', p_order, v_payload)
  on conflict (order_id, kind) where kind in ('order_confirmed', 'order_delivered', 'intl_shipped') do nothing;
  return found;
end; $$;
revoke all on function ezial_private.enqueue_order_email(uuid, text) from public, anon, authenticated;

-- 2. Colis GP expédié.
create or replace function ezial_private.enqueue_intl_shipped_email(p_order uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare s public.international_shipments; o public.orders; v_to text; v_city text; v_country text; v_subject text;
begin
  select * into s from public.international_shipments where order_id = p_order;
  select * into o from public.orders where id = p_order;
  if s.order_id is null or o.id is null then return false; end if;
  v_to := ezial_private.order_mail_recipient(p_order);
  if v_to is null then return false; end if;
  select ci.name, c.name into v_city, v_country from public.intl_cities ci join public.intl_countries c on c.code = ci.country_code where ci.id = s.city_id;
  v_subject := 'Commande ' || o.order_number || ' expédiée';
  insert into public.email_outbox (kind, to_email, subject, text_body, html_body, order_id, payload)
  values ('intl_shipped', v_to, v_subject, v_subject, '', p_order, jsonb_build_object('orderNumber', o.order_number,
    'url', 'https://www.ezial.net/compte/commande/' || o.order_number,
    'destination', coalesce(v_city, '') || case when v_country is not null then ' (' || v_country || ')' else '' end,
    'delay', case when s.min_days is not null and s.max_days is not null then s.min_days || ' à ' || s.max_days || ' jours' end))
  on conflict (order_id, kind) where kind in ('order_confirmed', 'order_delivered', 'intl_shipped') do nothing;
  return found;
end; $$;
revoke all on function ezial_private.enqueue_intl_shipped_email(uuid) from public, anon, authenticated;

-- 3. Colis GP arrivé (adresse et contact saisis par l'équipe).
create or replace function ezial_private.intl_enqueue_arrival_email(p_order uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare s public.international_shipments; o public.orders; v_to text; v_city text; v_country text; v_from text; v_post text := ''; v_subject text;
begin
  select * into s from public.international_shipments where order_id = p_order;
  select * into o from public.orders where id = p_order;
  if s.order_id is null or s.arrival_address is null then return false; end if;
  v_to := ezial_private.order_mail_recipient(p_order);
  if v_to is null then return false; end if;
  select ci.name, c.name, (select name from public.intl_cities where id = c.post_forwarding_city_id) into v_city, v_country, v_from
    from public.intl_cities ci join public.intl_countries c on c.code = ci.country_code where ci.id = s.city_id;
  if v_from is not null and s.country_code = 'FR' then
    v_post := case when coalesce(s.post_forwarding, false)
      then 'Vous habitez ' || coalesce(s.post_city, 'une autre ville') || ' : la personne qui vous remet le colis peut aussi vous l''envoyer par la Poste depuis ' || v_from || ', à domicile. Les frais de la Poste se règlent directement avec elle.'
      else 'Vous préférez une livraison à domicile ? La personne qui vous remet le colis peut vous l''envoyer par la Poste depuis ' || v_from || ' : convenez-en avec elle. Les frais de la Poste se règlent directement avec elle.' end;
  end if;
  v_subject := 'Commande ' || o.order_number || ' arrivée à ' || coalesce(v_city, '');
  insert into public.email_outbox (kind, to_email, subject, text_body, html_body, order_id, payload)
  values ('intl_arrival', v_to, v_subject, v_subject, '', p_order, jsonb_build_object('orderNumber', o.order_number,
    'url', 'https://www.ezial.net/compte/commande/' || o.order_number, 'city', coalesce(v_city, ''), 'address', s.arrival_address,
    'phone', s.arrival_phone, 'note', s.arrival_note, 'extra', nullif(v_post, '')));
  return true;
end; $$;
revoke all on function ezial_private.intl_enqueue_arrival_email(uuid) from public, anon, authenticated;

-- 4. Commande (ou part de commande) annulée.
create or replace function ezial_private.enqueue_cancel_email(p_cancellation uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare c public.order_shop_cancellations; o public.orders; v_to text; v_shop text; v_reason text; v_full boolean; v_paras jsonb; v_refund text;
begin
  select * into c from public.order_shop_cancellations where id = p_cancellation;
  if c.id is null then return false; end if;
  select * into o from public.orders where id = c.order_id;
  v_to := ezial_private.order_mail_recipient(c.order_id);
  if o.id is null or v_to is null then return false; end if;
  select name into v_shop from public.shops where id = c.shop_id;
  v_full := o.status = 'cancelled';
  v_reason := case c.reason when 'out_of_stock' then 'rupture de stock' when 'item_unavailable' then 'article indisponible' when 'seller_no_response' then 'boutique injoignable' else 'autre raison' end;
  v_refund := case when c.refund_status <> 'none' and c.part_amount > 0 then 'Vous serez remboursé de ' || c.part_amount || ' FCFA : nous vous écrirons dès que ce sera fait.'
                   else 'Vous n’avez rien à payer pour cette partie.' end;
  v_paras := jsonb_build_array('La boutique ' || coalesce(v_shop, '') || ' ne peut pas honorer ' || case when v_full then 'votre commande' else 'sa partie de votre commande' end || ' (' || v_reason || ').', v_refund);
  insert into public.email_outbox (kind, to_email, subject, text_body, html_body, order_id, payload, dedupe_key)
  values ('order_cancelled', v_to, 'Commande ' || o.order_number || case when v_full then ' annulée' else ' : une boutique a annulé sa part' end,
    'Commande ' || o.order_number || ' annulée', '', c.order_id,
    jsonb_build_object('orderNumber', o.order_number, 'url', 'https://www.ezial.net/compte/commande/' || o.order_number, 'paragraphs', v_paras,
      'title', case when v_full then null else 'Une boutique a annulé sa part' end,
      'subject', 'Commande ' || o.order_number || case when v_full then ' annulée' else ' : une boutique a annulé sa part' end),
    'cancel:' || c.id)
  on conflict (dedupe_key) where dedupe_key is not null do nothing;
  return found;
end; $$;
revoke all on function ezial_private.enqueue_cancel_email(uuid) from public, anon, authenticated;

-- 5. Remboursement validé.
create or replace function ezial_private.enqueue_refund_email(p_key text, p_order uuid, p_amount integer, p_method text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare o public.orders; v_to text; v_label text;
begin
  select * into o from public.orders where id = p_order;
  v_to := ezial_private.order_mail_recipient(p_order);
  if o.id is null or v_to is null or coalesce(p_amount, 0) <= 0 then return false; end if;
  v_label := case p_method when 'orange_money' then 'Orange Money' when 'wave' then 'Wave' when 'virement' then 'virement bancaire' when 'carte_bictorys' then 'carte bancaire'
                           when 'manual' then 'remboursement manuel' else 'votre moyen de paiement' end;
  insert into public.email_outbox (kind, to_email, subject, text_body, html_body, order_id, payload, dedupe_key)
  values ('refund_done', v_to, 'Remboursement de la commande ' || o.order_number, 'Remboursement de la commande ' || o.order_number, '', p_order,
    jsonb_build_object('orderNumber', o.order_number, 'url', 'https://www.ezial.net/compte/commande/' || o.order_number, 'amount', p_amount, 'method', v_label),
    'refund:' || p_key)
  on conflict (dedupe_key) where dedupe_key is not null do nothing;
  return found;
end; $$;
revoke all on function ezial_private.enqueue_refund_email(text, uuid, integer, text) from public, anon, authenticated;

-- 6. Déclencheurs (jamais bloquants).
create or replace function ezial_private.trg_cancel_refund_mails() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    if tg_table_name = 'order_shop_cancellations' then
      if tg_op = 'INSERT' then
        perform ezial_private.enqueue_cancel_email(new.id);
      elsif new.refund_status = 'refunded' and old.refund_status is distinct from 'refunded' then
        perform ezial_private.enqueue_refund_email(new.id::text, new.order_id, new.part_amount, new.refund_method);
      end if;
    elsif tg_table_name = 'customer_refunds' then
      if new.status = 'paid' and old.status is distinct from 'paid' and new.order_id is not null then
        perform ezial_private.enqueue_refund_email(coalesce(new.source_id, new.id)::text, new.order_id, new.amount, coalesce(new.manual_method, new.provider));
      end if;
    end if;
    perform ezial_private.kick_email_dispatch();
  exception when others then
    raise warning 'E-mail d''annulation / remboursement non mis en file : %', sqlerrm;
  end;
  return null;
end; $$;
revoke all on function ezial_private.trg_cancel_refund_mails() from public, anon, authenticated;
drop trigger if exists z_cancel_mail on public.order_shop_cancellations;
create trigger z_cancel_mail after insert on public.order_shop_cancellations for each row execute function ezial_private.trg_cancel_refund_mails();
drop trigger if exists z_refund_mail on public.order_shop_cancellations;
create trigger z_refund_mail after update of refund_status on public.order_shop_cancellations for each row execute function ezial_private.trg_cancel_refund_mails();
drop trigger if exists z_refund_mail on public.customer_refunds;
create trigger z_refund_mail after update of status on public.customer_refunds for each row execute function ezial_private.trg_cancel_refund_mails();
