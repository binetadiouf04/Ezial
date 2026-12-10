-- Ezial International v15 — le code de test interne (type test_price, ex. EZIALTEST500) offre aussi l'expédition
-- Retrait GP (demande de la propriétaire, 10 déc. 2026) : avec ce code, la cliente test ne paie que 500 FCFA par article.
-- Les frais d'expédition restent calculés et enregistrés (delivery_fee) puis entièrement remis (delivery_discount).
-- Aucun effet sur les autres codes ni sur les commandes sans code.
-- Retour : international-15-code-test-gp-retour.sql.
begin;
create table if not exists ezial_private.intl_v15_sauvegarde (name text primary key, def text not null, saved_at timestamptz not null default now());
revoke all on table ezial_private.intl_v15_sauvegarde from public, anon, authenticated;
insert into ezial_private.intl_v15_sauvegarde (name, def)
select 'create_international_order', pg_get_functiondef('public.create_international_order(jsonb)'::regprocedure)
where position('order_has_test_code' in pg_get_functiondef('public.create_international_order(jsonb)'::regprocedure)) = 0
on conflict (name) do nothing;
-- Commande passée avec un code de test interne ? (sans erreur si les campagnes n'existent pas)
create or replace function ezial_private.order_has_test_code(p_order_id uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v boolean;
begin
  if to_regclass('public.promotions') is null then return false; end if;
  execute 'select exists (select 1 from public.orders o join public.promotions pr on pr.id = o.promotion_id where o.id = $1 and pr.kind = ''test_price'')'
    into v using p_order_id;
  return coalesce(v, false);
end; $$;
revoke all on function ezial_private.order_has_test_code(uuid) from public, anon, authenticated;

do $$
declare v_def text; a text; b text;
begin
  v_def := replace(pg_get_functiondef('public.create_international_order(jsonb)'::regprocedure), E'\r', '');
  if position('order_has_test_code' in v_def) = 0 then
    a := $x$  update public.orders set delivery_fee = (v_q->>'priceXof')::int, total_amount = total_amount + (v_q->>'priceXof')::int, updated_at = now()$x$;
    b := $x$  update public.orders set delivery_fee = (v_q->>'priceXof')::int,
         delivery_discount = coalesce(delivery_discount, 0) + case when ezial_private.order_has_test_code(orders.id) then (v_q->>'priceXof')::int else 0 end,
         total_amount = total_amount + case when ezial_private.order_has_test_code(orders.id) then 0 else (v_q->>'priceXof')::int end,
         updated_at = now()$x$;
    if (length(v_def) - length(replace(v_def, a, ''))) / length(a) <> 1 then raise exception 'create_international_order a changé. Rien n''a été modifié.'; end if;
    execute replace(v_def, a, b);
  end if;
end $$;
select 'code de test : expédition GP offerte' as controle, position('order_has_test_code' in pg_get_functiondef('public.create_international_order(jsonb)'::regprocedure)) > 0 as ok;
commit;
