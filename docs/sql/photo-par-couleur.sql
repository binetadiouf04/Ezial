-- Photo par couleur (demande de la personne, 31 déc. 2026).
-- Appliquée en production le 31 déc. 2026 (accord de la personne), avec docs/sql/photo-par-couleur-association.sql.
-- Avant : une photo n'était reliée qu'à UNE variante (« rouge M »). Une cliente qui prenait « rouge L » avait dans sa
-- commande la photo principale, souvent d'une autre couleur ; vendeurs, livreurs et fournisseurs voyaient la mauvaise photo.
-- Après : la photo porte le nom de sa couleur (product_images.color) et toute ligne de commande enregistre la photo de la
-- couleur choisie, à la création comme quand l'admin corrige la taille ou la couleur. Aucun montant n'est touché.
-- Retour : docs/sql/photo-par-couleur-retour.sql

alter table public.product_images add column if not exists color text;

-- Supprimer une taille ne doit jamais supprimer la photo de la couleur (la clé était en « on delete cascade »).
do $m$
declare v_name text;
begin
  select conname into v_name from pg_constraint
   where conrelid = 'public.product_images'::regclass and contype = 'f' and confrelid = 'public.product_variants'::regclass;
  execute format('alter table public.product_images drop constraint %I', v_name);
  execute format('alter table public.product_images add constraint %I foreign key (variant_id) references public.product_variants(id) on delete set null', v_name);
end $m$;

create or replace function ezial_private.variant_color(p_attributes jsonb)
returns text language sql immutable set search_path to '' as $f$
  select coalesce(nullif(p_attributes->>'Couleur', ''), nullif(p_attributes->>'Couleur / Teinte', ''),
                  nullif(p_attributes->>'Couleur / Imprimé', ''), nullif(p_attributes->>'Motif / Imprimé', ''))
$f$;

create or replace function ezial_private.trg_order_items_color_photo()
returns trigger language plpgsql security definer set search_path to '' as $f$
declare v_color text; v_path text;
begin
  -- Une photo ne doit jamais empêcher une commande.
  begin
    select ezial_private.variant_color(v.attributes) into v_color from public.product_variants v where v.id = new.variant_id;
    v_color := coalesce(case when jsonb_typeof(to_jsonb(new.selected_options)) = 'object' then ezial_private.variant_color(to_jsonb(new.selected_options)) end, v_color);
    if v_color is not null then
      select i.storage_path into v_path from public.product_images i
       where i.product_id = new.product_id and i.color = v_color and coalesce(i.media_type, 'image') = 'image'
       order by (i.is_primary is true) desc, i.sort_order limit 1;
    end if;
    if v_path is null and (tg_op = 'UPDATE' or coalesce(new.image_url, '') = '') then
      select i.storage_path into v_path from public.product_images i
       where i.product_id = new.product_id and coalesce(i.media_type, 'image') = 'image'
       order by (i.is_primary is true) desc, i.sort_order limit 1;
    end if;
    if v_path is not null then new.image_url := v_path; end if;
  exception when others then null;
  end;
  return new;
end; $f$;
revoke all on function ezial_private.trg_order_items_color_photo() from public, anon, authenticated;

drop trigger if exists b_order_items_color_photo on public.order_items;
create trigger b_order_items_color_photo before insert or update of variant_id, selected_options on public.order_items
  for each row execute function ezial_private.trg_order_items_color_photo();

-- E-mails et écran de l'équipe : la photo de la ligne de commande d'abord, sinon la photo principale.
do $m$
declare r record; v_def text; v_new text;
begin
  for r in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where (n.nspname, p.proname) in (('public', 'team_orders'), ('ezial_private', 'enqueue_order_email')) loop
    v_def := pg_get_functiondef(r.oid);
    v_new := replace(v_def, 'order by pi.is_primary desc, pi.sort_order limit 1', 'order by (pi.storage_path = oi.image_url) desc nulls last, pi.is_primary desc, pi.sort_order limit 1');
    if v_new = v_def and v_def not like '%pi.storage_path = oi.image_url%' then raise exception 'Texte attendu absent de %', r.proname; end if;
    execute v_new;
  end loop;
end $m$;

-- Photos déjà reliées à une variante : leur couleur est connue.
update public.product_images i set color = ezial_private.variant_color(v.attributes)
  from public.product_variants v where v.id = i.variant_id and i.color is null;

notify pgrst, 'reload schema';
