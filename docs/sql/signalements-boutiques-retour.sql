-- Retour arrière de signalements-boutiques.sql.
-- Refusé s'il existe déjà des signalements (ne jamais perdre de données réelles).
do $$
declare v_has boolean := false;
begin
  if to_regclass('public.shop_reports') is not null then
    execute 'select exists (select 1 from public.shop_reports)' into v_has;
  end if;
  if v_has then
    raise exception 'Retour arrière refusé : des signalements existent déjà.';
  end if;
end $$;
drop table if exists public.shop_reports;  -- supprime aussi son déclencheur
drop function if exists ezial_private.shop_reports_rate_limit();
