-- Lien de paiement d'une commande dont le paiement n'a pas abouti (demande de la personne, 28 déc. 2026).
-- L'administration rouvre la commande 24 h et envoie le lien de suivi privé : la cliente y choisit Wave ou Orange Money (QR compris),
-- sans refaire sa commande ni se connecter. Le paiement est confirmé par le circuit normal (notification + vérification).
--  * admin_create_payment_link : administration seulement ; stock réservé ; délai de 24 h, puis annulation automatique habituelle.
--  * payment_link_begin : réservée au serveur (fonction Edge order-pay) ; la clé secrète du lien remplace la connexion.
--  * trg_block_unpaid_progress : seule exception ajoutée, « annulée -> confirmée » pendant admin_create_payment_link.
-- Prérequis : paiement-recu-hors-site.sql. Idempotent. Retour : lien-de-paiement-retour.sql.
do $mig$
declare d text; a text;
begin
  d := pg_get_functiondef('ezial_private.trg_block_unpaid_progress()'::regprocedure);
  if position('ezial.reopen_order' in d) = 0 then
    a := 'or new.status = ''cancelled'' then return new; end if;';
    if position(a in d) = 0 then raise exception 'marqueur introuvable (trg_block_unpaid_progress)'; end if;
    execute replace(d, a, a || chr(10) || '  if old.status = ''cancelled'' and new.status = ''confirmed'' and coalesce(current_setting(''ezial.reopen_order'', true), '''') = ''on'' then return new; end if;');
  end if;
  d := pg_get_functiondef('public.track_order(text,text,text)'::regprocedure);
  if position('paymentDeadline' in d) = 0 then
    a := '''paymentRequired'', coalesce(o.payment_required, false),';
    if position(a in d) = 0 then raise exception 'marqueur introuvable (track_order)'; end if;
    execute replace(d, a, a || ' ''paymentDeadline'', case when v_by_key then o.payment_deadline end,');
  end if;
end $mig$;

create or replace function public.admin_create_payment_link(p_order_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare o public.orders; it record; v_deadline timestamptz := now() + interval '24 hours'; v_grace integer;
begin
  perform ezial_private.assert_admin();
  select * into o from public.orders where id = p_order_id for update;
  if o.id is null then raise exception 'Commande introuvable.' using errcode = 'P0001'; end if;
  if not o.payment_required or o.paid_processed_at is not null or o.payment_status in ('paid', 'refunded')
     or exists (select 1 from public.payment_transactions t where t.order_id = o.id and t.status = 'confirmed') then
    raise exception 'Cette commande est déjà payée.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.international_shipments s where s.order_id = o.id) then
    raise exception 'Commande Retrait GP : lien de paiement impossible ici.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.order_shop_cancellations c where c.order_id = o.id) then
    raise exception 'Une boutique a annulé cette commande : elle ne peut pas être rouverte.' using errcode = 'P0001';
  end if;
  if o.stock_released_at is not null then
    for it in select oi.variant_id, min(oi.product_name) as nom, sum(oi.quantity) as qty from public.order_items oi
               where oi.order_id = o.id and oi.variant_id is not null group by oi.variant_id order by oi.variant_id loop
      update public.product_variants set stock = stock - it.qty, updated_at = now() where id = it.variant_id and stock >= it.qty;
      if not found then raise exception 'Stock insuffisant : « % » a été vendu entre-temps.', it.nom using errcode = 'P0001'; end if;
    end loop;
  end if;
  perform ezial_private.link_missing_supplier_lines(o.id);
  select coalesce(payment_grace_minutes, 15) into v_grace from public.payment_settings where id;
  perform set_config('ezial.reopen_order', 'on', true);
  update public.orders set payment_status = 'pending', status = case when status = 'cancelled' then 'confirmed' else status end, payment_cancel_reason = null,
    stock_released_at = null, payment_deadline = v_deadline, payment_grace_until = v_deadline + make_interval(mins => v_grace), updated_at = now() where id = o.id;
  if o.status = 'cancelled' then
    update public.order_shops set status = 'confirmed', updated_at = now() where order_id = o.id and status = 'cancelled';
  end if;
  perform set_config('ezial.reopen_order', 'off', true);
  perform ezial_private.audit('admin', 'payment_link_created', 'order', o.id, jsonb_build_object('order_number', o.order_number, 'deadline', v_deadline, 'by', (select auth.uid())));
  return jsonb_build_object('orderNumber', o.order_number, 'trackingKey', ezial_private.ensure_tracking_key(o.id), 'deadline', v_deadline);
end $fn$;
revoke all on function public.admin_create_payment_link(uuid) from public, anon;
grant execute on function public.admin_create_payment_link(uuid) to authenticated;

-- Serveur seulement. Renvoie la tentative à ouvrir chez l'opérateur, ou « close » : une session Wave à fermer d'abord
-- (jamais deux moyens de paiement ouverts en même temps côté Wave ; un QR Orange remplacé reste surveillé).
create or replace function public.payment_link_begin(p_order_number text, p_key text, p_provider text) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare o public.orders; t public.payment_transactions; w public.payment_transactions;
begin
  if coalesce(p_key, '') !~ '^[0-9a-f]{64}$' or p_provider not in ('wave', 'orange_money') then raise exception 'Lien de paiement invalide.' using errcode = 'P0001'; end if;
  select ord.* into o from public.orders ord join ezial_private.order_tracking_keys k on k.order_id = ord.id
   where ord.order_number = upper(btrim(p_order_number)) and k.key = p_key for update of ord;
  if o.id is null then raise exception 'Lien de paiement invalide.' using errcode = 'P0001'; end if;
  if not ezial_private.hit_limit(o.id::text, 'lien_paiement', 30, 3600) then raise exception 'Trop d''essais. Réessayez dans une heure.' using errcode = 'P0001'; end if;
  if o.payment_status = 'paid' then raise exception 'Cette commande est déjà payée.' using errcode = 'P0001'; end if;
  if o.status = 'cancelled' or not o.payment_required or o.payment_deadline is null or o.payment_deadline < now() + interval '60 seconds' then
    raise exception 'Ce lien de paiement n''est plus valable. Écrivez à Ezial pour en recevoir un nouveau.' using errcode = 'P0001';
  end if;
  if p_provider = 'orange_money' then
    select * into w from public.payment_transactions x where x.order_id = o.id and x.provider = 'wave' and x.status in ('initiated', 'pending') and x.provider_reference is not null
       and coalesce(x.expires_at, now() + interval '1 minute') > now() limit 1;
    if w.id is not null then return jsonb_build_object('close', jsonb_build_object('id', w.id, 'reference', w.provider_reference)); end if;
  else
    update public.payment_transactions set status = 'superseded', superseded_at = now(), failure_reason = 'remplacée par Wave', updated_at = now()
     where order_id = o.id and provider = 'orange_money' and status in ('initiated', 'pending');
  end if;
  update public.orders set payment_method = p_provider where id = o.id and payment_method is distinct from p_provider;
  t := public.payments_create_transaction(o.id, p_provider, o.customer_id);
  return jsonb_build_object('orderNumber', o.order_number, 'deadline', o.payment_deadline, 'tx', jsonb_build_object('id', t.id, 'amount', t.amount, 'status', t.status,
    'checkoutUrl', t.checkout_url, 'checkoutData', t.checkout_data, 'expiresAt', t.expires_at));
end $fn$;
revoke all on function public.payment_link_begin(text, text, text) from public, anon, authenticated;
grant execute on function public.payment_link_begin(text, text, text) to service_role;
