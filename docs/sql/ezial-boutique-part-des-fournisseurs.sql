-- Ezial Boutique : séparer l'argent des fournisseurs de celui d'Ezial dans Finances (demande du 29 déc. 2026). Lecture seule.
-- Appliquée en production le 29 déc. 2026. Retour : drop function public.official_shop_supplier_shares();

create or replace function public.official_shop_supplier_shares()
returns table(order_id uuid, order_number text, supplier_name text, amount integer, paid boolean, cost_missing boolean)
language sql stable security definer set search_path to '' as $f$
  -- Ezial Boutique seulement, et seulement pour sa propriétaire : ce qui revient à chaque fournisseur, commande par commande (commandes payées).
  select o.id, o.order_number::text, l.supplier_name, coalesce(sum(l.line_cost), 0)::integer,
         exists (select 1 from public.supplier_payouts p where p.order_id = o.id and p.supplier_id = l.supplier_id and p.status = 'paid'),
         bool_or(l.cost_missing or l.line_cost is null)
    from public.order_supplier_lines l
    join public.order_items i on i.id = l.order_item_id
    join public.orders o on o.id = l.order_id
    join public.shops s on s.id = i.shop_id
   where s.is_official and s.owner_id = (select auth.uid()) and o.payment_status = 'paid' and o.status <> 'cancelled'
   group by o.id, o.order_number, l.supplier_id, l.supplier_name;
$f$;
revoke all on function public.official_shop_supplier_shares() from public, anon;
grant execute on function public.official_shop_supplier_shares() to authenticated;

-- Total net (même demande) : codes et offres payés par Ezial. Retour : drop function public.official_shop_promo_costs();
create or replace function public.official_shop_promo_costs()
returns table(order_id uuid, amount integer)
language sql stable security definer set search_path to '' as $f$
  -- Ezial Boutique, propriétaire seulement : codes et offres retirés du prix des articles et payés par Ezial (commandes payées, hors livraison).
  select o.id, greatest(0, o.promo_discount - coalesce((select sum(r.seller_funded) from public.promotion_redemptions r where r.order_id = o.id and r.status = 'counted'), 0))::integer
    from public.orders o
   where o.payment_status = 'paid' and o.status <> 'cancelled' and coalesce(o.promo_discount, 0) > 0
     and exists (select 1 from public.order_shops os join public.shops s on s.id = os.shop_id where os.order_id = o.id and s.is_official and s.owner_id = (select auth.uid()));
$f$;
revoke all on function public.official_shop_promo_costs() from public, anon;
grant execute on function public.official_shop_promo_costs() to authenticated;
