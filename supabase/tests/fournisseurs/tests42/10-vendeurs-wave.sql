-- Versements Wave aux vendeurs (docs/sql/wave-2-versements.sql) : interrupteur distinct, pas de rétroactivité, idempotence.
select tests.reset();
delete from public.payout_recoveries; delete from public.seller_payouts; delete from public.seller_payout_methods;
create or replace function pg_temp.q42_order(p_shop uuid, p_status text, p_paid boolean, p_net integer) returns uuid language plpgsql as $f$
declare oid uuid; osid uuid; tx uuid;
begin
  insert into public.orders (customer_id, payment_method, first_name) values ('00000000-0000-4000-8000-0000000000c1', 'wave', 'Q42') returning id into oid;
  insert into public.order_shops (order_id, shop_id, fulfillment_type, status, subtotal, commission_amount, net_amount)
    values (oid, p_shop, 'delivery', 'preparing', 10000, 10000 - p_net, p_net) returning id into osid;
  select id into tx from public.seller_transactions where order_shop_id = osid and type = 'sale';
  if tx is null then
    insert into public.seller_transactions (shop_id, order_id, order_shop_id, type, gross_amount, commission_amount, net_amount, status)
      values (p_shop, oid, osid, 'sale', 10000, 10000 - p_net, p_net, 'pending');
  end if;
  -- « non payée » : aucune transaction Wave confirmée (le statut de commande seul ne suffit pas)
  update public.orders set payment_status = 'paid' where id = oid;
  insert into public.payment_transactions (order_id, provider, status, amount, idempotency_key)
    values (oid, 'wave', case when p_paid then 'confirmed' else 'pending' end, 10000, 'pt-' || oid);
  if p_status <> 'preparing' then update public.order_shops set status = p_status where id = osid; end if;
  perform ezial_private.refresh_order_shop_eligibility(osid);
  return osid;
end $f$;
do $$
declare b1 uuid := '00000000-0000-4000-8000-0000000000b1'; b2 uuid := '00000000-0000-4000-8000-0000000000b2';
  owner uuid := '00000000-0000-4000-8000-0000000000d2';
  os_old uuid; os_new uuid; os_plus uuid; os_unpaid uuid; os_off uuid; n int; p public.seller_payouts; r text; e text;
