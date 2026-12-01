-- ============================================================================
-- Ezial International v2 — moteur unique de tarification au poids, partenaires GP, taux de change, estimation des poids,
-- budget des groupages, simulateur. Remplace le forfait de la v1 (international-1-retrait-gp.sql). TOUJOURS DÉSACTIVÉ.
--
-- Prix client (par destination = ville, même formule pour tous les pays) :
--   prix (devise) = max(minimum facturable, poids estimé en kg) × tarif client/kg + forfait (devise)
--   prix (FCFA)   = arrondi(prix devise × taux FCFA/devise) + forfait FCFA
--   France : 12 €/kg, forfait 1 €, minimum 1 kg  → 13 € jusqu'à 1 kg ; 1,25 kg → 16 € ; 3 kg → 37 €.
--   Canada : tarif de la ville (CAD/kg), forfait 1 500 FCFA (frais logistiques, non détaillés au client), minimum 1 kg.
-- Taux : EUR = parité fixe 655,957 FCFA ; CAD = taux du jour (BCE, fonction Edge intl-fx-refresh) ou saisi par l'admin ;
--   une destination sans taux valable n'est pas proposée (aucun taux codé en dur).
-- Coût fournisseur (GP) : tarif fournisseur/kg de la destination, conditions du partenaire (poids cumulé ou par colis,
--   arrondi, minimum, forfait, paliers dégressifs) — jamais visible des clients ni des vendeurs.
-- Chaque commande garde tous les paramètres appliqués (poids, taux, tarifs, coûts estimés) : une modification ultérieure
-- ne change jamais une commande passée. Aucun supplément n'est demandé si le poids réel dépasse l'estimation.
-- Retour arrière : international-2-tarification-poids-retour.sql. Une seule transaction.
-- ============================================================================
begin;

-- 1. Partenaires GP ---------------------------------------------------------------------------------------------------
create table if not exists public.intl_partners (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(btrim(name)) between 2 and 120),
  contact_name text, phone text, email text,
  currency text not null default 'EUR' check (currency ~ '^[A-Z]{3}$'),
  billing_basis text not null default 'cumulative' check (billing_basis in ('cumulative', 'per_parcel')),   -- poids cumulé / par colis
  billing_rounding text not null default 'exact' check (billing_rounding in ('exact', 'ceil_kg')),         -- proportionnel / kg supérieur
  billing_min_kg numeric(8,3) not null default 0 check (billing_min_kg >= 0),
  billing_pricing text not null default 'per_kg' check (billing_pricing in ('per_kg', 'flat', 'tiered')),
  flat_amount numeric(12,2) check (flat_amount is null or flat_amount >= 0),
  tiers jsonb not null default '[]'::jsonb check (jsonb_typeof(tiers) = 'array'),   -- [{"fromKg": 0, "ratePerKg": 12}, …]
  allows_multi_destination boolean not null default false,
  terms text,            -- conditions, restrictions de transport, indemnisation, documents (liens)
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

-- 2. Taux de change ----------------------------------------------------------------------------------------------------
create table if not exists public.intl_fx_rates (
  currency text primary key check (currency ~ '^[A-Z]{3}$'),
  xof_per_unit numeric(14,6) check (xof_per_unit is null or xof_per_unit > 0),     -- taux automatique
  source text,
  fetched_at timestamptz,
  manual_xof_per_unit numeric(14,6) check (manual_xof_per_unit is null or manual_xof_per_unit > 0),   -- saisi par l'admin (prioritaire)
  manual_at timestamptz,
  manual_by uuid,
  fixed boolean not null default false
);
insert into public.intl_fx_rates (currency, xof_per_unit, source, fetched_at, fixed)
values ('EUR', 655.957, 'Parité fixe franc CFA / euro', now(), true)
on conflict (currency) do update set xof_per_unit = 655.957, fixed = true, source = 'Parité fixe franc CFA / euro';
insert into public.intl_fx_rates (currency) values ('CAD') on conflict (currency) do nothing;

-- Taux valable : parité fixe, taux saisi par l'admin, ou taux automatique de moins de 7 jours. Sinon null.
create or replace function ezial_private.intl_fx(p_currency text) returns numeric
language sql stable security definer set search_path = '' as $$
  select case when r.fixed then r.xof_per_unit
              when r.manual_xof_per_unit is not null then r.manual_xof_per_unit
              when r.xof_per_unit is not null and r.fetched_at > now() - interval '7 days' then r.xof_per_unit end
    from public.intl_fx_rates r where r.currency = p_currency;
$$;

-- Taux automatique (fonction Edge intl-fx-refresh, clé serveur uniquement).
create or replace function public.intl_fx_record(p_currency text, p_xof_per_unit numeric, p_source text) returns void
language sql security definer set search_path = '' as $$
  insert into public.intl_fx_rates (currency, xof_per_unit, source, fetched_at) values (upper(p_currency), p_xof_per_unit, left(p_source, 200), now())
  on conflict (currency) do update set xof_per_unit = excluded.xof_per_unit, source = excluded.source, fetched_at = now()
  where not public.intl_fx_rates.fixed;
$$;

-- 3. Destinations : devise, tarifs, partenaire, délais (par ville) ----------------------------------------------------
alter table public.intl_countries add column if not exists currency text not null default 'EUR' check (currency ~ '^[A-Z]{3}$');
alter table public.intl_countries alter column fee_eur drop not null;
alter table public.intl_cities
  add column if not exists partner_id uuid references public.intl_partners(id),
  add column if not exists customer_rate_per_kg numeric(10,2) check (customer_rate_per_kg is null or customer_rate_per_kg >= 0),
  add column if not exists customer_fixed numeric(10,2) not null default 0 check (customer_fixed >= 0),
  add column if not exists customer_fixed_xof integer not null default 0 check (customer_fixed_xof >= 0),
  add column if not exists min_billable_kg numeric(8,3) not null default 1 check (min_billable_kg >= 0),
  add column if not exists supplier_rate_per_kg numeric(10,2) check (supplier_rate_per_kg is null or supplier_rate_per_kg >= 0),
  add column if not exists internal_cost_xof integer not null default 1500 check (internal_cost_xof >= 0),
  add column if not exists min_days integer check (min_days is null or min_days between 1 and 90),
  add column if not exists max_days integer check (max_days is null or max_days between 1 and 90);
alter table public.intl_pickup_points add column if not exists note text;   -- interne (ex. « adresse à confirmer »)

-- 4. Estimation des poids -----------------------------------------------------------------------------------------------
create table if not exists public.intl_weight_settings (
  id boolean primary key default true check (id),
  default_item_g integer not null default 300 check (default_item_g between 1 and 50000),
  -- Formats d'emballage Ezial : le premier dont la capacité convient est retenu. [{"name", "weightG", "maxContentG"}]
  packaging jsonb not null default '[{"name": "Sac Ezial", "weightG": 50, "maxContentG": null}]'::jsonb check (jsonb_typeof(packaging) = 'array'),
  updated_at timestamptz not null default now()
);
insert into public.intl_weight_settings (id) values (true) on conflict (id) do nothing;

