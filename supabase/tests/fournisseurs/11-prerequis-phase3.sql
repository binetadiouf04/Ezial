-- Éléments de production dont la phase 3 dépend (copie du fichier whatsapp-notifications.sql) et simulation de pg_cron.
create or replace function ezial_private.normalize_whatsapp_phone(p_raw text)
returns text language plpgsql immutable set search_path = '' as $$
declare v text;
begin
  if p_raw is null then return null; end if;
  v := regexp_replace(p_raw, '[\s.\-()/]', '', 'g');
  if v ~ '^00' then v := '+' || substr(v, 3); end if;
  if v ~ '^7\d{8}$' then v := '+221' || v; end if;
  if v ~ '^221\d{9}$' then v := '+' || v; end if;
  if v ~ '^\+221' then return case when v ~ '^\+2217\d{8}$' then v else null end; end if;
  return case when v ~ '^\+[1-9]\d{7,14}$' then v else null end;
end; $$;
create or replace function ezial_private.mask_phone(p_phone text)
returns text language sql immutable set search_path = '' as $$
  select case when p_phone is null then null else left(p_phone, 6) || '•••' || right(p_phone, 2) end; $$;
create schema if not exists cron;
create table if not exists cron.job (jobid serial primary key, jobname text unique, schedule text, command text, active boolean default true);
create or replace function cron.schedule(p_name text, p_schedule text, p_cmd text) returns bigint language sql as $$
  insert into cron.job (jobname, schedule, command) values (p_name, p_schedule, p_cmd) on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command returning jobid::bigint $$;
create or replace function cron.unschedule(p_name text) returns boolean language sql as $$ with d as (delete from cron.job where jobname = p_name returning 1) select count(*) > 0 from d $$;
