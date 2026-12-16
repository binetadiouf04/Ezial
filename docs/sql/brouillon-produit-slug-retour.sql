-- Retour arrière de docs/sql/brouillon-produit-slug.sql : l'adresse d'un produit
-- redevient figée dès sa création, brouillon compris (fonction et déclencheur
-- exactement tels qu'en production avant le 15 déc. 2026). Aucune donnée modifiée.
-- Rejouable.

create or replace function public.set_product_slug()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_base text;
  v_candidate text;
  v_hex text;
begin
  -- Slug stable : une fois attribué, il ne change plus (ni renommage, ni modification directe).
  if tg_op = 'UPDATE' and old.slug is not null then
    new.slug := old.slug;
    return new;
  end if;

  -- À la création (ou au rattrapage d'un produit sans slug), la valeur
  -- éventuellement fournie par le client est ignorée.
  v_base := public.slugify_product_name(new.name);
  perform pg_advisory_xact_lock(hashtext('product_slug:' || v_base));

  v_hex := replace(new.id::text, '-', '');
  v_candidate := v_base;
  if exists (select 1 from public.products where slug = v_candidate and id <> new.id) then
    v_candidate := v_base || '-' || left(v_hex, 6);
    if exists (select 1 from public.products where slug = v_candidate and id <> new.id) then
      v_candidate := v_base || '-' || v_hex;
    end if;
  end if;

  new.slug := v_candidate;
  return new;
end;
$function$;

drop trigger if exists trg_set_product_slug on public.products;
create trigger trg_set_product_slug
  before insert or update of slug on public.products
  for each row execute function public.set_product_slug();
