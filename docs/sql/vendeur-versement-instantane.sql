-- ============================================================================
-- Vendeurs : VERSEMENT INSTANTANÉ dès que le vendeur marque la commande « prête » (demande du 3 déc. 2026).
--
-- 1. La part devient versable dès « prête », en LIVRAISON (status 'ready') comme en RETRAIT (status 'ready_for_pickup'),
--    toujours à condition que : le paiement du client soit confirmé, aucune réclamation ne soit ouverte, la part ne soit pas annulée.
-- 2. Fréquence de versement « instant » : un versement PAR COMMANDE (part de boutique), préparé tout de suite, sans regroupement
--    quotidien et sans attendre la fin d'un autre versement de la même boutique. Un échec est retenté le lendemain (clé du jour).
-- 3. Envoi immédiat : dès qu'une part devient versable, la fonction payouts-dispatch est appelée (pg_net) ; la tâche planifiée
--    (toutes les 15 min) reste le filet de sécurité. Rien ne part si payment_settings.payouts_enabled est éteint.
-- Plafond, numéro validé, confirmation par Orange, rapprochement : inchangés (fonctions Edge et payouts_claim_batch).
-- Retour arrière : vendeur-versement-instantane-retour.sql. Une seule transaction.
-- ============================================================================
begin;

-- 1. Versable dès « prête » (livraison et retrait) -----------------------------------------------------------------
do $patch$
declare v_def text; v_new text;
  v_old text := 'v_ok := v_paid and (v_delivered or (os.fulfillment_type = ''delivery'' and os.status = ''ready'')) and not v_claim_open;';
  v_repl text := E'-- Versement instantané : versable dès « prête », livraison ou retrait (vendeur-versement-instantane.sql).\n  v_ok := v_paid and (v_delivered or os.status in (''ready'', ''ready_for_pickup'')) and not v_claim_open;';
begin
  v_def := replace(pg_get_functiondef('ezial_private.refresh_order_shop_eligibility(uuid)'::regprocedure), E'\r', '');
  if position('vendeur-versement-instantane' in v_def) > 0 then return; end if;   -- déjà appliquée
  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then
    raise exception 'refresh_order_shop_eligibility a changé : repère introuvable (exactement une fois). Rien n''a été modifié.';
  end if;
  v_new := replace(v_def, v_old, v_repl);
  execute v_new;
end $patch$;

-- 2. Fréquence « instant » ---------------------------------------------------------------------------------------------
alter table public.payment_settings drop constraint if exists payment_settings_payout_frequency_check;
alter table public.payment_settings add constraint payment_settings_payout_frequency_check check (payout_frequency in ('daily', 'weekly', 'instant'));

