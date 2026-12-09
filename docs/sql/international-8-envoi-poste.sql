-- Ezial International — « Autre ville de France » : envoi par la Poste depuis Paris (demande de la personne, 9 déc. 2026).
-- Villes desservies en France : Paris, Metz, Strasbourg, Lyon, Grenoble, Tours (données mises à jour à part).
-- Pour une cliente ailleurs en France :
--   * le colis voyage avec le GP jusqu'à Paris (prix GP de Paris, payé sur Ezial) ;
--   * Yóbbal GP le poste ensuite par la Poste (Colissimo) à l'adresse de la cliente ;
--   * la Poste est PAYÉE À PART par la cliente (jamais facturée par Ezial) : le site affiche seulement une estimation
--     d'après la grille Colissimo enregistrée (intl_countries.post_forwarding_rates), à confirmer au moment de l'envoi.
-- Aucun point de retrait n'est demandé pour cet envoi ; l'adresse postale est enregistrée sur l'expédition.
-- Retour : international-8-envoi-poste-retour.sql.
begin;

alter table public.intl_countries add column if not exists post_forwarding_city_id uuid references public.intl_cities(id) on delete set null;
alter table public.intl_countries add column if not exists post_forwarding_rates jsonb not null default '[]'::jsonb;   -- [{maxG, price}] dans la devise du pays
alter table public.intl_countries add column if not exists post_forwarding_note text;

alter table public.international_shipments add column if not exists post_forwarding boolean not null default false;
alter table public.international_shipments add column if not exists post_address text;
alter table public.international_shipments add column if not exists post_postal_code text;
alter table public.international_shipments add column if not exists post_city text;
alter table public.international_shipments add column if not exists post_estimate numeric;
alter table public.international_shipments alter column pickup_point_id drop not null;

-- France : départ de Paris, grille Colissimo grand public 2026 (domicile, € TTC) relevée le 9 déc. 2026, à vérifier sur laposte.fr.
update public.intl_countries c set
  post_forwarding_city_id = (select id from public.intl_cities where country_code = 'FR' and name = 'Paris'),
  post_forwarding_rates = '[{"maxG":250,"price":5.49},{"maxG":500,"price":7.59},{"maxG":1000,"price":9.59},{"maxG":2000,"price":11.19},{"maxG":5000,"price":17.39},{"maxG":10000,"price":25.29},{"maxG":30000,"price":39.59}]'::jsonb,
  post_forwarding_note = 'Tarif Colissimo grand public 2026 (domicile, TTC), relevé le 9 déc. 2026 : à vérifier sur laposte.fr.'
 where c.code = 'FR' and c.post_forwarding_city_id is null;

-- Estimation Poste pour un poids (null si aucune grille ou poids hors grille).
create or replace function ezial_private.intl_post_estimate(p_country text, p_weight_g integer) returns numeric
language sql stable security definer set search_path = '' as $$
  select (r->>'price')::numeric from public.intl_countries c, jsonb_array_elements(c.post_forwarding_rates) r
   where c.code = p_country and (r->>'maxG')::int >= greatest(coalesce(p_weight_g, 0), 1)
   order by (r->>'maxG')::int limit 1;
$$;
revoke all on function ezial_private.intl_post_estimate(text, integer) from public, anon, authenticated;

-- Information publique : pays où l'envoi par la Poste est proposé, ville de départ, grille indicative.
create or replace function public.intl_post_forwarding_info() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('countryCode', c.code, 'cityId', ci.id, 'cityName', ci.name, 'currency', c.currency,
           'rates', c.post_forwarding_rates, 'note', c.post_forwarding_note) order by c.sort), '[]'::jsonb)
    from public.intl_countries c join public.intl_cities ci on ci.id = c.post_forwarding_city_id
   where c.enabled and ci.enabled and jsonb_array_length(c.post_forwarding_rates) > 0;
$$;
revoke all on function public.intl_post_forwarding_info() from public;
grant execute on function public.intl_post_forwarding_info() to anon, authenticated;

-- Adresse postale d'une expédition : la cliente propriétaire, ou l'équipe (administrateurs et opérations).
create or replace function public.intl_post_forwarding_details(p_order_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when s.post_forwarding then jsonb_build_object('postForwarding', true, 'address', s.post_address,
           'postalCode', s.post_postal_code, 'city', s.post_city, 'estimate', s.post_estimate, 'currency', s.currency,
           'fromCity', (select name from public.intl_cities where id = s.city_id))
         else jsonb_build_object('postForwarding', false) end
    from public.international_shipments s join public.orders o on o.id = s.order_id
   where s.order_id = p_order_id
     and (o.customer_id = (select auth.uid()) or ezial_private.is_ops_admin((select auth.uid())));
$$;
revoke all on function public.intl_post_forwarding_details(uuid) from public, anon;
grant execute on function public.intl_post_forwarding_details(uuid) to authenticated;

-- Liste pour Admin › International › Commandes (une seule lecture).
create or replace function public.admin_intl_post_forwardings() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not ezial_private.is_ops_admin((select auth.uid())) then raise exception 'Accès refusé.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_object_agg(s.order_id::text, jsonb_build_object('address', s.post_address, 'postalCode', s.post_postal_code,
           'city', s.post_city, 'estimate', s.post_estimate, 'currency', s.currency))
    from public.international_shipments s where s.post_forwarding), '{}'::jsonb);
