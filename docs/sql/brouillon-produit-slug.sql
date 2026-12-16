-- Brouillons de produits enregistrés automatiquement (Ezial Pro, demande du 15 déc. 2026).
--
-- Le formulaire produit enregistre désormais un vrai brouillon (products.status = 'draft')
-- dès que le vendeur a saisi un titre, un prix, une description ou ajouté un média, puis le
-- met à jour pendant la saisie. Problème corrigé ici : l'adresse publique du produit
-- (products.slug) était figée au premier enregistrement, donc tirée d'un titre à moitié
-- tapé (« ro » au lieu de « robe-wax-bleue ») ou vide (« produit-… »).
--
-- Nouvelle règle : tant que le produit est un BROUILLON, son adresse suit son nom ;
-- elle se fige dès qu'il est publié (même règle qu'avant pour tout produit publié,
-- désactivé ou signalé : un lien partagé ne casse jamais). Seul cas où une adresse
-- déjà publiée peut changer : un produit remis en brouillon PUIS renommé (il n'est
-- de toute façon plus visible tant qu'il est en brouillon).
--
-- Rien d'autre ne change : quota de produits publiés (enforce_product_limit, qui ignore
-- les brouillons), droits d'accès, références. Aucune donnée modifiée par ce script.
-- Rejouable. Retour arrière : docs/sql/brouillon-produit-slug-retour.sql.

create or replace function public.set_product_slug()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_base text;
  v_candidate text;
  v_hex text;
begin
  -- Slug stable une fois attribué, sauf pour un brouillon dont le nom change.
  if tg_op = 'UPDATE' and old.slug is not null then
    if not (old.status = 'draft' and new.name is distinct from old.name) then
      new.slug := old.slug;
      return new;
    end if;
  end if;

  -- À la création (ou au rattrapage d'un produit sans slug, ou au renommage d'un
  -- brouillon), la valeur éventuellement fournie par le client est ignorée.
  v_base := public.slugify_product_name(new.name);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('product_slug:' || v_base));

  v_hex := pg_catalog.replace(new.id::text, '-', '');
  v_candidate := v_base;
  if exists (select 1 from public.products where slug = v_candidate and id <> new.id) then
    v_candidate := v_base || '-' || pg_catalog.left(v_hex, 6);
    if exists (select 1 from public.products where slug = v_candidate and id <> new.id) then
      v_candidate := v_base || '-' || v_hex;
    end if;
  end if;

  new.slug := v_candidate;
  return new;
end;
$function$;

-- Le déclencheur suit aussi les changements de nom (auparavant : slug seulement).
drop trigger if exists trg_set_product_slug on public.products;
create trigger trg_set_product_slug
  before insert or update of slug, name on public.products
  for each row execute function public.set_product_slug();