-- Poids standards : par catégorie / sous-catégorie, ou par mot-clé du type de produit (caractéristiques, nom).
create table if not exists public.intl_weight_rules (
  id uuid primary key default gen_random_uuid(),
  category text not null,
  subcategory text not null default '',
  keyword text not null default '',
  weight_g integer not null check (weight_g between 1 and 50000),
  label text not null,
  unique (category, subcategory, keyword)
);
-- Contenance → poids (contenant et emballage compris), interpolé entre les points d'une même série.
create table if not exists public.intl_volume_rules (
  id uuid primary key default gen_random_uuid(),
  category text not null,
  keyword text not null default '',
  ml integer not null check (ml > 0),
  weight_g integer not null check (weight_g > 0),
  label text not null,
  unique (category, keyword, ml)
);
-- Poids réel renseigné par l'administration (produit entier, ou une variante).
create table if not exists public.intl_product_weights (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  variant_id uuid references public.product_variants(id) on delete cascade,
  weight_g integer not null check (weight_g between 1 and 50000),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
create unique index if not exists intl_product_weights_uniq on public.intl_product_weights (product_id, coalesce(variant_id, '00000000-0000-0000-0000-000000000000'::uuid));

insert into public.intl_weight_rules (category, subcategory, keyword, weight_g, label) values
  ('vetements', '', 't-shirt', 180, 'T-shirt'), ('vetements', '', 'tee-shirt', 180, 'T-shirt'), ('vetements', '', 'top', 150, 'Top'),
  ('vetements', '', 'chemise', 220, 'Chemise'), ('vetements', '', 'robe courte', 250, 'Robe courte'), ('vetements', '', 'robe longue', 400, 'Robe longue'),
  ('vetements', '', 'ensemble', 450, 'Ensemble deux pièces'), ('vetements', '', 'jean', 550, 'Jean'), ('vetements', '', 'pantalon', 350, 'Pantalon'),
  ('bijoux', '', '', 50, 'Bijoux'), ('bijoux', 'montres', '', 250, 'Montre avec boîte'), ('bijoux', 'lunettes', '', 100, 'Lunettes avec étui'),
  ('sacs', '', '', 500, 'Sac à main'), ('sacs', 'pochette', '', 300, 'Petit sac'),
  ('chaussures', '', '', 700, 'Autres chaussures'), ('chaussures', '', 'sandale', 400, 'Sandales'), ('chaussures', '', 'talon', 600, 'Talons'),
  ('beaute', '', 'rouge a levres', 30, 'Rouge à lèvres')
on conflict (category, subcategory, keyword) do nothing;
insert into public.intl_volume_rules (category, keyword, ml, weight_g, label) values
  ('parfums', '', 30, 130, 'Parfum 30 ml'), ('parfums', '', 50, 220, 'Parfum 50 ml'), ('parfums', '', 100, 350, 'Parfum 100 ml'),
  ('parfums', 'brume', 250, 320, 'Brume 250 ml'),
  ('beaute', 'fond de teint', 30, 100, 'Fond de teint 30 ml'), ('beaute', 'serum', 30, 90, 'Sérum 30 ml'),
  ('beaute', 'creme', 50, 110, 'Crème 50 ml'), ('beaute', 'lait', 250, 300, 'Lait corporel 250 ml'),
  ('beaute', '', 50, 110, 'Soin (par défaut : crème 50 ml)')
on conflict (category, keyword, ml) do nothing;

create or replace function ezial_private.intl_norm(p text) returns text
language sql immutable set search_path = '' as $$
  select lower(translate(coalesce(p, ''), 'ÀÂÄÁÃÉÈÊËÍÎÏÓÔÖÕÚÙÛÜÇàâäáãéèêëíîïóôöõúùûüçœŒ', 'AAAAAEEEEIIIOOOOUUUUCaaaaaeeeeiiioooouuuucoO'));
$$;

-- Poids unitaire estimé (grammes) et son origine. Priorité : poids réel > contenance > type de produit > sous-catégorie
-- > catégorie > valeur par défaut. Tissus vendus au kilogramme : 1 000 g par unité.
create or replace function ezial_private.intl_item_weight(p_product_id uuid, p_variant_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p public.products; v public.product_variants; w integer; v_text text; v_ml numeric; lo record; hi record; v_kw text;
begin
  select * into p from public.products where id = p_product_id;
  if p.id is null then return jsonb_build_object('weightG', (select default_item_g from public.intl_weight_settings where id), 'source', 'default'); end if;
  if p_variant_id is not null then select * into v from public.product_variants where id = p_variant_id and product_id = p.id; end if;

  select pw.weight_g into w from public.intl_product_weights pw
   where pw.product_id = p.id and (pw.variant_id = v.id or pw.variant_id is null) order by (pw.variant_id is not null) desc limit 1;
  if w is not null then return jsonb_build_object('weightG', w, 'source', 'real'); end if;
  if p.sale_mode = 'kilogramme' then return jsonb_build_object('weightG', 1000, 'source', 'unit'); end if;

  v_text := ezial_private.intl_norm(concat_ws(' ', p.descriptive_attributes->>'Type de produit', p.descriptive_attributes->>'Type de vêtement', p.name));

  -- Contenance (variante, sinon caractéristiques) : « 100 ml », « 1 L ».
  v_ml := coalesce(
    (select case when m[2] ilike 'l' then replace(m[1], ',', '.')::numeric * 1000 else replace(m[1], ',', '.')::numeric end
       from regexp_match(coalesce(v.attributes->>'Volume', v.attributes->>'Contenance', p.descriptive_attributes->>'Volume', p.descriptive_attributes->>'Contenance', ''), '([0-9]+(?:[.,][0-9]+)?)\s*(ml|l)\y', 'i') m),
    null);
  if v_ml is not null and v_ml > 0 and exists (select 1 from public.intl_volume_rules r where r.category = p.category) then
    select coalesce((select r.keyword from public.intl_volume_rules r where r.category = p.category and r.keyword <> '' and position(r.keyword in v_text) > 0
                      order by length(r.keyword) desc limit 1), '') into v_kw;
    select * into lo from public.intl_volume_rules r where r.category = p.category and r.keyword = v_kw and r.ml <= v_ml order by r.ml desc limit 1;
    select * into hi from public.intl_volume_rules r where r.category = p.category and r.keyword = v_kw and r.ml >= v_ml order by r.ml asc limit 1;
    if lo.id is not null and hi.id is not null then
      w := case when hi.ml = lo.ml then lo.weight_g else round(lo.weight_g + (hi.weight_g - lo.weight_g) * (v_ml - lo.ml) / (hi.ml - lo.ml)) end;
    elsif coalesce(lo.id, hi.id) is not null then
      w := round(coalesce(lo.weight_g, hi.weight_g)::numeric * v_ml / coalesce(lo.ml, hi.ml));
    end if;
    if w is not null then return jsonb_build_object('weightG', greatest(w, 1), 'source', 'volume'); end if;
  end if;

  select r.weight_g into w from public.intl_weight_rules r
   where r.category = p.category and (r.subcategory = '' or r.subcategory = coalesce(p.subcategory, ''))
     and (r.keyword = '' or position(r.keyword in v_text) > 0)
   order by (r.keyword <> '') desc, length(r.keyword) desc, (r.subcategory <> '') desc limit 1;
  if w is not null then return jsonb_build_object('weightG', w, 'source', 'standard'); end if;
  return jsonb_build_object('weightG', (select default_item_g from public.intl_weight_settings where id), 'source', 'default');
end; $$;

-- Poids d'un panier [{productId, variantId, quantity}] : articles × quantités + emballage Ezial.
create or replace function ezial_private.intl_cart_weight(p_items jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare it jsonb; v_content numeric := 0; v_w jsonb; v_lines jsonb := '[]'::jsonb; v_pack jsonb; v_pack_g integer := 0; v_qty numeric;
begin
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    v_qty := greatest(coalesce(nullif(it->>'quantity', '')::numeric, 1), 0);
    v_w := ezial_private.intl_item_weight(nullif(it->>'productId', '')::uuid, nullif(it->>'variantId', '')::uuid);
    v_content := v_content + (v_w->>'weightG')::numeric * v_qty;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('productId', it->>'productId', 'variantId', it->>'variantId', 'quantity', v_qty,
                 'weightG', (v_w->>'weightG')::int, 'source', v_w->>'source'));
  end loop;
  select f into v_pack from jsonb_array_elements((select packaging from public.intl_weight_settings where id)) f
   where f->>'maxContentG' is null or (f->>'maxContentG')::numeric >= v_content limit 1;
  v_pack_g := coalesce((v_pack->>'weightG')::int, 0);
  return jsonb_build_object('contentG', round(v_content)::int, 'packagingG', v_pack_g, 'packaging', v_pack->>'name',
                            'totalG', round(v_content)::int + v_pack_g, 'lines', v_lines);
end; $$;

-- 5. Prix client et coût fournisseur (une seule formule pour toutes les destinations) ---------------------------------
create or replace function ezial_private.intl_quote(p_city_id uuid, p_weight_g integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare ci public.intl_cities; c public.intl_countries; v_fx numeric; v_kg numeric; v_price_cur numeric; v_price_xof integer;
begin
  select * into ci from public.intl_cities where id = p_city_id;
  select * into c from public.intl_countries where code = ci.country_code;
  if ci.id is null or ci.customer_rate_per_kg is null then return null; end if;
  v_fx := ezial_private.intl_fx(c.currency);
  if v_fx is null then return null; end if;
  v_kg := greatest(ci.min_billable_kg, greatest(coalesce(p_weight_g, 0), 0) / 1000.0);
  v_price_cur := round(v_kg * ci.customer_rate_per_kg + ci.customer_fixed, 2);
  v_price_xof := round(v_price_cur * v_fx)::int + ci.customer_fixed_xof;
  return jsonb_build_object('currency', c.currency, 'fxXofPerUnit', v_fx, 'weightG', p_weight_g, 'billableKg', round(v_kg, 3),
    'priceXof', v_price_xof, 'priceDisplay', round(v_price_xof / v_fx, 2),
    'customerRatePerKg', ci.customer_rate_per_kg, 'customerFixed', ci.customer_fixed, 'customerFixedXof', ci.customer_fixed_xof,
    'minBillableKg', ci.min_billable_kg, 'supplierRatePerKg', ci.supplier_rate_per_kg, 'internalCostXof', ci.internal_cost_xof,
    'partnerId', ci.partner_id, 'minDays', coalesce(ci.min_days, c.min_days), 'maxDays', coalesce(ci.max_days, c.max_days));
end; $$;

-- Coût fournisseur (devise du partenaire) pour une liste de poids de colis (g), selon les conditions du partenaire.
-- p_billing peut remplacer les conditions (simulateur) : {basis, rounding, minKg, pricing, flatAmount, tiers, ratePerKg}.
create or replace function ezial_private.intl_supplier_cost(p_weights_g integer[], p_rate numeric, p_billing jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare v_basis text := coalesce(p_billing->>'basis', 'cumulative'); v_round text := coalesce(p_billing->>'rounding', 'exact');
  v_min numeric := coalesce(nullif(p_billing->>'minKg', '')::numeric, 0); v_pricing text := coalesce(p_billing->>'pricing', 'per_kg');
  v_flat numeric := nullif(p_billing->>'flatAmount', '')::numeric; v_rate numeric := coalesce(nullif(p_billing->>'ratePerKg', '')::numeric, p_rate);
  v_units numeric[] := array[]::numeric[]; v_kg numeric; w integer; v_total_kg numeric := 0; v_cost numeric := 0; t jsonb; u numeric;
begin
  if coalesce(array_length(p_weights_g, 1), 0) = 0 then return jsonb_build_object('billableKg', 0, 'cost', 0); end if;
  if v_basis = 'per_parcel' then
    foreach w in array p_weights_g loop v_units := v_units || (w / 1000.0); end loop;
  else
    v_units := array[(select sum(x) from unnest(p_weights_g) x) / 1000.0];
  end if;
  foreach v_kg in array v_units loop
    if v_round = 'ceil_kg' then v_kg := ceil(v_kg); end if;
    v_kg := greatest(v_kg, v_min);
    v_total_kg := v_total_kg + v_kg;
    if v_pricing = 'flat' then v_cost := v_cost + coalesce(v_flat, 0);
    elsif v_pricing <> 'tiered' then v_cost := v_cost + v_kg * coalesce(v_rate, 0);
    end if;
  end loop;
  if v_pricing = 'tiered' then
    -- Palier retenu selon le poids facturable total : [{fromKg, ratePerKg}] (le plus haut « fromKg » atteint).
    u := v_rate;
    for t in select * from jsonb_array_elements(coalesce(p_billing->'tiers', '[]'::jsonb)) order by (value->>'fromKg')::numeric loop
      if v_total_kg >= (t->>'fromKg')::numeric then u := (t->>'ratePerKg')::numeric; end if;
    end loop;
    v_cost := v_total_kg * coalesce(u, 0);
  end if;
  return jsonb_build_object('billableKg', round(v_total_kg, 3), 'cost', round(v_cost, 2));
end; $$;

create or replace function ezial_private.intl_partner_billing(p_partner_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object('basis', p.billing_basis, 'rounding', p.billing_rounding, 'minKg', p.billing_min_kg,
    'pricing', p.billing_pricing, 'flatAmount', p.flat_amount, 'tiers', p.tiers) from public.intl_partners p where p.id = p_partner_id), '{}'::jsonb);
$$;

-- 6. Éligibilité par pays (règles « * » = tous les pays) -----------------------------------------------------------------
alter table public.intl_category_rules add column if not exists country_code text not null default '*';
alter table public.intl_product_rules add column if not exists country_code text not null default '*';
do $$ begin
  if exists (select 1 from pg_constraint where conname = 'intl_category_rules_pkey' and pg_get_constraintdef(oid) not like '%country_code%') then
    alter table public.intl_category_rules drop constraint intl_category_rules_pkey;
    alter table public.intl_category_rules add constraint intl_category_rules_pkey primary key (country_code, category, subcategory);
  end if;
  if exists (select 1 from pg_constraint where conname = 'intl_product_rules_pkey' and pg_get_constraintdef(oid) not like '%country_code%') then
    alter table public.intl_product_rules drop constraint intl_product_rules_pkey;
    alter table public.intl_product_rules add constraint intl_product_rules_pkey primary key (country_code, product_id);
  end if;
end $$;
update public.intl_category_rules set note = 'Exclus au lancement (produits potentiellement réglementés)' where category in ('beaute', 'parfums') and not eligible;

create or replace function ezial_private.intl_product_eligible_in(p_product_id uuid, p_country text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select r.eligible from public.intl_product_rules r where r.product_id = p.id and r.country_code in (coalesce(p_country, '*'), '*') order by (r.country_code = '*') limit 1),
    (select r.eligible from public.intl_category_rules r where r.category = p.category and r.subcategory = coalesce(p.subcategory, '') and r.subcategory <> ''
        and r.country_code in (coalesce(p_country, '*'), '*') order by (r.country_code = '*') limit 1),
    (select r.eligible from public.intl_category_rules r where r.category = p.category and r.subcategory = ''
        and r.country_code in (coalesce(p_country, '*'), '*') order by (r.country_code = '*') limit 1),
    false)
  from public.products p where p.id = p_product_id;
$$;
-- La v1 (sans pays) suit désormais les règles « tous pays ».
create or replace function ezial_private.intl_product_eligible(p_product_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$ select ezial_private.intl_product_eligible_in(p_product_id, '*') $$;

-- 7. Expéditions : paramètres appliqués et poids ---------------------------------------------------------------------
alter table public.international_shipments
  alter column fee_eur drop not null,
  add column if not exists currency text,
  add column if not exists fx_xof_per_unit numeric(14,6),
  add column if not exists price_display numeric(12,2),
  add column if not exists estimated_weight_g integer,
  add column if not exists billable_kg numeric(8,3),
  add column if not exists pricing jsonb,                       -- paramètres appliqués (tarifs, minimum, forfaits, coûts estimés)
  add column if not exists partner_id uuid references public.intl_partners(id),
  add column if not exists parcel_code text;
create unique index if not exists international_shipments_parcel_code_idx on public.international_shipments (parcel_code) where parcel_code is not null;
alter table public.international_shipments drop constraint if exists international_shipments_incident_check;
alter table public.international_shipments add constraint international_shipments_incident_check check (incident is null or incident in ('delayed', 'lost', 'damaged', 'unclaimed', 'customs'));

-- 8. Groupages : partenaire, pays, budget, paiement réel -------------------------------------------------------------
alter table public.intl_batches
  alter column city_id drop not null,
  add column if not exists partner_id uuid references public.intl_partners(id),
  add column if not exists country_code text references public.intl_countries(code),
  add column if not exists paid_amount numeric(12,2),
  add column if not exists paid_currency text,
  add column if not exists paid_xof integer,
  add column if not exists payment_method text,
  add column if not exists payment_reference text,
  add column if not exists receipt_url text,
  add column if not exists extra_fees_xof integer check (extra_fees_xof is null or extra_fees_xof >= 0),
  add column if not exists notes text;
update public.intl_batches b set country_code = ci.country_code from public.intl_cities ci where ci.id = b.city_id and b.country_code is null;

-- 9. Données initiales : France, Canada, partenaires (tout reste INACTIF ; points à valider avant publication) ---------
insert into public.intl_partners (name, currency, terms) values
  ('Yóbbal GP', 'EUR', 'Partenariat en cours de négociation. Conditions de groupage à confirmer.'),
  ('Keur Rassoul GP Cargo', 'CAD', 'Partenariat prévu. Conditions de groupage à confirmer.')
on conflict (name) do nothing;
update public.intl_countries set currency = 'EUR' where code = 'FR';
update public.intl_cities ci set partner_id = (select id from public.intl_partners where name = 'Yóbbal GP'),
  customer_rate_per_kg = coalesce(ci.customer_rate_per_kg, 12), customer_fixed = 1, customer_fixed_xof = 0, min_billable_kg = 1,
  supplier_rate_per_kg = coalesce(ci.supplier_rate_per_kg, 12), internal_cost_xof = 1500
 where ci.country_code = 'FR' and ci.partner_id is null;
insert into public.intl_countries (code, name, enabled, currency, min_days, max_days, sort) values ('CA', 'Canada', false, 'CAD', 3, 7, 2)
on conflict (code) do nothing;
insert into public.intl_cities (country_code, name, enabled, sort, partner_id, customer_rate_per_kg, customer_fixed, customer_fixed_xof, min_billable_kg, supplier_rate_per_kg, internal_cost_xof)
select 'CA', v.name, false, v.sort, (select id from public.intl_partners where name = 'Keur Rassoul GP Cargo'), v.rate, 0, 1500, 1, v.rate, 1500
  from (values ('Montréal', 1, 16), ('Longueuil', 2, 16), ('Gatineau', 3, 16), ('Québec', 4, 20), ('Trois-Rivières', 5, 20), ('Toronto', 6, 22)) v(name, sort, rate)
on conflict (country_code, name) do nothing;
insert into public.intl_pickup_points (city_id, name, address, postal_code, phone, enabled, note)
select ci.id, 'Keur Rassoul GP Cargo — ' || ci.name, v.address, v.postal, v.phone, false, v.note
  from (values
    ('Montréal', '261 boulevard Henri-Bourassa Ouest, Montréal, QC', 'H3L 1N5', '+14187170636', null),
    ('Longueuil', '3022 rue Denaut, porte 1, Longueuil, QC', 'J4L 3V6', '+14389889112', null),
    ('Gatineau', '45 rue Bédard, Gatineau', null, '+14187170636', null),
    ('Québec', '696 rue Maskinongé, Québec', null, '+18193194255', 'Adresse à confirmer comme point de retrait avant activation.'),
    ('Trois-Rivières', '402 rue Ferland, Trois-Rivières', null, '+18199958030', null),
    ('Toronto', '10 Teesdale Place, appartement 2502, Scarborough, ON', 'M1L 1K9', '+14187170636', null)) v(city, address, postal, phone, note)
  join public.intl_cities ci on ci.country_code = 'CA' and ci.name = v.city
 where not exists (select 1 from public.intl_pickup_points pp where pp.city_id = ci.id);

-- 10. Offre client ----------------------------------------------------------------------------------------------------
-- Destination proposée : pays et ville actifs, tarif client renseigné, taux de change valable, au moins un point actif.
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
        from public.intl_cities ci where ci.country_code = c.code and ci.enabled and ezial_private.intl_quote(ci.id, 0) is not null
          and exists (select 1 from public.intl_pickup_points pp where pp.city_id = ci.id and pp.enabled)), '[]'::jsonb))
      order by c.sort, c.name), '[]'::jsonb)
  from public.intl_countries c where c.enabled and ezial_private.intl_fx(c.currency) is not null;
