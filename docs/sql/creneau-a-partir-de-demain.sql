-- Ezial — livraison normale : jour choisi à partir de demain (heure de Dakar), refusé par la base sinon.
-- create_order appelle déjà cette fonction : rien d'autre ne change (prix, urgence, stock, paiement).
-- Retour : docs/sql/creneau-a-partir-de-demain-retour.sql
create or replace function ezial_private.order_urgent_fee(payload jsonb, p_needs_delivery boolean)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_reason text;
  v_date date;
begin
  -- Livraison normale (sans supplément) : à partir de DEMAIN à Dakar. Aujourd'hui passe par la livraison urgente.
  -- L'iPhone ignorait la limite du calendrier ; vérifié ici aussi. Retrait GP : pas de créneau, non concerné.
  if coalesce(p_needs_delivery, false) and coalesce(current_setting('ezial.intl_order', true), '') <> 'on'
     and coalesce(payload->'urgentDelivery', 'false'::jsonb) is distinct from 'true'::jsonb then
    if exists (
      select 1 from (
        select payload->>'preferredDeliveryDate' as d
        union all
        select f.value->>'date' from jsonb_each(case when jsonb_typeof(payload->'shopFulfillments') = 'object' then payload->'shopFulfillments' else '{}'::jsonb end) f
         where coalesce(f.value->>'type', 'delivery') = 'delivery'
      ) x where nullif(trim(x.d), '')::date <= (now() at time zone 'Africa/Dakar')::date
    ) then
      raise exception 'Choisissez un jour à partir de demain. Pour aujourd''hui, prenez la livraison urgente.' using errcode = 'P0001';
    end if;
  end if;
  -- Seul le booléen JSON true demande l'urgence (absent, false ou autre : commande normale).
  if jsonb_typeof(payload->'urgentDelivery') is distinct from 'boolean' then
    return 0;
  end if;
  if not (payload->>'urgentDelivery')::boolean then
    return 0;
  end if;
  if not coalesce(p_needs_delivery, false) then
    raise exception 'La livraison urgente n''est possible qu''avec une livraison à domicile.' using errcode = 'P0001';
  end if;
  begin
    v_date := nullif(payload->>'preferredDeliveryDate', '')::date;
  exception when others then
    v_date := null;
  end;
  v_reason := ezial_private.urgent_delivery_refusal(v_date, payload->>'preferredDeliverySlot');
  if v_reason is not null then
    raise exception '%', v_reason using errcode = 'P0001';
  end if;
  return ezial_private.urgent_delivery_fee();
end;
$$;
