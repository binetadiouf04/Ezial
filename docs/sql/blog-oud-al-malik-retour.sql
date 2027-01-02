-- Retour arrière : dépublier l'article « Oud Al Malik » (texte source : docs/blog/parfum-oud-al-malik-guide.md).
-- Un article déjà publié ne se supprime pas : il devient « dépublié » et disparaît du site.
update public.blog_posts set status = 'unpublished' where id = 'deed7168-2a21-4873-bb08-28d6cf0e2fa3';
