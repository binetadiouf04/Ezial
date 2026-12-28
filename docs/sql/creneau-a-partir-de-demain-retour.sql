-- Retour arrière de docs/sql/creneau-a-partir-de-demain.sql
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
