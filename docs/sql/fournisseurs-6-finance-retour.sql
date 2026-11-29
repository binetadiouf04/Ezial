-- Retour arrière de fournisseurs-6-finance.sql. Refusé si des frais de paiement ou coûts logistiques ont été saisis (données à conserver).
begin;
do $$
declare n integer := 0;
begin
  if to_regclass('public.order_finance_entries') is not null then
    execute 'select count(*) from public.order_finance_entries' into n;
    if n > 0 then raise exception 'Retour arrière refusé : des saisies financières existent (rien n''a été modifié).'; end if;
  end if;
end $$;
drop function if exists public.admin_supplier_finance(timestamptz, timestamptz);
drop function if exists public.admin_add_order_finance_entry(uuid, text, integer, text);
drop function if exists public.admin_delete_order_finance_entry(uuid);
drop function if exists ezial_private.supplier_finance_rows(timestamptz, timestamptz);
drop table if exists public.order_finance_entries;
commit;
