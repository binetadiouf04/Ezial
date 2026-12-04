-- ============================================================================
-- Ezial International — nouvelles destinations (États-Unis, Maroc), complétude des destinations, marge par expédition.
-- Demande du 4 déc. 2026. TOUT RESTE DÉSACTIVÉ ; aucun tarif, aucune adresse, aucun délai inventé.
--
-- 1. Devises USD et MAD (taux : BCE automatique pour USD via intl-fx-refresh ; MAD absent de la BCE → saisi dans l'Admin).
-- 2. Pays États-Unis (USD) et Maroc (MAD), villes New York, Rabat, Casablanca : désactivés, tarifs vides, points et délais à
--    confirmer, partenaire Yóbbal GP (un même partenaire peut desservir plusieurs destinations). Frais logistiques internes
--    1 500 FCFA par commande (forfait FCFA client + coût interne), minimum facturé 1 kg : règles existantes.
--    New York : 20 USD/kg communiqué, NON saisi tant qu'on ne sait pas s'il s'agit du coût GP ou du tarif client (note interne).
-- 3. Une destination n'est proposée au paiement que si elle est COMPLÈTE (ezial_private.intl_city_missing) : tarif client,
--    coût GP, taux de change, partenaire, délai, point de retrait validé avec adresse. L'Admin affiche ce qui manque.
-- 4. Coût GP et paiement au GP exprimés dans la devise de la destination (et non plus du partenaire, qui peut couvrir plusieurs pays).
-- 5. Marge par expédition (admin_intl_orders) : prix d'expédition − coût interne − coût GP (réel au prorata du poids si le groupage
--    est payé, sinon estimé), jamais visible des clients.
-- Retour arrière : international-4-destinations-retour.sql. Une seule transaction.
-- ============================================================================
begin;

alter table public.intl_cities add column if not exists note text;   -- note interne (ex. tarif à confirmer)

-- Ce qui manque pour proposer une ville au paiement (vide = complète).
create or replace function ezial_private.intl_city_missing(p_city_id uuid) returns text[]
language plpgsql stable security definer set search_path = '' as $$
declare ci public.intl_cities; c public.intl_countries; v text[] := array[]::text[];
begin
  select * into ci from public.intl_cities where id = p_city_id;
  if ci.id is null then return array['ville introuvable']; end if;
  select * into c from public.intl_countries where code = ci.country_code;
  if ci.customer_rate_per_kg is null then v := v || 'tarif client / kg'::text; end if;
  if ci.supplier_rate_per_kg is null then v := v || 'coût GP / kg'::text; end if;
  if ezial_private.intl_fx(c.currency) is null then v := v || ('taux de change ' || coalesce(c.currency, '?'))::text; end if;
  if ci.partner_id is null or not exists (select 1 from public.intl_partners pa where pa.id = ci.partner_id and pa.active) then v := v || 'partenaire GP actif'::text; end if;
  if coalesce(ci.min_days, c.min_days) is null or coalesce(ci.max_days, c.max_days) is null then v := v || 'délai de livraison'::text; end if;
  if not exists (select 1 from public.intl_pickup_points pp where pp.city_id = ci.id and pp.enabled and nullif(btrim(coalesce(pp.address, '')), '') is not null) then
    v := v || 'point de retrait validé (avec adresse)'::text;
  end if;
  return v;
end; $$;