create or replace function public.payouts_prepare_due()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  s public.payment_settings; v record; v_payout uuid; v_count integer := 0; v_key text; v_instant boolean;
begin
  select * into s from public.payment_settings where id;
  if not s.payouts_enabled then return 0; end if;
  if s.payout_frequency = 'weekly' and extract(isodow from now() at time zone 'Africa/Dakar') <> s.payout_weekday then return 0; end if;
  v_instant := s.payout_frequency = 'instant';
  v_key := case when s.payout_frequency = 'weekly' then to_char(now() at time zone 'Africa/Dakar', 'IYYY-IW') else to_char(now() at time zone 'Africa/Dakar', 'YYYY-MM-DD') end;

  for v in
    with due as (
      select st.id, st.shop_id, st.order_shop_id, st.net_amount, ezial_private.payout_provider_for_sale(st.shop_id, o.id) as target
        from public.seller_transactions st
        join public.order_shops os on os.id = st.order_shop_id
        join public.orders o on o.id = os.order_id
       where st.type = 'sale' and st.status = 'available' and st.payout_id is null
         and o.payment_status = 'paid'
         and exists (select 1 from public.payment_transactions pt where pt.order_id = o.id and pt.status = 'confirmed')
    )
    select d.shop_id, d.target as provider, pm.id as method_id, pm.phone,
           case when v_instant then d.order_shop_id end as order_shop_id, sum(d.net_amount)::integer as amount
      from due d
      join public.seller_payout_methods pm on pm.shop_id = d.shop_id and pm.provider = d.target and pm.status = 'approved'
     where d.target is not null
       -- Nouveau numéro de ce fournisseur en vérification : versements suspendus.
       and not exists (select 1 from public.seller_payout_methods pend where pend.shop_id = d.shop_id and pend.provider = d.target and pend.status = 'pending_review')
       -- Regroupement (quotidien / hebdomadaire) : un seul versement en cours par boutique. Instantané : un versement par commande.
       and (v_instant or not exists (select 1 from public.seller_payouts p where p.shop_id = d.shop_id and p.provider = d.target and p.status in ('scheduled', 'processing', 'unknown', 'blocked')))
     group by d.shop_id, d.target, pm.id, pm.phone, case when v_instant then d.order_shop_id end
    having sum(d.net_amount) > 0
  loop
    insert into public.seller_payouts (shop_id, payout_method_id, provider, recipient_phone, amount, idempotency_key)
    values (v.shop_id, v.method_id, v.provider, v.phone, v.amount,
            case when v_instant then 'payout_os_' || v.order_shop_id || '_' || v.provider || '_' || v_key
                 else 'payout_' || v.shop_id || '_' || v.provider || '_' || v_key end)
    on conflict (idempotency_key) do nothing
    returning id into v_payout;
    if v_payout is not null then
      update public.seller_transactions st set payout_id = v_payout
        from public.order_shops os, public.orders o
       where st.shop_id = v.shop_id and st.type = 'sale' and st.status = 'available' and st.payout_id is null
         and os.id = st.order_shop_id and o.id = os.order_id and o.payment_status = 'paid'
         and (not v_instant or st.order_shop_id = v.order_shop_id)
         and ezial_private.payout_provider_for_sale(st.shop_id, o.id) = v.provider;
      update public.seller_payouts p set amount = (select sum(net_amount)::integer from public.seller_transactions where payout_id = v_payout)
       where p.id = v_payout;
      perform ezial_private.audit('system', 'payout_scheduled', 'seller_payout', v_payout,
        jsonb_build_object('shop_id', v.shop_id, 'provider', v.provider, 'amount', v.amount, 'order_shop_id', v.order_shop_id));
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end;
$$;
revoke all on function public.payouts_prepare_due() from public, anon, authenticated;

-- 3. Envoi immédiat dès qu'une part devient versable -------------------------------------------------------------------
create or replace function ezial_private.trg_dispatch_instant_payouts()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from new_rows n where n.type = 'sale' and n.status = 'available' and n.payout_id is null)
     and exists (select 1 from public.payment_settings s where s.id and s.payouts_enabled and s.payout_frequency = 'instant') then
    begin
      -- Appel asynchrone (pg_net, après validation de la transaction) ; en cas d'échec, la tâche planifiée prend le relais.
      perform net.http_post(
        url := 'https://lkqezdrdbogtborgjvlw.supabase.co/functions/v1/payouts-dispatch',
        headers := jsonb_build_object('Content-Type', 'application/json',
          'x-webhook-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'payments_reconcile_secret')),
        body := '{}'::jsonb, timeout_milliseconds := 60000);
    exception when others then
      null;
    end;
  end if;
  return null;
end; $$;
revoke all on function ezial_private.trg_dispatch_instant_payouts() from public, anon, authenticated;

drop trigger if exists trg_z_dispatch_instant_payouts on public.seller_transactions;
create trigger trg_z_dispatch_instant_payouts after update on public.seller_transactions
  referencing new table as new_rows for each statement execute function ezial_private.trg_dispatch_instant_payouts();

-- 4. Réglage : versement instantané -----------------------------------------------------------------------------------------
update public.payment_settings set payout_frequency = 'instant', updated_at = now() where id;

commit;

-- Contrôles (chaque ligne « ok » à true) :
select 'versable dès « prête » (livraison et retrait)' as controle,
       position('vendeur-versement-instantane' in pg_get_functiondef('ezial_private.refresh_order_shop_eligibility(uuid)'::regprocedure)) > 0 as ok
union all select 'fréquence instantanée', (select payout_frequency = 'instant' from public.payment_settings where id)
union all select 'envoi immédiat branché', exists (select 1 from pg_trigger where tgname = 'trg_z_dispatch_instant_payouts');
