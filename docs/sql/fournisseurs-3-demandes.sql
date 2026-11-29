-- ============================================================================
-- Fournisseurs — phase 3 : DEMANDES AUX FOURNISSEURS (disponibilité + créneau), WhatsApp prêt mais ÉTEINT, alertes Admin
--
-- Pour chaque commande contenant des articles d'un fournisseur, une demande par fournisseur est créée (jamais bloquant pour
-- la commande). Le message WhatsApp (nouvelle demande) ne contient que : référence de commande, produits (photo, variante,
-- quantité). Jamais de prix de vente, de nom ou téléphone du client, ni de bouton. Un seul rappel à 2 h, aucun message après
-- 4 h : une alerte Admin avec tout le nécessaire pour appeler. Les délais courent depuis le PREMIER envoi (réel ou noté à la main).
-- Toute réponse annule le rappel. Les réponses sont conservées telles quelles ; l'interprétation reste prudente : au moindre
-- doute, alerte Admin, jamais de confirmation ni de paiement automatique.
-- Interrupteurs (tous éteints) : supplier_automation_settings. Sans envoi automatique, l'Admin contacte le fournisseur à la main
-- et note la disponibilité / le créneau (fonctions admin_supplier_request_*), le reste du circuit fonctionne pareil.
-- Prérequis : fournisseurs-1-structure.sql. Retour arrière : fournisseurs-3-demandes-retour.sql. Une seule transaction.
-- ============================================================================
begin;

do $$
begin
  if to_regclass('public.order_supplier_lines') is null then
    raise exception 'fournisseurs-1-structure.sql doit être exécuté avant : rien n''a été modifié.';
  end if;
end $$;

-- ── 1. Interrupteurs (tous éteints) ─────────────────────────────────────────
create table if not exists public.supplier_automation_settings (
  id boolean primary key default true check (id),
  whatsapp_enabled boolean not null default false,        -- envoi automatique de la demande au fournisseur
  reminders_enabled boolean not null default false,       -- rappel unique à 2 h
  auto_payments_enabled boolean not null default false,   -- (phase 5) paiement automatique des fournisseurs
  wave_payouts_enabled boolean not null default false,    -- (phase 5)
  orange_payouts_enabled boolean not null default false,  -- (phase 5)
  provider_ready boolean not null default false,          -- écrit par le service d'envoi (état réel)
  last_dispatch_at timestamptz,
  last_dispatch_error text,
  updated_at timestamptz not null default now()
);
insert into public.supplier_automation_settings (id) values (true) on conflict (id) do nothing;

