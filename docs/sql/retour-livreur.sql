-- Retour accepté (demande de la personne, 1er janv. 2027) : depuis une réclamation, elle choisit la somme et écrit le message ; la cliente le reçoit
-- (compte Ezial, téléphone et e-mail), un livreur est prévenu, et le remboursement part tout seul dès qu'il touche « Article récupéré ».
-- Garde-fous : somme fixée par l'admin, jamais plus que le reste remboursable ; envoi automatique seulement jusqu'au plafond de refund_settings
-- (25 000 FCFA), sinon un clic de l'admin ; un seul remboursement par réclamation ; 5 minutes de délai avant l'envoi (customer_refund_claim).
-- À exécuter APRÈS docs/sql/pick-up.sql. Idempotent. Retour arrière : docs/sql/retour-livreur-retour.sql

-- Le message écrit par l'admin remplace la phrase vague « le statut a changé ».
create or replace function public.notify_customer_claim_update() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare
  v_customer_id uuid;
  v_order_id uuid;
  v_message text := nullif(current_setting('ezial.claim_message', true), '');
begin
  if new.changed_by_role = 'customer' then return new; end if; -- never notify about the customer's own action
  select order_id into v_order_id from public.order_claims where id = new.claim_id;
  select customer_id into v_customer_id from public.orders where id = v_order_id;
  if v_customer_id is null then return new; end if;
  perform public.notify_user(v_customer_id, 'claim_update', coalesce(nullif(current_setting('ezial.claim_title', true), ''), 'Mise à jour de votre demande'),
    coalesce(v_message, 'Le statut de votre demande de retour/remboursement a changé.'), '/compte/commandes', v_order_id, new.claim_id);
  return new;
end;
$$;

-- Ce que l'admin voit avant d'accepter, puis le suivi du retour.
create or replace function public.admin_claim_return_info(p_claim_id uuid) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare c public.order_claims; o public.orders;
begin
  perform ezial_private.assert_admin();
  select * into c from public.order_claims where id = p_claim_id;
  if c.id is null then return null; end if;
  select * into o from public.orders where id = c.order_id;
  return jsonb_build_object(
    'eligible', c.status in ('demande_recue', 'en_cours_examen') and o.payment_status = 'paid' and o.payment_method in ('wave', 'orange_money')
      and not exists (select 1 from public.international_shipments s where s.order_id = o.id) and not exists (select 1 from public.order_returns r where r.order_id = o.id)
      and not exists (select 1 from public.customer_refunds r where r.source = 'claim' and r.source_id = c.id and r.status <> 'cancelled'),
    'firstName', coalesce(btrim(o.first_name), ''), 'phone', o.phone, 'provider', o.payment_method, 'hasEmail', ezial_private.order_mail_recipient(o.id) is not null,
    'left', greatest(ezial_private.refundable_left(o.id), 0), 'maxAuto', (select case when s.auto_enabled then s.max_auto_fcfa else 0 end from public.refund_settings s where s.id),
    'driverId', (select m.driver_id from public.delivery_missions m where m.order_id = o.id and m.driver_id is not null order by m.created_at desc limit 1),
    'itemId', c.order_item_id,
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.product_name, 'amount', i.line_total::integer,
        'options', (select string_agg(x.value, ', ' order by x.key) from jsonb_each_text(coalesce(i.selected_options, '{}'::jsonb)) x where x.value not in ('', 'Taille standard'))) order by i.line_total desc)
      from public.order_items i where i.order_id = o.id), '[]'::jsonb),
    'pickup', (select jsonb_build_object('status', p.status, 'driverName', (select d.first_name from public.profiles d where d.id = coalesce(p.driver_id, p.only_driver_id)),
        'collected', not exists (select 1 from public.driver_pickup_stops s where s.pickup_id = p.id and s.done_at is null), 'amount', r.amount, 'refundStatus', r.status)
      from public.driver_pickups p join public.customer_refunds r on r.id = p.refund_id where p.claim_id = c.id order by p.created_at desc limit 1));
end $$;

