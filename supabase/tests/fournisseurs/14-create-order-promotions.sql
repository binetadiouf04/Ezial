-- Banc : bloc « campagnes promotionnelles » de create_order tel qu'en production (promotions-2-commande), après les
-- migrations livraison urgente, fournisseurs-2 et carte. L'empreinte obtenue est comparée à celle de production par run.sh.
do $patch$
declare v_def text;
  a1 text := E'v_promo_code := nullif(trim(payload->>''promoCode''), '''');\nif v_promo_code is not null then\n  v_promo_result := public.validate_promo_code(v_promo_code, (v_products_subtotal - v_discount_total)::integer);\n  if coalesce((v_promo_result->>''valid'')::boolean, false) then\n    v_promo_discount := (v_promo_result->>''discount_amount'')::numeric;\n  else\n    raise exception ''%'', coalesce(v_promo_result->>''message'', ''Code promo invalide.'');\n  end if;\nend if;';
  b1 text := E'v_promo_code := nullif(trim(payload->>''promoCode''), '''');\n-- Campagnes promotionnelles (docs/sql/promotions-2-commande.sql) : le code saisi, sinon la meilleure\n-- campagne automatique ; utilisation comptée sous verrou, parts vendeurs acceptées déduites.\nv_promo_result := ezial_private.promotion_apply_to_order(v_order.id, v_promo_code, round(v_delivery_fee)::integer);\nv_promo_discount := (v_promo_result->>''product_discount'')::numeric;\nv_promo_code := v_promo_result->>''code'';';
  a2 text := E'urgent_fee = v_urgent_fee,\ntotal_amount = (v_products_subtotal - v_discount_total - v_promo_discount) + v_delivery_fee + v_gift_wrap_fee + v_urgent_fee,';
  b2 text := E'urgent_fee = v_urgent_fee,\npromotion_id = nullif(v_promo_result->>''promotion_id'', '''')::uuid,\npromo_discount = v_promo_discount,\ndelivery_discount = (v_promo_result->>''delivery_discount'')::numeric,\ntotal_amount = (v_products_subtotal - v_discount_total - v_promo_discount) + v_delivery_fee - (v_promo_result->>''delivery_discount'')::numeric + v_gift_wrap_fee + v_urgent_fee,';
begin
  v_def := replace(pg_get_functiondef('public.create_order(jsonb)'::regprocedure), E'\r', '');
  if position(a1 in v_def) = 0 or position(a2 in v_def) = 0 then raise exception 'Banc : repères promotions introuvables.'; end if;
  execute replace(replace(v_def, a1, b1), a2, b2);
end $patch$;
