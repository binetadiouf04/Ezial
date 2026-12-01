-- Retour arrière de paiement-carte-bictorys-2-reversements.sql (refusé si des reversements sont enregistrés).
begin;
do $$
declare n integer := 0;
begin
  if to_regclass('public.card_settlements') is not null then execute 'select count(*) from public.card_settlements' into n; end if;
  if n > 0 then raise exception 'Retour arrière refusé : des reversements Bictorys sont enregistrés.'; end if;
end $$;
do $patch$
declare v_def text; v_start int; v_end int;
begin
  v_def := pg_get_functiondef('public.admin_card_payment_overview()'::regprocedure);
  v_start := position(', ''funds'', ezial_private.card_funds(),' in v_def);
  if v_start = 0 then return; end if;
  v_end := position('''[]''::jsonb),' in substr(v_def, v_start)) + v_start - 1 + length('''[]''::jsonb),');
  execute substr(v_def, 1, v_start - 1) || ',' || substr(v_def, v_end);
end $patch$;
drop function if exists public.admin_record_card_settlement(integer, date, text);
drop function if exists ezial_private.card_funds();
drop table if exists public.card_settlements;
commit;