create or replace function public.admin_accept_return(p_claim_id uuid, p_item_id uuid, p_amount integer, p_message text, p_driver_id uuid) returns void
language plpgsql security definer set search_path to '' as $$
declare c public.order_claims; o public.orders; i public.order_items; os public.order_shops; v_refund public.customer_refunds; v_pickup uuid; v_left integer; d record;
  v_message text := btrim(left(coalesce(p_message, ''), 800)); v_label text; v_to text;
begin
  perform ezial_private.assert_admin();
  select * into c from public.order_claims where id = p_claim_id for update;
  if c.id is null then raise exception 'Réclamation introuvable.' using errcode = 'P0001'; end if;
  if c.status not in ('demande_recue', 'en_cours_examen') then raise exception 'Cette demande est déjà traitée.' using errcode = 'P0001'; end if;
  select * into o from public.orders where id = c.order_id for update;
  if o.payment_status is distinct from 'paid' or o.payment_method not in ('wave', 'orange_money') then raise exception 'Seule une commande payée par Wave ou Orange Money peut être remboursée ainsi.' using errcode = 'P0001'; end if;
  if exists (select 1 from public.international_shipments s where s.order_id = o.id) then raise exception 'Commande internationale : retour à gérer dans Retrait GP.' using errcode = 'P0001'; end if;
  if exists (select 1 from public.order_returns r where r.order_id = o.id) then raise exception 'Retour déjà enregistré pour cette commande.' using errcode = 'P0001'; end if;
  select * into i from public.order_items where id = p_item_id and order_id = o.id;
  if i.id is null then raise exception 'Choisissez l’article rendu.' using errcode = 'P0001'; end if;
  v_left := greatest(ezial_private.refundable_left(o.id), 0);
  if p_amount is null or p_amount < 1 or p_amount > v_left then raise exception 'Somme entre 1 et %.', ezial_private.fcfa(v_left) using errcode = 'P0001'; end if;
  if char_length(v_message) < 10 then raise exception 'Écrivez le message à la cliente.' using errcode = 'P0001'; end if;
  if p_driver_id is not null and not exists (select 1 from public.profiles p where p.id = p_driver_id and p.role::text = 'driver' and not coalesce(p.is_suspended, false)) then
    raise exception 'Livreur introuvable.' using errcode = 'P0001'; end if;

  -- L'article choisi dit quelle boutique est concernée : la cliente a pu se tromper dans le formulaire.
  select * into os from public.order_shops where order_id = o.id and shop_id = i.shop_id limit 1;
  update public.order_claims set order_item_id = i.id, order_shop_id = coalesce(os.id, order_shop_id), shop_id = coalesce(os.shop_id, shop_id),
         refund_amount = p_amount, status = 'approuvee', approved_at = now(), updated_at = now() where id = c.id;   -- le déclencheur z_refund_from_claim prépare le remboursement
  if os.id is not null and os.id is distinct from c.order_shop_id then perform ezial_private.refresh_order_shop_eligibility(c.order_shop_id); end if;
  select * into v_refund from public.customer_refunds where source = 'claim' and source_id = c.id and status = 'pending_authorization' and amount = p_amount;
  if v_refund.id is null then raise exception 'Remboursement non préparé : vérifiez la commande.' using errcode = 'P0001'; end if;
  update public.admin_alerts set status = 'resolved', resolved_at = now(), resolved_by = (select auth.uid()) where dedupe_key = 'refund_manual:' || v_refund.id and status = 'open';

  v_label := i.quantity || ' × ' || i.product_name || coalesce((select ' (' || string_agg(x.value, ', ' order by x.key) || ')' from jsonb_each_text(coalesce(i.selected_options, '{}'::jsonb)) x where x.value not in ('', 'Taille standard')), '');
  insert into public.driver_pickups (request_id, kind, claim_id, refund_id, only_driver_id, created_by)
  values (gen_random_uuid(), 'return', c.id, v_refund.id, p_driver_id, (select auth.uid())) returning id into v_pickup;
  insert into public.driver_pickup_stops (pickup_id, seq, name, phone, address, latitude, longitude, items)
  values (v_pickup, 1, left(coalesce(nullif(btrim(o.first_name), ''), 'Cliente'), 80), o.phone,
          btrim(coalesce(o.delivery_address, '') || case when nullif(btrim(coalesce(o.delivery_notes, '')), '') is not null then ' (' || btrim(o.delivery_notes) || ')' else '' end),
          o.delivery_latitude, o.delivery_longitude, left(v_label, 600));
  for d in select p.id from public.profiles p where p.role::text = 'driver' and not coalesce(p.is_suspended, false) and (p_driver_id is null or p.id = p_driver_id) loop
    perform public.notify_user(d.id, 'driver_pickup', 'Retour à récupérer', 'Un article à reprendre chez une cliente. Acceptez, puis appelez-la pour fixer le rendez-vous.', '/pro/driver', null, null, null, null);
  end loop;

  perform set_config('ezial.claim_title', 'Votre retour est accepté', true);
  perform set_config('ezial.claim_message', v_message, true);
  insert into public.order_claim_events (claim_id, old_status, new_status, note, changed_by, changed_by_role)
  values (c.id, c.status, 'approuvee', 'Retour accepté, ' || ezial_private.fcfa(p_amount) || '. Message : ' || v_message, (select auth.uid()), 'admin');
  perform set_config('ezial.claim_title', '', true);
  perform set_config('ezial.claim_message', '', true);
  v_to := ezial_private.order_mail_recipient(o.id);
  if v_to is not null then   -- même modèle que l'e-mail « commande annulée », qui accepte un titre et un texte libres
    insert into public.email_outbox (kind, to_email, subject, text_body, html_body, order_id, payload, dedupe_key)
    values ('order_cancelled', v_to, 'Votre retour est accepté', 'Votre retour est accepté', '', o.id,
      jsonb_build_object('orderNumber', o.order_number, 'url', 'https://www.ezial.net/compte/commande/' || o.order_number, 'title', 'Votre retour est accepté',
        'subject', 'Votre retour est accepté (commande ' || o.order_number || ')', 'paragraphs', to_jsonb(regexp_split_to_array(v_message, E'\\s*\\n\\s*'))), 'return:' || c.id)
    on conflict (dedupe_key) where dedupe_key is not null do nothing;
    perform ezial_private.kick_email_dispatch();
  end if;
  perform ezial_private.audit('admin', 'return_accepted', 'order_claim', c.id, jsonb_build_object('order', o.order_number, 'amount', p_amount, 'refund', v_refund.reference, 'driver', p_driver_id));
