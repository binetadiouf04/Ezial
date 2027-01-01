-- 1er janv. 2027 — La senteur (huiles, parfums) a sa photo, comme la couleur : même règle que src/lib/colorPhotoCore.ts.
-- Retour : rejouer variant_color de docs/sql/photo-par-couleur.sql.
create or replace function ezial_private.variant_color(p_attributes jsonb) returns text language sql immutable set search_path to '' as $$
  select coalesce(nullif(p_attributes->>'Couleur', ''), nullif(p_attributes->>'Couleur / Teinte', ''),
                  nullif(p_attributes->>'Couleur / Imprimé', ''), nullif(p_attributes->>'Motif / Imprimé', ''), nullif(p_attributes->>'Senteur', ''))
$$;
