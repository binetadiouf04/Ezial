import { useEffect, useState } from 'react';
import { useScrollMemory } from '@/lib/useScrollMemory';
import { usePro } from '../../ProContext';
import { formatFCFA } from '../../data';
import { categoryMap, type CategoryId } from '@/data/categories';
import { StatusChip } from '../../components/StatusChip';
import { Plus, Package, Pencil, Power, Flag, Trash2, X, AlertTriangle, ArrowRight, Archive, ChevronDown, Search } from 'lucide-react';
import SmartImage from '@/components/SmartImage';
import {
  fetchSellerProducts,
  fetchArchivedSellerProducts,
  type ArchivedSellerProduct,
  setSellerProductStatus,
  markProductSoldOut,
  restoreProductStock,
  type SellerProductVariantSummary,
  deleteSellerProduct,
  type SellerProductSummary,
} from '@/lib/supabaseSellerProducts';
import { fetchModerationFlagsForTargets, latestUnresolvedFlag, type ModerationFlagRow } from '@/lib/supabaseModeration';
import { fetchSellerSubscription, FREE_PRODUCT_LIMIT, type SellerSubscriptionInfo } from '@/lib/supabaseSellerSubscription';
import { stockActionFor } from '@/lib/soldOutCore';
import { matchesProductSearch } from '@/lib/sellerProductSearch';
import { fetchPlanUnpublishedProducts } from '@/lib/supabaseProductSelection';

// La recherche reste en place quand on revient d'une modification (même onglet seulement).
const SEARCH_KEY = 'ezial-seller-products-search';
const savedSearch = (): string => { try { return sessionStorage.getItem(SEARCH_KEY) ?? ''; } catch { return ''; } };