end $$;

-- L'article est entre nos mains : le remboursement décidé par l'admin est autorisé, une seule fois.
create or replace function ezial_private.return_collected(p_pickup uuid) returns void
language plpgsql security definer set search_path to '' as $$
declare p public.driver_pickups; r public.customer_refunds; c public.order_claims;
begin
  select * into p from public.driver_pickups where id = p_pickup for update;
  if p.kind is distinct from 'return' or p.refund_id is null then return; end if;
  select * into r from public.customer_refunds where id = p.refund_id for update;
  if r.id is null or r.status <> 'pending_authorization' then return; end if;   -- déjà parti, annulé ou fait à la main : rien
  select * into c from public.order_claims where id = p.claim_id for update;
  insert into public.order_returns (order_id, was_delivered, refund_amount, refund_id, restocked, to_recover, driver_paid, note, created_by)
  values (r.order_id, true, r.amount, r.id, false, false, 0, 'Article repris par un livreur', p.created_by) on conflict (order_id) do nothing;
  if ezial_private.refund_auto_ok(r.provider, r.amount, r.recipient_phone) then
    update public.customer_refunds set status = 'authorized', mode = 'automatic', authorized_at = now() where id = r.id;
    perform ezial_private.refund_event(r.id, 'auto_authorized', (select auth.uid()), jsonb_build_object('reason', 'Article récupéré', 'pickup', p.id));
    update public.order_claims set status = 'en_cours_paiement', updated_at = now() where id = c.id and status = 'approuvee';
    perform set_config('ezial.claim_title', 'Article récupéré', true);
    perform set_config('ezial.claim_message', 'Merci, nous avons bien récupéré votre article. Votre remboursement de ' || ezial_private.fcfa(r.amount) || ' est en cours.', true);
    insert into public.order_claim_events (claim_id, old_status, new_status, note, changed_by, changed_by_role)
    values (c.id, c.status, 'en_cours_paiement', 'Article récupéré, remboursement en cours', (select auth.uid()), 'admin');
    perform set_config('ezial.claim_title', '', true);
    perform set_config('ezial.claim_message', '', true);
    perform public.notify_admins('driver_pickup', 'Retour récupéré : ' || ezial_private.fcfa(r.amount) || ' remboursés à la cliente', '/pro/admin/reclamations/' || c.id, r.order_id, c.id, null, null);
  else
    update public.admin_alerts set status = 'open', resolved_at = null, resolved_by = null where dedupe_key = 'refund_manual:' || r.id;
    perform public.notify_admins('driver_pickup', 'Retour récupéré : ' || ezial_private.fcfa(r.amount) || ' à envoyer dans Remboursements', '/pro/admin/remboursements', r.order_id, c.id, null, null);
  end if;
