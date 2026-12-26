-- Collection accessible par son lien seulement, jamais sur l'accueil (demande de la personne, 26 déc. 2026).
-- public_active_collections() = accueil ; public_collection(adresse) = page. Les visiteurs déjà sur le site ne voient rien changer.
alter table public.home_collections add column if not exists show_on_home boolean not null default true;
do $m$ declare d text := pg_get_functiondef('public.public_active_collections()'::regprocedure); n text;
begin
  if position('show_on_home' in d) = 0 then
    n := replace(d, 'from public.home_collections c where c.active', 'from public.home_collections c where c.active and c.show_on_home');
    if n = d then raise exception 'marqueur introuvable'; end if;
    execute n;
  end if;
end $m$;
create or replace function public.public_collection(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'slug', c.slug, 'title', c.title, 'subtitle', c.subtitle,
    'productIds', coalesce((select jsonb_agg(cp.product_id order by cp.position) from public.home_collection_products cp
                             join public.products p on p.id = cp.product_id and p.status = 'active' where cp.collection_id = c.id), '[]'::jsonb))
    from public.home_collections c where c.active and c.slug = p_slug;
$$;
revoke all on function public.public_collection(text) from public;
grant execute on function public.public_collection(text) to anon, authenticated;
-- Retour : update public.home_collections set show_on_home = true; drop function public.public_collection(text);
