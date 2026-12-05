-- Données de production du 5 déc. 2026 (décisions de la personne), appliquées après international-6-points-retrait.sql.
-- France : prix client = coût GP (Yóbbal), Paris 10 €/kg, autres villes 13 €/kg, minimum 1 kg, sans le +1 € fixe.
--          Aucun point de retrait : aucune adresse n'est inventée, les villes restent incomplètes (jamais payables).
-- Canada : les 6 points Keur Rassoul GP Cargo déjà en base (adresses et téléphones identiques au tableau fourni) sont
--          activés avec leur ville, sauf Québec (adresse à confirmer). Tarifs inchangés : 16 / 16 / 16 / 20 / 20 / 22 CAD.
-- Rien n'est payable tant que l'offre et le paiement par carte ne sont pas activés.
begin;
update public.intl_cities set customer_rate_per_kg = case when name = 'Paris' then 10 else 13 end,
       supplier_rate_per_kg = case when name = 'Paris' then 10 else 13 end, customer_fixed = 0, updated_at = now()
 where country_code = 'FR' and name in ('Paris', 'Lyon', 'Grenoble', 'Tours', 'Metz', 'Strasbourg', 'Bordeaux', 'Poitiers');
update public.intl_pickup_points pp set enabled = true, updated_at = now()
  from public.intl_cities ci where ci.id = pp.city_id and ci.country_code = 'CA' and ci.name <> 'Québec' and pp.address is not null;
update public.intl_cities set enabled = true, updated_at = now() where country_code = 'CA' and name <> 'Québec';
update public.intl_countries set enabled = true, updated_at = now() where code = 'CA';
commit;
