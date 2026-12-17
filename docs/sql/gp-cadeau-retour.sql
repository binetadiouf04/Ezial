-- Retour arrière de gp-cadeau.sql : le cadeau est de nouveau ignoré pour le retrait GP. Idempotent.
begin;
do $patch$
declare v_def text; b1 text := '''giftWrap'' /* gp-cadeau */ - ''deliveryNotes''';
begin
  v_def := replace(pg_get_functiondef('public.create_international_order(jsonb)'::regprocedure), E'\r', '');
  if position('gp-cadeau' in v_def) > 0 then
    execute replace(v_def, b1, '''isGift'' - ''giftWrap'' - ''giftRecipientName'' - ''giftRecipientPhone'' - ''giftMessage'' - ''deliveryNotes''');
  end if;
end $patch$;
commit;
