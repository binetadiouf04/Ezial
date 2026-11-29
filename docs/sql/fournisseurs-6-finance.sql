-- ============================================================================
-- Fournisseurs — phase 6 : SUIVI FINANCIER des commandes avec fournisseurs (lecture et saisie réservées à l'administration)
--
-- Chiffre d'affaires, coûts d'achat, versements, restant dû, remboursements, marges brute et nette, par période et par commande.
-- Aucune valeur inventée : les frais de paiement et les coûts logistiques réels n'existent pas dans le système ; l'administration les saisit
-- (order_finance_entries). Tant qu'ils ne sont pas saisis, la marge nette est signalée « partielle ». Sans double comptage :
--   * chiffre d'affaires produits = lignes de commande des articles issus d'un fournisseur (order_items.line_total) ;
--   * frais de livraison facturés = orders.delivery_fee, comptés une fois par commande, présentés à part ;
--   * coût d'achat = prix fournisseur figé (order_supplier_lines.line_cost) ;
--   * les versements aux vendeurs partenaires (seller_payouts) ne sont jamais mélangés.
-- Marge brute = chiffre d'affaires produits − coût d'achat ; marge nette = marge brute + frais de livraison facturés − coûts logistiques saisis
-- − frais de paiement saisis − remboursements fournisseurs non récupérés (ne compte que les commandes dont le client a payé).
-- Prérequis : fournisseurs-1 à 5. Retour arrière : fournisseurs-6-finance-retour.sql.
-- ============================================================================
begin;

do $$
begin
  if to_regclass('public.supplier_payouts') is null then
    raise exception 'fournisseurs-5-versements.sql doit être exécuté avant : rien n''a été modifié.';
  end if;
end $$;

create table if not exists public.order_finance_entries (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  kind text not null check (kind in ('payment_fee', 'logistics_cost')),
  amount integer not null check (amount >= 0),
  note text check (note is null or char_length(note) <= 200),
  created_by uuid,
  created_at timestamptz not null default now()
);
create index if not exists order_finance_entries_order_idx on public.order_finance_entries (order_id);
alter table public.order_finance_entries enable row level security;
revoke all on public.order_finance_entries from anon, authenticated;
grant select on public.order_finance_entries to authenticated;
grant all on public.order_finance_entries to service_role;
drop policy if exists order_finance_entries_admin_select on public.order_finance_entries;
create policy order_finance_entries_admin_select on public.order_finance_entries for select to authenticated
  using (exists (select 1 from public.admins a where a.user_id = (select auth.uid())) or exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin' and not coalesce(p.is_suspended, false)));

create or replace function public.admin_add_order_finance_entry(p_order_id uuid, p_kind text, p_amount integer, p_note text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform ezial_private.assert_admin();
  if not exists (select 1 from public.orders where id = p_order_id) then raise exception 'Commande introuvable.' using errcode = 'P0001'; end if;
  insert into public.order_finance_entries (order_id, kind, amount, note, created_by) values (p_order_id, p_kind, p_amount, left(p_note, 200), (select auth.uid())) returning id into v_id;
  return v_id;
end; $$;

create or replace function public.admin_delete_order_finance_entry(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform ezial_private.assert_admin();
  delete from public.order_finance_entries where id = p_id;
end; $$;

-- Détail par commande (une ligne par commande contenant au moins un article de fournisseur).
create or replace function ezial_private.supplier_finance_rows(p_from timestamptz, p_to timestamptz) returns table (
  order_id uuid, order_number text, created_at timestamptz, paid boolean, product_revenue bigint, delivery_fee bigint, purchase_cost bigint, cost_missing boolean,
  supplier_paid bigint, supplier_due bigint, payment_fees bigint, logistics_costs bigint, supplier_refunds bigint)
language sql stable security definer set search_path = '' as $$
  select o.id, o.order_number::text, o.created_at, (o.payment_status = 'paid'),
         coalesce((select sum(oi.line_total) from public.order_items oi where oi.order_id = o.id and exists (select 1 from public.order_supplier_lines l where l.order_item_id = oi.id)), 0)::bigint,
         coalesce(o.delivery_fee, 0)::bigint,
         coalesce((select sum(l.line_cost) from public.order_supplier_lines l where l.order_id = o.id), 0)::bigint,
         exists (select 1 from public.order_supplier_lines l where l.order_id = o.id and (l.cost_missing or l.line_cost is null)),
         coalesce((select sum(p.amount) from public.supplier_payouts p where p.order_id = o.id and p.status = 'paid'), 0)::bigint,
         coalesce((select sum(p.amount) from public.supplier_payouts p where p.order_id = o.id and p.status in ('pending_authorization', 'authorized', 'processing', 'uncertain')), 0)::bigint,
         coalesce((select sum(f.amount) from public.order_finance_entries f where f.order_id = o.id and f.kind = 'payment_fee'), 0)::bigint,
         coalesce((select sum(f.amount) from public.order_finance_entries f where f.order_id = o.id and f.kind = 'logistics_cost'), 0)::bigint,
         coalesce((select sum(i.amount) from public.supplier_incidents i where i.order_id = o.id and i.refund_status = 'refunded'), 0)::bigint
    from public.orders o
   where exists (select 1 from public.order_supplier_lines l where l.order_id = o.id)
     and (p_from is null or o.created_at >= p_from) and (p_to is null or o.created_at < p_to)
$$;
revoke all on function ezial_private.supplier_finance_rows(timestamptz, timestamptz) from public, anon, authenticated;

create or replace function public.admin_supplier_finance(p_from timestamptz default null, p_to timestamptz default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_rows jsonb; v_tot jsonb;
begin
  perform ezial_private.assert_admin();
  select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at desc), '[]'::jsonb) into v_rows from ezial_private.supplier_finance_rows(p_from, p_to) r;
  select jsonb_build_object(
    'orders', count(*),
    'paidOrders', count(*) filter (where r.paid),
    -- Seules les commandes payées par le client comptent dans les chiffres financiers.
    'productRevenue', coalesce(sum(r.product_revenue) filter (where r.paid), 0),
    'deliveryFeesBilled', coalesce(sum(r.delivery_fee) filter (where r.paid), 0),
    'purchaseCosts', coalesce(sum(r.purchase_cost) filter (where r.paid), 0),
    'supplierPaid', coalesce(sum(r.supplier_paid), 0),
    'supplierRemaining', coalesce(sum(greatest(r.purchase_cost - r.supplier_paid, 0)) filter (where r.paid), 0),
    'supplierPendingPayouts', coalesce(sum(r.supplier_due), 0),
    'paymentFeesEntered', coalesce(sum(r.payment_fees) filter (where r.paid), 0),
    'logisticsCostsEntered', coalesce(sum(r.logistics_costs) filter (where r.paid), 0),
    'supplierRefunds', coalesce(sum(r.supplier_refunds), 0),
    'grossMargin', coalesce(sum(r.product_revenue - r.purchase_cost) filter (where r.paid), 0),
    'netMargin', coalesce(sum(r.product_revenue - r.purchase_cost + r.delivery_fee - r.logistics_costs - r.payment_fees - r.supplier_refunds) filter (where r.paid), 0),
    'ordersWithMissingCost', count(*) filter (where r.cost_missing),
    'ordersWithoutLogisticsCost', count(*) filter (where r.paid and r.logistics_costs = 0),
    'ordersWithoutPaymentFee', count(*) filter (where r.paid and r.payment_fees = 0),
    'netMarginIsPartial', coalesce(bool_or(r.paid and (r.logistics_costs = 0 or r.payment_fees = 0 or r.cost_missing)), false)
  ) into v_tot from ezial_private.supplier_finance_rows(p_from, p_to) r;
  return jsonb_build_object('totals', v_tot, 'orders', v_rows);
end; $$;

revoke all on function public.admin_add_order_finance_entry(uuid, text, integer, text), public.admin_delete_order_finance_entry(uuid), public.admin_supplier_finance(timestamptz, timestamptz) from public, anon;
grant execute on function public.admin_add_order_finance_entry(uuid, text, integer, text), public.admin_delete_order_finance_entry(uuid), public.admin_supplier_finance(timestamptz, timestamptz) to authenticated;

commit;

-- Vérification (4 lignes « ok » à true) :
select 'table des saisies' as controle, to_regclass('public.order_finance_entries') is not null as ok
union all select 'anon sans accès', not has_table_privilege('anon', 'public.order_finance_entries', 'select') and not has_function_privilege('anon', 'public.admin_supplier_finance(timestamptz, timestamptz)', 'execute')
union all select 'lecture connectée', has_function_privilege('authenticated', 'public.admin_supplier_finance(timestamptz, timestamptz)', 'execute')
union all select 'détail interne fermé', not has_function_privilege('authenticated', 'ezial_private.supplier_finance_rows(timestamptz, timestamptz)', 'execute');
