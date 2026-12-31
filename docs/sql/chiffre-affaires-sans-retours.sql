-- Chiffre d'affaires sans les retours (demande de la personne, 31 déc. 2026).
-- Appliquée en production le 31 déc. 2026, avec son accord.
-- Le tableau de bord comptait encore les commandes livrées puis retournées et remboursées (118, 127, 128 : 38 916 FCFA).
-- Règle : on enlève l'argent réellement rendu (remboursements « manual » payés). Les annulations d'une boutique
-- (« shop_cancellation ») ne sont PAS enlevées ici : elles réduisent déjà orders.total_amount, ce serait déduire deux fois.
-- Une commande retournée ET remboursée ne compte plus dans les commandes, produits, articles et commissions ;
-- ce que la cliente n'a pas récupéré (frais de livraison gardés) reste dans le chiffre d'affaires.
-- Lecture seule : aucune commande, aucun paiement ni versement n'est modifié. Retour : chiffre-affaires-sans-retours-retour.sql.

create or replace function ezial_private.order_refund_state(p_order uuid, out refunded integer, out returned boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select x.amount, x.amount > 0 and exists (select 1 from public.order_returns r where r.order_id = p_order)
    from (select coalesce(sum(c.amount), 0)::integer as amount from public.customer_refunds c
           where c.order_id = p_order and c.source = 'manual' and c.status = 'paid') x;
$$;
revoke all on function ezial_private.order_refund_state(uuid) from public, anon, authenticated;

create or replace function public.admin_sales_stats(p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_tz constant text := 'Africa/Dakar';
  v_to timestamptz := least(coalesce(p_to, now()), now() + interval '1 day');
  v_from timestamptz;
  v_span interval;
  v_bucket text;
  v_result jsonb;
begin
  if not exists (select 1 from public.admins a where a.user_id = (select auth.uid())) then
    raise exception 'Action réservée aux administrateurs.' using errcode = '42501';
  end if;

  -- Sans date de début : depuis la première commande.
  v_from := coalesce(p_from, (select min(o.created_at) from public.orders o), v_to - interval '30 days');
  if v_from >= v_to then
    raise exception 'Période invalide.' using errcode = 'P0001';
  end if;
  v_span := v_to - v_from;
  v_bucket := case
    when v_span <= interval '31 days' then 'day'
    when v_span <= interval '190 days' then 'week'
    else 'month'
  end;

  with o as (
    select ord.id, ord.created_at, ord.delivery_fee, ord.discount_amount, r.refunded, r.returned,
           greatest(ord.total_amount - r.refunded, 0) as kept_amount
      from public.orders ord
      cross join lateral ezial_private.order_refund_state(ord.id) r
     where ord.created_at >= v_from and ord.created_at < v_to
       and ord.status is distinct from 'cancelled' and not (ord.payment_required and ord.paid_processed_at is null)
  ),
  os as (
    select s.id, s.order_id, s.shop_id, s.subtotal, s.commission_amount, o.created_at
      from public.order_shops s
      join o on o.id = s.order_id
     where s.status is distinct from 'cancelled' and not o.returned
  ),
  -- Période précédente, de même durée, pour les variations.
  po as (
    select ord.id, r.returned, greatest(ord.total_amount - r.refunded, 0) as kept_amount
      from public.orders ord
      cross join lateral ezial_private.order_refund_state(ord.id) r
     where ord.created_at >= v_from - v_span and ord.created_at < v_from
       and ord.status is distinct from 'cancelled' and not (ord.payment_required and ord.paid_processed_at is null)
  ),
  pos as (
    select s.subtotal, s.commission_amount
      from public.order_shops s
      join po on po.id = s.order_id
     where s.status is distinct from 'cancelled' and not po.returned
  ),
  buckets as (
    select g as bucket_start
      from generate_series(
             date_trunc(v_bucket, v_from at time zone v_tz),
             date_trunc(v_bucket, (v_to - interval '1 microsecond') at time zone v_tz),
             ('1 ' || v_bucket)::interval) g
  ),
  o_by as (
    select date_trunc(v_bucket, o.created_at at time zone v_tz) as b,
           count(*) filter (where not o.returned) as orders, coalesce(sum(o.kept_amount), 0) as revenue
      from o group by 1
  ),
  os_by as (
    select date_trunc(v_bucket, os.created_at at time zone v_tz) as b,
           coalesce(sum(os.subtotal), 0) as product_sales,
           coalesce(sum(os.commission_amount), 0) as commission
      from os group by 1
  ),
  top_products as (
    select oi.product_id,
           max(oi.product_name) as name,
           max(sh.name) as shop_name,
           sum(oi.quantity) as quantity,
           coalesce(sum(oi.line_total), 0) as revenue
      from public.order_items oi
      join os on os.id = oi.order_shop_id
      left join public.shops sh on sh.id = os.shop_id
     group by oi.product_id
     order by revenue desc, quantity desc, name
     limit 8
  ),
  top_shops as (
    select os.shop_id,
           max(sh.name) as name,
           bool_or(coalesce(sh.is_official, false)) as is_official,
           count(distinct os.order_id) as orders,
           coalesce(sum(os.subtotal), 0) as product_sales,
           coalesce(sum(os.commission_amount), 0) as commission
      from os
      left join public.shops sh on sh.id = os.shop_id
     group by os.shop_id
     order by product_sales desc, orders desc, name
     limit 8
  )
  select jsonb_build_object(
    'from', v_from,
    'to', v_to,
    'bucket', v_bucket,
    'totals', jsonb_build_object(
      'orders', (select count(*) from o where not returned),
      'revenue', (select coalesce(sum(kept_amount), 0) from o),
      'refunded', (select coalesce(sum(refunded), 0) from o),
      'returned_orders', (select count(*) from o where returned),
      'product_sales', (select coalesce(sum(subtotal), 0) from os),
      'commission', (select coalesce(sum(commission_amount), 0) from os),
      'delivery_fees', (select coalesce(sum(case when returned then least(delivery_fee, kept_amount) else delivery_fee end), 0) from o),
      'discounts', (select coalesce(sum(discount_amount), 0) from o where not returned),
      'items_sold', (select coalesce(sum(oi.quantity), 0) from public.order_items oi join os on os.id = oi.order_shop_id),
      'cancelled_orders', (select count(*) from public.orders c
                            where c.created_at >= v_from and c.created_at < v_to and c.status = 'cancelled' and not (c.payment_required and c.paid_processed_at is null))
    ),
    'previous', jsonb_build_object(
      'orders', (select count(*) from po where not returned),
      'revenue', (select coalesce(sum(kept_amount), 0) from po),
      'product_sales', (select coalesce(sum(subtotal), 0) from pos),
      'commission', (select coalesce(sum(commission_amount), 0) from pos)
    ),
    'catalog', jsonb_build_object(
      'active_shops', (select count(*) from public.shops s where s.status = 'active'),
      'active_products', (select count(*) from public.products p
                            join public.shops s on s.id = p.shop_id
                           where p.status = 'active' and s.status = 'active')
    ),
    'series', coalesce((
      select jsonb_agg(jsonb_build_object(
               'date', to_char(b.bucket_start, 'YYYY-MM-DD'),
               'orders', coalesce(ob.orders, 0),
               'revenue', coalesce(ob.revenue, 0),
               'product_sales', coalesce(sb.product_sales, 0),
               'commission', coalesce(sb.commission, 0)) order by b.bucket_start)
        from buckets b
        left join o_by ob on ob.b = b.bucket_start
        left join os_by sb on sb.b = b.bucket_start), '[]'::jsonb),
    'top_products', coalesce((
      select jsonb_agg(jsonb_build_object(
               'product_id', t.product_id, 'name', t.name, 'shop_name', t.shop_name,
               'quantity', t.quantity, 'revenue', t.revenue)
             order by t.revenue desc, t.quantity desc, t.name)
        from top_products t), '[]'::jsonb),
    'top_shops', coalesce((
      select jsonb_agg(jsonb_build_object(
               'shop_id', t.shop_id, 'name', t.name, 'is_official', t.is_official,
               'orders', t.orders, 'product_sales', t.product_sales, 'commission', t.commission)
             order by t.product_sales desc, t.orders desc, t.name)
        from top_shops t), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$function$;
