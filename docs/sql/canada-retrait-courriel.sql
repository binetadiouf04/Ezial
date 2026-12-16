-- Ezial International — Canada : plus de point de retrait, parcours par e-mail de la France (demande de la personne,
-- 15 déc. 2026).
--  * Nouvelles commandes Canada : aucun point de retrait proposé ni accepté. Comme en France, l'adresse et le numéro de
--    récupération sont saisis par l'équipe à l'arrivée du colis (Admin › International › Commandes › « Colis arrivé :
--    envoyer l'adresse », admin_intl_set_arrival) : colis « disponible », notification et e-mail à la cliente
--    (même déclencheur, mêmes destinataires : e-mail de la commande, sinon celui du compte ; mêmes informations).
--  * Données : villes du Canada en « adresse communiquée à l'arrivée » (pickup_on_arrival) ; points de retrait du Canada
--    désactivés (enabled = false, jamais supprimés : les commandes passées gardent leur point, rien n'est réécrit).
--  * create_international_order : refuse une commande Canada qui envoie encore un point de retrait (ancienne page ou
--    ancienne sélection gardée), avec un message clair ; le Canada n'exige jamais de point.
--  * Garde-fou en base : aucune NOUVELLE expédition Canada avec un point de retrait (déclencheur à l'insertion
--    seulement : les lignes existantes ne sont ni relues ni modifiées).
--  * E-mail d'arrivée : le paragraphe « envoi par la Poste » (consigne propre à la France) n'est plus jamais ajouté hors
--    de France ; le reste du message est identique (aucune mention de point de retrait).
--  * admin_intl_set_arrival : renvoie aussi les numéros de commande sans adresse e-mail valide (withoutEmail), pour que
--    l'équipe sache précisément quelles clientes n'auront que la notification.
-- Patches par remplacement exact sur les définitions de production relues le 15 déc. 2026 (md5 sans « \r » :
-- create_international_order 39853711be305616e3e740f55e98fd89, intl_enqueue_arrival_email 9359ef645028a43536d59c9d3914dd05,
-- admin_intl_set_arrival cdb8f2fc9b4b746016a7c4a278dad3a1). Repère introuvable : arrêt sans rien modifier.
-- Relançable. Retour : canada-retrait-courriel-retour.sql.
begin;

-- ── 0. Sauvegardes (première exécution seulement) ──────────────────────────
create table if not exists ezial_private.canada_v1_sauvegarde (name text primary key, def text not null, saved_at timestamptz not null default now());
revoke all on table ezial_private.canada_v1_sauvegarde from public, anon, authenticated;
insert into ezial_private.canada_v1_sauvegarde (name, def)
select x.n, pg_get_functiondef(x.sig::regprocedure) from (values
  ('create_international_order', 'public.create_international_order(jsonb)'),
  ('intl_enqueue_arrival_email', 'ezial_private.intl_enqueue_arrival_email(uuid)'),
  ('admin_intl_set_arrival', 'public.admin_intl_set_arrival(uuid[],text,text,text)')) x(n, sig)
where position('country_code = ''CA''' in pg_get_functiondef(x.sig::regprocedure)) = 0
  and position('country_code = ''FR''' in pg_get_functiondef(x.sig::regprocedure)) = 0
  and position('withoutEmail' in pg_get_functiondef(x.sig::regprocedure)) = 0
on conflict (name) do nothing;

-- Réglages d'origine des villes et des points du Canada (pour le retour arrière).
create table if not exists ezial_private.canada_v1_donnees (kind text not null, id uuid not null, value boolean not null, primary key (kind, id));
revoke all on table ezial_private.canada_v1_donnees from public, anon, authenticated;
insert into ezial_private.canada_v1_donnees (kind, id, value)
select 'city', ci.id, ci.pickup_on_arrival from public.intl_cities ci where ci.country_code = 'CA'
on conflict do nothing;
insert into ezial_private.canada_v1_donnees (kind, id, value)
select 'point', pp.id, pp.enabled from public.intl_pickup_points pp join public.intl_cities ci on ci.id = pp.city_id where ci.country_code = 'CA'
on conflict do nothing;

-- ── 1. Données de configuration ────────────────────────────────────────────
update public.intl_cities set pickup_on_arrival = true, updated_at = now() where country_code = 'CA' and not pickup_on_arrival;
update public.intl_pickup_points pp set enabled = false, updated_at = now()
  from public.intl_cities ci where ci.id = pp.city_id and ci.country_code = 'CA' and pp.enabled;

-- ── 2. Garde-fou : aucune nouvelle expédition Canada avec un point de retrait ─
create or replace function ezial_private.trg_intl_shipments_canada_sans_point() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.country_code = 'CA' and new.pickup_point_id is not null then
    raise exception 'Au Canada, l''adresse de récupération est envoyée par e-mail à l''arrivée du colis : actualisez la page puis validez de nouveau.' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function ezial_private.trg_intl_shipments_canada_sans_point() from public, anon, authenticated;
drop trigger if exists intl_shipments_canada_sans_point on public.international_shipments;
create trigger intl_shipments_canada_sans_point before insert on public.international_shipments
  for each row execute function ezial_private.trg_intl_shipments_canada_sans_point();

-- ── 3. Fonctions (remplacements de texte contrôlés) ────────────────────────
do $patch$
declare v_def text; v_new text; a text; b text;
begin
  -- 3a. Commande : point refusé au Canada, jamais exigé ; réponse « adresse à l'arrivée » pour le Canada.
  v_def := replace(pg_get_functiondef('public.create_international_order(jsonb)'::regprocedure), E'\r', '');
  if position('country_code = ''CA''' in v_def) = 0 then
    v_new := v_def;
    a := $x$  select * into v_point from public.intl_pickup_points where id = nullif(payload->>'pickupPointId', '')::uuid and city_id = v_city.id and enabled;$x$;
    b := a || $x$
  if v_city.country_code = 'CA' and nullif(payload->>'pickupPointId', '') is not null then
    raise exception 'Au Canada, l''adresse de récupération est envoyée par e-mail à l''arrivée du colis : actualisez la page puis validez de nouveau.' using errcode = 'P0001';
  end if;$x$;
    if (length(v_new) - length(replace(v_new, a, ''))) / length(a) <> 1 then raise exception 'create_international_order a changé (point). Rien n''a été modifié.'; end if;
    v_new := replace(v_new, a, b);
    a := $x$  elsif v_point.id is null and not coalesce(v_city.pickup_on_arrival, false) then$x$;
    b := $x$  elsif v_point.id is null and not (coalesce(v_city.pickup_on_arrival, false) or v_city.country_code = 'CA') then$x$;
    if (length(v_new) - length(replace(v_new, a, ''))) / length(a) <> 1 then raise exception 'create_international_order a changé (exigence du point). Rien n''a été modifié.'; end if;
    v_new := replace(v_new, a, b);
    a := $x$'pickupOnArrival', coalesce(v_city.pickup_on_arrival, false),$x$;
    b := $x$'pickupOnArrival', (coalesce(v_city.pickup_on_arrival, false) or v_city.country_code = 'CA'),$x$;
    if (length(v_new) - length(replace(v_new, a, ''))) / length(a) <> 1 then raise exception 'create_international_order a changé (réponse). Rien n''a été modifié.'; end if;
    v_new := replace(v_new, a, b);
    execute v_new;
  end if;

  -- 3b. E-mail d'arrivée : la consigne « envoi par la Poste » est réservée à la France.
  v_def := replace(pg_get_functiondef('ezial_private.intl_enqueue_arrival_email(uuid)'::regprocedure), E'\r', '');
  if position('country_code = ''FR''' in v_def) = 0 then
    a := $x$  if v_from is not null then$x$;
    b := $x$  if v_from is not null and s.country_code = 'FR' then$x$;
    if (length(v_def) - length(replace(v_def, a, ''))) / length(a) <> 1 then raise exception 'intl_enqueue_arrival_email a changé. Rien n''a été modifié.'; end if;
    execute replace(v_def, a, b);
  end if;

  -- 3c. Arrivée : numéros des commandes sans adresse e-mail valide (notification seule).
  v_def := replace(pg_get_functiondef('public.admin_intl_set_arrival(uuid[],text,text,text)'::regprocedure), E'\r', '');
  if position('withoutEmail' in v_def) = 0 then
    v_new := v_def;
    a := $x$v_id uuid; v_done integer := 0; v_mails integer := 0; v_cities integer;$x$;
    b := $x$v_id uuid; v_done integer := 0; v_mails integer := 0; v_cities integer; v_no_mail text[] := '{}';$x$;
    if (length(v_new) - length(replace(v_new, a, ''))) / length(a) <> 1 then raise exception 'admin_intl_set_arrival a changé (déclarations). Rien n''a été modifié.'; end if;
    v_new := replace(v_new, a, b);
    a := $x$    if ezial_private.intl_enqueue_arrival_email(v_id) then v_mails := v_mails + 1; end if;$x$;
    b := $x$    if ezial_private.intl_enqueue_arrival_email(v_id) then v_mails := v_mails + 1;
    else v_no_mail := v_no_mail || (select o.order_number from public.orders o where o.id = v_id); end if;$x$;
    if (length(v_new) - length(replace(v_new, a, ''))) / length(a) <> 1 then raise exception 'admin_intl_set_arrival a changé (e-mail). Rien n''a été modifié.'; end if;
    v_new := replace(v_new, a, b);
    a := $x$  return jsonb_build_object('updated', v_done, 'emails', v_mails);$x$;
    b := $x$  return jsonb_build_object('updated', v_done, 'emails', v_mails, 'withoutEmail', to_jsonb(v_no_mail));$x$;
    if (length(v_new) - length(replace(v_new, a, ''))) / length(a) <> 1 then raise exception 'admin_intl_set_arrival a changé (réponse). Rien n''a été modifié.'; end if;
    v_new := replace(v_new, a, b);
    execute v_new;
  end if;
end $patch$;

-- Vérification (toutes à true) :
select 'Canada : adresse communiquée à l''arrivée' as controle, not exists (select 1 from public.intl_cities where country_code = 'CA' and not pickup_on_arrival) as ok
union all select 'Canada : aucun point de retrait actif', not exists (select 1 from public.intl_pickup_points pp join public.intl_cities ci on ci.id = pp.city_id where ci.country_code = 'CA' and pp.enabled)
union all select 'commande : point refusé au Canada', position('country_code = ''CA''' in pg_get_functiondef('public.create_international_order(jsonb)'::regprocedure)) > 0
union all select 'garde-fou en base', exists (select 1 from pg_trigger where tgname = 'intl_shipments_canada_sans_point')
union all select 'e-mail : consigne Poste réservée à la France', position('country_code = ''FR''' in pg_get_functiondef('ezial_private.intl_enqueue_arrival_email(uuid)'::regprocedure)) > 0
union all select 'arrivée : commandes sans e-mail signalées', position('withoutEmail' in pg_get_functiondef('public.admin_intl_set_arrival(uuid[],text,text,text)'::regprocedure)) > 0;

commit;
