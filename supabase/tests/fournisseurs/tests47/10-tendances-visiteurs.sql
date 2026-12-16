-- Tendances : les visiteurs non connectés comptent (docs/sql/tendances-visiteurs.sql).
select tests.reset();
delete from public.product_interactions;
do $$
declare c1 uuid := '00000000-0000-4000-8000-0000000000c1';
  e2 uuid := '00000000-0000-4000-8000-0000000000e2';
  vis text := 'a1b2c3d4-e5f6-4789-9abc-def012345678'; ok boolean; r int;
begin
  update public.trending_settings set trending_since = now() - interval '1 hour' where id;
  perform tests.as_user(null, 'anon');
  ok := public.record_product_interaction(e2, 'view', vis);
  perform tests.check(ok, 'Visiteur non connecté : vue enregistrée');
  ok := public.record_product_interaction(e2, 'view', vis);
  perform tests.check(not ok, 'Visiteur : vue répétée le même jour comptée une fois');
  ok := public.record_product_interaction(e2, 'cart', vis);
  perform tests.check(ok, 'Visiteur : ajout au panier enregistré');
  perform tests.check(not public.record_product_interaction(e2, 'view'), 'Visiteur sans identifiant : ignoré');
  perform tests.check(not public.record_product_interaction(e2, 'view', 'court'), 'Identifiant de visiteur invalide : ignoré');
  perform tests.as_system();
  perform tests.as_user(c1);
  ok := public.record_product_interaction(e2, 'view', vis);
  perform tests.check(ok, 'Client connecté : enregistré sous son compte (identifiant visiteur ignoré)');
  perform tests.as_system();
  perform tests.check((select count(*) from public.product_interactions where user_id = c1 and visitor_id is null) = 1, 'Client connecté : aucune trace d''identifiant visiteur');
  select popularity_rank into r from public.product_popularity() where product_id = e2;
  perform tests.check(r = 1, 'Les vues des visiteurs alimentent le classement des tendances');
  -- Plafond anonyme : 300 interactions par produit, type et jour.
  insert into public.product_interactions (product_id, visitor_id, kind)
  select e2, 'visiteur-test-' || lpad(g::text, 6, '0'), 'view' from generate_series(1, 300) g;
  perform tests.as_user(null, 'anon');
  ok := public.record_product_interaction(e2, 'view', 'nouveau-visiteur-0001');
  perform tests.as_system();
  perform tests.check(not ok, 'Plafond : au-delà de 300 vues anonymes par produit et par jour, ignoré');
  delete from public.product_interactions;
end $$;
