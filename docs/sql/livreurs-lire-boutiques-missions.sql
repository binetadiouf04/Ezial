-- Livreur : lire les boutiques de SES missions (17 déc. 2026). Une boutique non active (brouillon : boutiques de démonstration,
-- boutique suspendue) n'était lisible par personne d'autre que son propriétaire : le livreur voyait « Boutique » sans nom,
-- sans adresse et le bouton « Itinéraire » grisé. Règle ajoutée : un livreur lit les boutiques qui ont un arrêt dans une
-- mission qui lui est attribuée (aucune autre boutique). Idempotent. Retour : livreurs-lire-boutiques-missions-retour.sql.
begin;
drop policy if exists drivers_select_shops_of_own_missions on public.shops;
create policy drivers_select_shops_of_own_missions on public.shops for select to authenticated using (
  exists (select 1 from public.delivery_stops ds join public.delivery_missions dm on dm.id = ds.mission_id
           where ds.shop_id = shops.id and dm.driver_id = (select auth.uid())));
commit;