begin
  update public.payment_settings set collections_enabled = true, payouts_enabled = true, payout_frequency = 'instant';
  insert into public.seller_payout_methods (shop_id, provider, phone, status) values (b2, 'wave', '+221771234567', 'approved'), (b1, 'wave', '+221770000001', 'approved');

  -- Interrupteur Wave éteint (état de la migration) : rien n'est préparé, même avec payouts_enabled allumé
  os_old := pg_temp.q42_order(b2, 'ready', true, 9000);
  perform tests.check((select status from public.seller_transactions where order_shop_id = os_old and type = 'sale') = 'available', 'Partie prête et payée : vente disponible');
  perform public.payouts_prepare_due();
  perform tests.check(not exists (select 1 from public.seller_payouts), 'Interrupteur Wave éteint : aucun versement Wave préparé (payouts_enabled ne suffit pas)');

  -- Allumage : date enregistrée ; la partie prête AVANT l'allumage n'est jamais versée automatiquement
  update public.seller_transactions set available_at = now() - interval '1 hour' where order_shop_id = os_old;
  update public.payment_settings set wave_payouts_enabled = true;
  perform tests.check((select wave_payouts_enabled_at is not null from public.payment_settings where id), 'Allumage : date d''activation enregistrée');
  perform public.payouts_prepare_due();
  perform tests.check(not exists (select 1 from public.seller_payouts), 'Pas de rétroactivité : commande déjà prête avant l''allumage non versée');

  -- Commande Free prête après l'allumage : un versement figé (montant net = part après commission 10 %, numéro validé)
  os_new := pg_temp.q42_order(b2, 'ready', true, 9000);
  perform public.payouts_prepare_due();
  select * into p from public.seller_payouts;
  perform tests.check(p.amount = 9000 and p.provider = 'wave' and p.recipient_phone = '+221771234567' and p.idempotency_key like 'payout_os_' || os_new || '_wave_%',
    'Partie prête après allumage : versement Wave de la part nette (9 000), numéro validé, clé liée à la partie');
  perform tests.check((select count(*) from public.notifications where user_id = owner and body = 'Votre commande est prête. Votre versement de 9 000 FCFA est en cours de traitement.') = 1,
    'Vendeur prévenu : « Votre versement de 9 000 FCFA est en cours de traitement »');
  -- Double « Prête » / double passage : jamais de second versement
  update public.order_shops set status = 'ready' where id = os_new;
  perform ezial_private.refresh_order_shop_eligibility(os_new);
  perform public.payouts_prepare_due(); perform public.payouts_prepare_due();
  perform tests.check((select count(*) from public.seller_payouts) = 1, 'Double « Prête » et passages répétés : un seul versement');

  -- Commande Ezial Plus (8 %) : montant figé dans la commande, pas recalculé
  os_plus := pg_temp.q42_order(b2, 'ready', true, 9200);
  -- Prête mais non payée : jamais
  os_unpaid := pg_temp.q42_order(b2, 'ready', false, 9000);
  -- Multi-boutiques : la boutique officielle (Ezial Boutique) n'est jamais versée
  os_off := pg_temp.q42_order(b1, 'ready', true, 9000);
  perform public.payouts_prepare_due();
  perform tests.check((select amount from public.seller_payouts where idempotency_key like 'payout_os_' || os_plus || '%') = 9200, 'Ezial Plus : part nette figée à la commande (9 200)');
  perform tests.check(not exists (select 1 from public.seller_payouts where idempotency_key like 'payout_os_' || os_unpaid || '%'), 'Partie prête non payée : aucun versement');
  perform tests.check(not exists (select 1 from public.seller_payouts where shop_id = b1), 'Boutique officielle Ezial : aucun transfert vers notre propre compte');

  -- Réservation concurrente : un versement n'est pris qu'une fois
  select count(*) into n from public.payouts_claim_batch(10);
  perform tests.check(n = 2, 'Réservation : les 2 versements dus sont pris (' || n || ')');
  select count(*) into n from public.payouts_claim_batch(10);
  perform tests.check(n = 0, 'Second passage simultané : rien à reprendre (verrou, statut « processing »)');

  -- Succès confirmé deux fois (webhook / passage répété) : une seule ligne versée, message de succès
  select * into p from public.seller_payouts where idempotency_key like 'payout_os_' || os_new || '%';
  r := public.payouts_record_result(p.id, 'succeeded', 'pt-0001abc', null);
  r := public.payouts_record_result(p.id, 'succeeded', 'pt-0001abc', null);
  perform tests.check((select count(*) from public.seller_transactions where payout_id = p.id and type = 'payout') = 1, 'Succès reçu deux fois : une seule écriture de versement');
  perform tests.check(exists (select 1 from public.notifications where user_id = owner and body = 'Votre versement de 9 000 FCFA a été effectué avec succès.'), 'Vendeur prévenu du succès après confirmation seulement');
  perform tests.check((select status from public.seller_transactions where order_shop_id = os_new and type = 'sale') = 'paid', 'Vente marquée versée');

  -- Échec définitif (solde Wave insuffisant) : dette conservée, nouvelle clé, délai progressif, pas de second message « en cours »
  select * into p from public.seller_payouts where idempotency_key like 'payout_os_' || os_plus || '%';
  r := public.payouts_record_result(p.id, 'failed', null, 'Wave : insufficient-funds');
  perform tests.check(exists (select 1 from public.admin_notifications where type = 'payout_failed'), 'Solde insuffisant : administrateur alerté');
  perform public.payouts_prepare_due();
  perform tests.check(exists (select 1 from public.seller_payouts where idempotency_key = p.idempotency_key || '_e1' and status = 'scheduled' and next_attempt_at > now() + interval '50 minutes'),
    'Reprise sûre : nouvelle tentative (clé « _e1 », l''ancienne n''a rien transféré) dans 1 h');
  perform tests.check((select count(*) from public.notifications where user_id = owner and body like '%9 200 FCFA est en cours%') = 1, 'Pas de doublon du message « en cours » à la reprise');

  -- Ancien versement Wave créé avant l'allumage : jamais pris
  insert into public.seller_payouts (shop_id, payout_method_id, provider, recipient_phone, amount, idempotency_key, created_at)
    select b2, id, 'wave', phone, 500, 'q42-ancien', now() - interval '2 days' from public.seller_payout_methods where shop_id = b2;
  update public.seller_payouts set next_attempt_at = now() - interval '1 minute' where status = 'scheduled';
  perform tests.check(not exists (select 1 from public.payouts_claim_batch(10) c where c.idempotency_key = 'q42-ancien'), 'Versement Wave antérieur à l''allumage : jamais envoyé');

  -- Extinction : plus rien n'est pris
  update public.seller_payouts set status = 'scheduled', next_attempt_at = now() - interval '1 minute' where status = 'processing';
  update public.payment_settings set wave_payouts_enabled = false;
  select count(*) into n from public.payouts_claim_batch(10);
  perform tests.check(n = 0 and (select wave_payouts_enabled_at is null from public.payment_settings where id), 'Extinction : aucun versement Wave pris, date effacée');

  -- Annulation après versement : somme à récupérer ouverte, aucune compensation automatique
  update public.order_shops set status = 'cancelled' where id = os_new;
  perform ezial_private.refresh_order_shop_eligibility(os_new);
  perform tests.check((select count(*) from public.payout_recoveries where kind = 'seller' and amount = 9000 and status = 'open' and provider_reference = 'pt-0001abc') = 1,
    'Annulation après versement : 9 000 FCFA à récupérer ouverts pour l''administration');
  perform tests.check((select count(*) from public.seller_payouts where amount < 0) = 0, 'Aucune compensation automatique sur d''autres ventes');
end $$;
delete from public.payout_recoveries; delete from public.seller_payouts; delete from public.seller_payout_methods;
update public.payment_settings set wave_payouts_enabled = false, payouts_enabled = false, collections_enabled = false;
