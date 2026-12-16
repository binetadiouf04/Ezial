-- Wave : encaissement des comptes testeurs + rapprochement de secours (16 déc. 2026).
-- Constats en production (essai de la personne, commande EZI-261216-000069, « en cours d'activation ») :
--   1. payments_create_transaction ne laissait passer les testeurs que pour Orange Money : Wave exigeait l'interrupteur général ;
--   2. même interrupteur allumé, elle refusait Wave pour toute commande « à payer » (« doit être payée avec Orange Money ») ;
--   3. payments_reconcile_candidates ne retourne que les tentatives Orange Money : un paiement Wave n'avait aucune vérification
--      de secours (seulement le webhook).
-- Après :
--   * Wave : interrupteur général (collections_enabled) OU compte listé dans payment_testers (comme Orange Money) ;
--   * une commande Wave « à payer » peut être payée par Wave (jamais une commande carte ni Orange Money par Wave) ;
--   * payments_reconcile_candidates_wave : tentatives Wave ouvertes (session créée), pour le rapprochement de payments-reconcile.
-- Aucun effet pour les clients : interrupteur Wave éteint = Wave refusé comme avant. Idempotent (repères « wave-testeurs »).
-- Retour : wave-testeurs-encaissement-retour.sql.
begin;
do $patch$
declare v_def text; a1 text := 'else coalesce(s.collections_enabled, false) end';
  a2 text := E'  if o.payment_required and p_provider <> ''orange_money'' then\n    raise exception ''Cette commande doit être payée avec Orange Money.'' using errcode = ''P0001'';';
begin
  v_def := replace(pg_get_functiondef('public.payments_create_transaction(uuid,text,uuid)'::regprocedure), E'\r', '');
  if position('wave-testeurs' in v_def) = 0 then
    if (length(v_def) - length(replace(v_def, a1, ''))) / length(a1) <> 1 or (length(v_def) - length(replace(v_def, a2, ''))) / length(a2) <> 1 then
      raise exception 'payments_create_transaction a changé : repère introuvable. Rien n''a été modifié.';
    end if;
    v_def := replace(v_def, a1, 'else coalesce(s.collections_enabled, false) or ezial_private.is_payment_tester(p_user_id) /* wave-testeurs */ end');
    v_def := replace(v_def, a2, E'  if o.payment_required and p_provider <> ''orange_money'' and not (p_provider = ''wave'' and o.payment_method = ''wave'') then\n    raise exception ''Cette commande doit être payée avec Orange Money.'' using errcode = ''P0001'';');
    execute v_def;
  end if;
end $patch$;

create or replace function public.payments_reconcile_candidates_wave(p_limit integer default 50)
returns table(transaction_id uuid, order_id uuid, reference text, status text, expires_at timestamptz, created_at timestamptz, check_count integer)
language sql stable security definer set search_path = '' as $$
  select t.id, t.order_id, t.provider_reference, t.status, t.expires_at, t.created_at, t.check_count
    from public.payment_transactions t
   where t.provider = 'wave' and t.provider_reference is not null and t.provider_closed_at is null and t.status in ('initiated', 'pending')
     and t.created_at > now() - interval '72 hours'
     and (t.last_checked_at is null or t.last_checked_at < now() - interval '45 seconds')
   order by t.last_checked_at nulls first, t.created_at
   limit greatest(1, least(coalesce(p_limit, 50), 200));
$$;
revoke all on function public.payments_reconcile_candidates_wave(integer) from public, anon, authenticated;
grant execute on function public.payments_reconcile_candidates_wave(integer) to service_role;
commit;
select position('wave-testeurs' in pg_get_functiondef('public.payments_create_transaction(uuid,text,uuid)'::regprocedure)) > 0 as wave_testeurs_actif,
       to_regprocedure('public.payments_reconcile_candidates_wave(integer)') is not null as rapprochement_wave;
