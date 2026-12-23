import { useEffect, useState } from 'react';
import { ArrowLeft, Loader2, ShieldAlert } from 'lucide-react';
import { usePro } from '../../ProContext';
import { supabase } from '@/lib/supabaseClient';
import { adminHasDelegation } from '@/lib/supabaseDelegation';
import { ActingShopContext, type ActingShop } from '../../actingShop';
import SellerProductForm from '../seller/SellerProductForm';

// Un administrateur saisit un produit pour une boutique QUI A DONNÉ SON AUTORISATION (retirable par la boutique à tout moment).
// La base refuse toute écriture sans autorisation active : cette page ne fait que présenter le formulaire habituel.
export default function AdminShopNewProduct({ shopId }: { shopId: string }) {
  const { navigate } = usePro();
  const [state, setState] = useState<'loading' | 'allowed' | 'denied' | 'error'>('loading');
  const [shop, setShop] = useState<ActingShop | null>(null);
  const back = `/admin/boutiques/${shopId}`;

  useEffect(() => {
    let off = false;
    void (async () => {
      const allowed = await adminHasDelegation(shopId);
      if (off) return;
      if (allowed === null) { setState('error'); return; }
      if (!allowed) { setState('denied'); return; }
      const { data, error } = await supabase.from('shops').select('name, is_official').eq('id', shopId).maybeSingle();
      if (off) return;
      if (error || !data) { setState('error'); return; }
      setShop({ shopId, shopName: (data.name as string) ?? '', isOfficial: Boolean(data.is_official), backRoute: back });
      setState('allowed');
    })();
    return () => { off = true; };
  }, [shopId, back]);

  if (state === 'loading') return <div className="card p-10 text-center"><Loader2 size={20} className="mx-auto animate-spin text-ink/30" /></div>;
  if (state !== 'allowed' || !shop) {
    return (
      <div className="space-y-4">
        <button onClick={() => navigate(back)} className="flex items-center gap-1.5 text-sm text-ink/50 hover:text-ink"><ArrowLeft size={16} /> Retour à la boutique</button>
        <div className="card flex items-start gap-3 p-5">
          <ShieldAlert size={20} className="mt-0.5 flex-shrink-0 text-amber-700" />
          <p className="text-sm text-ink/70">
            {state === 'denied'
              ? 'Cette boutique n’a pas donné son autorisation. Elle peut l’activer dans son espace vendeur, section « Ma boutique » : « Laisser Ezial ajouter mes produits ».'
              : 'Impossible de vérifier l’autorisation de cette boutique. Réessayez.'}
          </p>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <button onClick={() => navigate(back)} className="flex items-center gap-1.5 text-sm text-ink/50 hover:text-ink"><ArrowLeft size={16} /> {shop.shopName}</button>
      <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">Vous ajoutez un produit pour <strong>{shop.shopName}</strong>, avec son autorisation. Il apparaîtra dans « Mes produits » de la boutique.</p>
      <ActingShopContext.Provider value={shop}><SellerProductForm /></ActingShopContext.Provider>
    </div>
  );
}
