-- Ezial Admin › Inventaire Ezial Boutique (demande de la personne, 8 déc. 2026) : toujours à jour, lu directement en base.
-- Mêmes informations que le tableau « Inventaire Ezial Boutique » : référence, produit, catégorie, prix de base, prix promo,
-- état de la promotion, prix de vente actuel, fournisseur, prix d'achat, bénéfice net par unité, marge, stock, ventes,
-- bénéfice réalisé.
--  * Prix d'achat d'un produit avec fournisseur = prix fournisseur (supplier_product_costs), modifiable seulement dans
--    Fournisseurs (il sert à payer le fournisseur) : jamais modifié ici.
--  * Prix d'achat des autres produits d'Ezial Boutique (stock acheté) : nouvelle table product_purchase_costs, saisie ici.
--  * Ventes = unités des commandes non annulées. Réservé aux administrateurs (pas au rôle opérations).
-- Retour : inventaire-ezial-boutique-retour.sql.
begin;

create table if not exists public.product_purchase_costs (
  product_id uuid primary key references public.products(id) on delete cascade,
  unit_cost integer not null check (unit_cost > 0 and unit_cost <= 100000000),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.product_purchase_costs enable row level security;
revoke all on table public.product_purchase_costs from public, anon, authenticated;

create or replace function public.admin_inventory() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform ezial_private.assert_admin();
  return coalesce((select jsonb_agg(row_to_json(x)::jsonb order by x.category, x.name) from (
    select p.id, p.reference, p.name, p.category, p.status, p.base_price as "basePrice",
           case when p.is_promo then p.promo_price end as "promoPrice",
           case when not coalesce(p.is_promo, false) or p.promo_price is null then 'none'
                when p.promo_start is not null and p.promo_start > now() then 'scheduled'
                when p.promo_end is not null and p.promo_end < now() then 'ended'
                else 'active' end as "promoState",
           p.promo_start as "promoStart", p.promo_end as "promoEnd",
           sup.names as supplier,
           sup.cost as "supplierCost",
           ppc.unit_cost as "ownCost",
           (select coalesce(sum(v.stock), 0) from public.product_variants v where v.product_id = p.id)::numeric as stock,
           (select coalesce(sum(oi.quantity), 0) from public.order_items oi join public.orders o on o.id = oi.order_id
             where oi.product_id = p.id and o.status <> 'cancelled')::numeric as sold
      from public.products p
      join public.shops s on s.id = p.shop_id and coalesce(s.is_official, false)
      left join lateral (
        select string_agg(distinct coalesce(su.name, ps.supplier), ', ') as names,
               (select c.unit_cost from public.supplier_product_costs c where c.product_id = p.id and c.variant_id is null) as cost
          from public.product_suppliers ps left join public.suppliers su on su.id = ps.supplier_id
         where ps.product_id = p.id) sup on true
      left join public.product_purchase_costs ppc on ppc.product_id = p.id
     where p.archived_at is null) x), '[]'::jsonb);
end; $$;
revoke all on function public.admin_inventory() from public, anon;
grant execute on function public.admin_inventory() to authenticated;

create or replace function public.admin_set_purchase_cost(p_product_id uuid, p_unit_cost integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform ezial_private.assert_admin();
  if not exists (select 1 from public.products p join public.shops s on s.id = p.shop_id
                  where p.id = p_product_id and coalesce(s.is_official, false) and p.archived_at is null) then
    raise exception 'Produit introuvable dans Ezial Boutique.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.product_suppliers ps where ps.product_id = p_product_id) then
    raise exception 'Ce produit a un fournisseur : son prix d''achat se modifie dans Fournisseurs.' using errcode = 'P0001';
  end if;
  if p_unit_cost is null then
    delete from public.product_purchase_costs where product_id = p_product_id;
  elsif p_unit_cost <= 0 or p_unit_cost > 100000000 then
    raise exception 'Prix d''achat invalide.' using errcode = 'P0001';
  else
    insert into public.product_purchase_costs (product_id, unit_cost, updated_at, updated_by)
    values (p_product_id, p_unit_cost, now(), (select auth.uid()))
    on conflict (product_id) do update set unit_cost = excluded.unit_cost, updated_at = now(), updated_by = excluded.updated_by;
  end if;
  return jsonb_build_object('productId', p_product_id, 'unitCost', p_unit_cost);
end; $$;
revoke all on function public.admin_set_purchase_cost(uuid, integer) from public, anon;
grant execute on function public.admin_set_purchase_cost(uuid, integer) to authenticated;

commit;