-- ── 2. Demandes, lignes, messages, file d'envoi, alertes ───────────────────
create table if not exists public.supplier_requests (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  supplier_id uuid not null references public.suppliers(id) on delete restrict,
  reference text not null,
  supplier_name text not null,
  supplier_whatsapp text,
  status text not null default 'to_send' check (status in ('to_send', 'awaiting_reply', 'confirmed', 'unavailable', 'needs_review', 'no_reply', 'cancelled')),
  first_sent_at timestamptz,
  reminder_sent_at timestamptz,
  last_reply_at timestamptz,
  confirmed_at timestamptz,
  slot_text text,
  slot_start timestamptz,
  contact_mode text check (contact_mode is null or contact_mode in ('whatsapp', 'manual')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (order_id, supplier_id)
);
create index if not exists supplier_requests_status_idx on public.supplier_requests (status, first_sent_at);

create table if not exists public.supplier_request_lines (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.supplier_requests(id) on delete cascade,
  order_supplier_line_id uuid not null unique references public.order_supplier_lines(id) on delete cascade,
  availability text not null default 'unknown' check (availability in ('unknown', 'available', 'unavailable')),
  created_at timestamptz not null default now()
);
create index if not exists supplier_request_lines_request_idx on public.supplier_request_lines (request_id);

create table if not exists public.supplier_messages (
  id uuid primary key default gen_random_uuid(),
  request_id uuid references public.supplier_requests(id) on delete set null,
  direction text not null check (direction in ('out', 'in')),
  kind text not null check (kind in ('request', 'reminder', 'reply', 'manual_note')),
  body text,                                   -- réponses : texte d'origine conservé tel quel
  provider_message_id text unique,
  from_phone_masked text,
  interpretation jsonb,
  created_at timestamptz not null default now()
);
create index if not exists supplier_messages_request_idx on public.supplier_messages (request_id, created_at);

create table if not exists public.supplier_outbound (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.supplier_requests(id) on delete cascade,
  kind text not null check (kind in ('request', 'reminder')),
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed', 'skipped')),
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  locked_until timestamptz,
  last_error text,
  provider_message_id text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (request_id, kind)
);
create index if not exists supplier_outbound_due_idx on public.supplier_outbound (next_attempt_at) where status in ('pending', 'sending');

create table if not exists public.admin_alerts (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('supplier_no_reply', 'supplier_ambiguous_reply', 'supplier_unavailable', 'supplier_unknown_sender', 'supplier_send_failed', 'payment_alert', 'delivery_alert')),
  dedupe_key text not null unique,
  request_id uuid references public.supplier_requests(id) on delete set null,
  order_id uuid references public.orders(id) on delete cascade,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'open' check (status in ('open', 'resolved')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid
);
create index if not exists admin_alerts_open_idx on public.admin_alerts (created_at desc) where status = 'open';

-- ── 3. Accès : administration en lecture seulement, écritures par fonctions ──
do $$
declare t text;
begin
  foreach t in array array['supplier_automation_settings', 'supplier_requests', 'supplier_request_lines', 'supplier_messages', 'supplier_outbound', 'admin_alerts'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('drop policy if exists %I on public.%I', t || '_admin_select', t);
    execute format($p$create policy %I on public.%I for select to authenticated using (exists (select 1 from public.admins a where a.user_id = (select auth.uid())) or exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin' and not coalesce(p.is_suspended, false)))$p$, t || '_admin_select', t);
  end loop;
end $$;

-- ── 4. Création des demandes (jamais bloquant pour la commande) ─────────────
create or replace function ezial_private.trg_supplier_request_from_line() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_req uuid; v_ref text; v_num text;
begin
  begin
    select o.order_number::text into v_num from public.orders o where o.id = new.order_id;
    v_ref := coalesce(v_num, left(new.order_id::text, 8)) || '-F' || (
      select count(*) + 1 from public.supplier_requests r where r.order_id = new.order_id and r.supplier_id <> new.supplier_id);
    insert into public.supplier_requests (order_id, supplier_id, reference, supplier_name, supplier_whatsapp)
    values (new.order_id, new.supplier_id, v_ref, new.supplier_name, ezial_private.normalize_whatsapp_phone(coalesce(new.supplier_whatsapp, new.supplier_phone)))
    on conflict (order_id, supplier_id) do nothing;
    select id into v_req from public.supplier_requests where order_id = new.order_id and supplier_id = new.supplier_id;
    insert into public.supplier_request_lines (request_id, order_supplier_line_id) values (v_req, new.id) on conflict (order_supplier_line_id) do nothing;
  exception when others then
    begin
      perform ezial_private.audit('system', 'supplier_request_failed', 'order_supplier_line', new.id, jsonb_build_object('error', left(sqlerrm, 200)));
    exception when others then null;
    end;
  end;
  return null;
end; $$;
revoke all on function ezial_private.trg_supplier_request_from_line() from public, anon, authenticated;
drop trigger if exists z_supplier_request_from_line on public.order_supplier_lines;
create trigger z_supplier_request_from_line after insert on public.order_supplier_lines for each row execute function ezial_private.trg_supplier_request_from_line();

-- ── 5. Outils internes ──────────────────────────────────────────────────────
create or replace function ezial_private.raise_admin_alert(p_kind text, p_dedupe text, p_request uuid, p_order uuid, p_payload jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into public.admin_alerts (kind, dedupe_key, request_id, order_id, payload) values (p_kind, p_dedupe, p_request, p_order, coalesce(p_payload, '{}'::jsonb))
  on conflict (dedupe_key) do nothing;
$$;
revoke all on function ezial_private.raise_admin_alert(text, text, uuid, uuid, jsonb) from public, anon, authenticated;

-- Contenu d'une alerte « sans réponse » : tout ce qu'il faut pour appeler.
create or replace function ezial_private.supplier_request_snapshot(p_request_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'supplierName', r.supplier_name, 'phone', coalesce(r.supplier_whatsapp, (select su.phone from public.suppliers su where su.id = r.supplier_id)),
    'reference', r.reference, 'firstSentAt', r.first_sent_at, 'reminderSentAt', r.reminder_sent_at,
    'elapsedMinutes', case when r.first_sent_at is null then null else floor(extract(epoch from (now() - r.first_sent_at)) / 60) end,
    'products', coalesce((select jsonb_agg(jsonb_build_object('name', l.product_name, 'quantity', l.quantity))
       from (select oi.product_name, osl.quantity from public.supplier_request_lines rl join public.order_supplier_lines osl on osl.id = rl.order_supplier_line_id
              join public.order_items oi on oi.id = osl.order_item_id where rl.request_id = r.id order by osl.created_at) l), '[]'::jsonb))
  from public.supplier_requests r where r.id = p_request_id;
$$;
revoke all on function ezial_private.supplier_request_snapshot(uuid) from public, anon, authenticated;

create or replace function ezial_private.assert_admin() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not ezial_private.is_supplier_admin((select auth.uid())) then raise exception 'Accès refusé.' using errcode = 'P0001'; end if;
end; $$;
revoke all on function ezial_private.assert_admin() from public, anon, authenticated;

-- ── 6. Maintenance (chaque minute) : mises en file, rappel à 2 h, alerte à 4 h ─
create or replace function public.supplier_requests_maintenance() returns void
language plpgsql security definer set search_path = '' as $$
declare s public.supplier_automation_settings; r record;
begin
  select * into s from public.supplier_automation_settings where id;
  if coalesce(s.whatsapp_enabled, false) then
    insert into public.supplier_outbound (request_id, kind)
    select q.id, 'request' from public.supplier_requests q
     where q.status = 'to_send' and q.supplier_whatsapp is not null
    on conflict (request_id, kind) do nothing;
    if coalesce(s.reminders_enabled, false) then
      insert into public.supplier_outbound (request_id, kind)
      select q.id, 'reminder' from public.supplier_requests q
       where q.status = 'awaiting_reply' and q.contact_mode = 'whatsapp' and q.first_sent_at <= now() - interval '2 hours'
         and q.reminder_sent_at is null and q.last_reply_at is null
      on conflict (request_id, kind) do nothing;
    end if;
  end if;
  -- Plus de message après 4 h : alerte Admin (indépendante des interrupteurs, y compris pour un contact fait à la main).
  for r in select q.id, q.order_id from public.supplier_requests q
            where q.status = 'awaiting_reply' and q.first_sent_at <= now() - interval '4 hours' and q.last_reply_at is null loop
    update public.supplier_requests set status = 'no_reply', updated_at = now() where id = r.id;
    update public.supplier_outbound set status = 'skipped' where request_id = r.id and status in ('pending', 'sending');
    perform ezial_private.raise_admin_alert('supplier_no_reply', 'supplier_no_reply:' || r.id, r.id, r.order_id, ezial_private.supplier_request_snapshot(r.id));
  end loop;
  update public.supplier_outbound set status = 'pending', locked_until = null where status = 'sending' and locked_until < now();
end; $$;
revoke all on function public.supplier_requests_maintenance() from public, anon, authenticated;
grant execute on function public.supplier_requests_maintenance() to service_role;

-- ── 7. Fonctions du service d'envoi (clé service_role uniquement) ───────────
create or replace function public.supplier_outbound_claim(p_limit integer default 10) returns setof public.supplier_outbound
language sql security definer set search_path = '' as $$
  with due as (
    select o.id from public.supplier_outbound o
     where o.status = 'pending' and o.next_attempt_at <= now()
     order by o.created_at limit greatest(1, least(coalesce(p_limit, 10), 50)) for update skip locked)
  update public.supplier_outbound o set status = 'sending', attempts = o.attempts + 1, locked_until = now() + interval '5 minutes'
    from due where o.id = due.id returning o.*;
$$;

-- Message à envoyer : produits, photos, variantes, quantités et référence. RIEN d'autre (ni prix, ni client).
create or replace function public.supplier_outbound_context(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare o public.supplier_outbound; r public.supplier_requests; s public.supplier_automation_settings; v_items jsonb;
begin
  select * into o from public.supplier_outbound where id = p_id;
  if o.id is null then return jsonb_build_object('relevant', false, 'reason', 'not_found'); end if;
  select * into r from public.supplier_requests where id = o.request_id;
  select * into s from public.supplier_automation_settings where id;
  if r.id is null or r.status = 'cancelled' then return jsonb_build_object('relevant', false, 'reason', 'request_cancelled'); end if;
  if not coalesce(s.whatsapp_enabled, false) or (o.kind = 'reminder' and not coalesce(s.reminders_enabled, false)) then
    return jsonb_build_object('relevant', false, 'reason', 'switch_off');
  end if;
  if o.kind = 'request' and r.status <> 'to_send' then return jsonb_build_object('relevant', false, 'reason', 'already_sent'); end if;
  if o.kind = 'reminder' and (r.status <> 'awaiting_reply' or r.last_reply_at is not null or r.reminder_sent_at is not null) then
    return jsonb_build_object('relevant', false, 'reason', 'reply_received');
  end if;
  if r.supplier_whatsapp is null then return jsonb_build_object('relevant', false, 'reason', 'no_whatsapp'); end if;
  select coalesce(jsonb_agg(jsonb_build_object('name', oi.product_name, 'quantity', osl.quantity, 'options', oi.selected_options, 'imagePath', oi.image_url) order by osl.created_at), '[]'::jsonb)
    into v_items from public.supplier_request_lines rl join public.order_supplier_lines osl on osl.id = rl.order_supplier_line_id
    join public.order_items oi on oi.id = osl.order_item_id where rl.request_id = r.id;
  return jsonb_build_object('relevant', true, 'kind', o.kind, 'to', r.supplier_whatsapp, 'reference', r.reference, 'items', v_items);
end; $$;

create or replace function public.supplier_outbound_complete(p_id uuid, p_outcome text, p_provider_message_id text default null, p_error text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare o public.supplier_outbound; r public.supplier_requests; v_delay interval;
begin
  select * into o from public.supplier_outbound where id = p_id for update;
  if o.id is null or o.status <> 'sending' then return coalesce(o.status, 'not_found'); end if;
  select * into r from public.supplier_requests where id = o.request_id for update;
  if p_outcome = 'sent' then
    update public.supplier_outbound set status = 'sent', sent_at = now(), provider_message_id = p_provider_message_id, last_error = null, locked_until = null where id = p_id;
    insert into public.supplier_messages (request_id, direction, kind, provider_message_id, body) values (o.request_id, 'out', o.kind, p_provider_message_id, null) on conflict (provider_message_id) do nothing;
    if o.kind = 'request' then
      update public.supplier_requests set status = 'awaiting_reply', first_sent_at = coalesce(first_sent_at, now()), contact_mode = 'whatsapp', updated_at = now() where id = r.id and status = 'to_send';
    else
      update public.supplier_requests set reminder_sent_at = coalesce(reminder_sent_at, now()), updated_at = now() where id = r.id;
    end if;
    return 'sent';
  elsif p_outcome = 'retry' and o.attempts < 4 then
    v_delay := case o.attempts when 1 then interval '1 minute' when 2 then interval '5 minutes' else interval '15 minutes' end;
    update public.supplier_outbound set status = 'pending', next_attempt_at = now() + v_delay, last_error = left(p_error, 500), locked_until = null where id = p_id;
    return 'pending';
  elsif p_outcome = 'skipped' then
    update public.supplier_outbound set status = 'skipped', last_error = left(p_error, 200), locked_until = null where id = p_id;
    return 'skipped';
  else
    update public.supplier_outbound set status = 'failed', last_error = left(coalesce(p_error, 'échec'), 500), locked_until = null where id = p_id;
    perform ezial_private.raise_admin_alert('supplier_send_failed', 'supplier_send_failed:' || p_id, r.id, r.order_id, ezial_private.supplier_request_snapshot(r.id) || jsonb_build_object('error', left(coalesce(p_error, ''), 200)));
    return 'failed';
  end if;
end; $$;

create or replace function public.supplier_record_dispatch(p_ready boolean, p_error text default null) returns void
language sql security definer set search_path = '' as $$
  update public.supplier_automation_settings set provider_ready = coalesce(p_ready, false), last_dispatch_at = now(), last_dispatch_error = left(p_error, 500), updated_at = now() where id;
$$;

-- Réponse entrante (webhook vérifié par signature AVANT l'appel). p_interpretation : {intent, confidence, slotText, slotStart, ruleVersion}.
-- intent : available | unavailable | slot_only | ambiguous. Rien d'automatique sur un doute ; toute réponse annule le rappel.
create or replace function public.supplier_record_inbound(p_provider_message_id text, p_from_phone text, p_body text, p_interpretation jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_phone text := ezial_private.normalize_whatsapp_phone(p_from_phone); r public.supplier_requests; v_intent text; v_conf text; v_msg uuid; v_slot text; v_slot_start timestamptz;
begin
  if p_provider_message_id is not null and exists (select 1 from public.supplier_messages where provider_message_id = p_provider_message_id) then
    return jsonb_build_object('duplicate', true);
  end if;
  select q.* into r from public.supplier_requests q
   where v_phone is not null and q.supplier_whatsapp = v_phone and q.status in ('awaiting_reply', 'no_reply', 'needs_review', 'to_send')
   order by q.first_sent_at desc nulls last, q.created_at desc limit 1;
  insert into public.supplier_messages (request_id, direction, kind, body, provider_message_id, from_phone_masked, interpretation)
  values (r.id, 'in', 'reply', left(p_body, 4000), p_provider_message_id, ezial_private.mask_phone(v_phone), p_interpretation) returning id into v_msg;
  if r.id is null then
    perform ezial_private.raise_admin_alert('supplier_unknown_sender', 'supplier_unknown_sender:' || v_msg, null, null,
      jsonb_build_object('from', ezial_private.mask_phone(v_phone), 'messageId', v_msg, 'text', left(p_body, 500)));
    return jsonb_build_object('matched', false);
  end if;
  update public.supplier_outbound set status = 'skipped', last_error = 'reply_received' where request_id = r.id and kind = 'reminder' and status in ('pending', 'sending');
  v_intent := coalesce(p_interpretation ->> 'intent', 'ambiguous'); v_conf := coalesce(p_interpretation ->> 'confidence', 'low');
  v_slot := nullif(left(p_interpretation ->> 'slotText', 200), '');
  begin v_slot_start := (p_interpretation ->> 'slotStart')::timestamptz; exception when others then v_slot_start := null; end;
  update public.supplier_requests set last_reply_at = now(), updated_at = now() where id = r.id;
  if v_intent = 'available' and v_conf = 'high' then
    update public.supplier_request_lines set availability = 'available' where request_id = r.id;
    update public.supplier_requests set status = 'confirmed', confirmed_at = now(), slot_text = coalesce(v_slot, slot_text), slot_start = coalesce(v_slot_start, slot_start), updated_at = now() where id = r.id;
    return jsonb_build_object('matched', true, 'status', 'confirmed');
  elsif v_intent = 'unavailable' and v_conf = 'high' then
    update public.supplier_requests set status = 'unavailable', updated_at = now() where id = r.id;
    perform ezial_private.raise_admin_alert('supplier_unavailable', 'supplier_unavailable:' || r.id, r.id, r.order_id, ezial_private.supplier_request_snapshot(r.id) || jsonb_build_object('messageId', v_msg, 'text', left(p_body, 500)));
    return jsonb_build_object('matched', true, 'status', 'unavailable');
  else
    update public.supplier_requests set status = 'needs_review', updated_at = now() where id = r.id;
    perform ezial_private.raise_admin_alert('supplier_ambiguous_reply', 'supplier_ambiguous_reply:' || v_msg, r.id, r.order_id,
      ezial_private.supplier_request_snapshot(r.id) || jsonb_build_object('messageId', v_msg, 'text', left(p_body, 500)));
    return jsonb_build_object('matched', true, 'status', 'needs_review');
  end if;
end; $$;

revoke all on function public.supplier_outbound_claim(integer), public.supplier_outbound_context(uuid), public.supplier_outbound_complete(uuid, text, text, text),
  public.supplier_record_dispatch(boolean, text), public.supplier_record_inbound(text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.supplier_outbound_claim(integer), public.supplier_outbound_context(uuid), public.supplier_outbound_complete(uuid, text, text, text),
  public.supplier_record_dispatch(boolean, text), public.supplier_record_inbound(text, text, text, jsonb) to service_role;

-- ── 8. Actions de l'administration (repli manuel de chaque automatisation) ─
create or replace function public.admin_supplier_request_mark_contacted(p_request_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform ezial_private.assert_admin();
  update public.supplier_requests set status = 'awaiting_reply', first_sent_at = coalesce(first_sent_at, now()), contact_mode = coalesce(contact_mode, 'manual'), updated_at = now()
   where id = p_request_id and status in ('to_send', 'needs_review', 'no_reply');
  update public.supplier_outbound set status = 'skipped', last_error = 'manual_contact' where request_id = p_request_id and status in ('pending', 'sending');
  insert into public.supplier_messages (request_id, direction, kind, body) values (p_request_id, 'out', 'manual_note', 'Fournisseur contacté par l''administration.');
end; $$;

create or replace function public.admin_supplier_request_confirm(p_request_id uuid, p_slot_text text, p_slot_start timestamptz default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.supplier_requests;
begin
  perform ezial_private.assert_admin();
  if nullif(btrim(coalesce(p_slot_text, '')), '') is null then raise exception 'Indiquez le créneau de collecte.' using errcode = 'P0001'; end if;
  select * into r from public.supplier_requests where id = p_request_id for update;
  if r.id is null or r.status = 'cancelled' then raise exception 'Demande introuvable ou annulée.' using errcode = 'P0001'; end if;
  update public.supplier_request_lines set availability = 'available' where request_id = r.id;
  update public.supplier_requests set status = 'confirmed', confirmed_at = coalesce(confirmed_at, now()), slot_text = left(btrim(p_slot_text), 200), slot_start = p_slot_start,
    first_sent_at = coalesce(first_sent_at, now()), contact_mode = coalesce(contact_mode, 'manual'), updated_at = now() where id = r.id;
  update public.supplier_outbound set status = 'skipped', last_error = 'manual_confirm' where request_id = r.id and status in ('pending', 'sending');
  update public.admin_alerts set status = 'resolved', resolved_at = now(), resolved_by = (select auth.uid()) where request_id = r.id and status = 'open';
  insert into public.supplier_messages (request_id, direction, kind, body) values (r.id, 'out', 'manual_note', 'Disponibilité et créneau confirmés par l''administration.');
end; $$;

create or replace function public.admin_supplier_request_unavailable(p_request_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform ezial_private.assert_admin();
  update public.supplier_request_lines set availability = 'unavailable' where request_id = p_request_id;
  update public.supplier_requests set status = 'unavailable', updated_at = now() where id = p_request_id and status <> 'cancelled';
  update public.supplier_outbound set status = 'skipped', last_error = 'manual_unavailable' where request_id = p_request_id and status in ('pending', 'sending');
end; $$;

create or replace function public.admin_resolve_alert(p_alert_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform ezial_private.assert_admin();
  update public.admin_alerts set status = 'resolved', resolved_at = now(), resolved_by = (select auth.uid()) where id = p_alert_id and status = 'open';
end; $$;

create or replace function public.admin_set_supplier_automation(p_whatsapp boolean, p_reminders boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform ezial_private.assert_admin();
  update public.supplier_automation_settings set whatsapp_enabled = coalesce(p_whatsapp, false), reminders_enabled = coalesce(p_whatsapp, false) and coalesce(p_reminders, false), updated_at = now() where id;
end; $$;

-- Liste pour la page Admin : demandes avec lignes et fil de messages.
create or replace function public.admin_supplier_requests(p_status text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform ezial_private.assert_admin();
  return coalesce((select jsonb_agg(x order by x.created_at desc) from (
    select r.id, r.reference, r.order_id, r.supplier_id, r.supplier_name, r.status, r.first_sent_at, r.reminder_sent_at, r.last_reply_at, r.confirmed_at, r.slot_text, r.slot_start, r.contact_mode, r.created_at,
           coalesce(r.supplier_whatsapp, su.phone) as phone,
           (select jsonb_agg(jsonb_build_object('name', oi.product_name, 'quantity', osl.quantity, 'availability', rl.availability) order by osl.created_at)
              from public.supplier_request_lines rl join public.order_supplier_lines osl on osl.id = rl.order_supplier_line_id join public.order_items oi on oi.id = osl.order_item_id where rl.request_id = r.id) as lines,
           (select jsonb_agg(jsonb_build_object('direction', m.direction, 'kind', m.kind, 'body', m.body, 'at', m.created_at, 'interpretation', m.interpretation) order by m.created_at)
              from public.supplier_messages m where m.request_id = r.id) as messages
      from public.supplier_requests r join public.suppliers su on su.id = r.supplier_id
     where p_status is null or r.status = p_status order by r.created_at desc limit 200) x), '[]'::jsonb);
end; $$;

create or replace function public.admin_open_alerts() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform ezial_private.assert_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'kind', a.kind, 'requestId', a.request_id, 'orderId', a.order_id, 'payload', a.payload, 'createdAt', a.created_at) order by a.created_at desc)
    from public.admin_alerts a where a.status = 'open'), '[]'::jsonb);
end; $$;

revoke all on function public.admin_supplier_request_mark_contacted(uuid), public.admin_supplier_request_confirm(uuid, text, timestamptz), public.admin_supplier_request_unavailable(uuid),
  public.admin_resolve_alert(uuid), public.admin_set_supplier_automation(boolean, boolean), public.admin_supplier_requests(text), public.admin_open_alerts() from public, anon;
grant execute on function public.admin_supplier_request_mark_contacted(uuid), public.admin_supplier_request_confirm(uuid, text, timestamptz), public.admin_supplier_request_unavailable(uuid),
  public.admin_resolve_alert(uuid), public.admin_set_supplier_automation(boolean, boolean), public.admin_supplier_requests(text), public.admin_open_alerts() to authenticated;

-- ── 9. Reprise des lignes déjà copiées (sans effet tant qu'aucune commande de fournisseur n'existe) ─
insert into public.supplier_requests (order_id, supplier_id, reference, supplier_name, supplier_whatsapp)
select distinct on (l.order_id, l.supplier_id) l.order_id, l.supplier_id, coalesce(o.order_number::text, left(l.order_id::text, 8)) || '-F', l.supplier_name,
       ezial_private.normalize_whatsapp_phone(coalesce(l.supplier_whatsapp, l.supplier_phone))
  from public.order_supplier_lines l join public.orders o on o.id = l.order_id
on conflict (order_id, supplier_id) do nothing;
insert into public.supplier_request_lines (request_id, order_supplier_line_id)
select q.id, l.id from public.order_supplier_lines l join public.supplier_requests q on q.order_id = l.order_id and q.supplier_id = l.supplier_id
on conflict (order_supplier_line_id) do nothing;

select cron.schedule('supplier-requests-maintenance', '* * * * *', 'select public.supplier_requests_maintenance();');

commit;

-- Vérification (6 lignes « ok » à true) :
select 'tables' as controle, to_regclass('public.supplier_requests') is not null and to_regclass('public.admin_alerts') is not null and to_regclass('public.supplier_messages') is not null as ok
union all select 'interrupteurs éteints', not (select whatsapp_enabled or reminders_enabled or auto_payments_enabled or wave_payouts_enabled or orange_payouts_enabled from public.supplier_automation_settings)
union all select 'anon sans accès', not has_table_privilege('anon', 'public.supplier_requests', 'select') and not has_table_privilege('anon', 'public.supplier_messages', 'select')
union all select 'service d''envoi : clé serveur seulement', not has_function_privilege('authenticated', 'public.supplier_record_inbound(text, text, text, jsonb)', 'execute') and has_function_privilege('service_role', 'public.supplier_record_inbound(text, text, text, jsonb)', 'execute')
union all select 'actions admin connectées seulement', has_function_privilege('authenticated', 'public.admin_supplier_request_confirm(uuid, text, timestamptz)', 'execute') and not has_function_privilege('anon', 'public.admin_supplier_request_confirm(uuid, text, timestamptz)', 'execute')
union all select 'tâche planifiée', exists (select 1 from cron.job where jobname = 'supplier-requests-maintenance' and active);
