-- Association des photos déjà en ligne à leur couleur (photos regardées une par une le 31 déc. 2026).
-- Format : référence, puis « position de la photo + couleur ». Position : photo principale d'abord, puis l'ordre de la galerie, vidéos exclues.
-- À lancer après docs/sql/photo-par-couleur.sql. Une couleur absente des variantes du produit arrête tout.
do $m$
declare v_bad text;
begin
  create temp table t_couleur on commit drop as
  select 'EZ-' || split_part(l, ' ', 1) as ref, split_part(x, ' ', 1)::int as pos, substr(x, strpos(x, ' ') + 1) as color
    from regexp_split_to_table($d$DJE-0002 0 Bordeaux
EZI-0070 0 Noir|1 Argenté|2 Doré
EZI-0071 0 Noir|1 Vert|2 Orange
EZI-0072 0 Noir|1 Or rose
EZI-0073 0 Noir|1 Argenté|2 Marron
EZI-0077 0 Doré|1 Argenté|2 Or rose
EZI-0079 0 Blanc|1 Noir
EZI-0080 0 Blanc|1 Bleu
EZI-0081 0 Noir|1 Argenté|2 Marron
EZI-0111 0 Rouge|1 Or|2 Vert sauge|3 Corail|4 Vert|5 Argent
EZI-0112 0 Chocolat|1 Blanc
EZI-0114 0 Blanc|1 Noir|2 Beige
EZI-0115 0 Blanc|1 Rouge
EZI-0116 0 Vert menthe|1 Noir|2 Rouge|3 Jaune
EZI-0118 0 Noir|1 Bordeaux foncé|2 Blanc|3 Marron|4 Beige
EZI-0124 0 Beige|1 Gris|2 Blanc|3 Marron
EZI-0125 0 Jaune|1 Marron|2 Blanc|3 Vert kaki
EZI-0126 0 Bleu ciel|1 Orange
EZI-0127 0 Terracotta|1 Jaune
EZI-0130 0 Noir|1 Crème|2 Bronze|3 Bleu roi|4 Rose poudré|5 Bleu ciel|6 Prune
EZI-0131 0 Jaune
EZI-0132 0 Noir|1 Bleu marine|2 Marron|4 Gris|5 Bordeaux foncé
EZI-0136 0 Rouge|1 Noir|2 Blanc|3 Gris|4 Or|5 Marron
EZI-0137 0 Blanc|1 Vert sauge
EZI-0138 0 Noir|1 Rouge|2 Beige|3 Bleu|4 Cuivre|5 Vert sauge
EZI-0139 0 Noir|1 Rouge|2 Blanc
EZI-0140 0 Noir|1 Beige|2 Marron
EZI-0141 0 Blanc|1 Noir|2 Rouge
EZI-0142 1 Rose bonbon|2 Bleu ciel|3 Vert sauge|4 Écru
EZI-0143 0 Rose bonbon|1 Noir|2 Bleu pastel|3 Rouge|4 Blanc
EZI-0144 0 Noir|1 Beige|2 Gris|3 Marron|4 Orange
EZI-0145 0 Bleu|1 Rose|2 Marron
EZI-0146 0 Noir|1 Marron|2 Vert émeraude
EZI-0147 0 Rouge|1 Blanc|2 Vert olive|3 Marron|4 Beige
EZI-0153 0 Noir|1 Marron chocolat
EZI-0158 0 Marron|1 Blanc|2 Taupe|3 Bleu pastel
EZI-0159 0 Noir|1 Bleu ciel|2 Rouille|3 Marron|4 Vert citron
EZI-0160 0 Rouge|1 Blanc
EZI-0161 0 Noir|1 Blanc|2 Bleu ciel|3 Camel
EZI-0162 0 Bordeaux|1 Blanc|2 Chocolat|3 Bleu nuit|4 Orange
EZI-0163 0 Rouge|1 Chocolat|2 Rose bonbon
EZI-0164 0 Rouge|1 Blanc|2 Marron|3 Noir
EZI-0167 0 Noir|1 Fuchsia|2 Mauve|3 Bleu roi|4 Vert
EZI-0169 0 Rouge|1 Marron
EZI-0170 0 Noir|1 Rouge|2 Jaune|3 Vert|4 Fuchsia|5 Blanc
EZI-0171 0 Noir|1 Bordeaux foncé|2 Rouille|3 Bleu ciel|4 Marron
EZI-0172 0 Bleu délavé|1 Rouge|2 Blanc
EZI-0173 0 Noir|1 Blanc|2 Bleu roi
EZI-0174 0 Rouge|1 Noir
EZI-0175 0 Blanc|1 Noir|2 Rouge
EZI-0176 0 Marron|1 Jaune|2 Vert kaki
EZI-0177 0 Chocolat|1 Bordeaux|2 Noir
EZI-0178 0 Orange|1 Noir|2 Bordeaux|3 Ivoire|4 Marron|5 Vert olive
EZI-0180 0 Chocolat|1 Terracotta|2 Noir|3 Blanc
EZI-0181 0 Vert kaki|1 Marron|2 Noir|3 Bordeaux
EZI-0182 0 Rouge|1 Vert émeraude|2 Blanc
EZI-0183 0 Prune|1 Blanc|2 Moutarde|3 Bleu
EZI-0185 0 Bleu ciel|1 Noir|2 Jaune|3 Bordeaux
EZI-0186 0 Fuchsia|1 Noir|2 Rouge|3 Rose|4 Blanc
EZI-0203 0 Noir|1 Blanc|2 Rose
EZI-0204 0 Noir|1 Beige|2 Lilas
EZI-0205 0 Noir|1 Marron|2 Vert olive|3 Jaune
EZI-0206 0 Blanc|1 Terracotta|2 Gris|3 Vert citron|4 Fuchsia
EZI-0210 0 Blanc|1 Bleu ciel
EZI-0212 0 Ivoire|1 Lilas|2 Noir|3 Bordeaux
EZI-0220 0 Noir|1 Blanc|2 Rouge|3 Rose
EZI-0222 0 Blanc|1 Noir|2 Rouge|3 Bleu ciel
EZI-0224 0 Bleu marine|1 Orange|2 Vert sauge|3 Vert
GUE-0003 0 Blanc|1 Rose bonbon|2 Rouge
GUE-0005 0 Beige
GUE-0007 0 Rouge|1 Noir
GUE-0008 0 Blanc
KIM-0003 0 Blanc|1 Noir|2 Rouge|3 Beige
KIM-0005 0 Marron|1 Beige
SER-0001 0 Blanc|1 Bleu
SER-0002 0 Rouge|2 Bleu
SER-0003 0 Rouge$d$, E'\n') l, regexp_split_to_table(substr(l, strpos(l, ' ') + 1), '\|') x;
  create temp table t_photo on commit drop as
  select p.id as product_id, p.reference as ref, i.id, row_number() over (partition by p.id order by (i.is_primary is true) desc, coalesce(i.sort_order, 0), i.id) - 1 as pos
    from public.products p join public.product_images i on i.product_id = p.id and coalesce(i.media_type, 'image') = 'image'
   where p.archived_at is null;
  select string_agg(c.ref || ' ' || c.pos || ' ' || c.color, ', ') into v_bad from t_couleur c
    left join t_photo f on f.ref = c.ref and f.pos = c.pos
   where f.id is null or not exists (select 1 from public.product_variants v where v.product_id = f.product_id and ezial_private.variant_color(v.attributes) = c.color);
  if v_bad is not null then raise exception 'Association impossible : %', v_bad; end if;
  update public.product_images i set color = c.color,
         variant_id = coalesce(i.variant_id, (select v.id from public.product_variants v where v.product_id = i.product_id and ezial_private.variant_color(v.attributes) = c.color order by v.created_at, v.id limit 1))
    from t_couleur c join t_photo f on f.ref = c.ref and f.pos = c.pos where i.id = f.id;
end $m$;

-- EZ-EZI-0131 : plusieurs photos ont le même rang, les photos orange sont donc désignées par leur identifiant.
update public.product_images i set color = 'Orange',
       variant_id = coalesce(i.variant_id, (select v.id from public.product_variants v where v.product_id = i.product_id and v.attributes->>'Couleur' = 'Orange' order by v.created_at, v.id limit 1))
 where i.id in ('554b7c1f-617a-4616-a038-9ec15c493920', 'ebbec95b-d5b2-44a8-a06d-06e23a43361a');

-- Commandes déjà passées : la photo de la couleur choisie remplace la photo principale (l'ancienne est gardée à part).
create table if not exists ezial_private.photo_couleur_sauvegarde (order_item_id uuid primary key, image_url text, saved_at timestamptz not null default now());
insert into ezial_private.photo_couleur_sauvegarde (order_item_id, image_url) select id, image_url from public.order_items on conflict do nothing;
update public.order_items set selected_options = selected_options
 where exists (select 1 from public.product_images i where i.product_id = order_items.product_id and i.color is not null);
