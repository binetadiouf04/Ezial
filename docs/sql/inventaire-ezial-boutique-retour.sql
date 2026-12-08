-- Retour arrière de inventaire-ezial-boutique.sql. Refusé si des prix d'achat ont été saisis (ils seraient perdus).
begin;
do $$
declare n integer := 0;
begin
  if to_regclass('public.product_purchase_costs') is not null then
    execute 'select count(*) from public.product_purchase_costs' into n;
  end if;
  if n > 0 then raise exception 'Retour arrière refusé : % prix d''achat saisis seraient perdus.', n; end if;
end $$;
drop function if exists public.admin_set_purchase_cost(uuid, integer);
drop function if exists public.admin_inventory();
drop table if exists public.product_purchase_costs;
commit;
