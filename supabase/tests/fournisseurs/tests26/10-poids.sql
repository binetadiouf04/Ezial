-- International v12 : poids estimés (vêtements légers par défaut, lourds : jean, tenues traditionnelles, mode pudique)
select tests.reset();
delete from public.intl_product_weights where product_id = '00000000-0000-4000-8000-0000000000e1';
do $$
declare e1 uuid := '00000000-0000-4000-8000-0000000000e1';
  w int;
begin
  update public.products set category = 'vetements', subcategory = 'femme', name = 'Article test', descriptive_attributes = '{}'::jsonb where id = e1;
  w := (ezial_private.intl_item_weight(e1, null)->>'weightG')::int;
  perform tests.check(w = 200, 'Vêtement sans mot-clé : léger (200 g), plus 300 g par défaut (' || w || ')');
  update public.products set name = 'Top en maille' where id = e1;
  perform tests.check((ezial_private.intl_item_weight(e1, null)->>'weightG')::int = 150, 'Top : 150 g');
  update public.products set name = 'Jean baggy', descriptive_attributes = jsonb_build_object('Type de vêtement', '["Jeans", "Pantalons"]') where id = e1;
  perform tests.check((ezial_private.intl_item_weight(e1, null)->>'weightG')::int = 550, 'Jean classé aussi « Pantalons » : le plus lourd (550 g) est retenu');
  update public.products set name = 'Robe de cérémonie', descriptive_attributes = jsonb_build_object('Type de vêtement', '["Robes", "Caftans & tenues traditionnelles"]') where id = e1;
  perform tests.check((ezial_private.intl_item_weight(e1, null)->>'weightG')::int = 600, 'Tenue traditionnelle : lourde (600 g)');
  update public.products set name = 'Abaya noire', descriptive_attributes = '{}'::jsonb where id = e1;
  perform tests.check((ezial_private.intl_item_weight(e1, null)->>'weightG')::int = 500, 'Abaya : 500 g');
  update public.products set category = 'beaute', subcategory = 'maquillage', name = 'Blush liquide' where id = e1;
  perform tests.check((ezial_private.intl_item_weight(e1, null)->>'weightG')::int = 80, 'Maquillage : 80 g (au lieu de 300 g)');
  update public.products set category = 'beaute', subcategory = 'maquillage', name = 'Faux cils effet naturel' where id = e1;
  perform tests.check((ezial_private.intl_item_weight(e1, null)->>'weightG')::int = 30, 'Faux cils : 30 g');
  update public.products set category = 'vetements', subcategory = 'femme', name = 'Top en maille', descriptive_attributes = '{}'::jsonb where id = e1;
  perform tests.check((ezial_private.intl_cart_weight(jsonb_build_array(jsonb_build_object('productId', e1, 'quantity', 2)))->>'totalG')::int = 350,
    'Deux tops : 2 × 150 g + 50 g d''emballage = 350 g (petit colis)');
end $$;
-- v13 : style « Mode africaine » / « Mode modeste » = lourd (ignoré tant que la v13 n'est pas appliquée)
do $$
declare e1 uuid := '00000000-0000-4000-8000-0000000000e1';
begin
  if position('''Style''' in pg_get_functiondef('ezial_private.intl_item_weight(uuid,uuid)'::regprocedure)) = 0 then return; end if;
  update public.products set category = 'vetements', subcategory = 'femme', name = 'Robe fluide', descriptive_attributes = jsonb_build_object('Style', '["Mode africaine"]') where id = e1;
  perform tests.check((ezial_private.intl_item_weight(e1, null)->>'weightG')::int = 600, 'Style Mode africaine : lourd (600 g)');
  update public.products set descriptive_attributes = jsonb_build_object('Style', '["Mode modeste"]') where id = e1;
  perform tests.check((ezial_private.intl_item_weight(e1, null)->>'weightG')::int = 500, 'Style Mode modeste : lourd (500 g)');
  update public.products set descriptive_attributes = jsonb_build_object('Style', '["Mode moderne"]') where id = e1;
  perform tests.check((ezial_private.intl_item_weight(e1, null)->>'weightG')::int = 200, 'Style Mode moderne : robe légère (200 g)');
end $$;