export default function SellerProducts() {
  const { navigate, sellerSupabaseShopId, sellerShopIsOfficial } = usePro();
  const [products, setProducts] = useState<SellerProductSummary[]>([]);
  const [flagsByProduct, setFlagsByProduct] = useState<Map<string, ModerationFlagRow[]>>(new Map());
  const [subscription, setSubscription] = useState<SellerSubscriptionInfo | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearchState] = useState(savedSearch);
  const setSearch = (value: string) => {
    setSearchState(value);
    try { sessionStorage.setItem(SEARCH_KEY, value); } catch { /* sans stockage, la recherche marche quand même */ }
  };
  const [actionError, setActionError] = useState('');
  const [actionNotice, setActionNotice] = useState('');
  const [archived, setArchived] = useState<ArchivedSellerProduct[]>([]);
  const [showArchive, setShowArchive] = useState(false);
  const [productPendingDelete, setProductPendingDelete] = useState<SellerProductSummary | null>(null);
  // null until known / migration not run: no « Choisir mes produits » entry.
  const [offlineByPlanCount, setOfflineByPlanCount] = useState<number | null>(null);

  // Quantités d'avant « Marquer épuisé », pour les remettre telles quelles tant que la page est ouverte.
  const [stockBefore, setStockBefore] = useState<Record<string, SellerProductVariantSummary[]>>({});
  const [stockBusyId, setStockBusyId] = useState<string | null>(null);

  // Always the real products for the signed-in seller's real Supabase shop —
  // never the local mock sellerProducts array, which a fresh Supabase
  // product never gets added to on page reload.
  useEffect(() => {
    if (!sellerSupabaseShopId) {
      setIsLoading(false);
      return;
    }
    let cancelled = false;
    setIsLoading(true);
    Promise.all([
      fetchSellerProducts(sellerSupabaseShopId),
      fetchSellerSubscription(sellerSupabaseShopId, { isOfficial: sellerShopIsOfficial }),
      fetchPlanUnpublishedProducts(sellerSupabaseShopId),
      fetchArchivedSellerProducts(sellerSupabaseShopId),
    ]).then(async ([rows, sub, offline, archivedRows]) => {
      if (cancelled) return;
      setProducts(rows);
      setArchived(archivedRows);
      setSubscription(sub);
      setOfflineByPlanCount(offline.supported ? offline.ids.length : null);
      setFlagsByProduct(await fetchModerationFlagsForTargets('product', rows.map((p) => p.id)));
      setIsLoading(false);
    });
    return () => { cancelled = true; };
  }, [sellerSupabaseShopId, sellerShopIsOfficial]);

  // Retour à la même place dans la liste après avoir modifié un produit (séries de modifications, promotions…).
  const rememberBeforeLeaving = useScrollMemory('seller-produits', !isLoading);

  const activeCount = products.filter((p) => p.status === 'active').length;
  const productLimit = subscription?.productLimit ?? FREE_PRODUCT_LIMIT;

  // The server-side enforce_product_limit() trigger is the real authority
  // (and is what actually raises the clear French error below if it's hit) —
  // this local check just avoids an unnecessary round trip for the common case.
  const handleToggleActive = async (product: SellerProductSummary) => {
    setActionError('');
    const nextStatus = product.status === 'active' ? 'disabled' : 'active';
    if (!sellerShopIsOfficial && nextStatus === 'active' && activeCount >= productLimit) {
      setActionError(`Limite de ${productLimit} produits publiés atteinte. Mettez-en un hors ligne ou passez à Ezial Plus.`);
      return;
    }
    const result = await setSellerProductStatus(product.id, nextStatus);
    if (result.error) {
      setActionError(result.error);
      return;
    }
    setProducts((prev) => prev.map((p) => (p.id === product.id ? { ...p, status: nextStatus } : p)));
  };

  const applyVariants = (id: string, variants: SellerProductVariantSummary[]) =>
    setProducts((prev) => prev.map((p) => (p.id === id ? { ...p, variants, stock: variants.reduce((sum, v) => sum + v.stock, 0) } : p)));

  const handleSoldOut = async (product: SellerProductSummary) => {
    setActionError('');
    setStockBusyId(product.id);
    const result = await markProductSoldOut(product.id);
    setStockBusyId(null);
    if (result.error) { setActionError(result.error); return; }
    setStockBefore((prev) => ({ ...prev, [product.id]: product.variants }));
    applyVariants(product.id, product.variants.map((v) => ({ ...v, stock: 0 })));
  };

  // Quantités connues : remises telles quelles. Sinon on n'en invente pas : la fiche s'ouvre pour les saisir.
  const handleRestock = async (product: SellerProductSummary) => {
    setActionError('');
    const before = stockBefore[product.id];
    if (!before) { rememberBeforeLeaving(); navigate(`/seller/produits/modifier/${product.id}`); return; }
    setStockBusyId(product.id);
    const result = await restoreProductStock(before);
    setStockBusyId(null);
    if (result.error) { setActionError(result.error); return; }
    setStockBefore((prev) => { const next = { ...prev }; delete next[product.id]; return next; });
    applyVariants(product.id, before);
  };

  // Never fires on the first click — productPendingDelete only opens the
  // confirmation modal; the actual delete only runs from there.
  //
  // Optimistic: the product leaves the list — and the modal closes — the
  // instant the seller confirms, instead of after a round trip to Supabase
  // (image-paths lookup + the archive/delete RPC + Storage cleanup). The
  // server call still runs to completion in the background; a genuine
  // failure restores the product to its original spot with a clear error,
  // and a history-guarded archive puts it back as disabled rather than
  // leaving it looking deleted when it never actually was.
  const handleConfirmDelete = async () => {
    if (!productPendingDelete) return;
    const product = productPendingDelete;
    const originalIndex = products.findIndex((p) => p.id === product.id);
    setActionError('');
    setActionNotice('');
    setProductPendingDelete(null);
    setProducts((prev) => prev.filter((p) => p.id !== product.id));

    const restore = (next: SellerProductSummary) => {
      setProducts((prev) => {
        if (prev.some((p) => p.id === next.id)) return prev;
        const copy = [...prev];
        copy.splice(Math.min(originalIndex, copy.length), 0, next);
        return copy;
      });
    };

    const result = await deleteSellerProduct(product.id);
    if (result.error) {
      restore(product);
      setActionError(result.error);
      return;
    }
    if (result.softDeleted) {
      // Déjà commandé ou noté : retiré de la liste et de la vente, rangé dans « Produits archivés ».
      // Il ne revient jamais dans la liste (il est exclu au rechargement).
      setArchived((prev) => [{ id: product.id, reference: product.reference, name: product.name, archivedAt: new Date().toISOString(), imageUrl: product.imageUrl }, ...prev]);
      setActionNotice('Produit retiré de la vente et rangé dans « Produits archivés » : son historique de commandes est conservé.');
    }
  };

  // Brouillon enregistré automatiquement avant le choix de la catégorie : catégorie vide.
  const categoryLabel = (category: string) => categoryMap[category as CategoryId]?.label ?? (category || 'Sans catégorie');
  const shown = products.filter((p) => matchesProductSearch(p, search, categoryLabel(p.category)));

  const stockLabel = (stock: number) => {
    if (stock === 0) return <span className="text-xs text-red-600 font-medium">En rupture</span>;
    if (stock < 5) return <span className="text-xs text-amber-600 font-medium">{stock} restant{stock > 1 ? 's' : ''}</span>;
    return <span className="text-xs text-ink/45">{stock} en stock</span>;
  };

  if (!sellerSupabaseShopId) {
    return (
      <div className="card p-10 text-center">
        <Package size={36} className="mx-auto text-ink/20" />
        <p className="mt-3 text-sm text-ink/55">Aucune boutique liée à ce compte. Contactez Ezial.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ink">Produits</h1>
          <p className="mt-1 text-sm text-ink/55">Produits actifs : <span className="font-medium text-ink">{sellerShopIsOfficial ? activeCount : `${activeCount} / ${productLimit}`}</span></p>
        </div>
        {/* Liste vide : un seul bouton, celui du message « Vous n'avez pas encore ajouté de produits ». */}
        {!isLoading && products.length > 0 && (
          <button onClick={() => navigate('/seller/produits/ajouter')} className="btn-primary flex items-center gap-2">
            <Plus size={16} /> Ajouter un produit
          </button>
        )}
      </div>

      {/* After an Ezial Plus trial/subscription ended: some products were
          taken offline by the server (never deleted) — the seller chooses
          which ones stay online. */}
      {!sellerShopIsOfficial && offlineByPlanCount !== null && (offlineByPlanCount > 0 || activeCount > productLimit) && (
        <button onClick={() => navigate('/seller/produits/selection')} className="flex w-full items-center justify-between gap-3 rounded-xl border border-burgundy/20 bg-burgundy/5 p-4 text-left transition-colors hover:bg-burgundy/10">
          <span>
            <span className="block text-sm font-semibold text-ink">Choisir vos {productLimit} produits en ligne</span>
            <span className="mt-0.5 block text-xs text-ink/60">
              {offlineByPlanCount > 0
                ? `${offlineByPlanCount} hors ligne depuis la fin d’Ezial Plus. Rien n’est supprimé.`
                : `${activeCount} publiés, limite ${productLimit}.`}
            </span>
          </span>
          <ArrowRight size={16} className="flex-shrink-0 text-burgundy" />
        </button>
      )}

      {actionError && <p className="rounded-lg bg-burgundy/5 px-4 py-3 text-sm text-burgundy">{actionError}</p>}
      {actionNotice && <p className="rounded-lg bg-cream px-4 py-3 text-sm text-ink/70">{actionNotice}</p>}

      {!isLoading && products.length > 0 && (
        <div className="relative">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink/30" aria-hidden="true" />
          <input type="search" className="input-field pl-9 pr-11" placeholder="Référence, nom ou couleur" aria-label="Rechercher un produit" value={search} onChange={(e) => setSearch(e.target.value)} />
          {search && <button type="button" onClick={() => setSearch('')} aria-label="Effacer la recherche" className="absolute right-0 top-0 flex h-full w-11 items-center justify-center text-ink/40 hover:text-ink"><X size={16} /></button>}
        </div>
      )}

      {/* Product list */}
      <div className="card divide-y divide-line">
        {isLoading ? (
          <div className="p-10 text-center"><p className="text-sm text-ink/50">Chargement…</p></div>
        ) : products.length === 0 ? (
          <div className="p-10 text-center">
            <Package size={36} className="mx-auto text-ink/20" />
            <p className="mt-3 text-sm text-ink/55">Aucun produit</p>
            <button onClick={() => navigate('/seller/produits/ajouter')} className="btn-primary mt-4 inline-flex items-center gap-2">
              <Plus size={16} /> Ajouter un produit
            </button>
          </div>
        ) : shown.length === 0 ? (
          <div className="p-8 text-center"><p className="text-sm text-ink/55">Aucun produit ne correspond à « {search.trim()} ».</p></div>
        ) : (
          shown.map((product) => {
            const activeFlag = latestUnresolvedFlag(flagsByProduct.get(product.id) ?? []);
            const stockAction = stockActionFor(product.status, product.stock);
            return (
            <div key={product.id} className="flex items-center gap-3 p-4">
              <div className="h-14 w-14 flex-shrink-0 overflow-hidden rounded-lg bg-cream">
                {product.imageUrl ? (
                  <SmartImage src={product.imageUrl} alt="" className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-ink/20"><Package size={20} /></div>
                )}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-ink leading-snug line-clamp-1">{product.name.trim() || 'Brouillon sans nom'}</p>
                <p className="text-xs text-ink/40 mt-0.5">{categoryLabel(product.category)} · Réf. {product.reference}</p>
                <div className="mt-1 flex items-center gap-2">
                  <StatusChip status={product.status} />
                  {stockLabel(product.stock)}
                </div>
                {stockAction && (
                  <button
                    type="button"
                    onClick={() => void (stockAction === 'sold_out' ? handleSoldOut(product) : handleRestock(product))}
                    disabled={stockBusyId === product.id}
                    className={`mt-2 inline-flex min-h-[36px] items-center rounded-full border px-3 text-xs font-medium transition-colors disabled:opacity-50 ${stockAction === 'sold_out' ? 'border-line bg-white text-ink/70 hover:border-burgundy/40 hover:text-burgundy' : 'border-burgundy bg-white text-burgundy hover:bg-burgundy/5'}`}
                  >
                    {stockBusyId === product.id ? 'Enregistrement…' : stockAction === 'sold_out' ? 'Marquer épuisé' : 'Remettre en stock'}
                  </button>
                )}
                {activeFlag && (
                  <p className="mt-1.5 flex items-start gap-1 text-xs text-orange-700"><Flag size={11} className="mt-0.5 flex-shrink-0" /> « {activeFlag.note} »</p>
                )}
              </div>
              <div className="text-right flex-shrink-0">
                <p className="text-sm font-semibold text-ink">{product.status === 'draft' && product.price <= 0 ? <span className="text-xs font-medium text-ink/45">Prix à ajouter</span> : formatFCFA(product.price)}</p>
                <div className="mt-1 flex items-center gap-1 justify-end">
                  {(product.status === 'active' || product.status === 'disabled') && (
                    <button
                      onClick={() => handleToggleActive(product)}
                      title={product.status === 'active' ? 'Désactiver' : 'Activer'}
                      className={`rounded-lg p-1.5 transition-colors ${product.status === 'active' ? 'text-green-600 hover:bg-green-50' : 'text-ink/35 hover:bg-cream hover:text-ink'}`}
                    >
                      <Power size={15} />
                    </button>
                  )}
                  <button onClick={() => { rememberBeforeLeaving(); navigate(`/seller/produits/modifier/${product.id}`); }} className="rounded-lg p-1.5 text-ink/40 hover:bg-cream hover:text-ink transition-colors">
                    <Pencil size={15} />
                  </button>
                  <button onClick={() => setProductPendingDelete(product)} title="Supprimer" className="rounded-lg p-1.5 text-ink/40 hover:bg-burgundy/5 hover:text-burgundy transition-colors">
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            </div>
            );
          })
        )}
      </div>

      {/* Archive : produits supprimés mais conservés pour l'historique des commandes. */}
      {!isLoading && archived.length > 0 && (
        <div className="card">
          <button onClick={() => setShowArchive((v) => !v)} className="flex w-full items-center justify-between gap-3 p-4 text-left" aria-expanded={showArchive}>
            <span className="flex items-center gap-2 text-sm font-semibold text-ink"><Archive size={16} className="text-ink/50" /> Produits archivés ({archived.length})</span>
            <ChevronDown size={16} className={`text-ink/40 transition-transform ${showArchive ? 'rotate-180' : ''}`} />
          </button>
          {showArchive && (
            <div className="divide-y divide-line border-t border-line">
              {archived.map((a) => (
                <div key={a.id} className="flex items-center gap-3 p-4">
                  <div className="h-12 w-12 flex-shrink-0 overflow-hidden rounded-lg bg-cream">
                    {a.imageUrl ? <SmartImage src={a.imageUrl} alt="" className="h-full w-full object-cover" /> : <div className="flex h-full w-full items-center justify-center text-ink/20"><Package size={18} /></div>}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-1 text-sm font-medium text-ink">{a.name.trim() || 'Produit sans nom'}</p>
                    <p className="mt-0.5 text-xs text-ink/45">Réf. {a.reference}{a.archivedAt ? ` · archivé le ${new Date(a.archivedAt).toLocaleDateString('fr-FR', { timeZone: 'Africa/Dakar' })}` : ''}</p>
                  </div>
                </div>
              ))}
              <p className="p-4 text-xs text-ink/50">Ces produits ne sont plus en vente. Ils sont gardés uniquement parce que des commandes ou des avis y renvoient.</p>
            </div>
          )}
        </div>
      )}

      {/* Confirmation obligatoire — jamais de suppression au premier clic. */}
      {productPendingDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4" onClick={() => setProductPendingDelete(null)}>
          <div className="card w-full max-w-sm p-6" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-lg font-semibold text-ink">Supprimer ce produit ?</h3>
              <button onClick={() => setProductPendingDelete(null)}><X size={18} className="text-ink/40" /></button>
            </div>
            <div className="flex items-start gap-2 mb-5 rounded-lg bg-burgundy/5 border border-burgundy/10 p-3">
              <AlertTriangle size={16} className="text-burgundy flex-shrink-0 mt-0.5" />
              <p className="text-xs text-burgundy/90">« {productPendingDelete.name} » sera supprimé. S'il a déjà été commandé ou noté, il est rangé dans « Produits archivés » (retiré de la vente, historique conservé).</p>
            </div>
            <div className="flex gap-3">
              <button onClick={() => setProductPendingDelete(null)} className="btn-outline flex-1">Annuler</button>
              <button onClick={() => void handleConfirmDelete()} className="flex-1 rounded-lg bg-burgundy px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-burgundy/90">
                Supprimer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
