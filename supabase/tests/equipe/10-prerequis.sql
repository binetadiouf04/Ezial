-- Éléments de production absents du banc « fournisseurs » (repris de la production le 25 déc. 2026).
create schema if not exists storage;
create table if not exists storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
grant usage on schema storage to authenticated; grant all on storage.objects to authenticated;
alter table public.profiles add column if not exists email text;
alter table public.products add column if not exists sale_mode text, add column if not exists archived_at timestamptz;
alter table public.product_images add column if not exists media_type text, add column if not exists thumbnail_storage_path text, add column if not exists original_storage_path text, add column if not exists branding_overlay jsonb;
alter table public.order_claims add column if not exists photo_paths text[], add column if not exists shop_id uuid, add column if not exists order_id uuid, add column if not exists seller_response text, add column if not exists seller_responded_at timestamptz, add column if not exists updated_at timestamptz, add column if not exists status text;
alter table public.order_claim_events add column if not exists claim_id uuid, add column if not exists old_status text, add column if not exists new_status text, add column if not exists note text, add column if not exists changed_by uuid, add column if not exists changed_by_role text;
alter table public.products enable row level security; alter table public.product_variants enable row level security; alter table public.product_images enable row level security;
alter table public.order_claims enable row level security; alter table public.order_claim_events enable row level security;
grant select, insert, update, delete on public.products, public.product_variants, public.product_images to authenticated;
grant select on public.order_claims, public.order_claim_events, public.product_suppliers, public.seller_transactions, public.orders, public.order_shops, public.order_items to authenticated;
drop policy if exists banc_products_owner on public.products;
create policy banc_products_owner on public.products for all to authenticated using (exists (select 1 from public.shops s where s.id = shop_id and s.owner_id = (select auth.uid())));
create or replace function public.seller_respond_to_claim(p_claim_id uuid, p_response text) returns void language plpgsql security definer set search_path to 'public' as $function$
begin
  if not exists (
    select 1 from public.order_claims c
    join public.shops s on s.id = c.shop_id
    where c.id = p_claim_id and s.owner_id = auth.uid()
  ) then
    raise exception 'claim_not_found_or_not_owned';
  end if;
  update public.order_claims set seller_response = p_response, seller_responded_at = now(), updated_at = now() where id = p_claim_id;
end; $function$;
create or replace function public.seller_delete_or_archive_product(p_product_id uuid) returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare v_shop_id uuid;
begin
  select shop_id into v_shop_id from public.products where id = p_product_id;
  if v_shop_id is null then raise exception 'Produit introuvable.'; end if;
  if not exists (select 1 from public.shops where id = v_shop_id and owner_id = auth.uid()) then
    raise exception 'Non autorisé.';
  end if;
  return jsonb_build_object('archived', true);
end; $function$;
alter table public.order_shop_cancellations add column if not exists order_shop_id uuid unique, add column if not exists cancelled_by uuid, add column if not exists note text,
  add column if not exists order_was_paid boolean not null default false, add column if not exists stock_released_at timestamptz, add column if not exists stop_removed boolean not null default false,
  add column if not exists mission_cancelled boolean not null default false;
