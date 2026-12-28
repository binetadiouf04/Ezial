-- Livraison normale : à partir de demain (Dakar). Urgence, retrait et « dès que possible » inchangés.
create or replace function tests.day(n integer) returns jsonb language sql as
$$ select jsonb_build_object('preferredDeliveryDate', tests.dakar_day(n), 'preferredDeliverySlot', '18h–20h') $$;
do $$
declare msg text := 'Choisissez un jour à partir de demain. Pour aujourd''hui, prenez la livraison urgente.'; n_before int := (select count(*) from public.orders); s numeric;
begin
  update public.product_variants set stock = 1000;
  s := tests.stock();
  perform tests.check(tests.refusal(false, tests.day(0)) = msg, 'Créneau normal aujourd''hui : refusé');
  perform tests.check(tests.refusal(false, tests.day(-1)) = msg, 'Créneau normal hier : refusé');
  perform tests.check(tests.refusal(false, tests.day(0) || '{"urgentDelivery": false}') = msg, 'Aujourd''hui avec urgence = false : refusé');
  perform tests.check(tests.refusal(false, tests.day(1) || jsonb_build_object('shopFulfillments', jsonb_build_object('00000000-0000-4000-8000-0000000000b1', jsonb_build_object('type','delivery','date',tests.dakar_day(0))))) = msg, 'Date différente glissée dans la boutique : refusée');
  perform tests.check((select count(*) from public.orders) = n_before and tests.stock() = s, 'Refus : aucune commande créée, stock intact');
  perform tests.check(tests.refusal(false, tests.day(1)) = 'accepté', 'Demain : accepté');
  perform tests.check(tests.refusal(false, tests.day(10)) = 'accepté', 'Dans 10 jours : accepté');
  perform tests.check(tests.refusal(false, '{}') = 'accepté', 'Dès que possible : accepté');
  perform tests.check(tests.refusal(false, tests.pickup_b1() || tests.day(0)) = 'accepté', 'Retrait en boutique : non concerné');
end $$;
