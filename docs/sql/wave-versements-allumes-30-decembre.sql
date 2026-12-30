-- Versements Wave automatiques allumés à la demande de la personne (30 déc. 2026) : « on active les paiements automatiques pour tout le monde ».
-- Sans rétroactivité : la date d'activation est posée par trg_wave_switch_dates, seules les commandes suivantes sont versées.
-- Dernière serrure : le secret Edge WAVE_PAYOUT_ENABLED = « true » (saisi par la personne dans Supabase).
-- Pour tout arrêter : wave_payouts_enabled = false dans les deux tables.
begin;
do $$ begin
  if exists (select 1 from public.supplier_payouts where status in ('pending_authorization', 'authorized', 'processing', 'uncertain'))
     or exists (select 1 from public.seller_payouts where status in ('scheduled', 'blocked', 'processing', 'uncertain')) then
    raise exception 'versement en attente : activation arrêtée';
  end if;
end $$;
update public.payment_settings set wave_payouts_enabled = true, updated_at = now() where id;
update public.supplier_automation_settings set wave_payouts_enabled = true, updated_at = now() where id;
-- Fournisseurs actifs dont le compte de réception est vérifié.
update public.suppliers set auto_payments_enabled = true
 where is_active and payment_verified_at is not null and payment_phone is not null
   and nullif(btrim(payment_beneficiary_name), '') is not null and preferred_payment_provider is not null and not auto_payments_enabled;
commit;
