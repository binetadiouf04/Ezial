-- Retour arrière de docs/sql/photo-par-couleur.sql. La colonne product_images.color est gardée (sans effet) : le site en ligne peut la lire.
drop trigger if exists b_order_items_color_photo on public.order_items;
drop function if exists ezial_private.trg_order_items_color_photo();
do $m$
declare r record;
begin
  for r in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where (n.nspname, p.proname) in (('public', 'team_orders'), ('ezial_private', 'enqueue_order_email')) loop
    execute replace(pg_get_functiondef(r.oid), 'order by (pi.storage_path = oi.image_url) desc nulls last, pi.is_primary desc', 'order by pi.is_primary desc');
  end loop;
end $m$;