end $$;
revoke all on function ezial_private.return_collected(uuid) from public, anon, authenticated;

create or replace function public.driver_pickup_stop_done(p_stop_id uuid) returns void
language plpgsql security definer set search_path to '' as $$
declare v uuid := ezial_private.assert_driver(); v_pickup uuid;
begin
  update public.driver_pickup_stops s set done_at = coalesce(s.done_at, now())
    from public.driver_pickups p where s.id = p_stop_id and p.id = s.pickup_id and p.driver_id = v and p.status = 'accepted' returning p.id into v_pickup;
  if v_pickup is null then raise exception 'Ce pick up n’est plus en cours.' using errcode = 'P0001'; end if;
  perform ezial_private.return_collected(v_pickup);
end $$;

create or replace function public.admin_close_pickup(p_id uuid, p_action text) returns void
language plpgsql security definer set search_path to '' as $$
declare p public.driver_pickups;
begin
  perform ezial_private.assert_admin();
  select * into p from public.driver_pickups where id = p_id for update;
  if p.id is null then raise exception 'Pick up introuvable.' using errcode = 'P0001'; end if;
  if p.status in ('deposited', 'cancelled') then return; end if;
  if p_action = 'cancel' then
    if p.kind = 'return' and not exists (select 1 from public.driver_pickup_stops s where s.pickup_id = p.id and s.done_at is null) then
      raise exception 'Article déjà récupéré : ce retour ne s’annule plus.' using errcode = 'P0001'; end if;
    update public.driver_pickups set status = 'cancelled', cancelled_at = now() where id = p.id;
    -- Retour : la somme reste en attente dans Remboursements, à envoyer ou à annuler par l'admin.
    if p.refund_id is not null then update public.admin_alerts set status = 'open', resolved_at = null, resolved_by = null where dedupe_key = 'refund_manual:' || p.refund_id; end if;
    if p.driver_id is not null then perform public.notify_user(p.driver_id, 'driver_pickup', 'Pick up annulé', 'Le pick up a été annulé par Ezial.', '/pro/driver', null, null, null, null); end if;
  elsif p_action = 'deposit' and p.status = 'accepted' then
    update public.driver_pickup_stops set done_at = now() where pickup_id = p.id and done_at is null;
    update public.driver_pickups set status = 'deposited', deposited_at = now() where id = p.id;
    perform ezial_private.return_collected(p.id);
  else raise exception 'Action impossible.' using errcode = 'P0001'; end if;
end $$;

do $$ declare f text; begin
  foreach f in array array['admin_claim_return_info(uuid)', 'admin_accept_return(uuid, uuid, integer, text, uuid)', 'driver_pickup_stop_done(uuid)', 'admin_close_pickup(uuid, text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
