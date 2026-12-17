-- Sous-catégorie « Appareils de beauté » (sèche-cheveux, lisseurs, tondeuses…) : poids estimé pour le devis Retrait GP (17 déc. 2026).
-- Sans cette ligne, un appareil de beauté serait compté comme un petit produit de beauté (100 g). Idempotent. Retour : appareils-beaute-retour.sql.
insert into public.intl_weight_rules (category, subcategory, keyword, weight_g, label)
values ('beaute', 'appareils-beaute', '', 800, 'Appareil de beauté')
on conflict (category, subcategory, keyword) do update set weight_g = excluded.weight_g, label = excluded.label;
