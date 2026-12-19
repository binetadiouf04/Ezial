-- E-mails automatiques de commande (via la file public.email_outbox et la fonction email-dispatch, Resend) :
--   * commande confirmée (paiement reçu) : e-mail « confirmation + facture », comme les grandes enseignes ;
--   * commande livrée (ou retirée) : e-mail de remerciement avec le récapitulatif ;
--   * colis GP expédié (statut « in_transit ») : e-mail « votre colis est parti ». L'e-mail « colis arrivé » avec l'adresse
--     et le contact de récupération existait déjà (admin_intl_set_arrival) : l'équipe saisit adresse et contact, l'e-mail part.
-- Un seul e-mail par commande et par type (index unique). Un incident d'envoi ne bloque JAMAIS un paiement ni un changement
-- de statut (déclencheurs protégés). Les commandes déjà payées avant cette mise à jour ne reçoivent rien.
-- Idempotent. Retour : courriels-commande-retour.sql.

create unique index if not exists email_outbox_once_per_kind on public.email_outbox (order_id, kind)
  where kind in ('order_confirmed', 'order_delivered', 'intl_shipped');

-- 1. Mise en page commune (identité Ezial : bordeaux, crème ; mot « EZIAL » seul, jamais de papillon).
create or replace function ezial_private.mail_shell(p_title text, p_body text) returns text
language sql immutable set search_path = '' as $$
  select '<div style="background:#F8F3EE;padding:24px 12px;font-family:Arial,Helvetica,sans-serif;color:#1c1c1c;line-height:1.5">'
    || '<div style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden">'
    || '<div style="background:#5A0D1E;color:#F8F3EE;padding:20px 24px;text-align:center"><div style="font-family:Georgia,serif;font-size:26px;letter-spacing:6px">EZIAL</div>'
    || '<div style="font-size:12px;opacity:.85;margin-top:2px">Marketplace</div></div>'
    || '<div style="padding:24px"><p style="font-family:Georgia,serif;font-size:22px;color:#5A0D1E;margin:0 0 14px">' || ezial_private.html_escape(p_title) || '</p>' || p_body || '</div>'
    || '<div style="background:#F8F3EE;padding:16px 24px;font-size:12px;color:#777">Ezial · Grand Yoff, quartier Sicap Foire, villa n° 48, Dakar, Sénégal · RCCM SN.DKR.2026.A.40238 · NINEA 013246576<br>'
    || 'Une question ? contact@ezial.net · <a href="https://www.ezial.net" style="color:#8C1024">ezial.net</a></div></div></div>';
$$;
revoke all on function ezial_private.mail_shell(text, text) from public, anon, authenticated;