-- Marge d'une expédition (FCFA) : prix payé − coût interne − coût GP (réel si le groupage est payé, sinon estimé).
create or replace function ezial_private.intl_shipment_margin(p_order_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.international_shipments; b public.intl_batches; v_w numeric; v_total numeric; v_cost integer; v_internal integer; v_rate numeric; v_fx numeric; v_prov boolean;
begin
  select * into s from public.international_shipments where order_id = p_order_id;
  if s.order_id is null then return null; end if;
  v_internal := coalesce((s.pricing->>'internalCostXof')::int, 0);
  v_w := coalesce(s.weight_grams, s.estimated_weight_g, 0);
  select * into b from public.intl_batches where id = s.batch_id;
  if b.id is not null and b.paid_xof is not null then
    select sum(coalesce(x.weight_grams, x.estimated_weight_g, 0)) into v_total from public.international_shipments x where x.batch_id = b.id;
    v_cost := round((b.paid_xof + coalesce(b.extra_fees_xof, 0)) * case when coalesce(v_total, 0) > 0 then v_w / v_total else 1 end);
    v_prov := false;
  else
    v_rate := coalesce((s.pricing->>'supplierRatePerKg')::numeric, (select ci.supplier_rate_per_kg from public.intl_cities ci where ci.id = s.city_id));
    v_fx := coalesce(s.fx_xof_per_unit, ezial_private.intl_fx(s.currency));
    v_cost := case when v_rate is null or v_fx is null then null else round(v_w / 1000.0 * v_rate * v_fx) end;
    v_prov := true;
  end if;
  return jsonb_build_object('revenueXof', s.fee_xof, 'internalCostXof', v_internal, 'supplierCostXof', v_cost,
    'marginXof', case when v_cost is null then null else s.fee_xof - v_internal - v_cost end, 'provisional', v_prov);
end; $$;

create or replace function ezial_private.intl_destinations(p_admin boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'code', c.code, 'name', c.name, 'currency', c.currency, 'minDays', c.min_days, 'maxDays', c.max_days,
      'cities', coalesce((select jsonb_agg(jsonb_build_object('id', ci.id, 'name', ci.name,
          'fromXof', (ezial_private.intl_quote(ci.id, 0)->>'priceXof')::int, 'fromDisplay', (ezial_private.intl_quote(ci.id, 0)->>'priceDisplay')::numeric,
          'minDays', coalesce(ci.min_days, c.min_days), 'maxDays', coalesce(ci.max_days, c.max_days),
          'pickupPoints', coalesce((select jsonb_agg(jsonb_build_object('id', pp.id, 'name', pp.name, 'address', pp.address,
              'postalCode', pp.postal_code, 'phone', pp.phone, 'hours', pp.hours, 'instructions', pp.instructions) order by pp.name)
            from public.intl_pickup_points pp where pp.city_id = ci.id and pp.enabled), '[]'::jsonb)) order by ci.sort, ci.name)
        from public.intl_cities ci where ci.country_code = c.code and ci.enabled and cardinality(ezial_private.intl_city_missing(ci.id)) = 0), '[]'::jsonb))
      order by c.sort, c.name), '[]'::jsonb)
  from public.intl_countries c where c.enabled and ezial_private.intl_fx(c.currency) is not null;
$$;

create or replace function public.admin_intl_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform ezial_private.assert_admin();
  return jsonb_build_object(
    'enabled', (select enabled from public.international_settings where id),
    'cardLive', coalesce((select s.enabled and s.api_ready and s.api_environment = 'live' from public.card_payment_settings s where s.id), false),
    'cardFeePercent', (select fee_percent from public.card_payment_settings where id),
    'fx', coalesce((select jsonb_agg(jsonb_build_object('currency', r.currency, 'auto', r.xof_per_unit, 'source', r.source, 'fetchedAt', r.fetched_at,
        'manual', r.manual_xof_per_unit, 'manualAt', r.manual_at, 'fixed', r.fixed, 'effective', ezial_private.intl_fx(r.currency)) order by r.currency) from public.intl_fx_rates r), '[]'::jsonb),
    'weights', (select jsonb_build_object('defaultItemG', w.default_item_g, 'packaging', w.packaging) from public.intl_weight_settings w where w.id),
    'weightRules', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'category', r.category, 'subcategory', r.subcategory, 'keyword', r.keyword, 'weightG', r.weight_g, 'label', r.label) order by r.category, r.label) from public.intl_weight_rules r), '[]'::jsonb),
    'volumeRules', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'category', r.category, 'keyword', r.keyword, 'ml', r.ml, 'weightG', r.weight_g, 'label', r.label) order by r.category, r.keyword, r.ml) from public.intl_volume_rules r), '[]'::jsonb),
    'productWeights', coalesce((select jsonb_agg(jsonb_build_object('id', pw.id, 'productId', pw.product_id, 'variantId', pw.variant_id, 'weightG', pw.weight_g, 'name', p.name, 'reference', p.reference) order by p.name)
      from public.intl_product_weights pw join public.products p on p.id = pw.product_id), '[]'::jsonb),
    'partners', coalesce((select jsonb_agg(jsonb_build_object('id', pa.id, 'name', pa.name, 'contactName', pa.contact_name, 'phone', pa.phone, 'email', pa.email,
        'currency', pa.currency, 'billingBasis', pa.billing_basis, 'billingRounding', pa.billing_rounding, 'billingMinKg', pa.billing_min_kg,
        'billingPricing', pa.billing_pricing, 'flatAmount', pa.flat_amount, 'tiers', pa.tiers, 'allowsMultiDestination', pa.allows_multi_destination,
        'terms', pa.terms, 'active', pa.active) order by pa.name) from public.intl_partners pa), '[]'::jsonb),
    'countries', coalesce((select jsonb_agg(jsonb_build_object('code', c.code, 'name', c.name, 'enabled', c.enabled, 'currency', c.currency,
        'minDays', c.min_days, 'maxDays', c.max_days,
        'cities', coalesce((select jsonb_agg(jsonb_build_object('id', ci.id, 'name', ci.name, 'enabled', ci.enabled, 'partnerId', ci.partner_id,
            'customerRatePerKg', ci.customer_rate_per_kg, 'customerFixed', ci.customer_fixed, 'customerFixedXof', ci.customer_fixed_xof,
            'minBillableKg', ci.min_billable_kg, 'supplierRatePerKg', ci.supplier_rate_per_kg, 'internalCostXof', ci.internal_cost_xof,
            'minDays', ci.min_days, 'maxDays', ci.max_days, 'fromXof', (ezial_private.intl_quote(ci.id, 0)->>'priceXof')::int,
            'note', ci.note, 'missing', to_jsonb(ezial_private.intl_city_missing(ci.id)),
            'points', coalesce((select jsonb_agg(jsonb_build_object('id', pp.id, 'name', pp.name, 'address', pp.address, 'postalCode', pp.postal_code,
                'phone', pp.phone, 'hours', pp.hours, 'instructions', pp.instructions, 'note', pp.note, 'enabled', pp.enabled) order by pp.name)
              from public.intl_pickup_points pp where pp.city_id = ci.id), '[]'::jsonb)) order by ci.sort, ci.name)
          from public.intl_cities ci where ci.country_code = c.code), '[]'::jsonb)) order by c.sort, c.name)
      from public.intl_countries c), '[]'::jsonb),
    'categoryRules', coalesce((select jsonb_agg(jsonb_build_object('country', r.country_code, 'category', r.category, 'subcategory', r.subcategory, 'eligible', r.eligible, 'note', r.note) order by r.country_code, r.category, r.subcategory)
      from public.intl_category_rules r), '[]'::jsonb),
    'productRules', coalesce((select jsonb_agg(jsonb_build_object('country', r.country_code, 'productId', r.product_id, 'eligible', r.eligible, 'name', p.name, 'reference', p.reference) order by p.name)
      from public.intl_product_rules r join public.products p on p.id = r.product_id), '[]'::jsonb));
