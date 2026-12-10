-- Ezial International v9 — retrait communiqué à l'arrivée, e-mail à la cliente (demande de la personne, 10 déc. 2026).
--  * Maroc : Casablanca seulement (Rabat retirée, aucune commande ni point).
--  * France : l'adresse et le numéro de récupération ne sont connus qu'à l'arrivée du colis. Les villes marquées
--    « retrait annoncé à l'arrivée » (pickup_on_arrival) n'exigent plus de point de retrait : ni pour être ouvertes, ni à
--    la commande. À l'arrivée, l'équipe saisit l'adresse et le numéro (admin_intl_set_arrival) : le colis passe
--    « disponible », la cliente reçoit la notification ET un e-mail (file email_outbox, envoyée par la fonction
--    serveur email-dispatch via Resend).
--  * « Autre ville de France » : seule la ville de la cliente est demandée ; l'envoi par la Poste depuis Paris se règle
--    avec la personne qui remet le colis (adresse et code postal facultatifs).
-- Retour : international-9-retrait-annonce-retour.sql.
begin;

-- ── 0. Sauvegarde des définitions remplacées ───────────────────────────────
create table if not exists ezial_private.intl_v9_sauvegarde (name text primary key, def text not null, saved_at timestamptz not null default now());
revoke all on table ezial_private.intl_v9_sauvegarde from public, anon, authenticated;
insert into ezial_private.intl_v9_sauvegarde (name, def)
select x.n, pg_get_functiondef(x.sig::regprocedure) from (values
  ('create_international_order', 'public.create_international_order(jsonb)'),
  ('intl_city_missing', 'ezial_private.intl_city_missing(uuid)'),
  ('intl_set_status', 'ezial_private.intl_set_status(uuid,text,text,boolean,uuid)'),
  ('intl_destinations', 'ezial_private.intl_destinations(boolean)'),
  ('intl_post_forwarding_details', 'public.intl_post_forwarding_details(uuid)')) x(n, sig)
where position('pickup_on_arrival' in pg_get_functiondef(x.sig::regprocedure)) = 0
  and position('arrival_address' in pg_get_functiondef(x.sig::regprocedure)) = 0
on conflict (name) do nothing;

-- ── 1. Données ─────────────────────────────────────────────────────────────
alter table public.intl_cities add column if not exists pickup_on_arrival boolean not null default false;
update public.intl_cities set pickup_on_arrival = true where country_code = 'FR' and not pickup_on_arrival;
delete from public.intl_cities ci where ci.country_code = 'MA' and ci.name = 'Rabat'
  and not exists (select 1 from public.international_shipments s where s.city_id = ci.id)
  and not exists (select 1 from public.intl_batches b where b.city_id = ci.id)
  and not exists (select 1 from public.intl_pickup_points p where p.city_id = ci.id);

alter table public.international_shipments add column if not exists arrival_address text;
alter table public.international_shipments add column if not exists arrival_phone text;
alter table public.international_shipments add column if not exists arrival_note text;
alter table public.international_shipments add column if not exists arrival_set_at timestamptz;

