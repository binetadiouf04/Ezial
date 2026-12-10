-- Ezial — contact des vendeuses et état de leurs informations de paiement,
-- pour Ezial Admin (liste et fiche des boutiques).
-- Une seule fonction en lecture, réservée aux administrateurs
-- (ezial_private.assert_admin, docs/sql/fournisseurs-3-demandes.sql).
-- Renvoie seulement : téléphone de la boutique, téléphone et e-mail du compte
-- vendeur, « paiement renseigné » (compte de versement validé), demande en
-- attente, et les moyens validés MASQUÉS (ex. « Wave ···· 4567 ») : jamais le
-- numéro complet d'un compte de versement.
-- Aucune table modifiée, aucune donnée supprimée. Rejouable, une transaction.
-- Retour arrière : docs/sql/admin-vendeuses-contact-retour.sql
begin;

create or replace function public.admin_seller_contacts()
returns table (
  shop_id uuid,
  shop_phone text,
  owner_phone text,
  owner_email text,
  payout_ok boolean,
  payout_pending boolean,
  payout_methods text
)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform ezial_private.assert_admin();
  return query
  select
    s.id,
    nullif(trim(s.phone), ''),
    nullif(trim(p.phone), ''),
    coalesce(nullif(trim(p.email), ''), nullif(trim(u.email::text), '')),
    exists (select 1 from public.seller_payout_methods m where m.shop_id = s.id and m.status = 'approved'),
    exists (select 1 from public.seller_payout_methods m where m.shop_id = s.id and m.status = 'pending_review'),
    (select string_agg(
        case m.provider when 'wave' then 'Wave' when 'orange_money' then 'Orange Money' else m.provider end
          || ' ···· ' || right(regexp_replace(m.phone, '\D', '', 'g'), 4),
        ', ' order by m.provider)
       from public.seller_payout_methods m
      where m.shop_id = s.id and m.status = 'approved')
  from public.shops s
  left join public.profiles p on p.id = s.owner_id
  left join auth.users u on u.id = s.owner_id
  where s.status is distinct from 'deleted';
end;
$$;

revoke all on function public.admin_seller_contacts() from public, anon;
grant execute on function public.admin_seller_contacts() to authenticated;

commit;