end; $$;

create or replace function public.admin_intl_orders(p_include_done boolean default false) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform ezial_private.assert_admin();
  return coalesce((select jsonb_agg(x order by x->>'createdAt') from (
    select jsonb_build_object('orderId', o.id, 'orderNumber', o.order_number, 'parcelCode', s.parcel_code, 'createdAt', o.created_at, 'orderStatus', o.status,
      'paid', o.payment_status = 'paid', 'total', o.total_amount, 'feeXof', s.fee_xof, 'priceDisplay', coalesce(s.price_display, s.fee_eur), 'currency', coalesce(s.currency, 'EUR'),
      'status', s.status, 'incident', s.incident, 'statusAt', s.status_at, 'weightGrams', s.weight_grams, 'estimatedWeightG', s.estimated_weight_g,
      'countryCode', s.country_code, 'cityId', s.city_id, 'city', ci.name, 'country', c.name, 'partnerId', coalesce(s.partner_id, ci.partner_id), 'partnerName', pa.name,
      'pickupPoint', pp.name, 'pickupAddress', pp.address, 'pickupPostalCode', pp.postal_code, 'pickupPhone', pp.phone,
      'recipientName', s.recipient_name, 'recipientPhone', s.recipient_phone,
      'buyerName', btrim(coalesce(o.first_name, '') || ' ' || coalesce(o.last_name, '')), 'buyerPhone', o.phone,
      'batchId', s.batch_id, 'batchReference', b.reference, 'batchStatus', b.status,
      'shops', (select jsonb_agg(jsonb_build_object('name', sh.name, 'status', os.status) order by os.route_sequence)
                  from public.order_shops os join public.shops sh on sh.id = os.shop_id where os.order_id = o.id),
      'readyToShip', o.payment_status = 'paid' and o.status <> 'cancelled'
                     and not exists (select 1 from public.order_shops os where os.order_id = o.id and os.status not in ('ready', 'cancelled'))
                     and exists (select 1 from public.order_shops os where os.order_id = o.id and os.status = 'ready'),
      'itemsCount', (select coalesce(sum(oi.quantity), 0) from public.order_items oi where oi.order_id = o.id),
      'margin', ezial_private.intl_shipment_margin(s.order_id)) as x
    from public.international_shipments s join public.orders o on o.id = s.order_id
    join public.intl_cities ci on ci.id = s.city_id join public.intl_countries c on c.code = s.country_code
    left join public.intl_partners pa on pa.id = coalesce(s.partner_id, ci.partner_id)
    left join public.intl_pickup_points pp on pp.id = s.pickup_point_id left join public.intl_batches b on b.id = s.batch_id
   where p_include_done or (s.status <> 'picked_up' and o.status <> 'cancelled' and o.created_at > now() - interval '120 days')
   order by o.created_at limit 500) q), '[]'::jsonb);
