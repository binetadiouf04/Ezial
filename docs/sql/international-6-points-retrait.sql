-- ============================================================================
-- Ezial International v6 : points de retrait complets (demande du 5 déc. 2026).
--
-- 1. intl_pickup_points : WhatsApp, coordonnées GPS (latitude, longitude) et lien Google Maps, modifiables dans Ezial Admin
--    (Réglages › Destinations › ville › point). Contrôles avec messages clairs : WhatsApp au format international (+…),
--    latitude/longitude plausibles et saisies ensemble, lien Google Maps en https uniquement.
-- 2. Ces informations sont transmises là où le point est déjà affiché : choix du point au paiement et pages publiques
--    (intl_destinations), détail et suivi de la commande du client (my_international_shipment), Admin (admin_intl_overview).
-- 3. Notification « Votre commande est disponible » : ajoute le WhatsApp du point s'il diffère du téléphone.
-- Rien n'est activé ni rendu payable ici : les règles de complétude (intl_city_missing) sont inchangées.
-- Patches par remplacement de texte exact (une seule occurrence attendue), rejouables.
-- Retour arrière : international-6-points-retrait-retour.sql.
-- ============================================================================
begin;

-- 1. Colonnes et contrôles ------------------------------------------------------------------------------------------------
alter table public.intl_pickup_points
  add column if not exists whatsapp text,
  add column if not exists latitude numeric(9, 6),
  add column if not exists longitude numeric(9, 6),
  add column if not exists maps_url text;

create or replace function ezial_private.trg_intl_point_validate()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.whatsapp := nullif(regexp_replace(coalesce(new.whatsapp, ''), '[\s().-]', '', 'g'), '');
  if new.whatsapp is not null and new.whatsapp !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'WhatsApp : numéro au format international, par exemple +14187170636.' using errcode = 'P0001';
  end if;
  if (new.latitude is null) <> (new.longitude is null) then
    raise exception 'Coordonnées GPS : saisissez la latitude et la longitude ensemble.' using errcode = 'P0001';
  end if;
  if new.latitude is not null and (new.latitude not between -90 and 90 or new.longitude not between -180 and 180) then
    raise exception 'Coordonnées GPS invalides : latitude entre -90 et 90, longitude entre -180 et 180.' using errcode = 'P0001';
  end if;
  new.maps_url := nullif(btrim(coalesce(new.maps_url, '')), '');
  if new.maps_url is not null and new.maps_url !~* '^https://((www\.)?google\.[a-z.]+/maps|maps\.google\.[a-z.]+/|maps\.app\.goo\.gl/|goo\.gl/maps/)' then
    raise exception 'Lien Google Maps : collez un lien https://maps.app.goo.gl/… ou https://www.google.com/maps/…' using errcode = 'P0001';
  end if;
  return new;
end; $$;
revoke all on function ezial_private.trg_intl_point_validate() from public, anon, authenticated;
drop trigger if exists trg_intl_point_validate on public.intl_pickup_points;
create trigger trg_intl_point_validate before insert or update on public.intl_pickup_points
  for each row execute function ezial_private.trg_intl_point_validate();

-- 2. Fonctions : remplacement exact (une occurrence), ignoré si déjà appliqué ------------------------------------------------
create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $p$
declare v_def text := replace(pg_get_functiondef(p_fn), E'\r', '');
begin
  if position(p_new in v_def) > 0 then return; end if;   -- déjà appliqué
  if (length(v_def) - length(replace(v_def, p_old, ''))) <> length(p_old) then
    raise exception '% a changé : repère introuvable (exactement une fois). Rien n''a été modifié.', p_fn;
  end if;
  execute replace(v_def, p_old, p_new);
end $p$;

-- Choix du point (paiement) et pages publiques.
select pg_temp.patch('ezial_private.intl_destinations(boolean)',
  $o$'instructions', pp.instructions) order by pp.name)$o$,
  $n$'instructions', pp.instructions, 'whatsapp', pp.whatsapp, 'latitude', pp.latitude, 'longitude', pp.longitude, 'mapsUrl', pp.maps_url) order by pp.name)$n$);
-- Détail et suivi de la commande (client).
select pg_temp.patch('public.my_international_shipment(uuid)',
  $o$'phone', pp.phone, 'hours', pp.hours, 'instructions', pp.instructions) end$o$,
  $n$'phone', pp.phone, 'hours', pp.hours, 'instructions', pp.instructions, 'whatsapp', pp.whatsapp, 'latitude', pp.latitude, 'longitude', pp.longitude, 'mapsUrl', pp.maps_url) end$n$);
-- Admin : lecture.
select pg_temp.patch('public.admin_intl_overview()',
  $o$'instructions', pp.instructions, 'note', pp.note, 'enabled', pp.enabled)$o$,
  $n$'instructions', pp.instructions, 'note', pp.note, 'enabled', pp.enabled, 'whatsapp', pp.whatsapp, 'latitude', pp.latitude, 'longitude', pp.longitude, 'mapsUrl', pp.maps_url)$n$);
-- Admin : enregistrement.
select pg_temp.patch('public.admin_intl_save(text,jsonb)',
  $o$note = nullif(btrim(coalesce(p_data->>'note', '')), ''), enabled = coalesce((p_data->>'enabled')::boolean, false), updated_at = now()$o$,
  $n$note = nullif(btrim(coalesce(p_data->>'note', '')), ''), enabled = coalesce((p_data->>'enabled')::boolean, false), updated_at = now(),
      whatsapp = nullif(btrim(coalesce(p_data->>'whatsapp', '')), ''), maps_url = nullif(btrim(coalesce(p_data->>'mapsUrl', '')), ''),
      latitude = nullif(btrim(coalesce(p_data->>'latitude', '')), '')::numeric, longitude = nullif(btrim(coalesce(p_data->>'longitude', '')), '')::numeric$n$);
-- Notification « disponible » : WhatsApp du point s'il diffère du téléphone.
select pg_temp.patch('ezial_private.intl_set_status(uuid,text,text,boolean,uuid)',
  $o$coalesce(' (tél. ' || pp.phone || ')', '')$o$,
  $n$coalesce(' (tél. ' || pp.phone || ')', '') || coalesce(', WhatsApp ' || nullif(pp.whatsapp, pp.phone), '')$n$);

commit;

-- Contrôles (chaque ligne « ok » à true) :
select 'colonnes WhatsApp, GPS, Google Maps' as controle, (select count(*) = 4 from information_schema.columns where table_schema = 'public' and table_name = 'intl_pickup_points' and column_name in ('whatsapp', 'latitude', 'longitude', 'maps_url')) as ok
union all select 'choix du point et pages publiques', position('''mapsUrl'', pp.maps_url' in pg_get_functiondef('ezial_private.intl_destinations(boolean)'::regprocedure)) > 0
union all select 'détail et suivi client', position('''mapsUrl'', pp.maps_url' in pg_get_functiondef('public.my_international_shipment(uuid)'::regprocedure)) > 0
union all select 'Admin lecture et enregistrement', position('''mapsUrl'', pp.maps_url' in pg_get_functiondef('public.admin_intl_overview()'::regprocedure)) > 0
                  and position('maps_url = nullif' in pg_get_functiondef('public.admin_intl_save(text,jsonb)'::regprocedure)) > 0
union all select 'notification disponible', position('WhatsApp '' || nullif(pp.whatsapp' in pg_get_functiondef('ezial_private.intl_set_status(uuid,text,text,boolean,uuid)'::regprocedure)) > 0;
