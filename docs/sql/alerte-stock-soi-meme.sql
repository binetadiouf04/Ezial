-- « Alerte stock faible » : plus envoyée quand la vendeuse (ou son équipe) change elle-même le stock.
-- Sans cela, « Marquer épuisé » (27 déc. 2026) enverrait une alerte par taille et couleur. Les ventes alertent toujours.
do $m$ declare d text := pg_get_functiondef('public.notify_seller_low_stock()'::regprocedure); n text;
begin
  if position('rls_owns_product' in d) = 0 then
    n := replace(d, 'never while already low', 'never while already low' || E'\n  if (select auth.uid()) is not null and (public.rls_owns_product(new.product_id) or exists (select 1 from public.products p where p.id = new.product_id and p.shop_id = any (public.team_shop_ids(''produits''::text)))) then return new; end if;');
    if n = d then raise exception 'marqueur introuvable'; end if;
    execute n;
  end if;
end $m$;
