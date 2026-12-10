-- Retour arrière de international-9-retrait-annonce.sql : rétablit les fonctions sauvegardées et retire l'arrivée,
-- la file d'e-mails et le réglage. Refusé si une arrivée a été saisie ou un e-mail mis en file. Rabat n'est pas recréée.
begin;
do $$
declare n integer := 0; d text;
begin
  if exists (select 1 from information_schema.columns where table_name = 'international_shipments' and column_name = 'arrival_address') then
    execute 'select count(*) from public.international_shipments where arrival_address is not null' into n;
  end if;
  if n = 0 and to_regclass('public.email_outbox') is not null then execute 'select count(*) from public.email_outbox' into n; end if;
  if n > 0 then raise exception 'Retour arrière refusé : des arrivées ou des e-mails existent déjà (%).', n; end if;
  if to_regclass('ezial_private.intl_v9_sauvegarde') is not null then
    for d in select def from ezial_private.intl_v9_sauvegarde order by name loop execute d; end loop;
  end if;
end $$;
drop table if exists ezial_private.intl_v9_sauvegarde;
drop function if exists public.admin_intl_set_pickup_on_arrival(uuid, boolean);
drop function if exists public.admin_intl_set_arrival(uuid[], text, text, text);
drop function if exists ezial_private.intl_enqueue_arrival_email(uuid);
drop function if exists ezial_private.html_escape(text);
drop table if exists public.email_outbox;
alter table public.international_shipments drop column if exists arrival_set_at, drop column if exists arrival_note,
  drop column if exists arrival_phone, drop column if exists arrival_address;
alter table public.intl_cities drop column if exists pickup_on_arrival;
commit;
