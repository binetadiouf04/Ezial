-- Administration : compteur d'utilisateurs et d'inscriptions (lecture seule, réservée aux administrateurs).
-- Comptes = auth.users (hors compte interne de la boutique officielle) ; rôle = profiles.role ; « non confirmés » = e-mail
-- pas encore validé (comptes à adresse interne des livreurs exclus).
-- Idempotent. Retour : admin-inscriptions-retour.sql.
create or replace function public.admin_user_counts()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_out jsonb;
begin
  if not exists (select 1 from public.admins a where a.user_id = auth.uid()) then
    raise exception 'Action réservée aux administrateurs.' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'total', count(*),
    'customers', count(*) filter (where p.role = 'customer'),
    'sellers', count(*) filter (where p.role = 'seller'),
    'drivers', count(*) filter (where p.role = 'driver'),
    'unconfirmed', count(*) filter (where u.email_confirmed_at is null and u.email is not null and u.email not like '%@%.internal'),
    'today', count(*) filter (where u.created_at >= date_trunc('day', now() at time zone 'Africa/Dakar') at time zone 'Africa/Dakar'),
    'days7', count(*) filter (where u.created_at >= now() - interval '7 days'),
    'days30', count(*) filter (where u.created_at >= now() - interval '30 days'),
    'newCustomers7', count(*) filter (where p.role = 'customer' and u.created_at >= now() - interval '7 days'),
    'newSellers7', count(*) filter (where p.role = 'seller' and u.created_at >= now() - interval '7 days')
  ) into v_out
  from auth.users u left join public.profiles p on p.id = u.id
  where not exists (select 1 from public.shops s where s.owner_id = u.id and s.is_official);
  return v_out;
end $$;
revoke all on function public.admin_user_counts() from public, anon;
grant execute on function public.admin_user_counts() to authenticated;
