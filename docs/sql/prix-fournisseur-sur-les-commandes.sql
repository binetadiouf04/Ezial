-- Prix fournisseur visible sur les commandes (demande du 29 déc. 2026). Lecture seule. Appliquée en production le 29 déc. 2026.
-- Retour : drop function public.order_supplier_prices(uuid[]);

drop function if exists public.order_supplier_prices(uuid[]);
create function public.order_supplier_prices(p_ids uuid[])
returns table(order_item_id uuid, order_id uuid, order_shop_id uuid, supplier_name text, unit_cost integer, line_cost integer, paid boolean)
language sql stable security definer set search_path to '' as $f$
  -- Prix fournisseur de chaque article (p_ids : commandes, ou parts de boutique d'une commande) : propriétaire d'Ezial Boutique
  -- et administration seulement. Personne d'autre (ni équipe, ni livreur, ni cliente).
  select l.order_item_id, l.order_id, i.order_shop_id, l.supplier_name, l.unit_cost, l.line_cost,
         exists (select 1 from public.supplier_payouts p where p.order_id = l.order_id and p.supplier_id = l.supplier_id and p.status = 'paid')
    from public.order_supplier_lines l
    join public.order_items i on i.id = l.order_item_id
    join public.shops s on s.id = i.shop_id
   where (l.order_id = any (p_ids) or i.order_shop_id = any (p_ids))
     and (ezial_private.is_supplier_admin((select auth.uid())) or (s.is_official and s.owner_id = (select auth.uid())));
$f$;
revoke all on function public.order_supplier_prices(uuid[]) from public, anon;
grant execute on function public.order_supplier_prices(uuid[]) to authenticated;
