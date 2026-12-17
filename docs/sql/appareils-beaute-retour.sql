-- Retour arrière de appareils-beaute.sql. Idempotent.
delete from public.intl_weight_rules where category = 'beaute' and subcategory = 'appareils-beaute' and keyword = '';
