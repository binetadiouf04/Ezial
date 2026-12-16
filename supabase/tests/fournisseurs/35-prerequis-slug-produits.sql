-- Prérequis du banc pour docs/sql/brouillon-produit-slug.sql : la colonne products.slug
-- et la fonction slugify_product_name, telles qu'en production (lues le 15 déc. 2026).
-- La fonction set_product_slug « d'avant » est installée ensuite par le fichier
-- de retour arrière (identique à la production avant la migration).
alter table public.products add column if not exists slug text;
create unique index if not exists products_slug_key_banc on public.products (slug);

create or replace function public.slugify_product_name(p_name text)
returns text
language plpgsql
immutable
set search_path to 'pg_catalog'
as $function$
declare
  v text := coalesce(p_name, '');
begin
  v := replace(replace(replace(replace(v, 'Œ', 'OE'), 'œ', 'oe'), 'Æ', 'AE'), 'æ', 'ae');
  v := replace(v, 'ß', 'ss');
  v := translate(v,
    'ÀÁÂÃÄÅÇÈÉÊËÌÍÎÏÑÒÓÔÕÖØÙÚÛÜÝàáâãäåçèéêëìíîïñòóôõöøùúûüýÿ',
    'AAAAAACEEEEIIIINOOOOOOUUUUYaaaaaaceeeeiiiinoooooouuuuyy');
  v := lower(v);
  v := regexp_replace(v, '[^a-z0-9]+', '-', 'g');
  v := btrim(v, '-');
  v := rtrim(left(v, 80), '-');
  if v = '' then
    v := 'produit';
  end if;
  return v;
end;
$function$;