end; $$;

create or replace function ezial_private.intl_batch_budget(p_batch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare b public.intl_batches; pa public.intl_partners; v_fx numeric; g record; v_cost numeric := 0; v_billable numeric := 0; v_c jsonb;
  v_orders int; v_rev bigint; v_internal bigint; v_est bigint; v_real bigint; v_missing int; v_weights bigint; v_cost_xof integer; v_payfees bigint;
begin
  select * into b from public.intl_batches where id = p_batch_id;
  select * into pa from public.intl_partners where id = b.partner_id;
  -- Coût GP exprimé dans la devise de la destination (un partenaire peut desservir plusieurs pays).
  v_fx := ezial_private.intl_fx(coalesce((select c.currency from public.intl_countries c where c.code = b.country_code), pa.currency));
  select count(*), coalesce(sum(s.fee_xof), 0), coalesce(sum(coalesce((s.pricing->>'internalCostXof')::int, 0)), 0),
         coalesce(sum(s.estimated_weight_g), 0), coalesce(sum(s.weight_grams), 0), count(*) filter (where s.weight_grams is null),
         coalesce(sum(coalesce(s.weight_grams, s.estimated_weight_g, 0)), 0),
         coalesce(sum(round(o.total_amount * coalesce((select fee_percent from public.card_payment_settings where id), 0) / 100.0)), 0)
    into v_orders, v_rev, v_internal, v_est, v_real, v_missing, v_weights, v_payfees
    from public.international_shipments s join public.orders o on o.id = s.order_id where s.batch_id = b.id;
  -- Par destination (tarif fournisseur de la ville) : poids réels, sinon estimés.
  for g in select s.city_id, max(ci.supplier_rate_per_kg) rate, array_agg(coalesce(s.weight_grams, s.estimated_weight_g, 0)) ws
             from public.international_shipments s join public.intl_cities ci on ci.id = s.city_id where s.batch_id = b.id group by s.city_id loop
    v_c := ezial_private.intl_supplier_cost(g.ws, g.rate, ezial_private.intl_partner_billing(b.partner_id));
    v_cost := v_cost + (v_c->>'cost')::numeric; v_billable := v_billable + (v_c->>'billableKg')::numeric;
  end loop;
  v_cost_xof := case when v_fx is null then null else round(v_cost * v_fx)::int end;
  return jsonb_build_object('orders', v_orders, 'parcels', v_orders, 'estimatedWeightG', v_est, 'realWeightG', v_real, 'missingWeights', v_missing,
    'budgetWeightG', v_weights, 'billableKg', round(v_billable, 3), 'currency', coalesce((select c.currency from public.intl_countries c where c.code = b.country_code), pa.currency, 'EUR'),
    'supplierRatePerKg', (select max(ci.supplier_rate_per_kg) from public.international_shipments s join public.intl_cities ci on ci.id = s.city_id where s.batch_id = b.id),
    'forecastCost', round(v_cost, 2), 'forecastCostXof', v_cost_xof, 'provisional', v_missing > 0 or v_fx is null,
    'revenueXof', v_rev, 'internalCostXof', v_internal, 'paymentFeesXof', v_payfees,
    'forecastMarginXof', case when v_cost_xof is null then null else v_rev - v_cost_xof - v_internal end,
    'paidXof', b.paid_xof, 'extraFeesXof', b.extra_fees_xof,
    'actualMarginXof', case when b.paid_xof is null then null else v_rev - b.paid_xof - coalesce(b.extra_fees_xof, 0) - v_internal end,
    'varianceXof', case when b.paid_xof is null or v_cost_xof is null then null else b.paid_xof + coalesce(b.extra_fees_xof, 0) - v_cost_xof end);
end; $$;

create or replace function public.admin_intl_batch_update(p_batch_id uuid, p_patch jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.intl_batches; v_status text := p_patch->>'status'; v_ids uuid[]; v_budget jsonb; v_fx numeric;
begin
  perform ezial_private.assert_admin();
  select * into b from public.intl_batches where id = p_batch_id for update;
  if b.id is null then raise exception 'Groupage introuvable.' using errcode = 'P0001'; end if;
  if v_status is not null and v_status not in ('open', 'handed_over', 'in_transit', 'available', 'closed') then raise exception 'Statut invalide.' using errcode = 'P0001'; end if;
  v_fx := ezial_private.intl_fx(coalesce(nullif(p_patch->>'paidCurrency', ''), b.paid_currency, (select currency from public.intl_countries where code = b.country_code), (select currency from public.intl_partners where id = b.partner_id), 'EUR'));
  update public.intl_batches set
    status = coalesce(v_status, status),
    departure_date = case when p_patch ? 'departureDate' then nullif(p_patch->>'departureDate', '')::date else departure_date end,
    carrier_reference = case when p_patch ? 'carrierReference' then nullif(btrim(coalesce(p_patch->>'carrierReference', '')), '') else carrier_reference end,
    transport_cost_xof = case when p_patch ? 'transportCostXof' then nullif(p_patch->>'transportCostXof', '')::int else transport_cost_xof end,
    handling_cost_xof = case when p_patch ? 'handlingCostXof' then nullif(p_patch->>'handlingCostXof', '')::int else handling_cost_xof end,
    paid_amount = case when p_patch ? 'paidAmount' then nullif(p_patch->>'paidAmount', '')::numeric else paid_amount end,
    paid_currency = case when p_patch ? 'paidCurrency' then nullif(p_patch->>'paidCurrency', '') else paid_currency end,
    paid_xof = case when p_patch ? 'paidXof' then nullif(p_patch->>'paidXof', '')::int
                    when p_patch ? 'paidAmount' and nullif(p_patch->>'paidAmount', '') is not null and v_fx is not null then round((p_patch->>'paidAmount')::numeric * v_fx)::int
                    when p_patch ? 'paidAmount' then null else paid_xof end,
    payment_method = case when p_patch ? 'paymentMethod' then nullif(btrim(coalesce(p_patch->>'paymentMethod', '')), '') else payment_method end,
    payment_reference = case when p_patch ? 'paymentReference' then nullif(btrim(coalesce(p_patch->>'paymentReference', '')), '') else payment_reference end,
    receipt_url = case when p_patch ? 'receiptUrl' then nullif(btrim(coalesce(p_patch->>'receiptUrl', '')), '') else receipt_url end,
    extra_fees_xof = case when p_patch ? 'extraFeesXof' then nullif(p_patch->>'extraFeesXof', '')::int else extra_fees_xof end,
    notes = case when p_patch ? 'notes' then nullif(btrim(coalesce(p_patch->>'notes', '')), '') else notes end,
    updated_at = now()
   where id = b.id;
  if v_status in ('handed_over', 'in_transit', 'available') then
    select array_agg(order_id) into v_ids from public.international_shipments where batch_id = b.id and status <> 'picked_up';
    perform public.admin_intl_update(coalesce(v_ids, array[]::uuid[]), jsonb_build_object('status', v_status));
  end if;
  -- Alerte si la marge (réelle, sinon prévisionnelle) est négative.
  v_budget := ezial_private.intl_batch_budget(b.id);
  if coalesce((v_budget->>'actualMarginXof')::int, (v_budget->>'forecastMarginXof')::int, 0) < 0 then
    perform ezial_private.raise_admin_alert('delivery_alert', 'intl_negative_margin:' || b.id || ':' || coalesce(v_budget->>'actualMarginXof', v_budget->>'forecastMarginXof'), null, null,
      jsonb_build_object('type', 'international', 'reference', b.reference, 'marginXof', coalesce(v_budget->>'actualMarginXof', v_budget->>'forecastMarginXof'),
                         'action', 'Groupage à marge négative : vérifier les tarifs ou le regroupement'));
  end if;
  perform ezial_private.audit('admin', 'intl_batch_updated', 'intl_batch', b.id, p_patch);
  return jsonb_build_object('ok', true, 'budget', v_budget);
end; $$;

create or replace function public.admin_intl_save(p_kind text, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_uid uuid := (select auth.uid()); v_ref text; v_product uuid; v_old jsonb;
begin
  perform ezial_private.assert_admin();
  if p_kind = 'settings' then
    if coalesce((p_data->>'enabled')::boolean, false) then
      if not coalesce((select s.enabled and s.api_ready and s.api_environment = 'live' from public.card_payment_settings s where s.id), false) then
        raise exception 'Activation impossible : le paiement par carte doit d''abord être actif en production.' using errcode = 'P0001';
      end if;
      if jsonb_array_length((select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_array_elements(ezial_private.intl_destinations(true)) x where jsonb_array_length(x->'cities') > 0)) = 0 then
        raise exception 'Activation impossible : aucune destination complète (ville active, tarif, taux de change, point de retrait actif).' using errcode = 'P0001';
      end if;
    end if;
    update public.international_settings set enabled = coalesce((p_data->>'enabled')::boolean, false), updated_at = now(), updated_by = v_uid where id;
  elsif p_kind = 'country' then
    if upper(coalesce(p_data->>'code', '')) !~ '^[A-Z]{2}$' then raise exception 'Code pays invalide (2 lettres, ex. US, MA).' using errcode = 'P0001'; end if;
    if nullif(btrim(coalesce(p_data->>'name', '')), '') is null then raise exception 'Nom du pays obligatoire.' using errcode = 'P0001'; end if;
    if upper(coalesce(nullif(p_data->>'currency', ''), 'EUR')) !~ '^[A-Z]{3}$' then raise exception 'Devise invalide (3 lettres, ex. USD, MAD).' using errcode = 'P0001'; end if;
    select to_jsonb(c) into v_old from public.intl_countries c where c.code = upper(p_data->>'code');
    insert into public.intl_countries (code, name, enabled, currency, min_days, max_days)
    values (upper(p_data->>'code'), btrim(p_data->>'name'), coalesce((p_data->>'enabled')::boolean, false), upper(coalesce(nullif(p_data->>'currency', ''), 'EUR')),
            nullif(p_data->>'minDays', '')::int, nullif(p_data->>'maxDays', '')::int)
    on conflict (code) do update set name = excluded.name, enabled = excluded.enabled, currency = excluded.currency, min_days = excluded.min_days,
      max_days = excluded.max_days, updated_at = now();
    insert into public.intl_fx_rates (currency) values (upper(coalesce(nullif(p_data->>'currency', ''), 'EUR'))) on conflict (currency) do nothing;
  elsif p_kind = 'city' then
    if nullif(p_data->>'id', '') is null then
      insert into public.intl_cities (country_code, name, enabled) values (upper(p_data->>'countryCode'), btrim(p_data->>'name'), false) returning id into v_id;
    else
      v_id := (p_data->>'id')::uuid;
      select to_jsonb(ci) into v_old from public.intl_cities ci where ci.id = v_id;
    end if;
    update public.intl_cities set
      name = coalesce(nullif(btrim(coalesce(p_data->>'name', '')), ''), name),
      enabled = coalesce((p_data->>'enabled')::boolean, enabled),
      partner_id = case when p_data ? 'partnerId' then nullif(p_data->>'partnerId', '')::uuid else partner_id end,
      customer_rate_per_kg = case when p_data ? 'customerRatePerKg' then nullif(p_data->>'customerRatePerKg', '')::numeric else customer_rate_per_kg end,
      customer_fixed = case when p_data ? 'customerFixed' then coalesce(nullif(p_data->>'customerFixed', '')::numeric, 0) else customer_fixed end,
      customer_fixed_xof = case when p_data ? 'customerFixedXof' then coalesce(nullif(p_data->>'customerFixedXof', '')::int, 0) else customer_fixed_xof end,
      min_billable_kg = case when p_data ? 'minBillableKg' then coalesce(nullif(p_data->>'minBillableKg', '')::numeric, 0) else min_billable_kg end,
      supplier_rate_per_kg = case when p_data ? 'supplierRatePerKg' then nullif(p_data->>'supplierRatePerKg', '')::numeric else supplier_rate_per_kg end,
      internal_cost_xof = case when p_data ? 'internalCostXof' then coalesce(nullif(p_data->>'internalCostXof', '')::int, 0) else internal_cost_xof end,
      min_days = case when p_data ? 'minDays' then nullif(p_data->>'minDays', '')::int else min_days end,
      max_days = case when p_data ? 'maxDays' then nullif(p_data->>'maxDays', '')::int else max_days end,
      note = case when p_data ? 'note' then nullif(btrim(coalesce(p_data->>'note', '')), '') else note end,
      updated_at = now()
     where id = v_id;
  elsif p_kind = 'point' then
    if coalesce((p_data->>'delete')::boolean, false) then
      if exists (select 1 from public.international_shipments s where s.pickup_point_id = (p_data->>'id')::uuid) then
        update public.intl_pickup_points set enabled = false, updated_at = now() where id = (p_data->>'id')::uuid;
      else
        delete from public.intl_pickup_points where id = (p_data->>'id')::uuid;
      end if;
      return jsonb_build_object('ok', true);
    end if;
    if nullif(p_data->>'id', '') is null then
      insert into public.intl_pickup_points (city_id, name) values ((p_data->>'cityId')::uuid, btrim(p_data->>'name')) returning id into v_id;
    else
      v_id := (p_data->>'id')::uuid;
    end if;
    update public.intl_pickup_points set name = btrim(p_data->>'name'), address = nullif(btrim(coalesce(p_data->>'address', '')), ''),
      postal_code = nullif(btrim(coalesce(p_data->>'postalCode', '')), ''), phone = nullif(btrim(coalesce(p_data->>'phone', '')), ''),
      hours = nullif(btrim(coalesce(p_data->>'hours', '')), ''), instructions = nullif(btrim(coalesce(p_data->>'instructions', '')), ''),
      note = nullif(btrim(coalesce(p_data->>'note', '')), ''), enabled = coalesce((p_data->>'enabled')::boolean, false), updated_at = now()
     where id = v_id;
  elsif p_kind = 'partner' then
    if nullif(p_data->>'id', '') is null then
      insert into public.intl_partners (name) values (btrim(p_data->>'name')) returning id into v_id;
    else
      v_id := (p_data->>'id')::uuid;
      select to_jsonb(pa) into v_old from public.intl_partners pa where pa.id = v_id;
    end if;
    update public.intl_partners set name = coalesce(nullif(btrim(coalesce(p_data->>'name', '')), ''), name),
      contact_name = nullif(btrim(coalesce(p_data->>'contactName', '')), ''), phone = nullif(btrim(coalesce(p_data->>'phone', '')), ''),
      email = nullif(btrim(coalesce(p_data->>'email', '')), ''), currency = upper(coalesce(nullif(p_data->>'currency', ''), currency)),
      billing_basis = coalesce(nullif(p_data->>'billingBasis', ''), billing_basis), billing_rounding = coalesce(nullif(p_data->>'billingRounding', ''), billing_rounding),
      billing_min_kg = coalesce(nullif(p_data->>'billingMinKg', '')::numeric, 0), billing_pricing = coalesce(nullif(p_data->>'billingPricing', ''), billing_pricing),
      flat_amount = nullif(p_data->>'flatAmount', '')::numeric, tiers = coalesce(p_data->'tiers', tiers),
      allows_multi_destination = coalesce((p_data->>'allowsMultiDestination')::boolean, allows_multi_destination),
      terms = nullif(btrim(coalesce(p_data->>'terms', '')), ''), active = coalesce((p_data->>'active')::boolean, active), updated_at = now()
     where id = v_id;
  elsif p_kind = 'fx' then
    update public.intl_fx_rates set manual_xof_per_unit = nullif(p_data->>'manualXofPerUnit', '')::numeric, manual_at = now(), manual_by = v_uid
     where currency = upper(p_data->>'currency') and not fixed;
    if not found then raise exception 'Taux non modifiable (parité fixe) ou devise inconnue.' using errcode = 'P0001'; end if;
  elsif p_kind = 'weights' then
    update public.intl_weight_settings set default_item_g = coalesce(nullif(p_data->>'defaultItemG', '')::int, default_item_g),
      packaging = coalesce(p_data->'packaging', packaging), updated_at = now() where id;
  elsif p_kind = 'weight_rule' then
    if coalesce((p_data->>'delete')::boolean, false) then delete from public.intl_weight_rules where id = (p_data->>'id')::uuid; return jsonb_build_object('ok', true); end if;
    insert into public.intl_weight_rules (category, subcategory, keyword, weight_g, label)
    values (p_data->>'category', coalesce(p_data->>'subcategory', ''), ezial_private.intl_norm(coalesce(p_data->>'keyword', '')), (p_data->>'weightG')::int, coalesce(nullif(p_data->>'label', ''), p_data->>'keyword', p_data->>'category'))
    on conflict (category, subcategory, keyword) do update set weight_g = excluded.weight_g, label = excluded.label returning id into v_id;
  elsif p_kind = 'volume_rule' then
    if coalesce((p_data->>'delete')::boolean, false) then delete from public.intl_volume_rules where id = (p_data->>'id')::uuid; return jsonb_build_object('ok', true); end if;
    insert into public.intl_volume_rules (category, keyword, ml, weight_g, label)
    values (p_data->>'category', ezial_private.intl_norm(coalesce(p_data->>'keyword', '')), (p_data->>'ml')::int, (p_data->>'weightG')::int, coalesce(nullif(p_data->>'label', ''), p_data->>'category'))
    on conflict (category, keyword, ml) do update set weight_g = excluded.weight_g, label = excluded.label returning id into v_id;
  elsif p_kind = 'product_weight' then
    v_ref := btrim(coalesce(p_data->>'reference', ''));
    v_product := coalesce(nullif(p_data->>'productId', '')::uuid, (select p.id from public.products p where p.reference = v_ref limit 1));
    if v_product is null then raise exception 'Produit introuvable (référence %).', v_ref using errcode = 'P0001'; end if;
    delete from public.intl_product_weights where product_id = v_product and variant_id is not distinct from nullif(p_data->>'variantId', '')::uuid;
    if nullif(p_data->>'weightG', '') is not null then
      insert into public.intl_product_weights (product_id, variant_id, weight_g, updated_by) values (v_product, nullif(p_data->>'variantId', '')::uuid, (p_data->>'weightG')::int, v_uid) returning id into v_id;
    end if;
  elsif p_kind = 'category_rule' then
    insert into public.intl_category_rules (country_code, category, subcategory, eligible, note)
    values (coalesce(nullif(p_data->>'country', ''), '*'), p_data->>'category', coalesce(p_data->>'subcategory', ''), (p_data->>'eligible')::boolean, nullif(btrim(coalesce(p_data->>'note', '')), ''))
    on conflict (country_code, category, subcategory) do update set eligible = excluded.eligible, note = excluded.note;
  elsif p_kind = 'product_rule' then
    v_ref := btrim(coalesce(p_data->>'reference', ''));
    v_product := coalesce(nullif(p_data->>'productId', '')::uuid, (select p.id from public.products p where p.reference = v_ref limit 1));
    if v_product is null then raise exception 'Produit introuvable (référence %).', v_ref using errcode = 'P0001'; end if;
    if p_data ? 'eligible' and p_data->>'eligible' is not null then
      insert into public.intl_product_rules (country_code, product_id, eligible, updated_by) values (coalesce(nullif(p_data->>'country', ''), '*'), v_product, (p_data->>'eligible')::boolean, v_uid)
      on conflict (country_code, product_id) do update set eligible = excluded.eligible, updated_at = now(), updated_by = v_uid;
    else
      delete from public.intl_product_rules where product_id = v_product and country_code = coalesce(nullif(p_data->>'country', ''), '*');
    end if;
  else
    raise exception 'Réglage inconnu.' using errcode = 'P0001';
  end if;
  -- Historique des modifications (tarifs compris) : ancienne et nouvelle valeur.
  perform ezial_private.audit('admin', 'intl_' || p_kind || '_saved', 'international', v_id, jsonb_build_object('new', p_data - 'phone', 'old', v_old));
  return jsonb_build_object('ok', true, 'id', v_id);
end; $$;

-- Données : devises, pays et villes (désactivés, tarifs vides) ------------------------------------------------------------
insert into public.intl_fx_rates (currency) values ('USD'), ('MAD') on conflict (currency) do nothing;
insert into public.intl_countries (code, name, enabled, currency, min_days, max_days, sort) values
  ('US', 'États-Unis', false, 'USD', null, null, 3),
  ('MA', 'Maroc', false, 'MAD', null, null, 4)
on conflict (code) do nothing;
insert into public.intl_cities (country_code, name, enabled, sort, partner_id, customer_rate_per_kg, customer_fixed, customer_fixed_xof, min_billable_kg, supplier_rate_per_kg, internal_cost_xof, note)
select v.country, v.name, false, v.sort, (select id from public.intl_partners where name = 'Yóbbal GP'), null, 0, 1500, 1, null, 1500, v.note
  from (values
    ('US', 'New York', 1, '20 USD/kg communiqué : à confirmer s''il s''agit du coût facturé par le GP ou du tarif client Ezial. Point de retrait et délai à confirmer.'),
    ('MA', 'Rabat', 1, 'Tarif, point de retrait et délai à confirmer.'),
    ('MA', 'Casablanca', 2, 'Tarif, point de retrait et délai à confirmer.')) v(country, name, sort, note)
on conflict (country_code, name) do nothing;

revoke all on function ezial_private.intl_city_missing(uuid) from public, anon, authenticated;
revoke all on function ezial_private.intl_shipment_margin(uuid) from public, anon, authenticated;

commit;

-- Contrôles (chaque ligne « ok » à true) :
select 'international toujours désactivé' as controle, not enabled as ok from public.international_settings
union all select 'États-Unis et Maroc désactivés', not exists (select 1 from public.intl_countries where code in ('US', 'MA') and enabled)
union all select 'New York, Rabat, Casablanca incomplètes (non proposées)', (select bool_and(cardinality(ezial_private.intl_city_missing(id)) > 0) from public.intl_cities where name in ('New York', 'Rabat', 'Casablanca'))
union all select 'aucun tarif inventé', not exists (select 1 from public.intl_cities where name in ('New York', 'Rabat', 'Casablanca') and (customer_rate_per_kg is not null or supplier_rate_per_kg is not null))
union all select 'France : prix inchangé (13 € jusqu''à 1 kg)', (ezial_private.intl_quote((select id from public.intl_cities where country_code = 'FR' and name = 'Paris'), 800)->>'priceDisplay')::numeric = 13
union all select 'marge et complétude réservées au serveur', not has_function_privilege('authenticated', 'ezial_private.intl_shipment_margin(uuid)', 'execute');
