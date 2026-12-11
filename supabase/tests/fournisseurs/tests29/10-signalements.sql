-- Signalements de boutiques (docs/sql/signalements-boutiques.sql).
do $$
declare n int; ok boolean;
  c1 uuid := '00000000-0000-4000-8000-0000000000c1';
  c2 uuid := '00000000-0000-4000-8000-0000000000c2';
  seller uuid := '00000000-0000-4000-8000-0000000000d1';
  adm uuid := '00000000-0000-4000-8000-0000000000a1';
  shop uuid := '00000000-0000-4000-8000-0000000000b1';
begin
  delete from public.shop_reports;
  -- Client connecté : signalement accepté.
  perform set_config('request.jwt.claim.sub', c1::text, true);
  set local role authenticated;
  insert into public.shop_reports (shop_id, reporter_id, reason, details) values (shop, c1, 'contrefait', 'Faux parfum');
  raise notice 'OK    : un client signale une boutique active';
  -- Au nom d'un autre : refusé.
  begin
    insert into public.shop_reports (shop_id, reporter_id, reason) values (shop, c2, 'autre');
    raise notice 'ÉCHEC : signalement au nom d''un autre accepté';
  exception when insufficient_privilege then raise notice 'OK    : signalement au nom d''un autre refusé';
  end;
  -- Le client ne relit pas les signalements.
  select count(*) into n from public.shop_reports;
  if n = 0 then raise notice 'OK    : le client ne lit pas les signalements'; else raise notice 'ÉCHEC : client lit % signalement(s)', n; end if;
  -- Limite 3 par 24 h.
  insert into public.shop_reports (shop_id, reporter_id, reason) values (shop, c1, 'autre');
  insert into public.shop_reports (shop_id, reporter_id, reason) values (shop, c1, 'autre');
  begin
    insert into public.shop_reports (shop_id, reporter_id, reason) values (shop, c1, 'autre');
    raise notice 'ÉCHEC : 4e signalement en 24 h accepté';
  exception when raise_exception then raise notice 'OK    : 4e signalement en 24 h refusé';
  end;
  -- Motif invalide refusé.
  begin
    insert into public.shop_reports (shop_id, reporter_id, reason) values ('00000000-0000-4000-8000-0000000000b2', c1, 'nimporte');
    raise notice 'ÉCHEC : motif invalide accepté';
  exception when check_violation then raise notice 'OK    : motif invalide refusé';
  end;
  -- Vendeur de la boutique : ne voit rien.
  reset role;
  perform set_config('request.jwt.claim.sub', seller::text, true);
  set local role authenticated;
  select count(*) into n from public.shop_reports;
  if n = 0 then raise notice 'OK    : la boutique visée ne voit pas les signalements'; else raise notice 'ÉCHEC : vendeur lit %', n; end if;
  -- Admin : voit tout.
  reset role;
  perform set_config('request.jwt.claim.sub', adm::text, true);
  set local role authenticated;
  select count(*) into n from public.shop_reports where shop_id = shop;
  if n = 3 then raise notice 'OK    : l''administrateur lit les signalements'; else raise notice 'ÉCHEC : admin lit %', n; end if;
  -- Personne ne modifie.
  update public.shop_reports set reason = 'autre';
  get diagnostics n = row_count;
  raise notice '%', case when n = 0 then 'OK    : aucune modification possible' else 'ÉCHEC : modification possible' end;
exception when insufficient_privilege then
  raise notice 'OK    : aucune modification possible';
end $$;
-- Visiteur non connecté : aucun accès.
do $$ declare n int; begin
  set local role anon;
  begin select count(*) into n from public.shop_reports; raise notice 'ÉCHEC : visiteur lit les signalements';
  exception when insufficient_privilege then raise notice 'OK    : visiteur sans accès'; end;
end $$;
reset role;
delete from public.shop_reports;
