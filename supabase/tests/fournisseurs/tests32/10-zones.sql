-- Zones des livreurs (docs/sql/livreurs-zones.sql).
insert into auth.users (id) values ('00000000-0000-4000-8000-0000000000ae'), ('00000000-0000-4000-8000-0000000000af') on conflict do nothing;
insert into public.profiles (id, role) values ('00000000-0000-4000-8000-0000000000ae', 'driver'), ('00000000-0000-4000-8000-0000000000af', 'driver') on conflict (id) do update set role = 'driver';
do $$
declare dc uuid := '00000000-0000-4000-8000-0000000000ae'; dt uuid := '00000000-0000-4000-8000-0000000000af';
  cust uuid := '00000000-0000-4000-8000-0000000000c1'; o_centre uuid; o_ban uuid; n int;
begin
  -- Découpage
  perform tests.check(ezial_private.dakar_zone(14.6700, -17.4370) = 'centre', 'Zone : Plateau = Dakar Centre');
  perform tests.check(ezial_private.dakar_zone(14.7580, -17.3920) = 'centre', 'Zone : Pikine = Dakar Centre (choix de la personne)');
  perform tests.check(ezial_private.dakar_zone(14.7480, -17.3830) = 'centre', 'Zone : Thiaroye = Dakar Centre');
  perform tests.check(ezial_private.dakar_zone(14.7640, -17.4420) = 'centre', 'Zone : Parcelles Assainies = Dakar Centre');
  perform tests.check(ezial_private.dakar_zone(14.7790, -17.3950) = 'banlieue', 'Zone : Guédiawaye = Banlieue');
  perform tests.check(ezial_private.dakar_zone(14.7830, -17.3110) = 'banlieue', 'Zone : Keur Massar = Banlieue');
  perform tests.check(ezial_private.dakar_zone(14.7160, -17.2730) = 'banlieue', 'Zone : Rufisque = Banlieue');
  perform tests.check(ezial_private.dakar_zone(null, null) is null, 'Zone : adresse sans coordonnées = inconnue');

  update public.profiles set delivery_zone = 'centre' where id = dc;
  update public.profiles set delivery_zone = 'all' where id = dt;
  perform tests.check(public.driver_zone_allows(dc, 14.67, -17.437) and not public.driver_zone_allows(dc, 14.783, -17.311), 'Livreur Centre : Plateau oui, Keur Massar non');
  perform tests.check(public.driver_zone_allows(dt, 14.783, -17.311) and public.driver_zone_allows(dt, 14.67, -17.437), 'Livreur Tout Dakar : voit tout');
  perform tests.check(public.driver_zone_allows(dc, null, null), 'Adresse sans coordonnées : visible par tous');

  -- Règle d'accès des missions disponibles : filtrée par zone (RLS non active dans ce banc, on vérifie la règle elle-même).
  perform tests.check((select qual from pg_policies where tablename = 'delivery_missions' and policyname = 'Drivers can view available or own missions') like '%driver_zone_allows%',
    'Missions disponibles : la règle d''accès filtre par zone');
end $$;
