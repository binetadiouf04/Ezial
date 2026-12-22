import { useEffect, useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { useApp } from '@/store/AppContext';
import ProductGrid from '@/components/ProductGrid';
import { fetchActiveCollections, type HomeCollection } from '@/lib/supabaseCollections';

// Page d'une collection d'événement active (Korité, Tabaski…), créée depuis l'Admin. Une collection désactivée
// ou inconnue affiche un message neutre (jamais de produit d'une collection cachée).
export default function CollectionPage({ slug }: { slug: string }) {
  const { navigate, catalogProducts, catalogLoading } = useApp();
  const [collection, setCollection] = useState<HomeCollection | null | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    void fetchActiveCollections().then((list) => { if (!cancelled) setCollection(list.find((c) => c.slug === slug) ?? null); });
    return () => { cancelled = true; };
  }, [slug]);

  const products = useMemo(() => {
    if (!collection) return [];
    const byId = new Map(catalogProducts.map((p) => [p.id, p]));
    return collection.productIds.map((id) => byId.get(id)).filter((p): p is NonNullable<typeof p> => Boolean(p));
  }, [collection, catalogProducts]);

  useEffect(() => {
    // Collection cachée ou inconnue : jamais indexée.
    if (collection !== null) return;
    const meta = document.createElement('meta');
    meta.name = 'robots'; meta.content = 'noindex';
    document.head.appendChild(meta);
    return () => { meta.remove(); };
  }, [collection]);

  if (collection === undefined || (collection && catalogLoading)) {
    return <div className="container-pro py-16 text-center"><p className="text-sm text-ink/45">Chargement…</p></div>;
  }
  if (collection === null) {
    return (
      <div className="container-pro py-16 text-center">
        <h1 className="font-display text-2xl font-semibold text-ink">Cette collection n’est pas disponible</h1>
        <p className="mt-2 text-sm text-ink/55">Elle est terminée ou n’existe pas. Découvrez toute la sélection Ezial.</p>
        <button onClick={() => navigate('/')} className="btn-primary mt-6">Retour à l’accueil</button>
      </div>
    );
  }
  return (
    <div className="container-pro py-6">
      <nav className="mb-4 flex items-center gap-1.5 text-xs text-ink/40">
        <button onClick={() => navigate('/')} className="hover:text-burgundy">Accueil</button>
        <ChevronRight size={12} />
        <span className="text-ink/70">{collection.title}</span>
      </nav>
      <div className="mb-6">
        <h1 className="font-display text-3xl font-semibold text-ink sm:text-4xl">{collection.title}</h1>
        {collection.subtitle && <p className="mt-2 text-sm text-ink/60">{collection.subtitle}</p>}
        <p className="mt-2 text-sm text-ink/55">{products.length} produit{products.length > 1 ? 's' : ''}</p>
      </div>
      <ProductGrid products={products} columns={4} listId={`collection-${collection.slug}`} listName={collection.title} />
    </div>
  );
}
