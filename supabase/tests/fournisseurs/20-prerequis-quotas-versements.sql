-- Banc : objets de production (lus le 15 déc. 2026) nécessaires aux migrations quotas-produits-15-45.sql et
-- versements-automatiques-vendeurs.sql, absents du schéma simplifié. Définitions recopiées de la production
-- (seuls les retours chariot \r ont été retirés). Rejouable.
alter table public.products add column if not exists plan_unpublished_at timestamptz;
alter table public.products add column if not exists updated_at timestamptz default now();
alter table public.seller_subscriptions add column if not exists id uuid default gen_random_uuid();
alter table public.seller_subscriptions add column if not exists billing_period text;
alter table public.seller_subscriptions add column if not exists expiry_warned_at timestamptz;
alter table public.seller_subscriptions add column if not exists downgraded_at timestamptz;
alter table public.seller_subscriptions add column if not exists premium_paid_ever boolean not null default false;
alter table public.seller_subscriptions add column if not exists cancel_requested_at timestamptz;
alter table public.seller_subscriptions add column if not exists pro_started_at timestamptz;
alter table public.seller_subscriptions add column if not exists plan_chosen boolean;
alter table public.seller_subscriptions add column if not exists updated_at timestamptz default now();
alter table public.admin_notifications add column if not exists is_read boolean not null default false;
alter table public.admin_notifications add column if not exists shop_id uuid;
alter table public.admin_notifications add column if not exists message text;
create table if not exists public.premium_grants (
  id uuid primary key default gen_random_uuid(), shop_id uuid not null, granted_months integer, starts_at timestamptz,
  ends_at timestamptz not null, original_ends_at timestamptz, reason text, granted_by uuid, prior_pro_until timestamptz,
  status text not null default 'active', ended_at timestamptz, ended_by uuid, end_reason text, updated_at timestamptz default now());

CREATE OR REPLACE FUNCTION public.enforce_product_limit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_is_official boolean; v_is_pro boolean; v_limit integer; v_active_count integer;
begin
  if new.status = 'active' then new.plan_unpublished_at := null; end if;
  if new.status <> 'active' then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'active' then return new; end if;
  select is_official into v_is_official from public.shops where id = new.shop_id;
  if coalesce(v_is_official, false) then return new; end if;
  select (plan = 'pro' and pro_until is not null and pro_until > now()) into v_is_pro
    from public.seller_subscriptions where shop_id = new.shop_id;
  v_limit := case when coalesce(v_is_pro, false) then 30 else 10 end;
  select count(*) into v_active_count from public.products
   where shop_id = new.shop_id and status = 'active' and (tg_op = 'INSERT' or id <> new.id);
  if v_active_count >= v_limit then
    raise exception 'Limite de produits publiés atteinte (% maximum pour votre forfait actuel). Passez à Ezial Plus ou désactivez un autre produit pour en publier un nouveau.', v_limit;
  end if;
  return new;
end;
$function$;
drop trigger if exists trg_enforce_product_limit on public.products;
CREATE TRIGGER trg_enforce_product_limit BEFORE INSERT OR UPDATE OF status ON public.products FOR EACH ROW EXECUTE FUNCTION enforce_product_limit();

