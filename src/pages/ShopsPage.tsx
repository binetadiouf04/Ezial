import { useMemo } from 'react';
import { useApp } from '@/store/AppContext';
import { shopsWithProducts } from '@/lib/shopListing';
import ShopCard from '@/components/ShopCard';
import { ChevronRight } from 'lucide-react';

// Every active shop that has products, listed the same way — no Ezial Plus filter. A shop's
// Ezial Plus badge (server-computed isPremium) is still shown on its card.
export default function ShopsPage() {
  const { navigate, catalogShops, catalogProducts } = useApp();
  // Boutiques avec au moins un produit : une boutique encore vide n'est pas mise en avant (elle apparaît dès son premier produit).
  const shops = useMemo(() => shopsWithProducts(catalogShops, catalogProducts), [catalogShops, catalogProducts]);

  return (
    <div className="container-pro py-6">
      <nav className="mb-4 flex items-center gap-1.5 text-xs text-ink/40">
        <button onClick={() => navigate('/')} className="hover:text-burgundy">Accueil</button>
        <ChevronRight size={12} />
        <span className="text-ink/70">Boutiques</span>
      </nav>
      <div className="mb-6">
        <h1 className="font-display text-3xl font-semibold text-ink sm:text-4xl">Toutes les boutiques</h1>
        <p className="mt-2 text-sm text-ink/55">{shops.length} boutique{shops.length > 1 ? 's' : ''}</p>
      </div>
      {shops.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center"><p className="text-sm text-ink/50">Aucune boutique trouvée.</p></div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {shops.map((shop) => <ShopCard key={shop.id} shop={shop} />)}
        </div>
      )}
    </div>
  );
}
