-- Retour arrière de operations-1-acces-tickets.sql (rejouable). Supprime les accès opérations et les invitations,
-- les fonctions des tickets et l'association Yóbbal des groupages (les groupages eux-mêmes sont conservés).
begin;
drop function if exists public.staff_is_admin();
drop function if exists public.my_yobbal_parcel(uuid);
drop function if exists public.admin_intl_link_yobbal(uuid[], jsonb);
drop index if exists public.intl_batches_yobbal_parcel;
alter table public.intl_batches drop column if exists yobbal_parcel_id, drop column if exists yobbal_reference,
  drop column if exists yobbal_departure_date, drop column if exists yobbal_destination;
drop function if exists public.ops_ticket_gp_update(uuid, text, text, boolean);
drop function if exists public.ops_ticket(uuid);
drop function if exists public.ops_tickets(text, text, integer);
drop function if exists ezial_private.ticket_late_or_incident(uuid);
drop function if exists ezial_private.ticket_phase(uuid);
drop function if exists ezial_private.ticket_parcel_code(uuid);
drop function if exists public.owner_ops_revoke(uuid);
drop function if exists public.owner_ops_cancel(uuid);
drop function if exists public.owner_ops_invite(text);
drop function if exists public.owner_ops_list();
drop function if exists public.staff_access();
drop function if exists ezial_private.assert_ops_admin();
drop function if exists ezial_private.is_ops_admin(uuid);
drop table if exists public.ops_invitations;
drop table if exists public.ops_admins;
drop function if exists ezial_private.assert_admin_owner();
drop function if exists ezial_private.is_admin_owner(uuid);
drop table if exists public.admin_owner;
commit;
