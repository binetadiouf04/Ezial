-- Retour arrière de international-11-petits-colis.sql : rétablit les fonctions et les frais fixes d'avant.
-- Les commandes déjà passées gardent le prix payé.
begin;
do $$
declare d text;
begin
  if to_regclass('ezial_private.intl_v11_sauvegarde') is not null then
    for d in select def from ezial_private.intl_v11_sauvegarde order by name loop execute d; end loop;
  end if;
  if to_regclass('ezial_private.intl_v11_frais_fixes') is not null then
    update public.intl_cities ci set customer_fixed = f.customer_fixed, customer_fixed_xof = f.customer_fixed_xof
      from ezial_private.intl_v11_frais_fixes f where f.city_id = ci.id;
  end if;
end $$;
drop function if exists ezial_private.intl_quote_cart(uuid, integer, boolean);
drop function if exists ezial_private.intl_cart_has_perfume(jsonb);
drop table if exists ezial_private.intl_v11_sauvegarde;
drop table if exists ezial_private.intl_v11_frais_fixes;
commit;
