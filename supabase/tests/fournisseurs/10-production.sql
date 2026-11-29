-- État de production (29 nov. 2026) de product_suppliers et de public_product_suppliers, tel que relu dans la base réelle.
-- Données FICTIVES : les variantes de casse reproduisent le cas réel (« Dg Fashion » / « DG Fashion »).
create table public.product_suppliers (
  product_id uuid primary key references public.products(id) on delete cascade,
  supplier text not null, updated_at timestamptz not null default now(),
  constraint product_suppliers_supplier_name_check check (
    char_length(supplier) between 2 and 80 and supplier = btrim(supplier) and position('@' in supplier) = 0
    and supplier !~* '(https?:|www\.)' and char_length(regexp_replace(supplier, '[^0-9]', '', 'g')) < 7));
alter table public.product_suppliers enable row level security;
create policy product_suppliers_select on public.product_suppliers for select using (
  exists (select 1 from public.products p join public.shops s on s.id = p.shop_id where p.id = product_suppliers.product_id and s.is_official and s.owner_id = auth.uid())
  or exists (select 1 from public.profiles where profiles.id = auth.uid() and profiles.role = 'admin') or exists (select 1 from public.admins where admins.user_id = auth.uid()));
create policy product_suppliers_insert on public.product_suppliers for insert with check (
  exists (select 1 from public.products p join public.shops s on s.id = p.shop_id where p.id = product_suppliers.product_id and s.is_official and s.owner_id = auth.uid()));
create policy product_suppliers_update on public.product_suppliers for update using (
  exists (select 1 from public.products p join public.shops s on s.id = p.shop_id where p.id = product_suppliers.product_id and s.is_official and s.owner_id = auth.uid()));
create policy product_suppliers_delete on public.product_suppliers for delete using (
  exists (select 1 from public.products p join public.shops s on s.id = p.shop_id where p.id = product_suppliers.product_id and s.is_official and s.owner_id = auth.uid()));
create or replace function public.public_product_suppliers(p_product_ids uuid[] default null) returns table (product_id uuid, supplier text)
language sql stable security definer set search_path = '' as $$
  select ps.product_id, ps.supplier from public.product_suppliers ps join public.products pr on pr.id = ps.product_id and pr.status = 'active'
   join public.shops s on s.id = pr.shop_id and s.status = 'active' and s.is_official where p_product_ids is null or ps.product_id = any (p_product_ids);
$$;
grant execute on function public.public_product_suppliers(uuid[]) to anon, authenticated;
-- Boutique officielle de test : « Boutique Un » (propriétaire d1). Produits d'un fournisseur de plus : variantes de casse.
update public.shops set is_official = true where id = '00000000-0000-4000-8000-0000000000b1';
insert into public.products (id, shop_id, name, reference, base_price) values
  ('00000000-0000-4000-8000-0000000000e3', '00000000-0000-4000-8000-0000000000b1', 'Chemise', 'T-3', 15000),
  ('00000000-0000-4000-8000-0000000000e4', '00000000-0000-4000-8000-0000000000b1', 'Pantalon', 'T-4', 12000);
insert into public.product_variants (id, product_id, stock, attributes) values
  ('00000000-0000-4000-8000-0000000000f3', '00000000-0000-4000-8000-0000000000e3', 10, '{"Taille":"M"}'),
  ('00000000-0000-4000-8000-0000000000f4', '00000000-0000-4000-8000-0000000000e3', 10, '{"Taille":"L"}'),
  ('00000000-0000-4000-8000-0000000000f5', '00000000-0000-4000-8000-0000000000e4', 10, '{}');
insert into public.product_suppliers (product_id, supplier) values
  ('00000000-0000-4000-8000-0000000000e1', 'Dg Fashion'), ('00000000-0000-4000-8000-0000000000e3', 'DG Fashion'),
  ('00000000-0000-4000-8000-0000000000e4', 'Diwaanu wakana');

-- Aide de scénario : message d'erreur attendu, ou 'aucune erreur'.
create function tests.err(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'aucune erreur'; exception when others then return sqlerrm; end $$;
