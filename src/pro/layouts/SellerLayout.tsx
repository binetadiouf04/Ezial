import { useState, useEffect } from 'react';
import { usePro } from '../ProContext';
import { navigateTo } from '@/store/AppContext';
import { Home, ShoppingBag, Package, Wallet, Store, LogOut, ArrowLeft, Menu, X, AlertTriangle, Star, Crown, Loader2, Users } from 'lucide-react';
import { fetchSellerSubscription, chooseFreePlan, subscriptionPaymentRoute } from '@/lib/supabaseSellerSubscription';
import { readSellerIntent, clearSellerIntent } from '@/lib/sellerIntent';
import { scheduleAutoLightening, readLastLighteningReport, clearLastLighteningReport, type LightenResult } from '@/lib/supabasePhotoLightening';
import { sellerRulesPending } from '@/lib/supabaseSellerRules';
import SellerRulesModal from '../components/SellerRulesModal';
import SellerChoosePlan from '../pages/seller/SellerChoosePlan';
import SellerDashboard from '../pages/seller/SellerDashboard';
import SellerOrders from '../pages/seller/SellerOrders';
import SellerOrderDetail from '../pages/seller/SellerOrderDetail';
import SellerProducts from '../pages/seller/SellerProducts';
import SellerProductSelection from '../pages/seller/SellerProductSelection';
import SellerProductForm from '../pages/seller/SellerProductForm';
import SellerFinances from '../pages/seller/SellerFinances';
import SellerSubscription from '../pages/seller/SellerSubscription';
import SellerTrialActivation from '../pages/seller/SellerTrialActivation';
import SellerSubscriptionPayment from '../pages/seller/SellerSubscriptionPayment';
import SellerShop from '../pages/seller/SellerShop';
import SellerClaims from '../pages/seller/SellerClaims';
import SellerClaimDetail from '../pages/seller/SellerClaimDetail';
import SellerReviews from '../pages/seller/SellerReviews';
import SellerTeam from '../pages/seller/SellerTeam';
import TeamHome from '../pages/seller/TeamHome';
import TeamOrders from '../pages/seller/TeamOrders';
import { canOpenSellerRoute } from '@/lib/shopTeamCore';
import SmartImage from '@/components/SmartImage';
import NotificationBell from '@/components/NotificationBell';

