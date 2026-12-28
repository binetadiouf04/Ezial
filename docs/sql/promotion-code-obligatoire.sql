-- Ezial — règle de la propriétaire (28 déc. 2026) : une réduction n'existe que si la cliente tape un code.
-- Une promotion sans code ne peut plus être activée. Exception : prix de lot (kind = 'lot'), affichés sur la fiche.
-- Origine : l'essai « Test27 », enregistré sans code, s'est appliqué tout seul à une vraie commande (87, 2 700 FCFA).
-- Retour : docs/sql/promotion-code-obligatoire-retour.sql
create or replace function public.trg_promotion_requires_code() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'active' and new.kind <> 'lot' and coalesce(btrim(new.code), '') = '' then
    raise exception 'Ajoutez un code promo : sans code, la réduction s''appliquerait à tout le monde.' using errcode = 'P0001';
  end if;
  return new;
end; $$;
revoke all on function public.trg_promotion_requires_code() from public, anon, authenticated;
update public.promotions set status = 'ended' where id = '1a615ba9-e911-43e5-ace8-a4b429144c36' and status = 'active';
drop trigger if exists trg_promotion_requires_code on public.promotions;
create trigger trg_promotion_requires_code before insert or update of status, code, kind on public.promotions
  for each row execute function public.trg_promotion_requires_code();
