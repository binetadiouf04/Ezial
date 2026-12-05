-- ============================================================================
-- Ezial International v5 : pages SEO « Livraison internationale » (demande du 4 déc. 2026).
--
-- 1. public.intl_seo_pages : titre SEO, meta description, H1, introduction et questions fréquentes propres à la page
--    principale (clé 'main') et à chaque pays (code ISO à 2 lettres). Facultatif : sans ligne, les textes sont générés
--    à partir de la configuration (pays, villes, tarifs, délais, points). Modifiable dans Ezial Admin, jamais en direct
--    (RLS sans politique, accès par fonctions).
-- 2. international_public_info() renvoie aussi 'seo' : les textes de la page principale et des pays RÉELLEMENT proposés
--    (destination complète). Un pays inactif ou incomplet n'apparaît jamais : aucune promesse de livraison.
-- 3. international_public_products(pays, limite) : produits actuellement expédiables (offre active, boutique et produit
--    actifs, en stock, éligibles vers un pays proposé). Seulement des identifiants, aucune règle interne exposée.
-- 4. international_public_product_countries(produit) : pays proposés vers lesquels ce produit est expédiable.
-- 5. admin_intl_seo_list() / admin_intl_seo_save(clé, données) : édition par les admins seulement.
-- 6. Toute modification de la configuration internationale ou des textes SEO marque le catalogue comme modifié :
--    la tâche horaire existante (seo-rebuild-hourly) relance alors le build Cloudflare, qui régénère les pages
--    statiques et le sitemap. Aucune nouvelle tâche planifiée.
-- Rien n'est activé : l'offre internationale reste dans l'état où elle est. Retour arrière : international-5-seo-retour.sql.
-- ============================================================================
begin;

-- 1. Textes SEO éditables -----------------------------------------------------------------------------------------------
create table if not exists public.intl_seo_pages (
  key text primary key check (key = 'main' or key ~ '^[A-Z]{2}$'),
  title text check (title is null or char_length(title) between 10 and 60),
  description text check (description is null or char_length(description) between 50 and 160),
  h1 text check (h1 is null or char_length(h1) between 5 and 90),
  intro text check (intro is null or char_length(intro) <= 1200),
  faq jsonb not null default '[]'::jsonb check (jsonb_typeof(faq) = 'array' and jsonb_array_length(faq) <= 10),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.intl_seo_pages enable row level security;
revoke all on table public.intl_seo_pages from public, anon, authenticated;

-- 2. Données publiques : textes SEO des pages publiées -------------------------------------------------------------------
create or replace function public.international_public_info()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_countries jsonb; v_codes text[];
begin
  if not coalesce((select s.enabled from public.international_settings s where s.id), false) then
    return jsonb_build_object('enabled', false);
  end if;
  v_countries := (select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_array_elements(ezial_private.intl_destinations(false)) x
                   where jsonb_array_length(x->'cities') > 0);
  v_codes := array(select x->>'code' from jsonb_array_elements(v_countries) x);
  return jsonb_build_object('enabled', true,
    'countries', v_countries,
    'categories', coalesce((select jsonb_agg(jsonb_build_object('country', r.country_code, 'category', r.category, 'subcategory', r.subcategory, 'eligible', r.eligible, 'note', r.note))
                             from public.intl_category_rules r), '[]'::jsonb),
    -- Textes SEO (international-5-seo.sql) : page principale et pays proposés seulement.
    'seo', coalesce((select jsonb_object_agg(sp.key, jsonb_build_object('title', sp.title, 'description', sp.description, 'h1', sp.h1, 'intro', sp.intro, 'faq', sp.faq))
                      from public.intl_seo_pages sp where sp.key = 'main' or sp.key = any(v_codes)), '{}'::jsonb));
end; $$;
revoke all on function public.international_public_info() from public;
grant execute on function public.international_public_info() to anon, authenticated;

-- Pays proposés (destination complète), offre active ; tableau vide sinon.
create or replace function ezial_private.intl_public_country_codes()
returns text[] language sql stable security definer set search_path = '' as $$
  select case when coalesce((select s.enabled from public.international_settings s where s.id), false)
    then coalesce(array(select x->>'code' from jsonb_array_elements(ezial_private.intl_destinations(false)) x where jsonb_array_length(x->'cities') > 0), '{}'::text[])
    else '{}'::text[] end;
$$;
revoke all on function ezial_private.intl_public_country_codes() from public, anon, authenticated;

-- 3. Produits expédiables (sélection dynamique des pages) ---------------------------------------------------------------
create or replace function public.international_public_products(p_country text default null, p_limit integer default 12)
returns uuid[] language plpgsql stable security definer set search_path = '' as $$
declare v_codes text[] := ezial_private.intl_public_country_codes(); v_limit integer := least(greatest(coalesce(p_limit, 12), 1), 48);
begin
  if cardinality(v_codes) = 0 then return '{}'::uuid[]; end if;
  if p_country is not null then
    if not (upper(p_country) = any(v_codes)) then return '{}'::uuid[]; end if;
    v_codes := array[upper(p_country)];
  end if;
  return coalesce((
    select array_agg(q.id order by q.created_at desc, q.id)
      from (select p.id, p.created_at
              from public.products p
              join public.shops s on s.id = p.shop_id and s.status = 'active'
             where p.status = 'active'
               and exists (select 1 from public.product_variants v where v.product_id = p.id and v.stock > 0)
               and exists (select 1 from unnest(v_codes) c where ezial_private.intl_product_eligible_in(p.id, c))
             order by p.created_at desc, p.id
             limit v_limit) q), '{}'::uuid[]);
end; $$;
revoke all on function public.international_public_products(text, integer) from public;
grant execute on function public.international_public_products(text, integer) to anon, authenticated;

-- 4. Pays vers lesquels un produit est expédiable (fiche produit) ---------------------------------------------------------
create or replace function public.international_public_product_countries(p_product_id uuid)
returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array(
    select c from unnest(ezial_private.intl_public_country_codes()) with ordinality u(c, n)
     where exists (select 1 from public.products p join public.shops s on s.id = p.shop_id and s.status = 'active'
                    where p.id = p_product_id and p.status = 'active')
       and ezial_private.intl_product_eligible_in(p_product_id, c)
     order by n), '{}'::text[]);
