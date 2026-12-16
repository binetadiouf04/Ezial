-- Retour arrière de promo-pourcentage-prix-normal.sql : rétablit les trois fonctions sauvegardées avant le patch
-- (les codes en pourcentage s'appliquent de nouveau à tous les articles visés). Relançable.
begin;
do $$
declare d text;
begin
  if to_regclass('ezial_private.promotions_v5_sauvegarde') is not null then
    for d in select def from ezial_private.promotions_v5_sauvegarde order by name loop execute d; end loop;
  end if;
end $$;
drop table if exists ezial_private.promotions_v5_sauvegarde;

select 'calcul rétabli' as controle, position('discounted' in pg_get_functiondef('ezial_private.promotion_compute(public.promotions,jsonb,uuid,integer,uuid,jsonb)'::regprocedure)) = 0 as ok
union all select 'commande rétablie', position('discounted' in pg_get_functiondef('ezial_private.promotion_apply_to_order(uuid,text,integer)'::regprocedure)) = 0
union all select 'aperçu rétabli', position('discounted' in pg_get_functiondef('public.promotions_preview(jsonb)'::regprocedure)) = 0;
commit;