// Regroupées par usage ; « short » sert aux onglets du téléphone.
const allNavGroups = [
  { title: 'Ventes', items: [
    { route: '/seller', label: 'Accueil', short: 'Accueil', icon: Home },
    { route: '/seller/commandes', label: 'Commandes', short: 'Commandes', icon: ShoppingBag },
    { route: '/seller/reclamations', label: 'Réclamations', short: 'Réclamations', icon: AlertTriangle },
    { route: '/seller/avis', label: 'Avis', short: 'Avis', icon: Star },
  ] },
  { title: 'Catalogue et revenus', items: [
    { route: '/seller/produits', label: 'Produits', short: 'Produits', icon: Package },
    { route: '/seller/finances', label: 'Finances', short: 'Finances', icon: Wallet },
  ] },
  { title: 'Compte', items: [
    { route: '/seller/abonnement', label: 'Mon abonnement', short: 'Abonnement', icon: Crown },
    { route: '/seller/boutique', label: 'Ma boutique', short: 'Boutique', icon: Store },
  ] },
];
export default function SellerLayout() {
  const { route, navigate, logout, name, identifier, sellerShop, sellerSupabaseShopId, sellerShopIsOfficial, sellerMemberSections } = usePro();
  const isMember = sellerMemberSections !== null;
  // « Équipe » : propriétaire d'Ezial Boutique seulement. Une personne de l'équipe ne voit que ses pages.
  const navGroups = allNavGroups
    .map((g) => ({ ...g, items: [...g.items, ...(g.title === 'Compte' && sellerShopIsOfficial && !isMember ? [{ route: '/seller/equipe', label: 'Équipe', short: 'Équipe', icon: Users }] : [])].filter((i) => canOpenSellerRoute(i.route, sellerMemberSections)) }))
    .filter((g) => g.items.length > 0);
  const [menuOpen, setMenuOpen] = useState(false);
  // Heavy product photos from before the iPad upload fix are lightened in
  // the background, automatically (see supabasePhotoLightening.ts).
  const [photoProgress, setPhotoProgress] = useState<{ done: number; total: number } | null>(null);
  const describeReport = (r: LightenResult | { error: string }): string => {
    if ('error' in r) return `Photos non optimisées : ${r.error}`;
    if (r.lightened === 0 && r.failed === 0) return '';
    const mo = (r.savedBytes / (1024 * 1024)).toFixed(1).replace('.', ',');
    return `${r.lightened} photo${r.lightened > 1 ? 's' : ''} allégée${r.lightened > 1 ? 's' : ''} (${mo} Mo gagnés)${r.failed ? `, ${r.failed} en échec (${r.firstError ?? 'erreur inconnue'}), nouvel essai à la prochaine ouverture` : ''}.`;
  };
  // Result of the previous run, if the seller had left before it ended.
  const [photoReport, setPhotoReport] = useState(() => { const last = readLastLighteningReport(); return last ? describeReport(last) : ''; });
  useEffect(() => (sellerSupabaseShopId && !isMember ? scheduleAutoLightening(sellerSupabaseShopId, setPhotoProgress, (r) => setPhotoReport(describeReport(r))) : undefined), [sellerSupabaseShopId, isMember]);

  const clean = route.split('?')[0];

  // Server-persisted, not a client redirect flag — a shop with zero
  // seller_subscriptions row (a genuinely brand-new signup; every
  // pre-existing shop was backfilled to true by the migration this
  // feature shipped with) blocks every seller page behind "Choisissez
  // votre formule" until a real choice is recorded, except the two
  // routes that ARE how trial/Premium get chosen in the first place.
  const [planChosen, setPlanChosen] = useState<boolean | null>(null);
  useEffect(() => {
    if (!sellerSupabaseShopId) return;
    if (isMember) { setPlanChosen(true); return; }
    let cancelled = false;
    void (async () => {
      const info = await fetchSellerSubscription(sellerSupabaseShopId);
      if (cancelled) return;
      // The plan picked on « Devenir vendeur » before signing up is applied
      // once, here, so the seller is never asked to choose it again. Free is
      // recorded right away (no payment, nothing to confirm); the trial and
      // the subscription open their own page, where the seller still
      // confirms — nothing is activated or charged from the stored choice.
      const intent = readSellerIntent();
      if (intent) clearSellerIntent();
      if (intent && !sellerShopIsOfficial) {
        if (intent.kind === 'free' && !info.planChosen) {
          const result = await chooseFreePlan();
          if (cancelled) return;
          setPlanChosen(!result.error);
          return;
        }
        if (intent.kind === 'trial') {
          navigate(!info.trialUsed && !info.isProActive ? '/seller/abonnement/essai' : '/seller/abonnement');
        } else if (intent.kind === 'subscribe') {
          navigate(subscriptionPaymentRoute(intent.period));
        }
      }
      setPlanChosen(info.planChosen);
    })();
    return () => { cancelled = true; };
    // navigate is stable (useCallback in ProContext).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sellerSupabaseShopId, sellerShopIsOfficial, isMember]);
  // Règles de vente et d'hygiène : fenêtre bloquante tant que la version en
  // vigueur n'est pas acceptée (nouvelles boutiques comme existantes). Jamais
  // affichée si la migration n'est pas encore exécutée, ni pour Ezial Boutique.
  const [rulesPending, setRulesPending] = useState(false);
  useEffect(() => {
    if (!sellerSupabaseShopId || sellerShopIsOfficial) { setRulesPending(false); return; }
    let cancelled = false;
    void sellerRulesPending().then((pending) => { if (!cancelled) setRulesPending(pending); });
    return () => { cancelled = true; };
  }, [sellerSupabaseShopId, sellerShopIsOfficial]);
  const rulesModal = rulesPending ? <SellerRulesModal onAccepted={() => setRulesPending(false)} /> : null;

  const choosingViaTrialOrPayment = clean === '/seller/abonnement/essai' || clean === '/seller/abonnement/paiement';
  const goTo = (r: string) => { setMenuOpen(false); navigate(r); };

  // Order detail: /seller/commandes/:id
  const orderDetailMatch = clean.match(/^\/seller\/commandes\/(.+)$/);
  // Claim detail: /seller/reclamations/:id
  const claimDetailMatch = clean.match(/^\/seller\/reclamations\/(.+)$/);
  // Product edit: /seller/produits/modifier/:id
  const productEditMatch = clean.match(/^\/seller\/produits\/modifier\/(.+)$/);
  // Product add: /seller/produits/ajouter
  const isProductAdd = clean === '/seller/produits/ajouter';
  // Add/Modifier un produit already has its own contextual "Produits" back
  // action — "Retourner sur Ezial Marketplace" here made no sense mid-edit
  // (it left Ezial Pro entirely) and contradicted that in-page control. On
  // this page only, this control becomes a plain "Retour" to the product
  // list instead — same destination as the in-page one, never the public
  // marketplace, and routed through navigate() (SPA, no reload) like every
  // other nav item here, instead of a raw hash assignment.
  const isOnProductForm = isProductAdd || Boolean(productEditMatch);

  // navigate() only ever moves between routes inside Ezial Pro's own
  // internal route state (ProContext) — it never touches window.location,
  // so calling it with '/' just fell through renderPage()'s default case
  // (back to the dashboard) while the browser stayed on #/pro the whole
  // time. Leaving Ezial Pro for the public marketplace SPA (a completely
  // separate hash-based router in AppContext) requires actually changing
  // the hash, exactly like the role-selection screen and the Admin/Driver
  // layouts already do.
  const goToMarketplace = () => { navigateTo('/'); };

  const renderPage = () => {
    if (isMember) {
      if (clean === '/seller' || !canOpenSellerRoute(clean, sellerMemberSections)) return <TeamHome />;
      if (clean === '/seller/commandes' || orderDetailMatch) return <TeamOrders />;
    }
    if (clean === '/seller/equipe' && sellerShopIsOfficial) return <SellerTeam />;
    if (clean === '/seller') return <SellerDashboard />;
    if (clean === '/seller/commandes') return <SellerOrders />;
    if (orderDetailMatch) return <SellerOrderDetail orderId={orderDetailMatch[1]} />;
    if (clean === '/seller/reclamations') return <SellerClaims />;
    if (claimDetailMatch) return <SellerClaimDetail claimId={claimDetailMatch[1]} />;
    if (clean === '/seller/produits') return <SellerProducts />;
    if (clean === '/seller/produits/selection') return <SellerProductSelection />;
    if (clean === '/seller/avis') return <SellerReviews />;
    if (isProductAdd) return <SellerProductForm />;
    if (productEditMatch) return <SellerProductForm productId={productEditMatch[1]} />;
    if (clean === '/seller/finances') return <SellerFinances />;
    if (clean === '/seller/abonnement') return <SellerSubscription />;
    if (clean === '/seller/abonnement/essai') return <SellerTrialActivation onActivated={() => setPlanChosen(true)} />;
    if (clean === '/seller/abonnement/paiement') return <SellerSubscriptionPayment />;
    if (clean === '/seller/boutique') return <SellerShop />;
    return <SellerDashboard />;
  };

  const isActive = (itemRoute: string) => {
    if (itemRoute === '/seller') return clean === '/seller';
    return clean.startsWith(itemRoute);
  };

  if (planChosen === null) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-cream">
        <Loader2 size={24} className="animate-spin text-ink/30" />
      </div>
    );
  }

  if (planChosen === false && !choosingViaTrialOrPayment) {
    return <>{rulesModal}<SellerChoosePlan onChosen={() => setPlanChosen(true)} /></>;
  }

  return (
    <div className="min-h-screen bg-cream/30 lg:flex">
      {rulesModal}
      {/* Sidebar — desktop */}
      <aside className="hidden lg:flex w-64 flex-shrink-0 flex-col border-r border-line bg-white lg:sticky lg:top-0 lg:z-30 lg:h-screen lg:self-start">
        <div className="p-5 border-b border-line">
          <div className="flex items-center gap-3">
            {sellerShop && <SmartImage src={sellerShop.logo} alt="" className="h-10 w-10 rounded-lg bg-white object-contain" />}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-ink truncate">{sellerShop?.name ?? name}</p>
              <p className="text-xs text-ink/40 font-mono">{identifier}</p>
            </div>
            <NotificationBell audience="seller" onNavigate={(url) => navigate(url.replace(/^\/pro/, ''))} />
          </div>
        </div>
        <nav className="flex-1 space-y-4 overflow-y-auto p-3">
          {navGroups.map((group) => (
            <div key={group.title}>
              <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-ink/35">{group.title}</p>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = isActive(item.route);
                  return (
                    <button
                      key={item.route}
                      onClick={() => navigate(item.route)}
                      aria-current={active ? 'page' : undefined}
                      className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${active ? 'bg-burgundy/10 text-burgundy' : 'text-ink/60 hover:bg-cream hover:text-ink'}`}
                    >
                      <Icon size={17} /> {item.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
        <div className="p-3 border-t border-line space-y-1">
          <button onClick={() => (isOnProductForm ? navigate('/seller/produits') : goToMarketplace())} className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-ink/50 hover:bg-cream hover:text-ink transition-colors">
            <ArrowLeft size={18} /> {isOnProductForm ? 'Retour' : 'Ezial Marketplace'}
          </button>
          <button onClick={logout} className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-ink/50 hover:bg-burgundy/5 hover:text-burgundy transition-colors">
            <LogOut size={18} /> Déconnexion
          </button>
        </div>
      </aside>

      {/* Mobile top bar — the marketplace-return control lives here (visible
          at every width, compact text on phone); Déconnexion lives as an
          explicit text entry in the mobile menu drawer below, never as a
          bare icon anyone could miss. */}
      <div className="lg:hidden sticky top-0 z-20 border-b border-line bg-white px-3 py-2.5 pt-[calc(0.625rem+env(safe-area-inset-top))] flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <button onClick={() => setMenuOpen(true)} aria-label="Ouvrir le menu" className="-ml-1 flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full text-ink hover:bg-cream">
            <Menu size={22} />
          </button>
          {sellerShop && <SmartImage src={sellerShop.logo} alt="" className="h-8 w-8 flex-shrink-0 rounded-lg bg-white object-contain" />}
          <span className="truncate text-sm font-semibold text-ink">{sellerShop?.name ?? name}</span>
        </div>
        <div className="flex flex-shrink-0 items-center gap-1.5">
          <NotificationBell audience="seller" onNavigate={(url) => navigate(url.replace(/^\/pro/, ''))} />
          <button
            onClick={() => (isOnProductForm ? navigate('/seller/produits') : goToMarketplace())}
            className="flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-xs font-medium text-ink/60 hover:border-burgundy/30 hover:text-burgundy transition-colors"
          >
            <ArrowLeft size={14} />
            {isOnProductForm ? (
              <span>Retour</span>
            ) : (
              <>
                <span className="hidden sm:inline">Ezial Marketplace</span>
                <span className="sm:hidden">Marketplace</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Mobile menu drawer — replaces the old fixed bottom nav; carries the
          same 5 destinations (Accueil, Commandes, Produits, Finances, Ma
          boutique), opened on demand instead of pinned on screen so it can
          never cover page content or interfere with scrolling. */}
      {menuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-ink/30 fade-in" onClick={() => setMenuOpen(false)} />
          <div className="absolute left-0 top-0 h-full w-[82%] max-w-xs bg-white slide-up flex flex-col">
            <div className="flex items-center justify-between border-b border-line px-4 py-4 pt-[calc(1rem+env(safe-area-inset-top))]">
              <div className="flex min-w-0 items-center gap-3">
                {sellerShop && <SmartImage src={sellerShop.logo} alt="" className="h-9 w-9 rounded-lg bg-white object-contain" />}
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink">{sellerShop?.name ?? name}</p>
                  <p className="truncate text-xs text-ink/40 font-mono">{identifier}</p>
                </div>
              </div>
              <button onClick={() => setMenuOpen(false)} className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full hover:bg-cream" aria-label="Fermer le menu">
                <X size={20} />
              </button>
            </div>
            <nav className="flex-1 space-y-4 overflow-y-auto p-3">
              {navGroups.map((group) => (
                <div key={group.title}>
                  <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-ink/35">{group.title}</p>
                  <div className="space-y-0.5">
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const active = isActive(item.route);
                      return (
                        <button
                          key={item.route}
                          onClick={() => goTo(item.route)}
                          aria-current={active ? 'page' : undefined}
                          className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${active ? 'bg-burgundy/10 text-burgundy' : 'text-ink/60 hover:bg-cream hover:text-ink'}`}
                        >
                          <Icon size={18} /> {item.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </nav>
            {/* Explicit text entries — never hidden, never icon-only — so
                both actions are always reachable from the mobile menu. */}
            <div className="border-t border-line p-3 space-y-1">
              <button
                onClick={() => { setMenuOpen(false); if (isOnProductForm) navigate('/seller/produits'); else goToMarketplace(); }}
                className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-ink/60 hover:bg-cream hover:text-ink transition-colors"
              >
                <ArrowLeft size={18} /> {isOnProductForm ? 'Retour' : 'Ezial Marketplace'}
              </button>
              <button
                onClick={() => { setMenuOpen(false); logout(); }}
                className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-burgundy hover:bg-burgundy/5 transition-colors"
              >
                <LogOut size={18} /> Déconnexion
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main content */}
      <div className="flex-1 min-w-0">
        {!photoProgress && photoReport && (
          <div role="status" className="border-b border-line bg-cream px-4 py-2 text-center text-xs text-ink/65">
            {photoReport} <button onClick={() => { setPhotoReport(''); clearLastLighteningReport(); }} className="ml-1 underline">Fermer</button>
          </div>
        )}
        {photoProgress && (
          <div role="status" className="border-b border-line bg-cream px-4 py-2 text-center text-xs text-ink/65">
            <Loader2 size={12} className="mr-1.5 inline animate-spin align-[-2px]" aria-hidden="true" />
            Photos en optimisation ({photoProgress.done}/{photoProgress.total}) : gardez la page ouverte.
          </div>
        )}
        <main className="mx-auto max-w-5xl p-4 pb-8 sm:p-6 lg:px-8 lg:py-7">
          {renderPage()}
        </main>
      </div>
    </div>
  );
}