$$;

create or replace function public.international_offer() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid()); v_countries jsonb;
begin
  if not ezial_private.intl_open(v_uid) then return jsonb_build_object('available', false); end if;
  v_countries := (select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_array_elements(ezial_private.intl_destinations(false)) x where jsonb_array_length(x->'cities') > 0);
  return jsonb_build_object('available', jsonb_array_length(v_countries) > 0, 'countries', v_countries);
end; $$;

create or replace function public.international_public_info() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when coalesce((select s.enabled from public.international_settings s where s.id), false)
              then jsonb_build_object('enabled', true,
                     'countries', (select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_array_elements(ezial_private.intl_destinations(false)) x where jsonb_array_length(x->'cities') > 0),
                     'categories', coalesce((select jsonb_agg(jsonb_build_object('country', r.country_code, 'category', r.category, 'subcategory', r.subcategory, 'eligible', r.eligible, 'note', r.note))
                                             from public.intl_category_rules r), '[]'::jsonb))
              else jsonb_build_object('enabled', false) end;
$$;

-- Devis du panier pour une ville : poids, prix, articles non expédiables (sans coût interne ni marge).
create or replace function public.international_quote(p_city_id uuid, p_items jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare ci public.intl_cities; v_w jsonb; v_q jsonb; v_bad jsonb;
begin
  if not ezial_private.intl_open((select auth.uid())) then return jsonb_build_object('available', false); end if;
  select * into ci from public.intl_cities where id = p_city_id and enabled;
  if ci.id is null then return jsonb_build_object('available', false); end if;
  v_w := ezial_private.intl_cart_weight(p_items);
  v_q := ezial_private.intl_quote(ci.id, (v_w->>'totalG')::int);
  if v_q is null then return jsonb_build_object('available', false); end if;
  select coalesce(jsonb_agg(distinct p.id), '[]'::jsonb) into v_bad
    from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) it join public.products p on p.id = nullif(it->>'productId', '')::uuid
   where not ezial_private.intl_product_eligible_in(p.id, ci.country_code);
  return jsonb_build_object('available', true, 'weightG', (v_w->>'totalG')::int, 'billableKg', v_q->'billableKg',
    'priceXof', v_q->'priceXof', 'priceDisplay', v_q->'priceDisplay', 'currency', v_q->'currency',
    'minDays', v_q->'minDays', 'maxDays', v_q->'maxDays', 'ineligibleProductIds', v_bad);
