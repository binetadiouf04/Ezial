-- Retour arrière de promotions-4-code-test.sql : termine les codes « test_price », rétablit les fonctions sauvegardées.
-- Les codes déjà utilisés restent (statut « ended ») pour garder l'historique des commandes ; la contrainte de type
-- n'est resserrée que si aucun code « test_price » n'existe plus.
begin;
update public.promotions set status = 'ended' where kind = 'test_price' and status <> 'ended';
delete from public.promotions p where p.kind = 'test_price' and not exists (select 1 from public.promotion_redemptions r where r.promotion_id = p.id);
do $$
declare d text;
begin
  if to_regclass('ezial_private.promotions_v4_sauvegarde') is not null then
    for d in select def from ezial_private.promotions_v4_sauvegarde order by name loop execute d; end loop;
  end if;
  if not exists (select 1 from public.promotions where kind = 'test_price') then
    alter table public.promotions drop constraint if exists promotions_kind_check;
    alter table public.promotions add constraint promotions_kind_check check (kind = any (array['fixed', 'percent', 'free_delivery']));
    alter table public.promotions drop constraint if exists promotions_value_check;
    alter table public.promotions add constraint promotions_value_check check (
      (kind = 'percent' and value >= 1 and value <= 90) or (kind = 'fixed' and value > 0 and value = trunc(value)) or (kind = 'free_delivery' and value >= 0));
  end if;
end $$;
drop table if exists ezial_private.promotions_v4_sauvegarde;
commit;
