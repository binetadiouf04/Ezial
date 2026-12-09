-- Retour arrière de international-8-envoi-poste.sql. Refusé si une expédition par la Poste existe.
begin;
do $$
declare n integer := 0; v_def text;
begin
  if exists (select 1 from information_schema.columns where table_name = 'international_shipments' and column_name = 'post_forwarding') then
    execute 'select count(*) from public.international_shipments where post_forwarding' into n;
  end if;
  if n > 0 then raise exception 'Retour arrière refusé : % expédition(s) par la Poste existent.', n; end if;
  if to_regclass('ezial_private.intl_v8_sauvegarde') is not null then
    select def into v_def from ezial_private.intl_v8_sauvegarde where name = 'create_international_order';
    if v_def is not null then execute v_def; end if;
  end if;
end $$;
drop table if exists ezial_private.intl_v8_sauvegarde;
drop function if exists public.admin_intl_post_forwardings();
drop function if exists public.intl_post_forwarding_details(uuid);
drop function if exists public.intl_post_forwarding_info();
drop function if exists ezial_private.intl_post_estimate(text, integer);
alter table public.international_shipments drop column if exists post_estimate, drop column if exists post_city,
  drop column if exists post_postal_code, drop column if exists post_address, drop column if exists post_forwarding;
alter table public.intl_countries drop column if exists post_forwarding_note, drop column if exists post_forwarding_rates,
  drop column if exists post_forwarding_city_id;
commit;
