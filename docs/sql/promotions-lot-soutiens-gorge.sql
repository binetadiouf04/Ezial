-- BROUILLON, NON APPLIQUÉ EN PRODUCTION (en attente de la validation de la personne, 22 déc. 2026).
-- 22 déc. 2026 — Prix de lot « soutiens-gorge » (demande de la personne) : 1 à 2 500, 2 à 4 500, 3 à 7 000, 6 à 12 500 FCFA,
-- tous modèles et toutes couleurs confondus. Réutilise le moteur de campagnes (promotion_compute) : le serveur recalcule le
-- prix à la commande, Ezial finance la remise (la vente du vendeur n'est jamais réduite), une seule promotion par commande.
--   * nouveau type de campagne « lot » : value = prix unitaire de référence (2 500), tiers = [{qty, price}, …] ;
--   * remise = (somme des articles visés au prix de référence) − (meilleur prix possible pour N articles, par combinaison de lots) ;
--   * boutique officielle (Ezial Boutique) seulement, et seulement les lignes vendues au prix de référence ;
--   * jamais de hausse de prix : si le total est déjà inférieur au prix de lot, la remise est nulle.
-- Aucun effet tant qu'aucun soutien-gorge n'est en vente. Retour : promotions-lot-soutiens-gorge-retour.sql.
begin;
alter table public.promotions add column if not exists tiers jsonb;
alter table public.promotions drop constraint if exists promotions_kind_check;
alter table public.promotions add constraint promotions_kind_check check (kind = any (array['fixed','percent','free_delivery','test_price','lot']));
alter table public.promotions drop constraint if exists promotions_value_check;
alter table public.promotions add constraint promotions_value_check check (
  (kind = 'percent' and value >= 1 and value <= 90) or (kind = 'fixed' and value > 0 and value = trunc(value))
  or (kind = 'free_delivery' and value >= 0) or (kind = 'test_price' and value >= 0 and value = trunc(value))
  or (kind = 'lot' and value > 0 and value = trunc(value)));
alter table public.promotions drop constraint if exists promotions_tiers_check;
alter table public.promotions add constraint promotions_tiers_check check (
  kind <> 'lot' or (tiers is not null and jsonb_typeof(tiers) = 'array' and jsonb_array_length(tiers) between 1 and 12));

do $$
declare d text; n text;
begin
  d := pg_get_functiondef('ezial_private.promotion_compute(public.promotions,jsonb,uuid,integer,uuid,jsonb)'::regprocedure);
  if position('p.kind = ''lot''' in d) > 0 then return; end if;
  if (length(d) - length(replace(d, 'v_fail jsonb; v_targeted numeric := 0;', ''))) <> length('v_fail jsonb; v_targeted numeric := 0;')
     or (length(d) - length(replace(d, 'elsif p.kind = ''test_price'' then', ''))) <> length('elsif p.kind = ''test_price'' then') then
    raise exception 'Repères de promotion_compute introuvables exactement une fois : rien modifié.';
  end if;
  n := replace(d, 'v_fail jsonb; v_targeted numeric := 0;',
    'v_fail jsonb; v_targeted numeric := 0; v_lot_n integer := 0; v_lot_sum numeric := 0; v_lot_best integer; v_cost integer[]; v_i integer; v_t record;');
  n := replace(n, 'elsif p.kind = ''test_price'' then', $lot$elsif p.kind = 'lot' then
    -- Prix de lot (boutique officielle) : p.value = prix unitaire de référence, p.tiers = [{"qty":2,"price":4500}, …].
    select coalesce(sum(greatest(coalesce((e->>'quantity')::numeric, 0), 0)), 0)::integer, coalesce(sum(greatest(coalesce((e->>'line_total')::numeric, 0), 0)), 0)
      into v_lot_n, v_lot_sum
      from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) e
     where (v_skip_targets or ezial_private.promotion_line_matches(p.id, e))
       and coalesce((e->>'quantity')::numeric, 0) > 0
       and round(coalesce((e->>'line_total')::numeric, 0) / (e->>'quantity')::numeric) = round(p.value)
       and exists (select 1 from public.shops s where s.id = (e->>'shop_id')::uuid and s.is_official);
    if v_lot_n < 2 or v_lot_n > 300 then
      return v_fail || jsonb_build_object('message', 'Ajoutez un autre article pour profiter du prix de lot.');
    end if;
    v_cost := array_fill(0, array[v_lot_n + 1]);
    for v_i in 1..v_lot_n loop
      v_cost[v_i + 1] := null;
      for v_t in select (t->>'qty')::integer q, (t->>'price')::integer pr from jsonb_array_elements(p.tiers) t loop
        if v_t.q > 0 and v_t.q <= v_i and v_cost[v_i - v_t.q + 1] is not null then
          v_cost[v_i + 1] := least(coalesce(v_cost[v_i + 1], 2147483647), v_cost[v_i - v_t.q + 1] + v_t.pr);
        end if;
      end loop;
    end loop;
    v_lot_best := v_cost[v_lot_n + 1];
    v_pd := greatest(round(v_lot_sum)::integer - coalesce(v_lot_best, round(v_lot_sum)::integer), 0);
    if v_pd <= 0 then
      return v_fail || jsonb_build_object('message', 'Aucune remise de lot pour cette quantité.');
    end if;
  elsif p.kind = 'test_price' then$lot$);
  execute n;
end $$;

-- La campagne (automatique : sans code). Cible : la sous-catégorie Soutiens-gorge.
do $$
declare v_id uuid;
begin
  if exists (select 1 from public.promotions where kind = 'lot' and name = 'Lot soutiens-gorge') then return; end if;
  insert into public.promotions (name, code, kind, value, min_amount, starts_at, ends_at, status, audience, tiers)
  values ('Lot soutiens-gorge', null, 'lot', 2500, 0, now(), '2036-12-31 00:00:00+00', 'active', 'all',
    '[{"qty":1,"price":2500},{"qty":2,"price":4500},{"qty":3,"price":7000},{"qty":6,"price":12500}]'::jsonb)
  returning id into v_id;
  insert into public.promotion_targets (promotion_id, target_type, target_ref) values (v_id, 'subcategory', 'lingerie/soutiens-gorge');
end $$;
commit;
