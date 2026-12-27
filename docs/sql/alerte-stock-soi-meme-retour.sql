-- Retour de docs/sql/alerte-stock-soi-meme.sql : l'alerte part de nouveau à chaque passage sous 5 pièces.
do $m$ declare d text := pg_get_functiondef('public.notify_seller_low_stock()'::regprocedure);
begin
  execute regexp_replace(d, E'\n  if \\(select auth\\.uid\\(\\)\\) is not null and \\(public\\.rls_owns_product[^\n]*', '');
end $m$;
