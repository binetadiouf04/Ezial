-- Retrait GP : option « C'est un cadeau » comme pour la livraison normale (17 déc. 2026).
-- Avant : create_international_order retirait isGift, giftRecipientName, giftRecipientPhone et giftMessage avant
-- d'appeler create_order : le cadeau était ignoré. Après : ces quatre champs sont transmis (nom et téléphone du
-- destinataire, petit mot, « montrer mon nom » déjà transmis). giftWrap (emballage payant), deliveryNotes et neighborhood
-- restent retirés (propres à la livraison à Dakar). Idempotent (repère « gp-cadeau »). Retour : gp-cadeau-retour.sql.
begin;
do $patch$
declare v_def text; a1 text := '''isGift'' - ''giftWrap'' - ''giftRecipientName'' - ''giftRecipientPhone'' - ''giftMessage'' - ''deliveryNotes''';
begin
  v_def := replace(pg_get_functiondef('public.create_international_order(jsonb)'::regprocedure), E'\r', '');
  if position('gp-cadeau' in v_def) = 0 then
    if (length(v_def) - length(replace(v_def, a1, ''))) / length(a1) <> 1 then
      raise exception 'create_international_order a changé : repère introuvable. Rien n''a été modifié.';
    end if;
    execute replace(v_def, a1, '''giftWrap'' /* gp-cadeau */ - ''deliveryNotes''');
  end if;
end $patch$;
commit;
select 'cadeau GP transmis' as controle, position('gp-cadeau' in pg_get_functiondef('public.create_international_order(jsonb)'::regprocedure)) > 0 as ok;
