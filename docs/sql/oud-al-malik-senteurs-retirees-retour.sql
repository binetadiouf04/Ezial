-- Remet les 8 senteurs Oud Al Malik retirées le 2 janv. 2027 (demande de la personne : pas de flacon trouvé en photo) :
-- La Felle, Lychee, Hypnotic Poison (Femme) ; Dubai Meydan, Royal Black, Ombre Nomade, Oud & Rose, Reef 33 (Mixte).
-- Pour en remettre une seule : ajouter « where attributes->>'Senteur' = '…' ».
insert into public.product_variants select * from ezial_private.malik_senteurs_retirees on conflict (id) do nothing;
