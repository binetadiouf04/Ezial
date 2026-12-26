-- Définitions de production (26 déc. 2026) absentes du banc.
create table if not exists public.reminders_sent (id uuid primary key default gen_random_uuid(), reminder_type text, target_id uuid, sent_at timestamptz default now(), unique (reminder_type, target_id));
create or replace function public.notify_customer_order_shop_status() returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare
  v_customer_id uuid;
begin
  select customer_id into v_customer_id from public.orders where id = new.order_id;
  if v_customer_id is null then return new; end if;
  if new.status = 'preparing' then
    perform public.notify_user(v_customer_id, 'order_preparing', 'Commande en préparation', 'Votre commande est en cours de préparation.', '/compte/commandes', new.order_id, null, null, new.shop_id);
  elsif new.status = 'cancelled' and coalesce(current_setting('ezial.seller_cancel', true), '') <> 'on' then
    perform public.notify_user(v_customer_id, 'order_cancelled', 'Commande annulée', 'Une partie de votre commande a été annulée.', '/compte/commandes', new.order_id, null, null, new.shop_id);
  end if;
  return new;
end; $function$;
drop trigger if exists trg_notify_customer_order_shop_status on public.order_shops;
create trigger trg_notify_customer_order_shop_status after update on public.order_shops for each row when (old.status is distinct from new.status) execute function public.notify_customer_order_shop_status();
