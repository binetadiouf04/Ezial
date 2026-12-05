-- Retour arrière de international-6-points-retrait.sql : fonctions rétablies telles qu'avant, contrôle retiré,
-- colonnes WhatsApp / GPS / lien Google Maps supprimées (leur contenu est perdu). Rejouable.
begin;

create or replace function pg_temp.unpatch(p_fn regprocedure, p_new text, p_old text) returns void language plpgsql as $p$
declare v_def text := replace(pg_get_functiondef(p_fn), E'\r', '');
begin
  if position(p_new in v_def) = 0 then return; end if;   -- déjà retiré
  execute replace(v_def, p_new, p_old);
end $p$;

select pg_temp.unpatch('ezial_private.intl_destinations(boolean)',
  $n$'instructions', pp.instructions, 'whatsapp', pp.whatsapp, 'latitude', pp.latitude, 'longitude', pp.longitude, 'mapsUrl', pp.maps_url) order by pp.name)$n$,
  $o$'instructions', pp.instructions) order by pp.name)$o$);
select pg_temp.unpatch('public.my_international_shipment(uuid)',
  $n$'phone', pp.phone, 'hours', pp.hours, 'instructions', pp.instructions, 'whatsapp', pp.whatsapp, 'latitude', pp.latitude, 'longitude', pp.longitude, 'mapsUrl', pp.maps_url) end$n$,
  $o$'phone', pp.phone, 'hours', pp.hours, 'instructions', pp.instructions) end$o$);
select pg_temp.unpatch('public.admin_intl_overview()',
  $n$'instructions', pp.instructions, 'note', pp.note, 'enabled', pp.enabled, 'whatsapp', pp.whatsapp, 'latitude', pp.latitude, 'longitude', pp.longitude, 'mapsUrl', pp.maps_url)$n$,
  $o$'instructions', pp.instructions, 'note', pp.note, 'enabled', pp.enabled)$o$);
select pg_temp.unpatch('public.admin_intl_save(text,jsonb)',
  $n$note = nullif(btrim(coalesce(p_data->>'note', '')), ''), enabled = coalesce((p_data->>'enabled')::boolean, false), updated_at = now(),
      whatsapp = nullif(btrim(coalesce(p_data->>'whatsapp', '')), ''), maps_url = nullif(btrim(coalesce(p_data->>'mapsUrl', '')), ''),
      latitude = nullif(btrim(coalesce(p_data->>'latitude', '')), '')::numeric, longitude = nullif(btrim(coalesce(p_data->>'longitude', '')), '')::numeric$n$,
  $o$note = nullif(btrim(coalesce(p_data->>'note', '')), ''), enabled = coalesce((p_data->>'enabled')::boolean, false), updated_at = now()$o$);
select pg_temp.unpatch('ezial_private.intl_set_status(uuid,text,text,boolean,uuid)',
  $n$coalesce(' (tél. ' || pp.phone || ')', '') || coalesce(', WhatsApp ' || nullif(pp.whatsapp, pp.phone), '')$n$,
  $o$coalesce(' (tél. ' || pp.phone || ')', '')$o$);

drop trigger if exists trg_intl_point_validate on public.intl_pickup_points;
drop function if exists ezial_private.trg_intl_point_validate();
alter table public.intl_pickup_points drop column if exists whatsapp, drop column if exists latitude, drop column if exists longitude, drop column if exists maps_url;

commit;
