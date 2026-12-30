-- Livreur : téléphone de chaque boutique à collecter, comme pour les fournisseurs (demande de la personne, 30 déc. 2026).
-- Seulement pour la mission qui lui est attribuée et tant qu'elle n'est ni livrée ni annulée. Numéro de la boutique, sinon du compte vendeur.
create or replace function public.driver_mission_shop_phones(p_mission_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid());
begin
  if v_uid is null or not exists (select 1 from public.delivery_missions m where m.id = p_mission_id and m.driver_id = v_uid and m.status not in ('delivered', 'cancelled')) then
    raise exception 'Accès refusé.' using errcode = 'P0001';
  end if;
  return coalesce((select jsonb_object_agg(s.id, coalesce(nullif(btrim(s.phone), ''), nullif(btrim(p.phone), '')))
      filter (where coalesce(nullif(btrim(s.phone), ''), nullif(btrim(p.phone), '')) is not null)
    from public.delivery_stops ds join public.shops s on s.id = ds.shop_id left join public.profiles p on p.id = s.owner_id
   where ds.mission_id = p_mission_id), '{}'::jsonb);
end $$;
revoke all on function public.driver_mission_shop_phones(uuid) from public, anon;
grant execute on function public.driver_mission_shop_phones(uuid) to authenticated;