end; $$;

create or replace function public.international_cart_check(p_product_ids uuid[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(x.id::text, ezial_private.intl_product_eligible_in(x.id, '*')), '{}'::jsonb)
    from (select distinct unnest(p_product_ids[1:200]) as id) x where exists (select 1 from public.products p where p.id = x.id);
$$;

-- 11. Création d'une commande Retrait GP (prix recalculé et enregistré côté serveur) ---------------------------------
create or replace function public.create_international_order(payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_city public.intl_cities; v_country public.intl_countries; v_point public.intl_pickup_points;
  v_phone text := btrim(coalesce(payload->>'recipientPhone', ''));
  v_name text := btrim(coalesce(payload->>'recipientName', ''));
  v_bad text; v_shops jsonb := '{}'::jsonb; v_res jsonb; v_order public.orders; v_items jsonb := coalesce(payload->'items', '[]'::jsonb);
  v_w jsonb; v_q jsonb;
begin
  if v_uid is null then raise exception 'Connectez-vous pour commander.' using errcode = 'P0001'; end if;
  if not ezial_private.intl_open(v_uid) then raise exception 'Le retrait GP n''est pas disponible pour le moment.' using errcode = 'P0001'; end if;
  select * into v_city from public.intl_cities where id = nullif(payload->>'cityId', '')::uuid and enabled;
  if v_city.id is null then raise exception 'Cette ville n''est pas desservie.' using errcode = 'P0001'; end if;
  select * into v_country from public.intl_countries where code = v_city.country_code and enabled;
  if v_country.code is null then raise exception 'Ce pays n''est pas desservi.' using errcode = 'P0001'; end if;
  select * into v_point from public.intl_pickup_points where id = nullif(payload->>'pickupPointId', '')::uuid and city_id = v_city.id and enabled;
  if v_point.id is null then raise exception 'Choisissez un point de retrait.' using errcode = 'P0001'; end if;
  if char_length(v_name) < 2 or char_length(v_name) > 120 then raise exception 'Nom de la personne qui récupère la commande invalide.' using errcode = 'P0001'; end if;
  if v_phone !~ '^\+[1-9][0-9]{6,14}$' then raise exception 'Numéro de téléphone du destinataire invalide (indicatif international).' using errcode = 'P0001'; end if;
  if jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) = 0 then raise exception 'Le panier est vide.' using errcode = 'P0001'; end if;

  select string_agg(distinct p.name, ', ') into v_bad
    from jsonb_array_elements(v_items) it join public.products p on p.id = nullif(it->>'productId', '')::uuid
   where not ezial_private.intl_product_eligible_in(p.id, v_country.code);
  if v_bad is not null then raise exception 'Non expédiable vers ce pays : %.', v_bad using errcode = 'P0001'; end if;

  v_w := ezial_private.intl_cart_weight(v_items);
  v_q := ezial_private.intl_quote(v_city.id, (v_w->>'totalG')::int);
  if v_q is null then raise exception 'Expédition vers cette ville momentanément indisponible.' using errcode = 'P0001'; end if;

  select coalesce(jsonb_object_agg(x.shop_id::text, jsonb_build_object('type', 'delivery')), '{}'::jsonb) into v_shops
    from (select distinct p.shop_id from jsonb_array_elements(v_items) it join public.products p on p.id = nullif(it->>'productId', '')::uuid) x;

  perform set_config('ezial.intl_order', 'on', true);
  v_res := public.create_order(
    (payload - 'latitude' - 'longitude' - 'routeDistanceKm' - 'urgentDelivery' - 'preferredDeliveryDate' - 'preferredDeliverySlot'
             - 'isGift' - 'giftWrap' - 'giftRecipientName' - 'giftRecipientPhone' - 'giftMessage' - 'deliveryNotes' - 'neighborhood')
    || jsonb_build_object('paymentMethod', 'card', 'shopFulfillments', v_shops,
         'deliveryAddress', 'Retrait GP — ' || v_point.name || ', ' || v_city.name || ' (' || v_country.name || ')'));
  perform set_config('ezial.intl_order', '', true);

  insert into public.international_shipments (order_id, country_code, city_id, pickup_point_id, recipient_name, recipient_phone,
    fee_eur, fee_xof, min_days, max_days, buyer_country, buyer_city, buyer_address, buyer_postal_code,
    currency, fx_xof_per_unit, price_display, estimated_weight_g, billable_kg, pricing, partner_id, parcel_code)
  values ((v_res->'order'->>'id')::uuid, v_country.code, v_city.id, v_point.id, v_name, v_phone,
    case when v_country.currency = 'EUR' then (v_q->>'priceDisplay')::numeric end, (v_q->>'priceXof')::int,
    (v_q->>'minDays')::int, (v_q->>'maxDays')::int,
    nullif(left(btrim(coalesce(payload->'buyerResidence'->>'country', '')), 80), ''), nullif(left(btrim(coalesce(payload->'buyerResidence'->>'city', '')), 80), ''),
    nullif(left(btrim(coalesce(payload->'buyerResidence'->>'address', '')), 200), ''), nullif(left(btrim(coalesce(payload->'buyerResidence'->>'postalCode', '')), 20), ''),
    v_q->>'currency', (v_q->>'fxXofPerUnit')::numeric, (v_q->>'priceDisplay')::numeric, (v_w->>'totalG')::int, (v_q->>'billableKg')::numeric,
    v_q || jsonb_build_object('weight', v_w), v_city.partner_id,
    'EZ-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)));

  update public.orders set delivery_fee = (v_q->>'priceXof')::int, total_amount = total_amount + (v_q->>'priceXof')::int, updated_at = now()
   where id = (v_res->'order'->>'id')::uuid returning * into v_order;
  insert into public.intl_shipment_events (order_id, status, actor) values (v_order.id, 'collecting', v_uid);
  return v_res || jsonb_build_object('order', to_jsonb(v_order), 'international', jsonb_build_object(
    'country', v_country.name, 'city', v_city.name, 'pickupPoint', v_point.name, 'pickupAddress', v_point.address, 'pickupPhone', v_point.phone,
    'priceXof', (v_q->>'priceXof')::int, 'priceDisplay', (v_q->>'priceDisplay')::numeric, 'currency', v_q->>'currency',
    'weightG', (v_w->>'totalG')::int, 'minDays', (v_q->>'minDays')::int, 'maxDays', (v_q->>'maxDays')::int));
end; $$;

create or replace function public.my_international_shipment(p_order_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('status', s.status, 'incident', s.incident, 'statusAt', s.status_at,
    'country', c.name, 'city', ci.name, 'priceXof', s.fee_xof, 'priceDisplay', coalesce(s.price_display, s.fee_eur), 'currency', coalesce(s.currency, 'EUR'),
    'feeEur', s.fee_eur, 'feeXof', s.fee_xof, 'minDays', s.min_days, 'maxDays', s.max_days,
    'recipientName', s.recipient_name, 'recipientPhone', s.recipient_phone,
    'pickupPoint', case when pp.id is null then null else jsonb_build_object('name', pp.name, 'address', pp.address, 'postalCode', pp.postal_code,
        'phone', pp.phone, 'hours', pp.hours, 'instructions', pp.instructions) end,
    'history', coalesce((select jsonb_agg(jsonb_build_object('status', e.status, 'incident', e.incident, 'at', e.created_at) order by e.created_at)
                          from public.intl_shipment_events e where e.order_id = o.id), '[]'::jsonb))
    from public.orders o join public.international_shipments s on s.order_id = o.id
    join public.intl_countries c on c.code = s.country_code join public.intl_cities ci on ci.id = s.city_id
    left join public.intl_pickup_points pp on pp.id = s.pickup_point_id
   where o.id = p_order_id and o.customer_id = (select auth.uid());
$$;

-- 12. Statuts : incident « blocage douanier » ; adresse et téléphone du point dans la notification « disponible » ----
create or replace function ezial_private.intl_set_status(p_order uuid, p_status text, p_incident text, p_clear_incident boolean, p_actor uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare s public.international_shipments; o public.orders; v_city text; v_point text; v_title text; v_body text; v_changed boolean := false;
begin
  select * into s from public.international_shipments where order_id = p_order for update;
  select * into o from public.orders where id = p_order;
  if s.order_id is null or o.status = 'cancelled' then return false; end if;
  select ci.name into v_city from public.intl_cities ci where ci.id = s.city_id;
  select pp.name || coalesce(', ' || pp.address, '') || coalesce(' (tél. ' || pp.phone || ')', '') into v_point from public.intl_pickup_points pp where pp.id = s.pickup_point_id;
  if p_status is not null and p_status is distinct from s.status then
    if o.payment_status <> 'paid' then raise exception 'Commande % non payée.', o.order_number using errcode = 'P0001'; end if;
    if p_status <> 'collecting' and exists (select 1 from public.order_shops os where os.order_id = p_order and os.status not in ('ready', 'cancelled')) then
      raise exception 'Commande % : toutes les boutiques ne sont pas prêtes.', o.order_number using errcode = 'P0001';
    end if;
    update public.international_shipments set status = p_status, status_at = now() where order_id = p_order;
    v_changed := true;
    -- Notifications utiles seulement : expédiée, disponible, récupérée (« en transit » ne notifie pas).
    v_title := case p_status when 'handed_over' then 'Votre commande est expédiée' when 'available' then 'Votre commande est disponible' when 'picked_up' then 'Commande récupérée' end;
    v_body := case p_status
      when 'handed_over' then 'Votre commande ' || o.order_number || ' a quitté Dakar pour ' || v_city || '.'
      when 'available' then 'Votre commande ' || o.order_number || ' vous attend : ' || coalesce(v_point, v_city) || '. Munissez-vous de votre numéro de commande.'
      when 'picked_up' then 'Votre commande ' || o.order_number || ' a été récupérée. Merci pour votre confiance !' end;
    if p_status = 'picked_up' and o.status <> 'picked_up' then
      update public.orders set status = 'picked_up', updated_at = now() where id = p_order;
    end if;
  end if;
  if p_clear_incident and s.incident is not null then
    update public.international_shipments set incident = null where order_id = p_order; v_changed := true;
  elsif p_incident is not null and p_incident is distinct from s.incident then
    update public.international_shipments set incident = p_incident where order_id = p_order; v_changed := true;
    if v_title is null then
      v_title := case p_incident when 'delayed' then 'Votre commande est retardée' when 'unclaimed' then 'Votre commande vous attend toujours'
                                 when 'customs' then 'Votre commande est retenue en douane' else 'Information sur votre commande' end;
      v_body := case p_incident
        when 'delayed' then 'L''arrivée de votre commande ' || o.order_number || ' à ' || v_city || ' est retardée. Nous vous prévenons dès qu''elle est disponible.'
        when 'unclaimed' then 'Votre commande ' || o.order_number || ' n''a pas encore été récupérée : ' || coalesce(v_point, v_city) || '.'
        when 'customs' then 'Votre commande ' || o.order_number || ' est retenue par les services douaniers. Le service client Ezial vous tient informé.'
        else 'Un incident concerne votre commande ' || o.order_number || '. Le service client Ezial vous contacte.' end;
    end if;
  end if;
  if v_changed then
    insert into public.intl_shipment_events (order_id, status, incident, actor)
    values (p_order, case when p_status is distinct from s.status then p_status end, case when p_clear_incident then 'resolved' else p_incident end, p_actor);
    if v_title is not null and o.customer_id is not null then
      perform public.notify_user(o.customer_id, 'international_shipment', v_title, v_body, '/compte/commande/' || coalesce(o.order_number, ''), o.id);
    end if;
  end if;
  return v_changed;
end; $$;

create or replace function public.admin_intl_update(p_order_ids uuid[], p_patch jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_n int := 0; v_uid uuid := (select auth.uid());
begin
  perform ezial_private.assert_admin();
  if p_patch ? 'status' and (p_patch->>'status') not in ('collecting', 'handed_over', 'in_transit', 'available', 'picked_up') then raise exception 'Statut invalide.' using errcode = 'P0001'; end if;
  if p_patch ? 'incident' and p_patch->>'incident' is not null and (p_patch->>'incident') not in ('delayed', 'lost', 'damaged', 'unclaimed', 'customs') then raise exception 'Incident invalide.' using errcode = 'P0001'; end if;
  foreach v_id in array coalesce(p_order_ids, array[]::uuid[]) loop
    if p_patch ? 'weightGrams' then
      update public.international_shipments set weight_grams = nullif(p_patch->>'weightGrams', '')::int where order_id = v_id;
    end if;
    if p_patch ? 'removeFromBatch' then
      update public.international_shipments s set batch_id = null where s.order_id = v_id
         and exists (select 1 from public.intl_batches b where b.id = s.batch_id and b.status = 'open');
    end if;
    if ezial_private.intl_set_status(v_id, p_patch->>'status', case when p_patch ? 'incident' then p_patch->>'incident' end,
                                     p_patch ? 'incident' and p_patch->>'incident' is null, v_uid) then v_n := v_n + 1; end if;
  end loop;
  return jsonb_build_object('updated', v_n);
end; $$;

-- 13. Groupages ---------------------------------------------------------------------------------------------------------
-- Budget : poids réel si saisi, sinon estimé ; coût GP selon les conditions du partenaire ; recettes ; coûts ; marge.
create or replace function ezial_private.intl_batch_budget(p_batch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare b public.intl_batches; pa public.intl_partners; v_fx numeric; g record; v_cost numeric := 0; v_billable numeric := 0; v_c jsonb;
  v_orders int; v_rev bigint; v_internal bigint; v_est bigint; v_real bigint; v_missing int; v_weights bigint; v_cost_xof integer; v_payfees bigint;
begin
  select * into b from public.intl_batches where id = p_batch_id;
  select * into pa from public.intl_partners where id = b.partner_id;
  v_fx := ezial_private.intl_fx(coalesce(pa.currency, (select c.currency from public.intl_countries c where c.code = b.country_code)));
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
    'budgetWeightG', v_weights, 'billableKg', round(v_billable, 3), 'currency', coalesce(pa.currency, 'EUR'),
    'supplierRatePerKg', (select max(ci.supplier_rate_per_kg) from public.international_shipments s join public.intl_cities ci on ci.id = s.city_id where s.batch_id = b.id),
    'forecastCost', round(v_cost, 2), 'forecastCostXof', v_cost_xof, 'provisional', v_missing > 0 or v_fx is null,
    'revenueXof', v_rev, 'internalCostXof', v_internal, 'paymentFeesXof', v_payfees,
    'forecastMarginXof', case when v_cost_xof is null then null else v_rev - v_cost_xof - v_internal end,
    'paidXof', b.paid_xof, 'extraFeesXof', b.extra_fees_xof,
    'actualMarginXof', case when b.paid_xof is null then null else v_rev - b.paid_xof - coalesce(b.extra_fees_xof, 0) - v_internal end,
    'varianceXof', case when b.paid_xof is null or v_cost_xof is null then null else b.paid_xof + coalesce(b.extra_fees_xof, 0) - v_cost_xof end);
end; $$;

create or replace function public.admin_intl_batch_create(p_order_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_partner uuid; v_partners int; v_countries int; v_cities int; v_country text; v_city uuid; v_multi boolean; v_batch uuid; v_ref text; v_bad text;
begin
  perform ezial_private.assert_admin();
  if coalesce(array_length(p_order_ids, 1), 0) = 0 then raise exception 'Sélectionnez au moins une commande.' using errcode = 'P0001'; end if;
  select count(distinct coalesce(s.partner_id, ci.partner_id)), count(distinct s.country_code), count(distinct s.city_id),
         min(coalesce(s.partner_id, ci.partner_id)::text)::uuid, min(s.country_code), min(s.city_id::text)::uuid
    into v_partners, v_countries, v_cities, v_partner, v_country, v_city
    from public.international_shipments s join public.intl_cities ci on ci.id = s.city_id where s.order_id = any (p_order_ids);
  if v_partners > 1 or v_countries > 1 then raise exception 'Un groupage regroupe un seul pays et un seul partenaire.' using errcode = 'P0001'; end if;
  select coalesce(allows_multi_destination, false) into v_multi from public.intl_partners where id = v_partner;
  if v_cities > 1 and not coalesce(v_multi, false) then raise exception 'Ce partenaire n''accepte pas plusieurs destinations dans un même groupage.' using errcode = 'P0001'; end if;
  select string_agg(o.order_number, ', ') into v_bad from public.international_shipments s join public.orders o on o.id = s.order_id
   where s.order_id = any (p_order_ids) and (s.batch_id is not null or s.status <> 'collecting' or o.payment_status <> 'paid' or o.status = 'cancelled'
         or exists (select 1 from public.order_shops os where os.order_id = o.id and os.status not in ('ready', 'cancelled')));
  if v_bad is not null then raise exception 'Commandes non prêtes ou déjà dans un groupage : %.', v_bad using errcode = 'P0001'; end if;
  v_ref := 'LOT-' || to_char(now(), 'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 4));
  insert into public.intl_batches (reference, city_id, partner_id, country_code, created_by)
  values (v_ref, case when v_cities = 1 then v_city end, v_partner, v_country, (select auth.uid())) returning id into v_batch;
  update public.international_shipments set batch_id = v_batch where order_id = any (p_order_ids);
  return jsonb_build_object('id', v_batch, 'reference', v_ref);
end; $$;

create or replace function public.admin_intl_batch_update(p_batch_id uuid, p_patch jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.intl_batches; v_status text := p_patch->>'status'; v_ids uuid[]; v_budget jsonb; v_fx numeric;
begin
  perform ezial_private.assert_admin();
  select * into b from public.intl_batches where id = p_batch_id for update;
  if b.id is null then raise exception 'Groupage introuvable.' using errcode = 'P0001'; end if;
  if v_status is not null and v_status not in ('open', 'handed_over', 'in_transit', 'available', 'closed') then raise exception 'Statut invalide.' using errcode = 'P0001'; end if;
  v_fx := ezial_private.intl_fx(coalesce(nullif(p_patch->>'paidCurrency', ''), b.paid_currency, (select currency from public.intl_partners where id = b.partner_id), 'EUR'));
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

create or replace function public.admin_intl_batches() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform ezial_private.assert_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'reference', b.reference, 'status', b.status, 'cityId', b.city_id,
      'city', coalesce(ci.name, 'Plusieurs villes'), 'country', c.name, 'countryCode', b.country_code, 'partnerId', b.partner_id, 'partnerName', pa.name,
      'departureDate', b.departure_date, 'carrierReference', b.carrier_reference, 'paidAmount', b.paid_amount, 'paidCurrency', b.paid_currency,
      'paidXof', b.paid_xof, 'paymentMethod', b.payment_method, 'paymentReference', b.payment_reference, 'receiptUrl', b.receipt_url,
      'extraFeesXof', b.extra_fees_xof, 'notes', b.notes, 'createdAt', b.created_at, 'budget', ezial_private.intl_batch_budget(b.id)) order by b.created_at desc)
    from public.intl_batches b left join public.intl_cities ci on ci.id = b.city_id left join public.intl_countries c on c.code = b.country_code
    left join public.intl_partners pa on pa.id = b.partner_id), '[]'::jsonb);
end; $$;

-- 14. Commandes (admin) ---------------------------------------------------------------------------------------------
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
      'itemsCount', (select coalesce(sum(oi.quantity), 0) from public.order_items oi where oi.order_id = o.id)) as x
    from public.international_shipments s join public.orders o on o.id = s.order_id
    join public.intl_cities ci on ci.id = s.city_id join public.intl_countries c on c.code = s.country_code
    left join public.intl_partners pa on pa.id = coalesce(s.partner_id, ci.partner_id)
    left join public.intl_pickup_points pp on pp.id = s.pickup_point_id left join public.intl_batches b on b.id = s.batch_id
   where p_include_done or (s.status <> 'picked_up' and o.status <> 'cancelled' and o.created_at > now() - interval '120 days')
   order by o.created_at limit 500) q), '[]'::jsonb);