-- ── 2. File d'e-mails (envoyée par la fonction serveur email-dispatch) ─────
create table if not exists public.email_outbox (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  to_email text not null,
  subject text not null,
  text_body text not null,
  html_body text not null,
  order_id uuid references public.orders(id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed')),
  attempts integer not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists email_outbox_pending_idx on public.email_outbox (created_at) where status in ('pending', 'sending');
alter table public.email_outbox enable row level security;
revoke all on table public.email_outbox from public, anon, authenticated;

create or replace function ezial_private.html_escape(p text) returns text
language sql immutable set search_path = '' as $$
  select replace(replace(replace(replace(replace(coalesce(p, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;'), '''', '&#39;');
$$;
revoke all on function ezial_private.html_escape(text) from public, anon, authenticated;

-- E-mail « votre colis est arrivé » : adresse et numéro de récupération, possibilité d'envoi par la Poste depuis Paris.
create or replace function ezial_private.intl_enqueue_arrival_email(p_order uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare s public.international_shipments; o public.orders; v_to text; v_city text; v_country text; v_from text; v_txt text; v_html text; v_post text := '';
begin
  select * into s from public.international_shipments where order_id = p_order;
  select * into o from public.orders where id = p_order;
  if s.order_id is null or s.arrival_address is null then return false; end if;
  v_to := coalesce(nullif(btrim(o.email), ''), (select u.email from auth.users u where u.id = o.customer_id));
  if v_to is null or v_to !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return false; end if;
  select ci.name, c.name, (select name from public.intl_cities where id = c.post_forwarding_city_id) into v_city, v_country, v_from
    from public.intl_cities ci join public.intl_countries c on c.code = ci.country_code where ci.id = s.city_id;
  if v_from is not null then
    v_post := case when coalesce(s.post_forwarding, false)
      then 'Vous habitez ' || coalesce(s.post_city, 'une autre ville') || ' : la personne qui vous remet le colis peut aussi vous l''envoyer par la Poste depuis ' || v_from || ', à domicile. Les frais de la Poste se règlent directement avec elle.'
      else 'Vous préférez une livraison à domicile ? La personne qui vous remet le colis peut vous l''envoyer par la Poste depuis ' || v_from || ' : convenez-en avec elle. Les frais de la Poste se règlent directement avec elle.' end;
  end if;
  v_txt := 'Bonjour ' || coalesce(nullif(btrim(s.recipient_name), ''), o.first_name, '') || ',' || E'\n\n'
    || 'Votre commande Ezial ' || o.order_number || ' est arrivée à ' || coalesce(v_city, '') || ' (' || coalesce(v_country, '') || ').' || E'\n\n'
    || 'Adresse de récupération : ' || s.arrival_address || E'\n'
    || coalesce('Téléphone : ' || s.arrival_phone || E'\n', '')
    || coalesce('Informations : ' || s.arrival_note || E'\n', '')
    || E'\nMunissez-vous de votre numéro de commande (' || o.order_number || ').' || E'\n'
    || case when v_post <> '' then E'\n' || v_post || E'\n' else '' end
    || E'\nSuivi de votre commande : https://www.ezial.net/compte/commande/' || o.order_number || E'\n\nL''équipe Ezial';
  v_html := '<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#1c1c1c;line-height:1.5">'
    || '<p style="font-size:22px;font-family:Georgia,serif;color:#5A0D1E;margin:0 0 16px">Votre colis est arrivé</p>'
    || '<p>Bonjour ' || ezial_private.html_escape(coalesce(nullif(btrim(s.recipient_name), ''), o.first_name, '')) || ',</p>'
    || '<p>Votre commande Ezial <strong>' || ezial_private.html_escape(o.order_number) || '</strong> est arrivée à '
    || ezial_private.html_escape(coalesce(v_city, '')) || ' (' || ezial_private.html_escape(coalesce(v_country, '')) || ').</p>'
    || '<div style="background:#F8F3EE;border-radius:12px;padding:16px;margin:16px 0">'
    || '<p style="margin:0 0 6px"><strong>Adresse de récupération</strong><br>' || ezial_private.html_escape(s.arrival_address) || '</p>'
    || coalesce('<p style="margin:0 0 6px"><strong>Téléphone</strong><br><a href="tel:' || ezial_private.html_escape(regexp_replace(s.arrival_phone, '[^0-9+]', '', 'g')) || '" style="color:#8C1024">' || ezial_private.html_escape(s.arrival_phone) || '</a></p>', '')
    || coalesce('<p style="margin:0"><strong>Informations</strong><br>' || ezial_private.html_escape(s.arrival_note) || '</p>', '')
    || '</div>'
    || '<p>Munissez-vous de votre numéro de commande (' || ezial_private.html_escape(o.order_number) || ').</p>'
    || case when v_post <> '' then '<p>' || ezial_private.html_escape(v_post) || '</p>' else '' end
    || '<p><a href="https://www.ezial.net/compte/commande/' || ezial_private.html_escape(o.order_number) || '" style="color:#8C1024">Suivre ma commande</a></p>'
    || '<p style="color:#777;font-size:13px">L''équipe Ezial</p></div>';
  insert into public.email_outbox (kind, to_email, subject, text_body, html_body, order_id)
  values ('intl_arrival', v_to, 'Votre commande ' || o.order_number || ' est arrivée à ' || coalesce(v_city, ''), v_txt, v_html, p_order);
  return true;
end; $$;
revoke all on function ezial_private.intl_enqueue_arrival_email(uuid) from public, anon, authenticated;

-- Arrivée : l'équipe saisit l'adresse et le numéro de récupération pour une ou plusieurs commandes de la même ville.
create or replace function public.admin_intl_set_arrival(p_order_ids uuid[], p_address text, p_phone text, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid()); v_addr text := btrim(coalesce(p_address, '')); v_phone text := btrim(coalesce(p_phone, ''));
  v_note text := nullif(btrim(coalesce(p_note, '')), ''); v_id uuid; v_done integer := 0; v_mails integer := 0; v_cities integer;
begin
  if not ezial_private.is_ops_admin(v_uid) then raise exception 'Accès refusé.' using errcode = 'P0001'; end if;
  if p_order_ids is null or cardinality(p_order_ids) = 0 then raise exception 'Choisissez au moins une commande.' using errcode = 'P0001'; end if;
  if char_length(v_addr) < 5 or char_length(v_addr) > 300 then raise exception 'Adresse de récupération invalide.' using errcode = 'P0001'; end if;
  if v_phone !~ '^\+?[0-9][0-9 .\-]{5,19}$' then raise exception 'Numéro de téléphone invalide (indicatif international conseillé).' using errcode = 'P0001'; end if;
  if v_note is not null and char_length(v_note) > 500 then raise exception 'Informations trop longues (500 caractères au plus).' using errcode = 'P0001'; end if;
  select count(distinct s.city_id) into v_cities from public.international_shipments s where s.order_id = any(p_order_ids);
  if v_cities > 1 then raise exception 'Les commandes choisies vont dans des villes différentes.' using errcode = 'P0001'; end if;
  foreach v_id in array p_order_ids loop
    if not exists (select 1 from public.international_shipments where order_id = v_id) then
      raise exception 'Commande internationale introuvable.' using errcode = 'P0001';
    end if;
    update public.international_shipments set arrival_address = v_addr, arrival_phone = v_phone, arrival_note = v_note, arrival_set_at = now()
     where order_id = v_id;
    perform ezial_private.intl_set_status(v_id, 'available', null, false, v_uid);
    if ezial_private.intl_enqueue_arrival_email(v_id) then v_mails := v_mails + 1; end if;
    v_done := v_done + 1;
  end loop;
  return jsonb_build_object('updated', v_done, 'emails', v_mails);
end; $$;
revoke all on function public.admin_intl_set_arrival(uuid[], text, text, text) from public, anon;
grant execute on function public.admin_intl_set_arrival(uuid[], text, text, text) to authenticated;

-- Réglage : retrait annoncé à l'arrivée, ville par ville (Admin › International › Réglages).
create or replace function public.admin_intl_set_pickup_on_arrival(p_city_id uuid, p_value boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform ezial_private.assert_admin();
  update public.intl_cities set pickup_on_arrival = coalesce(p_value, false), updated_at = now() where id = p_city_id;
  if not found then raise exception 'Ville introuvable.' using errcode = 'P0001'; end if;
  return coalesce(p_value, false);
end; $$;
revoke all on function public.admin_intl_set_pickup_on_arrival(uuid, boolean) from public, anon;
grant execute on function public.admin_intl_set_pickup_on_arrival(uuid, boolean) to authenticated;

-- ── 3. Fonctions existantes (remplacements de texte contrôlés) ─────────────
do $patch$
declare v_def text; v_new text; a text; b text;
begin
  -- 3a. Ville complète sans point de retrait quand le retrait est annoncé à l'arrivée.
  v_def := replace(pg_get_functiondef('ezial_private.intl_city_missing(uuid)'::regprocedure), E'\r', '');
  if position('pickup_on_arrival' in v_def) = 0 then
    a := E'  if not exists (select 1 from public.intl_pickup_points pp where pp.city_id = ci.id and pp.enabled and nullif(btrim(coalesce(pp.address, '''')), '''') is not null) then';
    b := E'  if not coalesce(ci.pickup_on_arrival, false) and not exists (select 1 from public.intl_pickup_points pp where pp.city_id = ci.id and pp.enabled and nullif(btrim(coalesce(pp.address, '''')), '''') is not null) then';
    if position(a in v_def) = 0 then raise exception 'intl_city_missing a changé. Rien n''a été modifié.'; end if;
    execute replace(v_def, a, b);
  end if;

  -- 3b. Offre : indique les villes à retrait annoncé à l'arrivée.
  v_def := replace(pg_get_functiondef('ezial_private.intl_destinations(boolean)'::regprocedure), E'\r', '');
  if position('pickup_on_arrival' in v_def) = 0 then
    a := E'''minDays'', coalesce(ci.min_days, c.min_days), ''maxDays'', coalesce(ci.max_days, c.max_days),\n          ''pickupPoints''';
    b := E'''minDays'', coalesce(ci.min_days, c.min_days), ''maxDays'', coalesce(ci.max_days, c.max_days),\n          ''pickupOnArrival'', coalesce(ci.pickup_on_arrival, false),\n          ''pickupPoints''';
    if position(a in v_def) = 0 then raise exception 'intl_destinations a changé. Rien n''a été modifié.'; end if;
    execute replace(v_def, a, b);
  end if;

  -- 3c. Notification « disponible » : l'adresse et le numéro saisis à l'arrivée priment sur le point.
  v_def := replace(pg_get_functiondef('ezial_private.intl_set_status(uuid,text,text,boolean,uuid)'::regprocedure), E'\r', '');
  if position('arrival_address' in v_def) = 0 then
    a := E'  if p_status is not null and p_status is distinct from s.status then';
    b := E'  if s.arrival_address is not null then\n    v_point := s.arrival_address || coalesce('' (tél. '' || s.arrival_phone || '')'', '''') || coalesce('' — '' || s.arrival_note, '''');\n  end if;\n' || a;
    if (length(v_def) - length(replace(v_def, a, ''))) / length(a) <> 1 then raise exception 'intl_set_status a changé. Rien n''a été modifié.'; end if;
    execute replace(v_def, a, b);
  end if;

  -- 3d. Commande : pas de point exigé pour une ville à retrait annoncé ; « autre ville » : la ville suffit.
  v_def := replace(pg_get_functiondef('public.create_international_order(jsonb)'::regprocedure), E'\r', '');
  if position('pickup_on_arrival' in v_def) = 0 then
    v_new := v_def;
    a := E'  elsif v_point.id is null then raise exception ''Choisissez un point de retrait.'' using errcode = ''P0001''; end if;';
    b := E'  elsif v_point.id is null and not coalesce(v_city.pickup_on_arrival, false) then raise exception ''Choisissez un point de retrait.'' using errcode = ''P0001''; end if;';
    if position(a in v_new) = 0 then raise exception 'create_international_order a changé (point). Rien n''a été modifié.'; end if;
    v_new := replace(v_new, a, b);
    a := E'    if char_length(v_post_address) < 5 or char_length(v_post_address) > 200 then';
    b := E'    if v_post_address <> '''' and (char_length(v_post_address) < 5 or char_length(v_post_address) > 200) then';
    if position(a in v_new) = 0 then raise exception 'create_international_order a changé (adresse). Rien n''a été modifié.'; end if;
    v_new := replace(v_new, a, b);
    a := E'    if v_country.code = ''FR'' and v_post_cp !~ ''^[0-9]{5}$'' then';
    b := E'    if v_post_cp <> '''' and v_country.code = ''FR'' and v_post_cp !~ ''^[0-9]{5}$'' then';
    if position(a in v_new) = 0 then raise exception 'create_international_order a changé (code postal FR). Rien n''a été modifié.'; end if;
    v_new := replace(v_new, a, b);
    a := E'    if char_length(v_post_cp) < 3 or char_length(v_post_cp) > 12 then';
    b := E'    if v_post_cp <> '''' and (char_length(v_post_cp) < 3 or char_length(v_post_cp) > 12) then';
    if position(a in v_new) = 0 then raise exception 'create_international_order a changé (code postal). Rien n''a été modifié.'; end if;
    v_new := replace(v_new, a, b);
    a := E'''Envoi La Poste depuis '' || v_city.name || '' — '' || v_post_address || '', '' || v_post_cp || '' '' || v_post_city || '' ('' || v_country.name || '')''';
    b := E'''Envoi La Poste depuis '' || v_city.name || '' — '' || concat_ws('', '', nullif(v_post_address, ''''), nullif(btrim(v_post_cp || '' '' || v_post_city), '''')) || '' ('' || v_country.name || '')''';
    if position(a in v_new) = 0 then raise exception 'create_international_order a changé (adresse de commande). Rien n''a été modifié.'; end if;
    v_new := replace(v_new, a, b);
    a := E'else ''Retrait GP — '' || v_point.name || '', '' || v_city.name || '' ('' || v_country.name || '')'' end';
    b := E'else ''Retrait GP — '' || coalesce(v_point.name || '', '', ''adresse communiquée à l''''arrivée, '') || v_city.name || '' ('' || v_country.name || '')'' end';
    if position(a in v_new) = 0 then raise exception 'create_international_order a changé (retrait). Rien n''a été modifié.'; end if;
    v_new := replace(v_new, a, b);
    a := E'''pickupPoint'', v_point.name,';
    b := E'''pickupPoint'', v_point.name, ''pickupOnArrival'', coalesce(v_city.pickup_on_arrival, false),';
    if position(a in v_new) = 0 then raise exception 'create_international_order a changé (réponse). Rien n''a été modifié.'; end if;
    v_new := replace(v_new, a, b);
    execute v_new;
  end if;
end $patch$;

-- 3e. Détails pour la cliente et l'équipe : envoi Poste + adresse et numéro de récupération à l'arrivée.
create or replace function public.intl_post_forwarding_details(p_order_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('postForwarding', coalesce(s.post_forwarding, false), 'address', s.post_address,
           'postalCode', s.post_postal_code, 'city', s.post_city, 'estimate', s.post_estimate, 'currency', s.currency,
           'fromCity', (select ci2.name from public.intl_countries c2 join public.intl_cities ci2 on ci2.id = c2.post_forwarding_city_id where c2.code = s.country_code),
           'pickupOnArrival', coalesce(ci.pickup_on_arrival, false),
           'arrival', case when s.arrival_address is not null then jsonb_build_object('address', s.arrival_address, 'phone', s.arrival_phone,
             'note', s.arrival_note, 'at', s.arrival_set_at) end)
    from public.international_shipments s join public.orders o on o.id = s.order_id left join public.intl_cities ci on ci.id = s.city_id
   where s.order_id = p_order_id
     and (o.customer_id = (select auth.uid()) or ezial_private.is_ops_admin((select auth.uid())));
$$;

commit;

-- Vérification (toutes à true) :
select 'Maroc : Casablanca seule' controle, not exists (select 1 from public.intl_cities where country_code = 'MA' and name = 'Rabat') ok
union all select 'France : retrait annoncé à l''arrivée', not exists (select 1 from public.intl_cities where country_code = 'FR' and not pickup_on_arrival)
union all select 'create_international_order corrigé', position('pickup_on_arrival' in pg_get_functiondef('public.create_international_order(jsonb)'::regprocedure)) > 0;
