-- Retour arrière de tendances-point-de-depart.sql.
-- Rétablit product_popularity() telle qu'en production avant le 15 déc. 2026 et retire
-- les nouvelles fonctions. La table des interactions n'est supprimée que si elle est vide
-- (ne jamais perdre de données réelles) ; sinon elle est conservée, sans effet.
-- Idempotent.

create or replace function public.product_popularity()
returns table(product_id uuid, popularity_rank integer)
language sql
stable
security definer
set search_path = ''
as $$
  with fav as (
    select f.product_id, count(*)::numeric as n
      from public.favorites f
     group by f.product_id
  ),
  sold as (
    select oi.product_id, sum(oi.quantity)::numeric as n
      from public.order_items oi
      join public.order_shops os on os.id = oi.order_shop_id
     where oi.created_at > now() - interval '90 days'
       and coalesce(os.status, '') <> 'cancelled'
     group by oi.product_id
  ),
  scored as (
    select p.id as product_id,
           coalesce(fav.n, 0) * 2 + coalesce(sold.n, 0) * 3 as score,
           p.created_at
      from public.products p
      left join fav on fav.product_id = p.id
      left join sold on sold.product_id = p.id
     where p.status = 'active'
       and (fav.n is not null or sold.n is not null)
  )
  select s.product_id, (row_number() over (order by s.score desc, s.created_at desc))::integer as popularity_rank
    from scored s
   order by popularity_rank
   limit 300;
$$;
revoke all on function public.product_popularity() from public;
grant execute on function public.product_popularity() to anon, authenticated;

drop function if exists public.admin_reset_trending();
drop function if exists public.record_product_interaction(uuid, text);
drop function if exists ezial_private.is_internal_account(uuid);

do $$
declare v_has boolean := false;
begin
  if to_regclass('public.product_interactions') is not null then
    execute 'select exists (select 1 from public.product_interactions)' into v_has;
    if v_has then
      raise notice 'Table product_interactions conservée : elle contient des interactions réelles.';
    else
      execute 'drop table public.product_interactions';
    end if;
  end if;
end $$;
drop table if exists public.trending_settings;