end; $$;

-- 15. Réglages (admin) ---------------------------------------------------------------------------------------------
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

-- 16. Simulateur (aucune écriture) ------------------------------------------------------------------------------------
-- Commande : {mode:'order', cityId, items?, weightG?}. Groupage : {mode:'batch', cityId, orders, weightsG? | avgWeightG?,
--   supplierRatePerKg?, customerRatePerKg?, customerFixed?, customerFixedXof?, internalCostXof?, billing?}.
create or replace function public.admin_intl_simulate(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare ci public.intl_cities; c public.intl_countries; v_fx numeric; v_w jsonb; v_weight int; v_q jsonb; v_n int; v_ws int[]; i int;
  v_rate numeric; v_billing jsonb; v_sup jsonb; v_rev numeric := 0; v_internal numeric; v_cost_xof numeric; v_margin numeric; v_kg numeric;
  v_cr numeric; v_cf numeric; v_cfx numeric; v_min numeric; v_be int;
begin
  perform ezial_private.assert_admin();
  select * into ci from public.intl_cities where id = nullif(p->>'cityId', '')::uuid;
  if ci.id is null then raise exception 'Choisissez une destination.' using errcode = 'P0001'; end if;
  select * into c from public.intl_countries where code = ci.country_code;
  v_fx := ezial_private.intl_fx(c.currency);
  if v_fx is null then raise exception 'Aucun taux de change valable pour %.', c.currency using errcode = 'P0001'; end if;
  v_cr := coalesce(nullif(p->>'customerRatePerKg', '')::numeric, ci.customer_rate_per_kg);
  v_cf := coalesce(nullif(p->>'customerFixed', '')::numeric, ci.customer_fixed);
  v_cfx := coalesce(nullif(p->>'customerFixedXof', '')::numeric, ci.customer_fixed_xof);
  v_min := coalesce(nullif(p->>'minBillableKg', '')::numeric, ci.min_billable_kg);
  v_rate := coalesce(nullif(p->>'supplierRatePerKg', '')::numeric, ci.supplier_rate_per_kg);
  v_billing := coalesce(p->'billing', ezial_private.intl_partner_billing(ci.partner_id));
  v_internal := coalesce(nullif(p->>'internalCostXof', '')::numeric, ci.internal_cost_xof);
  if coalesce(p->>'mode', 'order') = 'order' then
    if nullif(p->>'weightG', '') is not null then v_weight := (p->>'weightG')::int; v_w := null;
    else v_w := ezial_private.intl_cart_weight(coalesce(p->'items', '[]'::jsonb)); v_weight := (v_w->>'totalG')::int; end if;
    v_ws := array[v_weight]; v_n := 1;
  else
    v_n := greatest(coalesce(nullif(p->>'orders', '')::int, 1), 1);
    if jsonb_typeof(p->'weightsG') = 'array' and jsonb_array_length(p->'weightsG') > 0 then
      select array_agg(x::int) into v_ws from jsonb_array_elements_text(p->'weightsG') x; v_n := array_length(v_ws, 1);
    else
      v_ws := array[]::int[];
      for i in 1..v_n loop v_ws := v_ws || coalesce(nullif(p->>'avgWeightG', '')::int, 500); end loop;
    end if;
  end if;
  foreach i in array v_ws loop
    v_kg := greatest(v_min, i / 1000.0);
    v_rev := v_rev + round(round(v_kg * v_cr + v_cf, 2) * v_fx) + v_cfx;
  end loop;
  v_sup := ezial_private.intl_supplier_cost(v_ws, v_rate, v_billing);
  v_cost_xof := round((v_sup->>'cost')::numeric * v_fx);
  v_margin := v_rev - v_cost_xof - v_internal * v_n;
  -- Seuil de rentabilité : plus petit nombre de colis (au poids moyen simulé) dont la marge devient positive (plafond 500).
  v_be := null;
  for i in 1..500 loop
    declare r numeric; s jsonb; arr int[] := array_fill((select round(avg(x)) from unnest(v_ws) x)::int, array[i]);
    begin
      r := i * (round(round(greatest(v_min, arr[1] / 1000.0) * v_cr + v_cf, 2) * v_fx) + v_cfx);
      s := ezial_private.intl_supplier_cost(arr, v_rate, v_billing);
      if r - round((s->>'cost')::numeric * v_fx) - v_internal * i >= 0 then v_be := i; exit; end if;
    end;
  end loop;
  return jsonb_build_object('currency', c.currency, 'fxXofPerUnit', v_fx, 'orders', v_n, 'weightsG', to_jsonb(v_ws), 'weight', v_w,
    'totalWeightG', (select sum(x) from unnest(v_ws) x), 'revenueXof', v_rev, 'revenueDisplay', round(v_rev / v_fx, 2),
    'supplierBillableKg', v_sup->'billableKg', 'supplierCost', v_sup->'cost', 'supplierCostXof', v_cost_xof,
    'internalCostXof', v_internal * v_n, 'marginXof', v_margin, 'marginPercent', case when v_rev > 0 then round(v_margin * 100 / v_rev, 1) end,
    'breakEvenOrders', v_be);
end; $$;

-- 17. Rentabilité (admin) : par pays, destination, partenaire, période ------------------------------------------------
create or replace function public.admin_intl_finance(p_from timestamptz default null, p_to timestamptz default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_from timestamptz := coalesce(p_from, now() - interval '30 days'); v_to timestamptz := coalesce(p_to, now()); v_fee numeric;
begin
  perform ezial_private.assert_admin();
  v_fee := coalesce((select fee_percent from public.card_payment_settings where id), 0);
  return (with base as (
      select s.*, o.total_amount, o.created_at as ordered_at, ci.name as city_name, c.name as country_name, coalesce(s.partner_id, ci.partner_id) as pid,
             (select coalesce(sum(os.commission_amount), 0) from public.order_shops os where os.order_id = o.id and os.status <> 'cancelled') as commission,
             round(o.total_amount * v_fee / 100.0) as pay_fee,
             (select e.created_at from public.intl_shipment_events e where e.order_id = o.id and e.status = 'handed_over' order by e.created_at limit 1) as shipped_at,
             (select e.created_at from public.intl_shipment_events e where e.order_id = o.id and e.status = 'available' order by e.created_at limit 1) as arrived_at
        from public.international_shipments s join public.orders o on o.id = s.order_id
        join public.intl_cities ci on ci.id = s.city_id join public.intl_countries c on c.code = s.country_code
       where o.payment_status = 'paid' and o.created_at between v_from and v_to)
    select jsonb_build_object(
      'orders', count(*), 'customerPaidXof', coalesce(sum(total_amount), 0), 'shippingRevenueXof', coalesce(sum(fee_xof), 0),
      'productsXof', coalesce(sum(total_amount - fee_xof), 0), 'commissionsXof', coalesce(sum(commission), 0),
      'internalCostXof', coalesce(sum(coalesce((pricing->>'internalCostXof')::int, 0)), 0), 'paymentFeesXof', coalesce(sum(pay_fee), 0), 'cardFeePercent', v_fee,
      'gpPaidXof', coalesce((select sum(coalesce(b.paid_xof, 0) + coalesce(b.extra_fees_xof, 0)) from public.intl_batches b where b.created_at between v_from and v_to), 0),
      'transportCostXof', coalesce((select sum(b.transport_cost_xof) from public.intl_batches b where b.created_at between v_from and v_to), 0),
      'handlingCostXof', coalesce((select sum(b.handling_cost_xof) from public.intl_batches b where b.created_at between v_from and v_to), 0),
      'avgWeightG', round(avg(coalesce(weight_grams, estimated_weight_g))), 'avgWeightGapG', round(avg(weight_grams - estimated_weight_g) filter (where weight_grams is not null)),
      'weighedOrders', count(weight_grams), 'weightGrams', coalesce(sum(weight_grams), 0),
      'avgTransitDays', round(avg(extract(epoch from (arrived_at - shipped_at)) / 86400.0)::numeric, 1),
      'ordersPerBatch', (select round(avg(n), 1) from (select count(*) n from public.international_shipments s2 join public.intl_batches b on b.id = s2.batch_id where b.created_at between v_from and v_to group by b.id) q),
      'byCountry', coalesce((select jsonb_agg(jsonb_build_object('name', k, 'orders', n, 'revenueXof', r)) from (select country_name k, count(*) n, sum(fee_xof) r from base group by 1) z), '[]'::jsonb),
      'byCity', coalesce((select jsonb_agg(jsonb_build_object('name', k, 'orders', n, 'revenueXof', r)) from (select city_name k, count(*) n, sum(fee_xof) r from base group by 1) z), '[]'::jsonb),
      'byPartner', coalesce((select jsonb_agg(jsonb_build_object('name', coalesce(pa.name, '—'), 'orders', n, 'revenueXof', r))
                             from (select pid, count(*) n, sum(fee_xof) r from base group by 1) z left join public.intl_partners pa on pa.id = z.pid), '[]'::jsonb))
    from base);
end; $$;

-- 18. Droits --------------------------------------------------------------------------------------------------------------
do $$
declare t text; f text;
begin
  foreach t in array array['intl_partners', 'intl_fx_rates', 'intl_weight_settings', 'intl_weight_rules', 'intl_volume_rules', 'intl_product_weights'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_admin_select', t);
    execute format('create policy %I on public.%I for select to authenticated using (exists (select 1 from public.admins a where a.user_id = (select auth.uid())))', t || '_admin_select', t);
  end loop;
  foreach f in array array['ezial_private.intl_fx(text)', 'ezial_private.intl_norm(text)', 'ezial_private.intl_item_weight(uuid,uuid)', 'ezial_private.intl_cart_weight(jsonb)',
                           'ezial_private.intl_quote(uuid,integer)', 'ezial_private.intl_supplier_cost(integer[],numeric,jsonb)', 'ezial_private.intl_partner_billing(uuid)',
                           'ezial_private.intl_product_eligible_in(uuid,text)', 'ezial_private.intl_product_eligible(uuid)', 'ezial_private.intl_batch_budget(uuid)',
                           'ezial_private.intl_destinations(boolean)', 'ezial_private.intl_set_status(uuid,text,text,boolean,uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['public.admin_intl_overview()', 'public.admin_intl_save(text,jsonb)', 'public.admin_intl_orders(boolean)', 'public.admin_intl_update(uuid[],jsonb)',
                           'public.admin_intl_batch_create(uuid[])', 'public.admin_intl_batch_update(uuid,jsonb)', 'public.admin_intl_batches()',
                           'public.admin_intl_finance(timestamptz,timestamptz)', 'public.admin_intl_simulate(jsonb)', 'public.international_quote(uuid,jsonb)',
                           'public.international_offer()', 'public.my_international_shipment(uuid)', 'public.create_international_order(jsonb)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
revoke all on function public.intl_fx_record(text, numeric, text) from public, anon, authenticated;
grant execute on function public.intl_fx_record(text, numeric, text) to service_role;

-- Frais de paiement par carte (Bictorys) : 2,75 % HT selon le contrat, utilisés dans la rentabilité.
update public.card_payment_settings set fee_percent = 2.75 where id;

commit;

-- Contrôles (chaque ligne « ok » à true) :
select 'international toujours désactivé' as controle, not enabled as ok from public.international_settings
union all select 'France : 13 € jusqu''à 1 kg', (ezial_private.intl_quote((select id from public.intl_cities where country_code = 'FR' and name = 'Paris'), 800)->>'priceDisplay')::numeric = 13
union all select 'France : 1,25 kg = 16 €', (ezial_private.intl_quote((select id from public.intl_cities where country_code = 'FR' and name = 'Paris'), 1250)->>'priceDisplay')::numeric = 16
union all select 'Canada : 6 villes, inactives', (select count(*) from public.intl_cities where country_code = 'CA' and not enabled) = 6
union all select 'Canada : aucun prix sans taux de change', ezial_private.intl_fx('CAD') is not null or ezial_private.intl_quote((select id from public.intl_cities where country_code = 'CA' and name = 'Montréal'), 500) is null
union all select 'points du Canada non publiés', not exists (select 1 from public.intl_pickup_points pp join public.intl_cities ci on ci.id = pp.city_id where ci.country_code = 'CA' and pp.enabled)
union all select 'frais de carte 2,75 %', (select fee_percent = 2.75 from public.card_payment_settings where id)
union all select 'aucun coût interne exposé aux clients', not has_function_privilege('authenticated', 'ezial_private.intl_batch_budget(uuid)', 'execute');
