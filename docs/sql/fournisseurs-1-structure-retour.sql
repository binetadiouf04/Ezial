-- Retour arrière de fournisseurs-1-structure.sql. Refusé s'il existe déjà une copie de coût de commande (historique financier).
begin;
do $$
declare n bigint;
begin
  if to_regclass('public.order_supplier_lines') is not null then
    execute 'select count(*) from public.order_supplier_lines' into n;
    if n > 0 then
      raise exception 'Retour arrière refusé : des commandes ont une copie du coût fournisseur. Rien n''a été modifié.';
    end if;
  end if;
end $$;
drop trigger if exists z_order_items_supplier_snapshot on public.order_items;
drop function if exists ezial_private.trg_order_items_supplier_snapshot();
drop table if exists public.order_supplier_lines;
drop function if exists ezial_private.trg_order_supplier_lines_frozen();
drop function if exists public.admin_supplier_order_lines(uuid, integer);
drop function if exists public.admin_supplier_products(uuid);
drop function if exists public.get_product_supplier_costs(uuid);
drop function if exists public.set_product_supplier_cost(uuid, uuid, integer);
drop function if exists public.set_product_supplier(uuid, uuid);
drop function if exists public.create_supplier_stub(text);
drop function if exists public.supplier_choices();
drop trigger if exists a_product_suppliers_link on public.product_suppliers;
drop function if exists ezial_private.trg_product_suppliers_link();
alter table public.product_suppliers drop column if exists supplier_id;
drop table if exists public.supplier_product_costs;
drop table if exists public.suppliers;
drop function if exists ezial_private.trg_suppliers_touch();
drop function if exists ezial_private.can_manage_supplier_product(uuid, uuid);
drop function if exists ezial_private.is_supplier_admin(uuid);
commit;
