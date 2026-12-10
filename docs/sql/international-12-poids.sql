-- Ezial International v12 — poids estimés plus justes (demande de la propriétaire, 10 déc. 2026).
--  * Vêtements légers par défaut ; lourds : jean, tenues traditionnelles (caftan, boubou, bazin), mode pudique
--    (abaya, jilbab, jalabiya), manteaux. Beauté et ongles beaucoup plus légers qu'avant (300 g par défaut).
--  * Quand plusieurs mots-clés correspondent (ex. type « Jeans, Pantalons »), le plus lourd est retenu.
--  * Le poids du colis reste la somme des articles (× quantité) + l'emballage.
-- Retour : international-12-poids-retour.sql.
begin;

create table if not exists ezial_private.intl_v12_sauvegarde (name text primary key, def text not null, saved_at timestamptz not null default now());
revoke all on table ezial_private.intl_v12_sauvegarde from public, anon, authenticated;
insert into ezial_private.intl_v12_sauvegarde (name, def)
select 'intl_item_weight', pg_get_functiondef('ezial_private.intl_item_weight(uuid,uuid)'::regprocedure)
where position('r.weight_g end desc' in pg_get_functiondef('ezial_private.intl_item_weight(uuid,uuid)'::regprocedure)) = 0
on conflict (name) do nothing;
create table if not exists ezial_private.intl_v12_regles as select * from public.intl_weight_rules;
revoke all on table ezial_private.intl_v12_regles from public, anon, authenticated;

do $$
declare v_def text; a text; b text;
begin
  v_def := replace(pg_get_functiondef('ezial_private.intl_item_weight(uuid,uuid)'::regprocedure), E'\r', '');
  if position('r.weight_g end desc' in v_def) = 0 then
    a := $x$order by (r.keyword <> '') desc, length(r.keyword) desc, (r.subcategory <> '') desc limit 1;$x$;
    b := $x$order by (r.keyword <> '') desc, case when r.keyword <> '' then r.weight_g end desc nulls last, (r.subcategory <> '') desc limit 1;$x$;
    if (length(v_def) - length(replace(v_def, a, ''))) / length(a) <> 1 then raise exception 'intl_item_weight a changé. Rien n''a été modifié.'; end if;
    execute replace(v_def, a, b);
  end if;
end $$;

insert into public.intl_weight_rules (category, subcategory, keyword, weight_g, label) values
  -- Vêtements légers
  ('vetements', '', '', 200, 'Autre vêtement (léger)'),
  ('vetements', '', 't-shirt', 150, 'T-shirt'),
  ('vetements', '', 'tee-shirt', 150, 'T-shirt'),
  ('vetements', '', 'top', 150, 'Top'),
  ('vetements', '', 'blouse', 150, 'Blouse'),
  ('vetements', '', 'chemise', 180, 'Chemise'),
  ('vetements', '', 'maillot', 150, 'Maillot de bain'),
  ('vetements', '', 'robe', 200, 'Robe'),
  ('vetements', '', 'robe courte', 200, 'Robe courte'),
  ('vetements', '', 'robe longue', 300, 'Robe longue'),
  ('vetements', '', 'ensemble', 300, 'Ensemble deux pièces'),
  ('vetements', '', 'pantalon', 300, 'Pantalon'),
  ('vetements', '', 'jogging', 300, 'Jogging'),
  ('vetements', '', 'pull', 350, 'Pull'),
  ('vetements', '', 'sweat', 350, 'Sweat'),
  ('vetements', '', 'hijab', 100, 'Hijab'),
  ('vetements', '', 'khimar', 250, 'Khimar'),
  ('vetements', '', 'burkini', 400, 'Burkini'),
  -- Vêtements lourds
  ('vetements', '', 'jean', 550, 'Jean'),
  ('vetements', '', 'caftan', 600, 'Caftan'),
  ('vetements', '', 'kaftan', 600, 'Caftan'),
  ('vetements', '', 'traditionnel', 600, 'Tenue traditionnelle'),
  ('vetements', '', 'boubou', 600, 'Boubou'),
  ('vetements', '', 'bazin', 600, 'Bazin'),
  ('vetements', '', 'abaya', 500, 'Abaya'),
  ('vetements', '', 'jilbab', 500, 'Jilbab'),
  ('vetements', '', 'jalabiya', 500, 'Jalabiya'),
  ('vetements', '', 'veste', 450, 'Veste'),
  ('vetements', '', 'blazer', 450, 'Blazer'),
  ('vetements', '', 'manteau', 700, 'Manteau'),
  -- Beauté
  ('beaute', '', '', 100, 'Beauté (autre)'),
  ('beaute', 'mains-et-pieds', '', 60, 'Ongles et mains'),
  ('beaute', 'maquillage', '', 80, 'Maquillage'),
  ('beaute', 'skincare', '', 150, 'Soin de la peau'),
  ('beaute', 'soins-capillaires', '', 200, 'Soin des cheveux'),
  ('beaute', '', 'faux cils', 30, 'Faux cils'),
  -- Parfums sans contenance indiquée
  ('parfums', '', 'brume', 320, 'Brume'),
  ('parfums', '', 'bougie', 350, 'Bougie')
on conflict (category, subcategory, keyword) do update set weight_g = excluded.weight_g, label = excluded.label;

select 'poids le plus lourd retenu' as controle, position('r.weight_g end desc' in pg_get_functiondef('ezial_private.intl_item_weight(uuid,uuid)'::regprocedure)) > 0 as ok
union all select 'règles vêtements', (select weight_g from public.intl_weight_rules where category = 'vetements' and subcategory = '' and keyword = '') = 200;

commit;