-- 2. Commande confirmée (facture) ou livrée.
create or replace function ezial_private.enqueue_order_email(p_order uuid, p_kind text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  o public.orders; s public.international_shipments; v_to text; v_name text; v_rows text; v_txt_lines text; v_pay text;
  v_city text; v_country text; v_where_txt text; v_where_html text; v_deliv integer; v_disc integer; v_totals text := ''; v_totals_txt text := '';
  v_date text; v_link text; v_title text; v_subject text; v_intro_txt text; v_intro_html text; v_after_txt text; v_after_html text; v_body text; v_txt text;
begin
  if p_kind not in ('order_confirmed', 'order_delivered') then return false; end if;
  select * into o from public.orders where id = p_order;
  if o.id is null then return false; end if;
  v_to := coalesce(nullif(btrim(o.email), ''), (select u.email from auth.users u where u.id = o.customer_id));
  if v_to is null or v_to !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return false; end if;
  select * into s from public.international_shipments where order_id = p_order;
  if p_kind = 'order_delivered' and s.order_id is not null then return false; end if;  -- colis GP : e-mails d'expédition et d'arrivée
  v_name := coalesce(nullif(btrim(o.first_name), ''), 'cliente');
  v_date := to_char(o.created_at at time zone 'Africa/Dakar', 'DD/MM/YYYY');
  v_link := 'https://www.ezial.net/compte/commande/' || o.order_number;
  v_pay := case o.payment_method when 'orange_money' then 'Orange Money' when 'wave' then 'Wave' when 'card' then 'Carte bancaire' else coalesce(o.payment_method, '') end;

  select coalesce(string_agg(
           '<tr><td style="padding:9px 0;border-bottom:1px solid #eee">' || ezial_private.html_escape(oi.product_name)
           || case when x.opt is not null then '<br><span style="color:#777;font-size:12px">' || ezial_private.html_escape(x.opt) || '</span>' else '' end
           || '<br><span style="color:#777;font-size:12px">' || ezial_private.html_escape(coalesce(sh.name, '')) || '</span></td>'
           || '<td align="center" style="padding:9px 6px;border-bottom:1px solid #eee">' || replace(trim_scale(oi.quantity)::text, '.', ',') || '</td>'
           || '<td align="right" style="padding:9px 0;border-bottom:1px solid #eee;white-space:nowrap">' || ezial_private.fcfa(oi.line_total) || '</td></tr>',
           '' order by sh.name, oi.created_at), ''),
         coalesce(string_agg('- ' || oi.product_name || case when x.opt is not null then ' (' || x.opt || ')' else '' end || ' × ' || replace(trim_scale(oi.quantity)::text, '.', ',')
           || ' : ' || ezial_private.fcfa(oi.line_total), E'\n' order by sh.name, oi.created_at), '')
    into v_rows, v_txt_lines
    from public.order_items oi
    left join public.shops sh on sh.id = oi.shop_id
    cross join lateral (select case when jsonb_typeof(oi.selected_options) = 'object'
      then (select string_agg(t.k || ' : ' || t.v, ', ') from jsonb_each_text(oi.selected_options) as t(k, v)) end as opt) x
   where oi.order_id = p_order;

  if s.order_id is not null then
    select ci.name, c.name into v_city, v_country from public.intl_cities ci join public.intl_countries c on c.code = ci.country_code where ci.id = s.city_id;
    v_where_txt := 'Retrait à ' || coalesce(v_city, '') || case when v_country is not null then ' (' || v_country || ')' else '' end || '. L''adresse et le contact de récupération vous seront envoyés à l''arrivée du colis.';
  elsif o.fulfillment_type = 'delivery' then
    v_where_txt := 'Livraison : ' || coalesce(nullif(btrim(o.delivery_address), ''), '') || case when nullif(btrim(coalesce(o.neighborhood, '')), '') is not null then ', ' || btrim(o.neighborhood) else '' end
      || case when o.preferred_delivery_date is not null then E'\nSouhait : ' || to_char(o.preferred_delivery_date, 'DD/MM/YYYY') || coalesce(' (' || nullif(o.preferred_delivery_slot, '') || ')', '') else '' end;
  else
    v_where_txt := 'Retrait en boutique.';
  end if;
  v_where_html := '<div style="background:#F8F3EE;border-radius:12px;padding:14px 16px;margin:16px 0"><strong>' || case when s.order_id is not null then 'Récupération' when o.fulfillment_type = 'delivery' then 'Livraison' else 'Retrait' end
    || '</strong><br>' || replace(ezial_private.html_escape(v_where_txt), E'\n', '<br>') || '</div>';

  v_deliv := greatest(coalesce(o.delivery_fee, 0) - coalesce(o.delivery_discount, 0), 0);
  v_disc := greatest(0, coalesce(o.products_subtotal, 0) + v_deliv + coalesce(o.gift_wrap_fee, 0) + coalesce(o.urgent_fee, 0) - coalesce(o.total_amount, 0));
  v_totals := '<tr><td colspan="2" style="padding:6px 0;color:#555">Sous-total produits</td><td align="right" style="padding:6px 0;white-space:nowrap">' || ezial_private.fcfa(coalesce(o.products_subtotal, 0)) || '</td></tr>'
    || case when v_disc > 0 then '<tr><td colspan="2" style="padding:6px 0;color:#555">Remise</td><td align="right" style="padding:6px 0;white-space:nowrap">− ' || ezial_private.fcfa(v_disc) || '</td></tr>' else '' end
    || '<tr><td colspan="2" style="padding:6px 0;color:#555">' || case when s.order_id is not null then 'Expédition' else 'Livraison' end || '</td><td align="right" style="padding:6px 0;white-space:nowrap">'
    || case when v_deliv = 0 and coalesce(o.delivery_fee, 0) > 0 then 'Offerte' else ezial_private.fcfa(v_deliv) end || '</td></tr>'
    || case when coalesce(o.urgent_fee, 0) > 0 then '<tr><td colspan="2" style="padding:6px 0;color:#555">Livraison urgente</td><td align="right" style="padding:6px 0;white-space:nowrap">' || ezial_private.fcfa(o.urgent_fee) || '</td></tr>' else '' end
    || case when coalesce(o.gift_wrap_fee, 0) > 0 then '<tr><td colspan="2" style="padding:6px 0;color:#555">Emballage cadeau</td><td align="right" style="padding:6px 0;white-space:nowrap">' || ezial_private.fcfa(o.gift_wrap_fee) || '</td></tr>' else '' end
    || '<tr><td colspan="2" style="padding:10px 0;font-weight:bold;border-top:2px solid #5A0D1E">Total payé</td><td align="right" style="padding:10px 0;font-weight:bold;border-top:2px solid #5A0D1E;white-space:nowrap">' || ezial_private.fcfa(coalesce(o.total_amount, 0)) || '</td></tr>';
  v_totals_txt := 'Sous-total produits : ' || ezial_private.fcfa(coalesce(o.products_subtotal, 0)) || E'\n'
    || case when v_disc > 0 then 'Remise : − ' || ezial_private.fcfa(v_disc) || E'\n' else '' end
    || case when s.order_id is not null then 'Expédition : ' else 'Livraison : ' end || case when v_deliv = 0 and coalesce(o.delivery_fee, 0) > 0 then 'offerte' else ezial_private.fcfa(v_deliv) end || E'\n'
    || case when coalesce(o.urgent_fee, 0) > 0 then 'Livraison urgente : ' || ezial_private.fcfa(o.urgent_fee) || E'\n' else '' end
    || case when coalesce(o.gift_wrap_fee, 0) > 0 then 'Emballage cadeau : ' || ezial_private.fcfa(o.gift_wrap_fee) || E'\n' else '' end
    || 'TOTAL PAYÉ : ' || ezial_private.fcfa(coalesce(o.total_amount, 0));

  if p_kind = 'order_confirmed' then
    v_title := 'Merci pour votre commande !';
    v_subject := 'Confirmation de commande ' || o.order_number || ' · votre facture';
    v_intro_txt := 'Votre paiement a bien été reçu et votre commande est confirmée. Voici votre facture.';
    v_after_txt := case when s.order_id is not null
      then 'Vous recevrez un e-mail quand votre colis sera expédié, puis un autre à son arrivée avec l''adresse de récupération.'
      else 'Vous serez prévenue dès que votre commande est en route.' end;
  else
    v_title := 'Votre commande a été livrée';
    v_subject := 'Votre commande ' || o.order_number || ' est livrée';
    v_intro_txt := 'Votre commande Ezial vient d''être livrée. Nous espérons qu''elle vous plaît.';
    v_after_txt := 'Un souci avec votre commande ? Répondez à cet e-mail ou ouvrez une réclamation depuis votre compte. Votre avis compte aussi : il aide les autres clientes.';
  end if;
  v_intro_html := ezial_private.html_escape(v_intro_txt);
  v_after_html := ezial_private.html_escape(v_after_txt);

  v_body := '<p>Bonjour ' || ezial_private.html_escape(v_name) || ',</p><p>' || v_intro_html || '</p>'
    || '<p style="margin:0;color:#555;font-size:13px">Facture n° <strong>' || ezial_private.html_escape(o.order_number) || '</strong> · ' || v_date || ' · Paiement : ' || ezial_private.html_escape(v_pay) || '</p>'
    || '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:12px;font-size:14px"><tr><td style="padding:6px 0;color:#777;font-size:12px;border-bottom:2px solid #5A0D1E">Article</td>'
    || '<td align="center" style="padding:6px 6px;color:#777;font-size:12px;border-bottom:2px solid #5A0D1E">Qté</td><td align="right" style="padding:6px 0;color:#777;font-size:12px;border-bottom:2px solid #5A0D1E">Montant</td></tr>'
    || v_rows || v_totals || '</table>'
    || v_where_html
    || '<p>' || v_after_html || '</p>'
    || '<p><a href="' || ezial_private.html_escape(v_link) || '" style="display:inline-block;background:#8C1024;color:#ffffff;text-decoration:none;padding:11px 20px;border-radius:999px">Suivre ma commande</a></p>';
  v_txt := 'Bonjour ' || v_name || ',' || E'\n\n' || v_intro_txt || E'\n\n'
    || 'FACTURE n° ' || o.order_number || ' · ' || v_date || ' · Paiement : ' || v_pay || E'\n\n'
    || v_txt_lines || E'\n\n' || v_totals_txt || E'\n\n' || v_where_txt || E'\n\n' || v_after_txt || E'\n\n'
    || 'Suivre ma commande : ' || v_link || E'\n\nL''équipe Ezial · contact@ezial.net';

  insert into public.email_outbox (kind, to_email, subject, text_body, html_body, order_id)
  values (p_kind, v_to, v_subject, v_txt, ezial_private.mail_shell(v_title, v_body), p_order)
  on conflict (order_id, kind) where kind in ('order_confirmed', 'order_delivered', 'intl_shipped') do nothing;
  return found;
end; $$;
revoke all on function ezial_private.enqueue_order_email(uuid, text) from public, anon, authenticated;

-- 3. Colis GP expédié.
create or replace function ezial_private.enqueue_intl_shipped_email(p_order uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare s public.international_shipments; o public.orders; v_to text; v_city text; v_country text; v_delay text; v_link text; v_body text; v_txt text; v_name text;
begin
  select * into s from public.international_shipments where order_id = p_order;
  select * into o from public.orders where id = p_order;
  if s.order_id is null or o.id is null then return false; end if;
  v_to := coalesce(nullif(btrim(o.email), ''), (select u.email from auth.users u where u.id = o.customer_id));
  if v_to is null or v_to !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return false; end if;
  select ci.name, c.name into v_city, v_country from public.intl_cities ci join public.intl_countries c on c.code = ci.country_code where ci.id = s.city_id;
  v_name := coalesce(nullif(btrim(s.recipient_name), ''), nullif(btrim(o.first_name), ''), 'cliente');
  v_link := 'https://www.ezial.net/compte/commande/' || o.order_number;
  v_delay := case when s.min_days is not null and s.max_days is not null then 'Délai estimé : ' || s.min_days || ' à ' || s.max_days || ' jours.' else '' end;
  v_txt := 'Bonjour ' || v_name || ',' || E'\n\n' || 'Votre commande Ezial ' || o.order_number || ' a été expédiée vers ' || coalesce(v_city, '') || case when v_country is not null then ' (' || v_country || ')' else '' end || '.' || E'\n'
    || case when v_delay <> '' then v_delay || E'\n' else '' end
    || E'\nÀ son arrivée, vous recevrez un nouvel e-mail avec l''adresse et le contact de récupération.' || E'\n\nSuivi : ' || v_link || E'\n\nL''équipe Ezial · contact@ezial.net';
  v_body := '<p>Bonjour ' || ezial_private.html_escape(v_name) || ',</p>'
    || '<p>Bonne nouvelle : votre commande Ezial <strong>' || ezial_private.html_escape(o.order_number) || '</strong> a été expédiée vers <strong>' || ezial_private.html_escape(coalesce(v_city, '')) || '</strong>'
    || case when v_country is not null then ' (' || ezial_private.html_escape(v_country) || ')' else '' end || '.</p>'
    || case when v_delay <> '' then '<p>' || ezial_private.html_escape(v_delay) || '</p>' else '' end
    || '<div style="background:#F8F3EE;border-radius:12px;padding:14px 16px;margin:16px 0">À son arrivée, vous recevrez un nouvel e-mail avec l''adresse et le contact de récupération.</div>'
    || '<p><a href="' || ezial_private.html_escape(v_link) || '" style="display:inline-block;background:#8C1024;color:#ffffff;text-decoration:none;padding:11px 20px;border-radius:999px">Suivre ma commande</a></p>';
  insert into public.email_outbox (kind, to_email, subject, text_body, html_body, order_id)
  values ('intl_shipped', v_to, 'Votre commande ' || o.order_number || ' est expédiée', v_txt, ezial_private.mail_shell('Votre colis est parti', v_body), p_order)
  on conflict (order_id, kind) where kind in ('order_confirmed', 'order_delivered', 'intl_shipped') do nothing;
  return found;
end; $$;
revoke all on function ezial_private.enqueue_intl_shipped_email(uuid) from public, anon, authenticated;

-- 4. Envoi : la fonction email-dispatch est appelée tout de suite (et toutes les 2 minutes en secours) avec le secret partagé.
create or replace function ezial_private.kick_email_dispatch() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.email_outbox where status = 'pending') then return; end if;
  perform net.http_post(
    url := 'https://lkqezdrdbogtborgjvlw.supabase.co/functions/v1/email-dispatch',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-webhook-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'payments_reconcile_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 30000);
exception when others then null;
end; $$;
revoke all on function ezial_private.kick_email_dispatch() from public, anon, authenticated;

-- 5. Déclencheurs : jamais bloquants (toute erreur est ignorée, l'e-mail est simplement perdu pour cette commande).
create or replace function ezial_private.trg_order_mails() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    if new.payment_status = 'paid' and (tg_op = 'INSERT' or old.payment_status is distinct from 'paid') then
      perform ezial_private.enqueue_order_email(new.id, 'order_confirmed');
    end if;
    if tg_op = 'UPDATE' and new.status in ('delivered', 'picked_up') and old.status is distinct from new.status then
      perform ezial_private.enqueue_order_email(new.id, 'order_delivered');
    end if;
    perform ezial_private.kick_email_dispatch();
  exception when others then
    raise warning 'E-mail de commande non mis en file (%): %', new.id, sqlerrm;
  end;
  return null;
end; $$;
revoke all on function ezial_private.trg_order_mails() from public, anon, authenticated;
drop trigger if exists z_order_mails on public.orders;
create trigger z_order_mails after insert or update of payment_status, status on public.orders
  for each row execute function ezial_private.trg_order_mails();

create or replace function ezial_private.trg_intl_shipped_mail() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    if new.status = 'in_transit' and old.status is distinct from 'in_transit' then
      perform ezial_private.enqueue_intl_shipped_email(new.order_id);
      perform ezial_private.kick_email_dispatch();
    end if;
  exception when others then
    raise warning 'E-mail d''expédition non mis en file (%): %', new.order_id, sqlerrm;
  end;
  return null;
end; $$;
revoke all on function ezial_private.trg_intl_shipped_mail() from public, anon, authenticated;
drop trigger if exists z_intl_shipped_mail on public.international_shipments;
create trigger z_intl_shipped_mail after update of status on public.international_shipments
  for each row execute function ezial_private.trg_intl_shipped_mail();

-- 6. Passage de secours toutes les 2 minutes (pg_cron déjà utilisé en production).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'email-dispatch') then perform cron.unschedule('email-dispatch'); end if;
    perform cron.schedule('email-dispatch', '*/2 * * * *', 'select ezial_private.kick_email_dispatch();');
  end if;
end $$;
