-- Code COLLAB01 : colis offerts aux influenceuses (demande de la personne, 31 déc. 2026).
-- Appliquée en production le 31 déc. 2026, avec son accord.
--  * Réutilise le type « test_price » à 0 FCFA : articles et livraison offerts, réservé aux comptes de test
--    (payment_testers = compte Ezial Boutique). Pour tout autre compte : « Code promo invalide ».
--  * La commande est « offerte » : rien à payer, jamais marquée payée. Donc aucun versement automatique (boutiques et
--    fournisseurs sont payés hors site par la personne) et aucune vente inscrite pour les boutiques.
--  * Le stock baisse, la boutique et le livreur travaillent normalement (le gain du livreur est inchangé).
--  * Les commandes offertes ne comptent pas dans les statistiques de ventes.
-- Retour : code-collaboration-retour.sql.
begin;

create or replace function ezial_private.promotion_is_collab(p_promotion uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_promotion is not null and exists (select 1 from public.promotions p where p.id = p_promotion and p.kind = 'test_price' and p.value = 0);
$$;
revoke all on function ezial_private.promotion_is_collab(uuid) from public, anon, authenticated;

create or replace function ezial_private.trg_orders_collab()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not ezial_private.promotion_is_collab(new.promotion_id) then return new; end if;
  if new.total_amount <> 0 then
    raise exception 'Code collaboration : retirez l''emballage cadeau et la livraison urgente.' using errcode = 'P0001';
  end if;
  if not old.payment_required or old.payment_status <> 'pending' then
    raise exception 'Code collaboration : choisissez Wave ou Orange Money (rien ne sera débité).' using errcode = 'P0001';
  end if;
  new.payment_required := false;
  new.payment_deadline := null;
  new.payment_grace_until := null;
  return new;
end $$;
revoke all on function ezial_private.trg_orders_collab() from public, anon, authenticated;
drop trigger if exists trg_b_orders_collab on public.orders;
create trigger trg_b_orders_collab before update of promotion_id on public.orders for each row
  when (new.promotion_id is not null and old.promotion_id is distinct from new.promotion_id)
  execute function ezial_private.trg_orders_collab();

-- Statistiques de ventes : commandes offertes exclues (période et période précédente).
do $$
declare d text := pg_get_functiondef('public.admin_sales_stats(timestamptz,timestamptz)'::regprocedure);
  a text := 'and ord.status is distinct from ''cancelled''';
begin
  if position('promotion_is_collab' in d) = 0 then
    if (length(d) - length(replace(d, a, ''))) / length(a) <> 2 then raise exception 'admin_sales_stats a changé. Rien n''a été modifié.'; end if;
    execute replace(d, a, a || ' and not ezial_private.promotion_is_collab(ord.promotion_id)');
  end if;
end $$;

insert into public.promotions (name, code, kind, value, min_amount, starts_at, ends_at, status, audience, max_uses_total, max_uses_per_customer)
values ('Colis offerts aux influenceuses', 'COLLAB01', 'test_price', 0, 0, now(), '2027-12-31 23:59:59+00', 'active', 'all', null, null)
on conflict (code) do nothing;

commit;
