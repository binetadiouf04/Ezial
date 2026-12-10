-- Règles vendeurs : acceptation versionnée (docs/sql/regles-vendeurs-acceptation.sql)
select tests.reset();
delete from public.seller_rules_acceptances;
do $$
declare seller1 uuid := '00000000-0000-4000-8000-0000000000d1'; seller2 uuid := '00000000-0000-4000-8000-0000000000d2';
  cust uuid := '00000000-0000-4000-8000-0000000000c1'; admin uuid := '00000000-0000-4000-8000-0000000000a1';
  shop1 uuid := '00000000-0000-4000-8000-0000000000b1'; shop2 uuid := '00000000-0000-4000-8000-0000000000b2';
  r jsonb; n int; failed boolean;
begin
  perform tests.check(ezial_private.seller_rules_version() = '2026-12-10', 'Version en vigueur : 2026-12-10');

  -- Boutique existante, jamais acceptée : fenêtre demandée.
  perform tests.as_user(seller1);
  r := public.my_seller_rules_status();
  perform tests.check(r->>'version' = '2026-12-10' and (r->>'hasShop')::boolean and not (r->>'accepted')::boolean, 'Boutique sans acceptation : accepted = false');

  -- Mauvaise version refusée, rien d'enregistré.
  failed := false;
  begin perform public.accept_seller_rules('2020-01-01'); exception when others then failed := true; end;
  perform tests.check(failed, 'Ancienne version refusée');
  failed := false;
  begin perform public.accept_seller_rules(null); exception when others then failed := true; end;
  perform tests.check(failed, 'Version vide refusée');

  -- Insertion directe interdite (aucune politique d'écriture).
  failed := false;
  begin insert into public.seller_rules_acceptances (shop_id, version, accepted_by) values (shop1, '2026-12-10', seller1); exception when others then failed := true; end;
  perform tests.check(failed, 'Insertion directe dans la table refusée');

  -- Acceptation, rejouable.
  r := public.accept_seller_rules('2026-12-10');
  perform tests.check((r->>'accepted')::boolean, 'Acceptation de la version en vigueur');
  perform public.accept_seller_rules('2026-12-10');
  r := public.my_seller_rules_status();
  perform tests.check((r->>'accepted')::boolean, 'Après acceptation : accepted = true');
  select count(*) into n from public.seller_rules_acceptances;
  perform tests.check(n = 1, 'Propriétaire : voit sa seule acceptation, sans doublon');

  -- Autre vendeuse : ne voit rien, toujours à accepter.
  perform tests.as_user(seller2);
  select count(*) into n from public.seller_rules_acceptances;
  perform tests.check(n = 0, 'Autre vendeuse : ne voit pas l''acceptation d''une autre boutique');
  r := public.my_seller_rules_status();
  perform tests.check(not (r->>'accepted')::boolean, 'Autre boutique : toujours à accepter');

  -- Client sans boutique : ni fenêtre ni acceptation possible.
  perform tests.as_user(cust);
  r := public.my_seller_rules_status();
  perform tests.check(not (r->>'hasShop')::boolean and not (r->>'accepted')::boolean, 'Client sans boutique : hasShop = false');
  failed := false;
  begin perform public.accept_seller_rules('2026-12-10'); exception when others then failed := true; end;
  perform tests.check(failed, 'Client sans boutique : acceptation refusée');

  -- Administration : lecture de toutes les acceptations.
  perform tests.as_user(admin);
  select count(*) into n from public.seller_rules_acceptances;
  perform tests.check(n = 1, 'Administration : lit les acceptations');

  -- Anonyme : aucun accès.
  perform tests.as_user(null, 'anon');
  failed := false;
  begin perform public.my_seller_rules_status(); exception when others then failed := true; end;
  perform tests.check(failed, 'Anonyme : fonction d''état refusée');
  failed := false;
  begin perform count(*) from public.seller_rules_acceptances; exception when others then failed := true; end;
  perform tests.check(failed, 'Anonyme : table illisible');

  perform tests.as_system();
  perform tests.check((select accepted_by from public.seller_rules_acceptances where shop_id = shop1) = seller1, 'Acceptation enregistrée avec son auteur');
  perform tests.check(not exists (select 1 from public.seller_rules_acceptances where shop_id = shop2), 'Rien enregistré pour la boutique qui n''a pas accepté');
  delete from public.seller_rules_acceptances;
end $$;