CREATE OR REPLACE FUNCTION ezial_private.unpublish_products_over_limit(p_shop_id uuid, p_limit integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_count integer;
begin
  with ranked as (
    select p.id,
           row_number() over (
             order by (select count(*) from public.order_items oi where oi.product_id = p.id) desc,
                      p.updated_at desc nulls last, p.created_at desc, p.id
           ) as rn
      from public.products p
     where p.shop_id = p_shop_id and p.status = 'active'
  )
  update public.products p
     set status = 'disabled', plan_unpublished_at = now()
    from ranked r
   where r.id = p.id and r.rn > p_limit;
  get diagnostics v_count = row_count;
  return v_count;
end;
$function$;

CREATE OR REPLACE FUNCTION public.choose_published_products(p_product_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_shop_id uuid; v_official boolean; v_is_pro boolean; v_limit integer;
  v_ids uuid[]; v_valid integer;
begin
  select s.id, coalesce(s.is_official, false) into v_shop_id, v_official
    from public.shops s where s.owner_id = (select auth.uid()) limit 1;
  if v_shop_id is null then
    raise exception 'Boutique introuvable.' using errcode = 'P0001';
  end if;

  v_ids := array(select distinct x from unnest(coalesce(p_product_ids, '{}'::uuid[])) as x where x is not null);

  select (ss.plan = 'pro' and ss.pro_until is not null and ss.pro_until > now()) into v_is_pro
    from public.seller_subscriptions ss where ss.shop_id = v_shop_id;
  v_limit := case when v_official then null when coalesce(v_is_pro, false) then 30 else 10 end;
  if v_limit is not null and cardinality(v_ids) > v_limit then
    raise exception 'Votre forfait permet % produits publiés au maximum.', v_limit using errcode = 'P0001';
  end if;

  select count(*) into v_valid from public.products p
   where p.id = any(v_ids) and p.shop_id = v_shop_id
     and p.status in ('active', 'disabled') and p.archived_at is null;
  if v_valid <> cardinality(v_ids) then
    raise exception 'Sélection invalide : choisissez uniquement vos produits publiés ou hors ligne.' using errcode = 'P0001';
  end if;

  -- D'abord hors ligne (libère les places), puis en ligne.
  update public.products p set status = 'disabled'
   where p.shop_id = v_shop_id and p.status = 'active' and not (p.id = any(v_ids));
  update public.products p set status = 'active'
   where p.shop_id = v_shop_id and p.status = 'disabled' and p.archived_at is null and p.id = any(v_ids);

  return jsonb_build_object('published', cardinality(v_ids));
end;
$function$;

CREATE OR REPLACE FUNCTION public.process_subscription_expirations()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_row record; v_unpublished integer; v_gift record; v_pay text;
begin
  -- abonnement-om : le rappel « 7 jours avant la fin » ouvre directement la page de paiement (bouton « Renouveler »).
  for v_gift in
    select g.id as grant_id, g.shop_id, g.ends_at, s.owner_id, s.name as shop_name, coalesce(s.is_official, false) as is_official,
           ss.pro_until, ss.billing_period
      from public.premium_grants g
      join public.shops s on s.id = g.shop_id
      left join public.seller_subscriptions ss on ss.shop_id = g.shop_id
     where g.status = 'active' and g.ends_at <= now()
  loop
    if v_gift.pro_until is not null and v_gift.pro_until > now() then
      update public.premium_grants set status = 'expired', ended_at = v_gift.ends_at, updated_at = now() where id = v_gift.grant_id;
      perform ezial_private.audit('system', 'premium_grant_expired', 'premium_grant', v_gift.grant_id,
        jsonb_build_object('shop_id', v_gift.shop_id, 'back_to_free', false, 'paid_subscription', v_gift.billing_period is not null));
    else
      update public.seller_subscriptions set plan = 'free', billing_period = null, expiry_warned_at = null, downgraded_at = now(), updated_at = now() where shop_id = v_gift.shop_id;
      v_unpublished := case when v_gift.is_official then 0 else ezial_private.unpublish_products_over_limit(v_gift.shop_id, 10) end;
      update public.premium_grants set status = 'expired', ended_at = v_gift.ends_at, updated_at = now() where id = v_gift.grant_id;
      perform ezial_private.audit('system', 'premium_grant_expired', 'premium_grant', v_gift.grant_id,
        jsonb_build_object('shop_id', v_gift.shop_id, 'back_to_free', true, 'unpublished', v_unpublished));
      if v_gift.owner_id is not null then
        perform public.notify_user(v_gift.owner_id, 'subscription_expired', 'Votre accès Ezial Plus offert est terminé',
          'Votre boutique "' || coalesce(v_gift.shop_name, '') || '" est repassée au forfait Free : 10 produits publiés maximum et commission de 10 % sur les nouvelles ventes. Aucun prélèvement n''a été effectué.'
            || case when v_unpublished > 0 then ' ' || v_unpublished || case when v_unpublished > 1 then ' produits ont été mis hors ligne' else ' produit a été mis hors ligne' end
                 || ' (rien n''est supprimé) : choisissez à tout moment lesquels garder en ligne, dans « Produits ».' else '' end
            || ' Vous pouvez vous abonner à Ezial Plus à tout moment.',
          case when v_unpublished > 0 then '/pro/seller/produits/selection' else '/pro/seller/abonnement' end,
          null, null, null, v_gift.shop_id);
      end if;
    end if;
  end loop;

  for v_row in
    select ss.id, ss.shop_id, ss.pro_until, ss.billing_period, s.owner_id, s.name as shop_name,
           exists (select 1 from public.premium_grants g where g.shop_id = ss.shop_id and g.status = 'active') as has_gift
      from public.seller_subscriptions ss join public.shops s on s.id = ss.shop_id
     where ss.plan = 'pro' and ss.pro_until is not null and ss.pro_until > now()
       and ss.pro_until <= now() + interval '7 days' and ss.expiry_warned_at is null and ss.cancel_requested_at is null
  loop
    v_pay := '/pro/seller/abonnement/paiement?periode=' || case when v_row.billing_period = 'annual' then 'annuel' else 'trimestriel' end;
    if v_row.has_gift and v_row.billing_period is null then
      perform public.notify_user(v_row.owner_id, 'subscription_expiring_soon', 'Votre accès Ezial Plus offert se termine bientôt',
        'Votre accès Ezial Plus offert pour "' || coalesce(v_row.shop_name, 'votre boutique') || '" se termine le '
          || to_char(v_row.pro_until, 'DD/MM/YYYY') || '. Ensuite, la boutique repasse à Ezial Free (10 produits publiés, commission de 10 %), sans aucun prélèvement. Abonnez-vous avec Orange Money pour conserver vos 30 produits et vos avantages.',
        v_pay, null, null, null, v_row.shop_id);
    elsif v_row.billing_period is null then
      perform public.notify_user(v_row.owner_id, 'subscription_expiring_soon', 'Votre essai Ezial Plus se termine bientôt',
        'Votre essai Ezial Plus pour "' || coalesce(v_row.shop_name, 'votre boutique') || '" se termine le '
          || to_char(v_row.pro_until, 'DD/MM/YYYY') || '. Abonnez-vous avec Orange Money (tous les 3 mois ou à l''année) pour conserver vos 30 produits et vos avantages. Sans abonnement, seuls 10 produits resteront en ligne.',
        v_pay, null, null, null, v_row.shop_id);
    else
      perform public.notify_user(v_row.owner_id, 'subscription_expiring_soon', 'Votre abonnement Ezial Plus expire bientôt',
        'Votre abonnement Ezial Plus ' || case v_row.billing_period when 'annual' then 'annuel' else 'trimestriel' end
          || ' pour "' || coalesce(v_row.shop_name, 'votre boutique') || '" expire le '
          || to_char(v_row.pro_until, 'DD/MM/YYYY') || '. Appuyez sur « Renouveler » pour payer avec Orange Money et conserver vos 30 produits et vos avantages. Aucun prélèvement automatique : sans paiement, l''abonnement n''est pas prolongé.',
        v_pay, null, null, null, v_row.shop_id);
    end if;
    update public.seller_subscriptions set expiry_warned_at = now() where id = v_row.id;
  end loop;

  for v_row in
    select ss.id, ss.shop_id, ss.pro_until, ss.premium_paid_ever, ss.billing_period, s.owner_id, s.name as shop_name,
           coalesce(s.is_official, false) as is_official
      from public.seller_subscriptions ss join public.shops s on s.id = ss.shop_id
     where ss.plan = 'pro' and ss.pro_until is not null and ss.pro_until <= now()
       and (ss.downgraded_at is null or ss.downgraded_at < ss.pro_until)
  loop
    v_unpublished := case when v_row.is_official then 0 else ezial_private.unpublish_products_over_limit(v_row.shop_id, 10) end;

    if v_row.premium_paid_ever then
      update public.seller_subscriptions set expiry_warned_at = null, downgraded_at = now(), updated_at = now() where id = v_row.id;
    else
      update public.seller_subscriptions set plan = 'free', expiry_warned_at = null, downgraded_at = now(), updated_at = now() where id = v_row.id;
    end if;

    -- abonnement-om : la boutique officielle (toujours Ezial Plus) n'est jamais prévenue d'un « retour au plan gratuit » après un test.
    if not v_row.is_official then
    perform public.notify_user(v_row.owner_id, 'subscription_expired',
      case when v_row.billing_period is null and not v_row.premium_paid_ever then 'Votre essai Ezial Plus est terminé' else 'Votre abonnement Ezial Plus a expiré' end,
      'Votre boutique "' || coalesce(v_row.shop_name, '') || '" est repassée au forfait Free : 10 produits publiés maximum et commission de 10 % sur les nouvelles ventes.'
        || case when v_unpublished > 0 then ' ' || v_unpublished || case when v_unpublished > 1 then ' produits ont été mis hors ligne' else ' produit a été mis hors ligne' end
             || ' (rien n''est supprimé) : choisissez à tout moment lesquels garder en ligne, dans « Produits ».' else '' end
        || ' Vous pouvez vous abonner à Ezial Plus à tout moment.',
      case when v_unpublished > 0 then '/pro/seller/produits/selection' else '/pro/seller/abonnement' end,
      null, null, null, v_row.shop_id);
    end if;
  end loop;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_grant_premium(p_shop_id uuid, p_months integer, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  sh public.shops; sub public.seller_subscriptions; g public.premium_grants;
  v_start timestamptz := greatest(now(), '2026-12-19 00:00:00+00'::timestamptz); v_end timestamptz; v_active_pro boolean; v_prior timestamptz; v_id uuid;
begin
  if not exists (select 1 from public.admins a where a.user_id = (select auth.uid())) then
    raise exception 'Accès refusé.' using errcode = 'P0001';
  end if;
  if p_months not in (3, 6) then raise exception 'Choisissez 3 ou 6 mois.' using errcode = 'P0001'; end if;
  select * into sh from public.shops where id = p_shop_id;
  if sh.id is null or sh.status = 'deleted' then raise exception 'Boutique introuvable.' using errcode = 'P0001'; end if;
  if coalesce(sh.is_official, false) then raise exception 'La boutique officielle Ezial est déjà toujours Ezial Plus.' using errcode = 'P0001'; end if;

  select * into sub from public.seller_subscriptions where shop_id = p_shop_id for update;
  select * into g from public.premium_grants where shop_id = p_shop_id and status = 'active';
  if g.id is not null then
    raise exception 'Un accès offert est déjà actif jusqu''au % : prolongez-le plutôt.', to_char(g.ends_at, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;
  if sub.id is not null and sub.plan = 'pro' and sub.pro_until is not null and sub.pro_until > now() and sub.billing_period is not null then
    raise exception 'Cette boutique a déjà un abonnement Ezial Plus payant valide jusqu''au % : il ne peut pas être remplacé. Offrez l''accès après cette date.', to_char(sub.pro_until, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;

  v_end := v_start + make_interval(months => p_months);
  v_active_pro := sub.id is not null and sub.plan = 'pro' and sub.pro_until is not null and sub.pro_until > now();
  v_prior := case when v_active_pro then sub.pro_until end;

  if sub.id is null then
    insert into public.seller_subscriptions (shop_id, plan, pro_until, pro_started_at, plan_chosen)
    values (p_shop_id, 'pro', v_end, v_start, true);
  else
    update public.seller_subscriptions
       set plan = 'pro', pro_until = greatest(v_end, coalesce(v_prior, v_end)),
           pro_started_at = case when v_active_pro then pro_started_at else v_start end,
           billing_period = null, expiry_warned_at = null, cancel_requested_at = null, plan_chosen = true, updated_at = now()
     where shop_id = p_shop_id;
  end if;

  insert into public.premium_grants (shop_id, granted_months, starts_at, ends_at, original_ends_at, reason, granted_by, prior_pro_until)
  values (p_shop_id, p_months, v_start, v_end, v_end, nullif(left(trim(p_reason), 300), ''), (select auth.uid()), v_prior)
  returning id into v_id;

  perform ezial_private.audit('admin', 'premium_grant_created', 'premium_grant', v_id,
    jsonb_build_object('shop_id', p_shop_id, 'months', p_months, 'starts_at', v_start, 'ends_at', v_end, 'reason', nullif(left(trim(p_reason), 300), ''), 'prior_pro_until', v_prior));
  if sh.owner_id is not null then
    perform public.notify_user(sh.owner_id, 'premium_grant_started', 'Ezial Plus offert',
      'Ezial vous offre l''accès Ezial Plus jusqu''au ' || to_char(v_end, 'DD/MM/YYYY') || ' : jusqu''à 30 produits publiés et commission de 8 %. Aucun paiement n''est demandé.',
      '/pro/seller/abonnement', null, null, null, p_shop_id);
  end if;
  return jsonb_build_object('grantId', v_id, 'startsAt', v_start, 'endsAt', v_end);
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_end_premium_grant(p_grant_id uuid, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare g public.premium_grants; sub public.seller_subscriptions; sh public.shops; v_keep boolean; v_unpublished integer := 0;
begin
  if not exists (select 1 from public.admins a where a.user_id = (select auth.uid())) then
    raise exception 'Accès refusé.' using errcode = 'P0001';
  end if;
  select * into g from public.premium_grants where id = p_grant_id for update;
  if g.id is null or g.status <> 'active' then raise exception 'Seul un accès offert encore actif peut être interrompu.' using errcode = 'P0001'; end if;
  select * into sub from public.seller_subscriptions where shop_id = g.shop_id for update;
  if sub.id is null or sub.billing_period is not null then
    raise exception 'Cette boutique a souscrit un abonnement payant : l''accès offert ne peut plus être interrompu. Il prendra fin le % sans effet sur son abonnement.', to_char(g.ends_at, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;
  select * into sh from public.shops where id = g.shop_id;

  v_keep := g.prior_pro_until is not null and g.prior_pro_until > now();
  update public.premium_grants set status = 'ended_early', ended_at = now(), ended_by = (select auth.uid()), end_reason = nullif(left(trim(p_reason), 300), ''), updated_at = now() where id = g.id;
  if v_keep then
    update public.seller_subscriptions set pro_until = g.prior_pro_until, expiry_warned_at = null, updated_at = now() where shop_id = g.shop_id;
  else
    update public.seller_subscriptions set plan = 'free', pro_until = now(), expiry_warned_at = null, downgraded_at = now(), updated_at = now() where shop_id = g.shop_id;
    v_unpublished := ezial_private.unpublish_products_over_limit(g.shop_id, 10);
  end if;

  perform ezial_private.audit('admin', 'premium_grant_ended', 'premium_grant', g.id,
    jsonb_build_object('shop_id', g.shop_id, 'back_to_free', not v_keep, 'unpublished', v_unpublished, 'reason', nullif(left(trim(p_reason), 300), '')));
  if sh.owner_id is not null then
    perform public.notify_user(sh.owner_id, 'premium_grant_ended', 'Accès Ezial Plus offert terminé',
      case when v_keep then 'Votre accès Ezial Plus offert a pris fin ; votre essai Ezial Plus en cours continue jusqu''à sa date de fin.'
           else 'Votre accès Ezial Plus offert a pris fin : votre boutique est repassée au forfait Free (10 produits publiés, commission de 10 % sur les nouvelles ventes).'
                || case when v_unpublished > 0 then ' ' || v_unpublished || case when v_unpublished > 1 then ' produits ont été mis hors ligne' else ' produit a été mis hors ligne' end || ' (rien n''est supprimé) : choisissez ceux à garder en ligne dans « Produits ».' else '' end
                || ' Aucun prélèvement n''a été effectué.' end,
      case when v_unpublished > 0 then '/pro/seller/produits/selection' else '/pro/seller/abonnement' end, null, null, null, g.shop_id);
  end if;
  return jsonb_build_object('status', 'ended_early', 'backToFree', not v_keep);
end;
$function$;

CREATE OR REPLACE FUNCTION public.request_seller_payout(p_shop_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_owner_id uuid;
  v_shop_name text;
  v_balance numeric;
begin
  select owner_id, name into v_owner_id, v_shop_name from public.shops where id = p_shop_id;
  if v_owner_id is null or v_owner_id <> auth.uid() then
    raise exception 'Accès refusé.';
  end if;

  select coalesce(sum(net_amount), 0) into v_balance
  from public.seller_transactions
  where shop_id = p_shop_id and type = 'sale' and status = 'available';

  if v_balance <= 0 then
    raise exception 'Aucun solde disponible à demander.';
  end if;

  perform public.notify_admins(
    'seller_payout_request',
    'Le vendeur ' || coalesce(v_shop_name, '') || ' demande le paiement de son solde disponible (' || v_balance || ' FCFA)',
    '/pro/admin/finances/' || p_shop_id,
    null, null, null, p_shop_id
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.record_seller_payout(p_shop_id uuid, p_amount integer)
 RETURNS seller_transactions
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_is_admin boolean;
  v_net integer;
  v_already_paid integer;
  v_remaining integer;
  v_row public.seller_transactions;
begin
  select exists (select 1 from public.admins a where a.user_id = auth.uid()) into v_is_admin;
  if not v_is_admin then
    raise exception 'Seuls les administrateurs peuvent enregistrer un versement.';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'Le montant du versement doit être positif.';
  end if;

  -- Net dû = ventes moins la commission enregistrée sur chaque commande au
  -- moment de la vente (10 % Free, 8 % Ezial Plus), jamais un taux fixe.
  select coalesce(round(sum(coalesce(os.net_amount, os.subtotal - os.commission_amount))), 0)::integer
  into v_net
  from public.order_shops os
  where os.shop_id = p_shop_id;

  select coalesce(sum(st.net_amount), 0) into v_already_paid
  from public.seller_transactions st
  where st.shop_id = p_shop_id and st.type = 'payout' and st.status = 'paid';

  v_remaining := v_net - v_already_paid;

  if p_amount > v_remaining then
    raise exception 'Le montant dépasse le solde restant dû à la boutique (% FCFA).', v_remaining;
  end if;

  insert into public.seller_transactions (shop_id, type, gross_amount, commission_amount, net_amount, status)
  values (p_shop_id, 'payout', 0, 0, p_amount, 'paid')
  returning * into v_row;

  return v_row;
end;
$function$;

-- Production : enregistrement du résultat d'un versement automatique (absent du banc). Seule la branche
-- « succeeded » est exercée ici (les autres appellent notify_admins à 7 arguments, absente du banc).
CREATE OR REPLACE FUNCTION public.payouts_record_result(p_payout_id uuid, p_outcome text, p_provider_reference text DEFAULT NULL::text, p_error text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare p public.seller_payouts; v_owner uuid;
begin
  if p_outcome not in ('succeeded', 'failed', 'unknown', 'blocked', 'retry') then raise exception 'Résultat invalide.'; end if;
  select * into p from public.seller_payouts where id = p_payout_id for update;
  if p.id is null then return 'not_found'; end if;
  if p.status in ('succeeded', 'failed', 'cancelled') then return p.status; end if;   -- résultat définitif déjà enregistré

  if p_outcome = 'succeeded' then
    update public.seller_payouts set status = 'succeeded', completed_at = now(), updated_at = now(),
      provider_reference = coalesce(p_provider_reference, provider_reference), last_error = null where id = p.id;
    update public.seller_transactions set status = 'paid' where payout_id = p.id and type = 'sale';
    insert into public.seller_transactions (shop_id, type, gross_amount, commission_amount, net_amount, status, payout_id)
    values (p.shop_id, 'payout', 0, 0, p.amount, 'paid', p.id);
    perform ezial_private.audit('service', 'payout_succeeded', 'seller_payout', p.id, jsonb_build_object('amount', p.amount, 'provider', p.provider));
    perform ezial_private.emit_event('payout.completed', p.id, null, jsonb_build_object('shop_id', p.shop_id, 'amount', p.amount));
    select owner_id into v_owner from public.shops where id = p.shop_id;
    perform public.notify_user(v_owner, 'payout_completed', 'Versement effectué',
      'Un versement de ' || p.amount || ' FCFA a été envoyé sur votre compte ' || case p.provider when 'wave' then 'Wave' else 'Orange Money' end || '.',
      '/pro/seller/finances', null, null, null, p.shop_id);
    return 'succeeded';
  end if;
  raise exception 'Banc : seule la branche succeeded est recopiée.';
end;
$function$;