$$;
revoke all on function public.international_public_product_countries(uuid) from public;
grant execute on function public.international_public_product_countries(uuid) to anon, authenticated;

-- 5. Administration --------------------------------------------------------------------------------------------------------
create or replace function public.admin_intl_seo_list()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_codes text[];
begin
  perform ezial_private.assert_admin();
  v_codes := ezial_private.intl_public_country_codes();
  return jsonb_build_object(
    'enabled', coalesce((select s.enabled from public.international_settings s where s.id), false),
    'countries', coalesce((select jsonb_agg(jsonb_build_object('code', c.code, 'name', c.name, 'enabled', c.enabled, 'published', c.code = any(v_codes)) order by c.sort, c.name)
                            from public.intl_countries c), '[]'::jsonb),
    'pages', coalesce((select jsonb_agg(jsonb_build_object('key', sp.key, 'title', sp.title, 'description', sp.description, 'h1', sp.h1, 'intro', sp.intro,
                                                           'faq', sp.faq, 'updatedAt', sp.updated_at) order by sp.key)
                        from public.intl_seo_pages sp), '[]'::jsonb));
end; $$;
revoke all on function public.admin_intl_seo_list() from public, anon;
grant execute on function public.admin_intl_seo_list() to authenticated;

create or replace function public.admin_intl_seo_save(p_key text, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_key text := case when p_key = 'main' then 'main' else upper(btrim(coalesce(p_key, ''))) end;
  v_title text := nullif(btrim(coalesce(p_data->>'title', '')), '');
  v_desc text := nullif(btrim(coalesce(p_data->>'description', '')), '');
  v_h1 text := nullif(btrim(coalesce(p_data->>'h1', '')), '');
  v_intro text := nullif(btrim(coalesce(p_data->>'intro', '')), '');
  v_faq jsonb := '[]'::jsonb; v_item jsonb; v_q text; v_a text;
begin
  perform ezial_private.assert_admin();
  if v_key <> 'main' and not exists (select 1 from public.intl_countries c where c.code = v_key) then
    raise exception 'Page inconnue : choisissez la page principale ou un pays configuré.' using errcode = 'P0001';
  end if;
  if v_title is not null and char_length(v_title) not between 10 and 60 then raise exception 'Titre SEO : 10 à 60 caractères.' using errcode = 'P0001'; end if;
  if v_desc is not null and char_length(v_desc) not between 50 and 160 then raise exception 'Meta description : 50 à 160 caractères.' using errcode = 'P0001'; end if;
  if v_h1 is not null and char_length(v_h1) not between 5 and 90 then raise exception 'Titre de la page (H1) : 5 à 90 caractères.' using errcode = 'P0001'; end if;
  if v_intro is not null and char_length(v_intro) > 1200 then raise exception 'Introduction : 1 200 caractères au plus.' using errcode = 'P0001'; end if;
  if p_data ? 'faq' and jsonb_typeof(p_data->'faq') = 'array' then
    for v_item in select x from jsonb_array_elements(p_data->'faq') x loop
      v_q := nullif(btrim(coalesce(v_item->>'q', '')), ''); v_a := nullif(btrim(coalesce(v_item->>'a', '')), '');
      continue when v_q is null and v_a is null;
      if v_q is null or v_a is null then raise exception 'Chaque question doit avoir sa réponse.' using errcode = 'P0001'; end if;
      if char_length(v_q) not between 5 and 200 then raise exception 'Question : 5 à 200 caractères.' using errcode = 'P0001'; end if;
      if char_length(v_a) not between 10 and 1000 then raise exception 'Réponse : 10 à 1 000 caractères.' using errcode = 'P0001'; end if;
      v_faq := v_faq || jsonb_build_array(jsonb_build_object('q', v_q, 'a', v_a));
    end loop;
  end if;
  if jsonb_array_length(v_faq) > 10 then raise exception '10 questions au plus.' using errcode = 'P0001'; end if;

  if v_title is null and v_desc is null and v_h1 is null and v_intro is null and jsonb_array_length(v_faq) = 0 then
    delete from public.intl_seo_pages where key = v_key;   -- retour aux textes générés automatiquement
    return jsonb_build_object('key', v_key, 'reset', true);
  end if;
  insert into public.intl_seo_pages (key, title, description, h1, intro, faq, updated_at, updated_by)
  values (v_key, v_title, v_desc, v_h1, v_intro, v_faq, now(), (select auth.uid()))
  on conflict (key) do update set title = excluded.title, description = excluded.description, h1 = excluded.h1, intro = excluded.intro,
    faq = excluded.faq, updated_at = now(), updated_by = excluded.updated_by;
  return jsonb_build_object('key', v_key, 'reset', false);
end; $$;
revoke all on function public.admin_intl_seo_save(text, jsonb) from public, anon;
grant execute on function public.admin_intl_seo_save(text, jsonb) to authenticated;

-- 6. Reconstruction automatique des pages statiques -------------------------------------------------------------------------
do $t$
declare r text;
begin
  foreach r in array array['international_settings', 'intl_countries', 'intl_cities', 'intl_pickup_points', 'intl_category_rules', 'intl_product_rules', 'intl_seo_pages'] loop
    execute format('drop trigger if exists trg_mark_seo_catalog_changed on public.%I', r);
    execute format('create trigger trg_mark_seo_catalog_changed after insert or update or delete on public.%I for each statement execute function ezial_private.mark_catalog_changed()', r);
  end loop;
end $t$;

commit;

-- Contrôles (chaque ligne « ok » à true) :
select 'table des textes SEO' as controle, to_regclass('public.intl_seo_pages') is not null as ok
union all select 'textes SEO dans les données publiques (offre active seulement)', position('international-5-seo' in pg_get_functiondef('public.international_public_info()'::regprocedure)) > 0
union all select 'sélection de produits expédiables', to_regprocedure('public.international_public_products(text,integer)') is not null
union all select 'reconstruction automatique branchée (7 tables)', (select count(*) = 7 from pg_trigger where tgname = 'trg_mark_seo_catalog_changed'
                   and tgrelid::regclass::text in ('international_settings', 'intl_countries', 'intl_cities', 'intl_pickup_points', 'intl_category_rules', 'intl_product_rules', 'intl_seo_pages'));
