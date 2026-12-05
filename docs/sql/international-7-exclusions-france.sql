-- ============================================================================
-- Ezial International v7 : exclusions France (demande du 5 déc. 2026).
-- « Pour toute expédition Ezial à destination de la France, les sacs et les sneakers sont exclus », uniquement au sein
-- de leurs catégories : les autres accessoires et les autres types de chaussures gardent leurs règles.
--
-- 1. Sacs : règles France sur les sous-catégories de « Sacs & Maroquinerie » qui sont des sacs (sacs à main, sacs
--    bandoulière, sacs à dos, pochette). Portefeuilles inchangés.
-- 2. Sneakers : nouvelle règle par caractéristique (public.intl_attribute_rules) : France, Chaussures,
--    « Type de chaussure » = « Baskets » (appellation des sneakers dans le formulaire vendeur, femme et homme).
--    Exception (décision du 5 déc. 2026) : les sacs et chaussures « Made in Sénégal », c'est-à-dire marqués
--    « Fait à la main » par le vendeur, restent expédiables vers la France (priorité plus haute que l'exclusion).
-- 3. ezial_private.intl_product_eligible_in : exception par produit (Admin) > règle par caractéristique >
--    sous-catégorie > catégorie > non expédiable. Utilisée par le devis, le panier et create_international_order :
--    la commande est refusée côté serveur si un article exclu y figure.
-- 4. international_country_check(pays, produits) : articles non expédiables vers ce pays, dès le choix du pays.
-- 5. international_public_info renvoie aussi 'attributeRules' (pages publiques : « Chaussures (sauf Baskets) »).
-- Retour arrière : international-7-exclusions-france-retour.sql.
-- ============================================================================
begin;

-- 1. Sacs (France)
insert into public.intl_category_rules (country_code, category, subcategory, eligible, note)
select 'FR', 'sacs', s, false, 'Sacs exclus des expéditions vers la France'
  from unnest(array['sacs-a-main', 'sacs-bandouliere', 'sacs-a-dos', 'pochette']) s
on conflict do nothing;

-- 2. Règles par caractéristique
create table if not exists public.intl_attribute_rules (
  country_code text not null check (country_code = '*' or country_code ~ '^[A-Z]{2}$'),
  category text not null,
  attribute text not null,
  value text not null,
  eligible boolean not null default false,
  note text,
  primary key (country_code, category, attribute, value)
);
-- Plusieurs règles peuvent viser un même produit : la priorité la plus haute l'emporte (exception « Fait à la main »).
alter table public.intl_attribute_rules add column if not exists priority integer not null default 0;
alter table public.intl_attribute_rules enable row level security;
revoke all on table public.intl_attribute_rules from public, anon, authenticated;
insert into public.intl_attribute_rules (country_code, category, attribute, value, eligible, note)
values ('FR', 'chaussures', 'Type de chaussure', 'Baskets', false, 'Sneakers exclues des expéditions vers la France')
on conflict do nothing;
insert into public.intl_attribute_rules (country_code, category, attribute, value, eligible, note, priority)
values ('FR', 'sacs', 'Fait à la main', 'Oui', true, 'Made in Sénégal (fait à la main) : expédiable vers la France', 10),
       ('FR', 'chaussures', 'Fait à la main', 'Oui', true, 'Made in Sénégal (fait à la main) : expédiable vers la France', 10)
on conflict (country_code, category, attribute, value) do update set eligible = excluded.eligible, note = excluded.note, priority = excluded.priority;

-- 3. Éligibilité
create or replace function ezial_private.intl_product_eligible_in(p_product_id uuid, p_country text)
returns boolean language sql stable security definer set search_path = '' as $function$
  select coalesce(
    (select r.eligible from public.intl_product_rules r where r.product_id = p.id and r.country_code in (coalesce(p_country, '*'), '*') order by (r.country_code = '*') limit 1),
    -- Règle par caractéristique (international-7-exclusions-france.sql), ex. France · Chaussures · « Type de chaussure » = Baskets.
    (select r.eligible from public.intl_attribute_rules r
      where r.category = p.category and r.country_code in (coalesce(p_country, '*'), '*')
        and jsonb_typeof(p.descriptive_attributes -> r.attribute) = 'array' and (p.descriptive_attributes -> r.attribute) ? r.value
      order by r.priority desc, (r.country_code = '*') limit 1),
    (select r.eligible from public.intl_category_rules r where r.category = p.category and r.subcategory = coalesce(p.subcategory, '') and r.subcategory <> ''
        and r.country_code in (coalesce(p_country, '*'), '*') order by (r.country_code = '*') limit 1),
    (select r.eligible from public.intl_category_rules r where r.category = p.category and r.subcategory = ''
        and r.country_code in (coalesce(p_country, '*'), '*') order by (r.country_code = '*') limit 1),
    false)
  from public.products p where p.id = p_product_id;
$function$;
revoke all on function ezial_private.intl_product_eligible_in(uuid, text) from public, anon, authenticated;

-- 4. Vérification dès le choix du pays
create or replace function public.international_country_check(p_country text, p_product_ids uuid[])
returns uuid[] language sql stable security definer set search_path = '' as $function$
  select coalesce(array_agg(x.id), '{}'::uuid[])
    from (select distinct unnest(p_product_ids[1:200]) as id) x
   where upper(coalesce(p_country, '')) ~ '^[A-Z]{2}$'
     and exists (select 1 from public.products p where p.id = x.id)
     and not ezial_private.intl_product_eligible_in(x.id, upper(p_country));
$function$;
revoke all on function public.international_country_check(text, uuid[]) from public;
grant execute on function public.international_country_check(text, uuid[]) to anon, authenticated;

-- 5. Pages publiques : règles par caractéristique
do $patch$
declare v_def text := replace(pg_get_functiondef('public.international_public_info()'::regprocedure), E'\r', '');
  v_old text := $o$    'seo', coalesce(($o$;
  v_new text := $n$    'attributeRules', coalesce((select jsonb_agg(jsonb_build_object('country', r.country_code, 'category', r.category, 'attribute', r.attribute, 'value', r.value, 'eligible', r.eligible, 'priority', r.priority))
                                 from public.intl_attribute_rules r), '[]'::jsonb),
    'seo', coalesce(($n$;
begin
  if position('attributeRules' in v_def) > 0 then return; end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then
    raise exception 'international_public_info a changé : repère introuvable. Rien n''a été modifié.';
  end if;
  execute replace(v_def, v_old, v_new);
end $patch$;

drop trigger if exists trg_mark_seo_catalog_changed on public.intl_attribute_rules;
create trigger trg_mark_seo_catalog_changed after insert or update or delete on public.intl_attribute_rules
  for each statement execute function ezial_private.mark_catalog_changed();

commit;
