-- Ezial International v13 — style « Mode africaine » ou « Mode modeste » = vêtement lourd (demande de la propriétaire, 10 déc. 2026).
--  * Le style choisi par la vendeuse (caractéristique « Style ») compte désormais dans l'estimation du poids.
--  * Mode africaine : 600 g ; Mode modeste : 500 g (comme caftans, tenues traditionnelles, abayas).
-- Retour : international-13-style-lourd-retour.sql.
begin;
create table if not exists ezial_private.intl_v13_sauvegarde (name text primary key, def text not null, saved_at timestamptz not null default now());
revoke all on table ezial_private.intl_v13_sauvegarde from public, anon, authenticated;
insert into ezial_private.intl_v13_sauvegarde (name, def)
select 'intl_item_weight', pg_get_functiondef('ezial_private.intl_item_weight(uuid,uuid)'::regprocedure)
where position($x$descriptive_attributes->>'Style'$x$ in pg_get_functiondef('ezial_private.intl_item_weight(uuid,uuid)'::regprocedure)) = 0
on conflict (name) do nothing;
do $$
declare v_def text; a text; b text;
begin
  v_def := replace(pg_get_functiondef('ezial_private.intl_item_weight(uuid,uuid)'::regprocedure), E'\r', '');
  if position($x$descriptive_attributes->>'Style'$x$ in v_def) = 0 then
    a := $x$p.descriptive_attributes->>'Type de vêtement', p.name)$x$;
    b := $x$p.descriptive_attributes->>'Type de vêtement', p.descriptive_attributes->>'Style', p.name)$x$;
    if (length(v_def) - length(replace(v_def, a, ''))) / length(a) <> 1 then raise exception 'intl_item_weight a changé. Rien n''a été modifié.'; end if;
    execute replace(v_def, a, b);
  end if;
end $$;
insert into public.intl_weight_rules (category, subcategory, keyword, weight_g, label) values
  ('vetements', '', 'mode africaine', 600, 'Mode africaine'),
  ('vetements', '', 'mode modeste', 500, 'Mode modeste'),
  ('vetements', '', 'abaya', 500, 'Abaya')
on conflict (category, subcategory, keyword) do update set weight_g = excluded.weight_g, label = excluded.label;
select 'style pris en compte' as controle, position($x$descriptive_attributes->>'Style'$x$ in pg_get_functiondef('ezial_private.intl_item_weight(uuid,uuid)'::regprocedure)) > 0 as ok;
commit;
