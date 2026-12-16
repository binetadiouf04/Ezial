-- Retour arrière de canada-retrait-courriel.sql : fonctions d'origine, garde-fou retiré, réglages d'origine des villes et
-- des points du Canada (pickup_on_arrival, enabled) tels que relevés à la première exécution. Les commandes passées ne
-- sont jamais modifiées. Relançable.
begin;
drop trigger if exists intl_shipments_canada_sans_point on public.international_shipments;
drop function if exists ezial_private.trg_intl_shipments_canada_sans_point();
do $$
declare d text;
begin
  if to_regclass('ezial_private.canada_v1_sauvegarde') is not null then
    for d in select def from ezial_private.canada_v1_sauvegarde order by name loop execute d; end loop;
  end if;
  if to_regclass('ezial_private.canada_v1_donnees') is not null then
    update public.intl_cities ci set pickup_on_arrival = x.value, updated_at = now()
      from ezial_private.canada_v1_donnees x where x.kind = 'city' and x.id = ci.id and ci.pickup_on_arrival is distinct from x.value;
    update public.intl_pickup_points pp set enabled = x.value, updated_at = now()
      from ezial_private.canada_v1_donnees x where x.kind = 'point' and x.id = pp.id and pp.enabled is distinct from x.value;
  end if;
end $$;
drop table if exists ezial_private.canada_v1_sauvegarde;
drop table if exists ezial_private.canada_v1_donnees;

select 'commande rétablie' as controle, position('country_code = ''CA''' in pg_get_functiondef('public.create_international_order(jsonb)'::regprocedure)) = 0 as ok
union all select 'e-mail rétabli', position('country_code = ''FR''' in pg_get_functiondef('ezial_private.intl_enqueue_arrival_email(uuid)'::regprocedure)) = 0
union all select 'arrivée rétablie', position('withoutEmail' in pg_get_functiondef('public.admin_intl_set_arrival(uuid[],text,text,text)'::regprocedure)) = 0
union all select 'garde-fou retiré', not exists (select 1 from pg_trigger where tgname = 'intl_shipments_canada_sans_point');
commit;
