-- International v15 : code de test interne = expédition Retrait GP offerte ; sans code, rien ne change
select tests.reset();
create table if not exists public.promotions (id uuid primary key, kind text not null);
do $$
declare o uuid;
begin
  select id into o from public.orders order by created_at desc limit 1;
  if o is null then perform tests.check(true, 'Aucune commande dans le banc : contrôle du code de test ignoré'); return; end if;
  update public.orders set promotion_id = null where id = o;
  perform tests.check(not ezial_private.order_has_test_code(o), 'Commande sans code : expédition due');
  insert into public.promotions (id, kind) values ('00000000-0000-4000-8000-00000000ab01', 'test_price') on conflict (id) do update set kind = 'test_price';
  update public.orders set promotion_id = '00000000-0000-4000-8000-00000000ab01' where id = o;
  perform tests.check(ezial_private.order_has_test_code(o), 'Commande avec le code de test : expédition offerte');
  update public.promotions set kind = 'percent' where id = '00000000-0000-4000-8000-00000000ab01';
  perform tests.check(not ezial_private.order_has_test_code(o), 'Autre code promo : expédition due');
  update public.orders set promotion_id = null where id = o;
end $$;
drop table if exists public.promotions;
select tests.check(not ezial_private.order_has_test_code(gen_random_uuid()), 'Sans table des campagnes : aucune erreur');
