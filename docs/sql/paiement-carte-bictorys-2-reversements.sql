-- ============================================================================
-- Paiement par carte (Bictorys) — fonds encaissés mais pas encore reversés par Bictorys : JAMAIS de la trésorerie disponible.
--
-- Les paiements carte confirmés restent chez Bictorys jusqu'au reversement sur le compte d'Ezial. Ils ne sont comptés dans
-- aucun solde disponible : les versements aux vendeurs, fournisseurs et les remboursements automatiques ne partent que du
-- solde RÉEL des comptes Wave / Orange Money (getBalance), jamais d'un montant calculé.
-- Ajouts (rien d'autre n'est modifié) :
--   * card_settlements : reversements Bictorys REÇUS, saisis par l'administration (montant, date, référence) ;
--   * admin_record_card_settlement ;
--   * admin_card_payment_overview : bloc « funds » = encaissé, frais (réels, sinon estimés), reçu, en attente (non disponible).
-- Retour arrière : paiement-carte-bictorys-2-reversements-retour.sql. Une seule transaction.
-- ============================================================================
begin;

create table if not exists public.card_settlements (
  id uuid primary key default gen_random_uuid(),
  amount integer not null check (amount > 0),
  received_on date not null,
  reference text not null check (char_length(btrim(reference)) between 1 and 120),
  created_at timestamptz not null default now(),
  created_by uuid
);
alter table public.card_settlements enable row level security;
drop policy if exists card_settlements_admin_select on public.card_settlements;
create policy card_settlements_admin_select on public.card_settlements for select to authenticated
  using (exists (select 1 from public.admins a where a.user_id = (select auth.uid())));
revoke all on public.card_settlements from anon, authenticated;
grant select on public.card_settlements to authenticated;

create or replace function public.admin_record_card_settlement(p_amount integer, p_received_on date, p_reference text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform ezial_private.assert_admin();
  if p_amount is null or p_amount <= 0 or p_amount > 100000000 then raise exception 'Montant invalide.' using errcode = 'P0001'; end if;
  if p_received_on is null or p_received_on > current_date or p_received_on < date '2026-01-01' then raise exception 'Date de réception invalide.' using errcode = 'P0001'; end if;
  if nullif(btrim(coalesce(p_reference, '')), '') is null then raise exception 'La référence du reversement est obligatoire.' using errcode = 'P0001'; end if;
  if exists (select 1 from public.card_settlements s where lower(s.reference) = lower(btrim(p_reference))) then
    raise exception 'Ce reversement est déjà enregistré.' using errcode = 'P0001';
  end if;
  insert into public.card_settlements (amount, received_on, reference, created_by)
  values (p_amount, p_received_on, left(btrim(p_reference), 120), (select auth.uid())) returning id into v_id;
  perform ezial_private.audit('admin', 'card_settlement_recorded', 'card_settlement', v_id, jsonb_build_object('amount', p_amount, 'received_on', p_received_on));
  return v_id;
end; $$;
revoke all on function public.admin_record_card_settlement(integer, date, text) from public, anon;
grant execute on function public.admin_record_card_settlement(integer, date, text) to authenticated;

-- Fonds carte : encaissé (paiements confirmés, doubles paiements compris : l'argent est chez Bictorys), frais réels ou estimés,
-- reversements reçus, reste chez Bictorys (jamais négatif). « available » est toujours 0 : rien n'est disponible avant reversement.
create or replace function ezial_private.card_funds()
returns jsonb language sql stable security definer set search_path = '' as $$
  with s as (select * from public.card_payment_settings where id),
  paid as (
    select t.amount, t.provider_fee,
           case when t.provider_fee is not null then t.provider_fee
                when (select fee_percent from s) is null and (select fee_fixed_fcfa from s) is null then 0
                else ceil(t.amount * coalesce((select fee_percent from s), 0) / 100.0)::integer + coalesce((select fee_fixed_fcfa from s), 0) end as fee
      from public.payment_transactions t where t.provider = 'card' and t.status in ('confirmed', 'duplicate')),
  agg as (select coalesce(sum(amount), 0)::bigint as collected, coalesce(sum(fee), 0)::bigint as fees,
                 count(*) filter (where provider_fee is null) as estimated_count from paid),
  settled as (select coalesce(sum(amount), 0)::bigint as settled from public.card_settlements)
  select jsonb_build_object(
    'collected', agg.collected, 'fees', agg.fees, 'feesEstimatedCount', agg.estimated_count, 'settled', settled.settled,
    'pendingSettlement', greatest(agg.collected - agg.fees - settled.settled, 0), 'available', 0)
    from agg, settled;
$$;
revoke all on function ezial_private.card_funds() from public, anon, authenticated;

do $patch$
declare v_def text;
  v_old text := '''apiError'', s.api_error, ''apiCheckedAt'', s.api_checked_at, ''updatedAt'', s.updated_at,';
  v_new text := '''apiError'', s.api_error, ''apiCheckedAt'', s.api_checked_at, ''updatedAt'', s.updated_at, ''funds'', ezial_private.card_funds(),
    ''settlements'', coalesce((select jsonb_agg(jsonb_build_object(''id'', c.id, ''amount'', c.amount, ''receivedOn'', c.received_on, ''reference'', c.reference) order by c.received_on desc, c.created_at desc)
                              from (select * from public.card_settlements order by received_on desc, created_at desc limit 50) c), ''[]''::jsonb),';
begin
  v_def := pg_get_functiondef('public.admin_card_payment_overview()'::regprocedure);
  if position('ezial_private.card_funds()' in v_def) > 0 then return; end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then
    raise exception 'admin_card_payment_overview a changé : repère introuvable. Rien n''a été modifié.';
  end if;
  execute replace(v_def, v_old, v_new);
end $patch$;

commit;

-- Contrôles (chaque ligne « ok » à true) :
select 'carte toujours éteinte' as controle, not enabled as ok from public.card_payment_settings
union all select 'fonds carte jamais disponibles', (ezial_private.card_funds()->>'available')::int = 0
union all select 'aperçu Admin avec les fonds', position('card_funds' in pg_get_functiondef('public.admin_card_payment_overview()'::regprocedure)) > 0
union all select 'anon sans accès', not has_function_privilege('anon', 'public.admin_record_card_settlement(integer,date,text)', 'execute');
