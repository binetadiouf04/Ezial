import { useEffect, useState } from 'react';
import { Tag } from 'lucide-react';
import { formatFCFA } from '@/data/products';
import { getShop } from '@/data/shops';
import { fetchLotOffers } from '@/lib/supabasePromotions';
import { lotOfferFor, lotOfferText, type LotOffer } from '@/lib/lotOfferCore';

// Annonce du prix de lot sur la fiche produit (ex. soutiens-gorge d'Ezial Boutique : « 2 pour 4 500 FCFA · 3 pour 7 000 FCFA
// · 6 pour 12 500 FCFA »). Seulement si une offre de lot en cours vise réellement ce produit ; la remise est calculée
// automatiquement par le serveur à la commande.
export default function LotOfferNote({ product }: { product: { id: string; shopId: string; category: string; subcategory: string; price: number } }) {
  const [offers, setOffers] = useState<LotOffer[]>([]);
  useEffect(() => {
    let alive = true;
    void fetchLotOffers().then((list) => { if (alive) setOffers(list); });
    return () => { alive = false; };
  }, []);
  const offer = lotOfferFor(product, offers, getShop(product.shopId)?.isOfficial === true);
  if (!offer) return null;
  return (
    <div className="rounded-lg border border-burgundy/20 bg-burgundy/5 p-3 text-sm text-burgundy">
      <p className="flex items-center gap-2 font-semibold"><Tag size={16} aria-hidden="true" /> Prix de lot</p>
      <p className="mt-1">{lotOfferText(offer, formatFCFA)}</p>
      <p className="mt-0.5 text-xs text-burgundy/75">Tous modèles et toutes couleurs confondus. La remise s’applique automatiquement dans votre panier, au moment de payer.</p>
    </div>
  );
}
