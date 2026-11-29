-- ============================================================================
-- Fournisseurs — phase 2 : VRAIS POINTS DE COLLECTE dans le calcul des frais de livraison
--
-- Avant : la route de livraison partait de la boutique de chaque article (pour Ezial Boutique : toujours l'adresse de la boutique),
-- même quand l'article vient d'un fournisseur externe.
-- Maintenant : pour chaque boutique livrée de la commande, les points de collecte sont
--     * l'adresse de la boutique, s'il y a au moins un article en stock chez elle (sans fournisseur) ;
--     * l'adresse réelle de chaque fournisseur concerné (un seul point par fournisseur, même pour plusieurs articles) ;
--   dans l'ordre : boutiques selon route_sequence, puis (par boutique) la boutique elle-même, puis les fournisseurs par nom.
--   Un fournisseur sans GPS renseigné retombe sur l'adresse de la boutique (comportement d'avant, rien d'inventé).
-- La GRILLE TARIFAIRE ne change pas (100 FCFA/km, 800 à 4 000) : seul le point de départ réel change.
--
-- Architecture prévue, éteinte (valeurs à 0) : frais de collecte supplémentaires configurables (delivery_collection_settings),
-- et journal logistique par commande (order_logistics : nombre de points, distance, frais facturés au client, frais de collecte,
-- coût logistique réel et rémunération du livreur à renseigner plus tard) pour analyser les coûts avant de fixer une grille.
-- Aucun montant nouveau n'est appliqué tant qu'une grille n'a pas été validée.
--
-- create_order est modifié par remplacement de texte (comme les migrations promotions et livraison urgente) : la migration
-- s'arrête sans rien changer si les repères ne sont pas trouvés exactement une fois. Les adresses des fournisseurs ne sont
-- jamais exposées aux clients (tables à RLS administration ; la fonction Edge lit avec la clé de service).
-- Prérequis : fournisseurs-1-structure.sql. Retour arrière : fournisseurs-2-collecte-retour.sql. Une seule transaction.
-- ============================================================================
begin;

do $$
begin
  if to_regclass('public.order_supplier_lines') is null then
    raise exception 'fournisseurs-1-structure.sql doit être exécuté avant : rien n''a été modifié.';
  end if;
end $$;

-- ── 1. Réglages et journal (administration seulement) ───────────────────────
create table if not exists public.delivery_collection_settings (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  extra_collection_fee_fcfa integer not null default 0 check (extra_collection_fee_fcfa >= 0 and extra_collection_fee_fcfa <= 5000),
  updated_at timestamptz not null default now()
);
insert into public.delivery_collection_settings (id) values (true) on conflict (id) do nothing;
alter table public.delivery_collection_settings enable row level security;
revoke all on public.delivery_collection_settings from anon, authenticated;
grant select, update on public.delivery_collection_settings to authenticated;
grant all on public.delivery_collection_settings to service_role;
drop policy if exists collection_settings_admin_select on public.delivery_collection_settings;
drop policy if exists collection_settings_admin_update on public.delivery_collection_settings;
create policy collection_settings_admin_select on public.delivery_collection_settings for select to authenticated
  using (exists (select 1 from public.admins a where a.user_id = (select auth.uid())) or exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin' and not coalesce(p.is_suspended, false)));
create policy collection_settings_admin_update on public.delivery_collection_settings for update to authenticated
  using (exists (select 1 from public.admins a where a.user_id = (select auth.uid())) or exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin' and not coalesce(p.is_suspended, false)))
  with check (exists (select 1 from public.admins a where a.user_id = (select auth.uid())) or exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin' and not coalesce(p.is_suspended, false)));

create table if not exists public.order_logistics (
  order_id uuid primary key references public.orders(id) on delete cascade,
  collection_points integer not null,
  distance_km numeric,
  customer_delivery_fee integer not null,
  collection_extra_fee integer not null default 0,
  estimated_logistics_cost integer,
  driver_earning integer,
  created_at timestamptz not null default now()
);
alter table public.order_logistics enable row level security;
revoke all on public.order_logistics from anon, authenticated;
grant select on public.order_logistics to authenticated;
grant all on public.order_logistics to service_role;
drop policy if exists order_logistics_admin_select on public.order_logistics;
create policy order_logistics_admin_select on public.order_logistics for select to authenticated
  using (exists (select 1 from public.admins a where a.user_id = (select auth.uid())) or exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin' and not coalesce(p.is_suspended, false)));

-- ── 2. Points de collecte d'une commande ────────────────────────────────────
-- Ordre : boutiques livrées par route_sequence ; pour chacune la boutique d'abord (si elle a des articles en stock), puis ses
-- fournisseurs par nom. « source » : shop | supplier | supplier_fallback (fournisseur sans GPS : adresse de la boutique).
create or replace function ezial_private.order_collection_points(p_order_id uuid)
returns table (seq integer, latitude numeric, longitude numeric, name text, source text, supplier_id uuid, shop_id uuid)
language sql stable security definer set search_path = '' as $$
  with shops_in as (
    select os.shop_id, os.route_sequence, s.latitude as slat, s.longitude as slng, s.name as sname
      from public.order_shops os join public.shops s on s.id = os.shop_id
     where os.order_id = p_order_id and os.fulfillment_type = 'delivery'),
  pts as (
    -- boutique : seulement s'il existe un article de cette boutique SANS ligne fournisseur
    select si.route_sequence as rs, 0 as sub, null::text as sort_name, si.slat as lat, si.slng as lng, si.sname as nm, 'shop'::text as src, null::uuid as sup, si.shop_id as shp
      from shops_in si
     where exists (select 1 from public.order_items oi
                    where oi.order_id = p_order_id and oi.shop_id = si.shop_id
                      and not exists (select 1 from public.order_supplier_lines l where l.order_item_id = oi.id))
    union all
    select si.route_sequence, 1, lower(su.name), coalesce(su.latitude, si.slat), coalesce(su.longitude, si.slng), su.name,
           case when su.latitude is null or su.longitude is null then 'supplier_fallback' else 'supplier' end, su.id, si.shop_id
      from shops_in si
      join (select distinct l.supplier_id, oi.shop_id from public.order_supplier_lines l join public.order_items oi on oi.id = l.order_item_id where l.order_id = p_order_id) x on x.shop_id = si.shop_id
      join public.suppliers su on su.id = x.supplier_id)
  select (row_number() over (order by rs, sub, sort_name, sup))::integer, lat, lng, nm, src, sup, shp from pts;
$$;
revoke all on function ezial_private.order_collection_points(uuid) from public, anon, authenticated;

create or replace function ezial_private.order_collection_point_count(p_order_id uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::integer from (select distinct coalesce(supplier_id::text, 's:' || shop_id::text) from ezial_private.order_collection_points(p_order_id)) q;
$$;
revoke all on function ezial_private.order_collection_point_count(uuid) from public, anon, authenticated;

-- Frais de collecte supplémentaires : 0 tant que le réglage est éteint ou à 0 (aucune grille validée).
create or replace function public.collection_extra_fee(p_points integer) returns integer
language sql stable security definer set search_path = '' as $$
  select case when coalesce((select enabled from public.delivery_collection_settings where id), false) and coalesce(p_points, 0) > 1
              then (select extra_collection_fee_fcfa from public.delivery_collection_settings where id) * (p_points - 1) else 0 end;
$$;
revoke all on function public.collection_extra_fee(integer) from public, anon;
grant execute on function public.collection_extra_fee(integer) to authenticated, service_role;

-- Journal logistique : JAMAIS bloquant.
create or replace function ezial_private.record_order_logistics(p_order_id uuid, p_distance_km numeric, p_fee numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare n integer; extra integer;
begin
  begin
    n := ezial_private.order_collection_point_count(p_order_id);
    extra := public.collection_extra_fee(n);
    insert into public.order_logistics (order_id, collection_points, distance_km, customer_delivery_fee, collection_extra_fee)
    values (p_order_id, n, round(p_distance_km, 3), round(p_fee)::integer, extra) on conflict (order_id) do nothing;
  exception when others then null;
  end;
end; $$;
revoke all on function ezial_private.record_order_logistics(uuid, numeric, numeric) from public, anon, authenticated;

-- ── 3. create_order : route par les vrais points de collecte (remplacement de texte, repères contrôlés) ─
do $patch$
declare v_def text; v_new text;
  -- Repères tolérants aux espaces et retours à la ligne (le texte de production n'a pas d'indentation).
  v_pat_route text := 'for v_route_shop in\s+select\s+s\.latitude,\s*s\.longitude,\s*s\.name\s+from public\.order_shops os\s+join public\.shops s\s+on s\.id = os\.shop_id\s+where os\.order_id = v_order\.id\s+and os\.fulfillment_type = ''delivery''\s+order by os\.route_sequence\s+loop';
  v_new_route text := E'for v_route_shop in\nselect\ncp.latitude,\ncp.longitude,\ncp.name\nfrom ezial_private.order_collection_points(v_order.id) cp\norder by cp.seq\nloop';
  v_pat_fee text := 'v_delivery_fee :=\s*public\.calculate_delivery_fee\(v_distance_km\);';
  v_new_fee text := E'v_delivery_fee :=\npublic.calculate_delivery_fee(v_distance_km)\n+ public.collection_extra_fee(ezial_private.order_collection_point_count(v_order.id));\nperform ezial_private.record_order_logistics(v_order.id, v_distance_km, v_delivery_fee);';
begin
  v_def := replace(pg_get_functiondef('public.create_order(jsonb)'::regprocedure), E'\r', '');
  if position('order_collection_points' in v_def) > 0 then return; end if;   -- déjà appliquée
  if (select count(*) from regexp_matches(v_def, v_pat_route, 'g')) <> 1 or (select count(*) from regexp_matches(v_def, v_pat_fee, 'g')) <> 1 then
    raise exception 'create_order a changé : repères de la route introuvables (exactement une fois). Rien n''a été modifié.';
  end if;
  v_new := regexp_replace(regexp_replace(v_def, v_pat_route, replace(v_new_route, '\', '\\'), 'g'), v_pat_fee, replace(v_new_fee, '\', '\\'), 'g');
  execute v_new;
end $patch$;

commit;

-- Vérification (doit renvoyer 5 lignes « ok » à true) :
select 'create_order utilise les points de collecte' as controle, position('order_collection_points' in pg_get_functiondef('public.create_order(jsonb)'::regprocedure)) > 0 as ok
union all select 'frais supplémentaires éteints', not (select enabled from public.delivery_collection_settings) and (select extra_collection_fee_fcfa from public.delivery_collection_settings) = 0
union all select 'journal logistique', to_regclass('public.order_logistics') is not null
union all select 'anon sans accès', not has_table_privilege('anon', 'public.order_logistics', 'select') and not has_table_privilege('anon', 'public.delivery_collection_settings', 'select')
union all select 'grille inchangée', (select price_per_km = 100 and minimum_fee = 800 and maximum_fee = 4000 from public.delivery_pricing_settings where id);
