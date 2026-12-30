-- Livraison urgente : plus de créneau le matin, première heure à 13h (demande de la personne, 30 déc. 2026).
-- Mêmes règles qu'avant : commande au plus tard 1 heure avant le créneau. Les commandes déjà passées ne changent pas.
update public.urgent_delivery_settings set updated_at = now(), slots = '[
  {"label":"13h–15h","start":"13:00","end":"15:00","cutoff":"12:00","enabled":true},
  {"label":"15h–18h","start":"15:00","end":"18:00","cutoff":"14:00","enabled":true},
  {"label":"18h–20h","start":"18:00","end":"20:00","cutoff":"17:00","enabled":true}
]'::jsonb where id;
