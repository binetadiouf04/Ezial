-- Retour arrière de docs/sql/promotion-code-obligatoire.sql (Test27 reste terminée)
drop trigger if exists trg_promotion_requires_code on public.promotions;
drop function if exists public.trg_promotion_requires_code();
