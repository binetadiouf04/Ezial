-- Règle de la personne (28 déc. 2026) : produit sans fournisseur = chez Ezial (un arrêt) ; chaque fournisseur = un arrêt.
-- 31 produits portaient le nom d'un fournisseur sans être reliés à sa fiche : livraison calculée depuis Ezial Boutique, aucun arrêt
-- fournisseur, aucun versement préparé. Cause : le lien n'était posé que depuis l'écran Fournisseurs de l'admin.
-- Désormais le nom exact d'une fiche active (une seule) relie le produit tout seul. Les lignes existantes sont reliées ici.
-- Aucun versement créé ici : il l'est à la « prête » d'une commande, selon les réglages de chaque fournisseur. Idempotent.
-- Retour : reprendre la définition de trg_product_suppliers_link dans fournisseurs-1-structure.sql.
create or replace function ezial_private.trg_product_suppliers_link() returns trigger
language plpgsql security definer set search_path = '' as $f$
begin
  if current_setting('ezial.supplier_link', true) = 'on' then return new; end if;
  if tg_op = 'INSERT' then
    if not ezial_private.is_supplier_admin((select auth.uid())) then new.supplier_id := null; end if;
  elsif new.supplier_id is distinct from old.supplier_id then
    if not ezial_private.is_supplier_admin((select auth.uid())) then new.supplier_id := old.supplier_id; end if;
  elsif new.supplier is distinct from old.supplier and old.supplier_id is not null
        and lower(btrim(new.supplier)) <> lower(btrim(old.supplier)) then
    new.supplier_id := null;
  end if;
  if new.supplier_id is null then
    select case when count(*) = 1 then (array_agg(s.id))[1] end into new.supplier_id
      from public.suppliers s where s.is_active and lower(btrim(s.name)) = lower(btrim(new.supplier));
  end if;
  return new;
end; $f$;
update public.product_suppliers set updated_at = updated_at where supplier_id is null;