end; $$;
revoke all on function public.admin_intl_post_forwardings() from public, anon;
grant execute on function public.admin_intl_post_forwardings() to authenticated;

-- Sauvegarde de la définition remplacée (retour arrière exact).
create table if not exists ezial_private.intl_v8_sauvegarde (name text primary key, def text not null, saved_at timestamptz not null default now());
revoke all on table ezial_private.intl_v8_sauvegarde from public, anon, authenticated;
insert into ezial_private.intl_v8_sauvegarde (name, def)
select 'create_international_order', pg_get_functiondef('public.create_international_order(jsonb)'::regprocedure)
 where position('v_post_address' in pg_get_functiondef('public.create_international_order(jsonb)'::regprocedure)) = 0
on conflict (name) do nothing;

-- create_international_order : point de retrait OU envoi par la Poste (remplacements de texte contrôlés).
do $patch$
declare v_def text; v_new text;
  a1 text := E'  if v_point.id is null then raise exception ''Choisissez un point de retrait.'' using errcode = ''P0001''; end if;';
  b1 text := E'  v_post := coalesce((payload->>''postForwarding'')::boolean, false);\n'
          || E'  if v_post then\n'
          || E'    if v_country.post_forwarding_city_id is distinct from v_city.id then raise exception ''L''''envoi par la Poste n''''est pas proposé pour cette ville.'' using errcode = ''P0001''; end if;\n'
          || E'    v_post_address := btrim(coalesce(payload->''postAddress''->>''address'', ''''));\n'
          || E'    v_post_cp := btrim(coalesce(payload->''postAddress''->>''postalCode'', ''''));\n'
          || E'    v_post_city := btrim(coalesce(payload->''postAddress''->>''city'', ''''));\n'
          || E'    if char_length(v_post_address) < 5 or char_length(v_post_address) > 200 then raise exception ''Adresse postale invalide (numéro et rue).'' using errcode = ''P0001''; end if;\n'
          || E'    if v_country.code = ''FR'' and v_post_cp !~ ''^[0-9]{5}$'' then raise exception ''Code postal invalide (5 chiffres).'' using errcode = ''P0001''; end if;\n'
          || E'    if char_length(v_post_cp) < 3 or char_length(v_post_cp) > 12 then raise exception ''Code postal invalide.'' using errcode = ''P0001''; end if;\n'
          || E'    if char_length(v_post_city) < 2 or char_length(v_post_city) > 80 then raise exception ''Ville de livraison invalide.'' using errcode = ''P0001''; end if;\n'
          || E'  elsif v_point.id is null then raise exception ''Choisissez un point de retrait.'' using errcode = ''P0001''; end if;';
  a2 text := E'''deliveryAddress'', ''Retrait GP — '' || v_point.name || '', '' || v_city.name || '' ('' || v_country.name || '')''';
  b2 text := E'''deliveryAddress'', case when v_post then ''Envoi La Poste depuis '' || v_city.name || '' — '' || v_post_address || '', '' || v_post_cp || '' '' || v_post_city || '' ('' || v_country.name || '')'' else ''Retrait GP — '' || v_point.name || '', '' || v_city.name || '' ('' || v_country.name || '')'' end';
  a3 text := E'    ''EZ-'' || upper(substr(replace(gen_random_uuid()::text, ''-'', ''''), 1, 8)));';
  b3 text := E'    ''EZ-'' || upper(substr(replace(gen_random_uuid()::text, ''-'', ''''), 1, 8)));\n'
          || E'  if v_post then\n'
          || E'    update public.international_shipments set post_forwarding = true, post_address = v_post_address, post_postal_code = v_post_cp,\n'
          || E'           post_city = v_post_city, post_estimate = ezial_private.intl_post_estimate(v_country.code, (v_w->>''totalG'')::int)\n'
          || E'     where order_id = (v_res->''order''->>''id'')::uuid;\n'
          || E'  end if;';
  a4 text := E'  v_w jsonb; v_q jsonb;\nbegin';
  b4 text := E'  v_w jsonb; v_q jsonb; v_post boolean := false; v_post_address text; v_post_cp text; v_post_city text;\nbegin';
begin
  v_def := replace(pg_get_functiondef('public.create_international_order(jsonb)'::regprocedure), E'\r', '');
  if position('v_post_address' in v_def) > 0 then return; end if;
  if position(a1 in v_def) = 0 or position(a2 in v_def) = 0 or position(a3 in v_def) = 0 or position(a4 in v_def) = 0 then
    raise exception 'create_international_order a changé : repères introuvables. Rien n''a été modifié.';
  end if;
  v_new := replace(replace(replace(replace(v_def, a1, b1), a2, b2), a3, b3), a4, b4);
  execute v_new;
end $patch$;

commit;
