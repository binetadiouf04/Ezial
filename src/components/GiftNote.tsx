import { Gift } from 'lucide-react';
import SmartImage from '@/components/SmartImage';
import type { Product } from '@/data/products';
import { productPhoto } from '@/lib/colorPhotoCore';

/** Article offert : sur la fiche (« Offert avec cet article »), dans le panier et au paiement (« Cadeau offert »). */
export default function GiftNote({ gift, title = 'Cadeau offert' }: { gift: Product; title?: string }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-burgundy/20 bg-burgundy/5 p-3">
      <SmartImage src={productPhoto(gift, {})} alt="" className="h-14 w-12 flex-shrink-0 rounded-md object-cover" />
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 text-sm font-semibold text-burgundy"><Gift size={15} aria-hidden="true" /> {title}</p>
        <p className="line-clamp-2 text-sm text-ink/75">{gift.name}</p>
      </div>
      <span className="text-sm font-semibold text-burgundy">0 FCFA</span>
    </div>
  );
}
