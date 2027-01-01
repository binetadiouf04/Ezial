import { useState, useEffect } from 'react';
import { getStaffSpace, publicSiteOrigin } from '@/lib/staffSpace';
import { usePro } from '../ProContext';
import { navigateTo } from '@/store/AppContext';
import { LayoutDashboard, ShoppingBag, Package, Store, Wallet, LogOut, ArrowLeft, Layers, Truck, AlertTriangle, Star, Gift, Megaphone, Menu, X, Landmark, PackageSearch, Ticket, UserCog, ClipboardList } from 'lucide-react';
import AdminDashboard from '../pages/admin/AdminDashboard';
import AdminContent from '../pages/admin/AdminContent';
import AdminOrders from '../pages/admin/AdminOrders';
import AdminOrderDetail from '../pages/admin/AdminOrderDetail';
import AdminClaims from '../pages/admin/AdminClaims';
import AdminClaimDetail from '../pages/admin/AdminClaimDetail';
import AdminReviews from '../pages/admin/AdminReviews';
import AdminPushCampaigns from '../pages/admin/AdminPushCampaigns';
import AdminProducts from '../pages/admin/AdminProducts';
import AdminSuppliers from '../pages/admin/AdminSuppliers';
import AdminSupplierHub from '../pages/admin/AdminSupplierHub';
import AdminShops from '../pages/admin/AdminShops';
import AdminShopDetail from '../pages/admin/AdminShopDetail';
import AdminDeliveryDetail from '../pages/admin/AdminDeliveryDetail';
import AdminDriverDetail from '../pages/admin/AdminDriverDetail';
import AdminFinances from '../pages/admin/AdminFinances';
import AdminShopFinanceDetail from '../pages/admin/AdminShopFinanceDetail';
import AdminPayments from '../pages/admin/AdminPayments';
import AdminBlog from '../pages/admin/AdminBlog';
import AdminBlogForm from '../pages/admin/AdminBlogForm';
import AdminBlogPreview from '../pages/admin/AdminBlogPreview';
import AdminBlogCategories from '../pages/admin/AdminBlogCategories';
import AdminTickets from '../pages/admin/AdminTickets';
import AdminTicketDetail from '../pages/admin/AdminTicketDetail';
import AdminAccounts from '../pages/admin/AdminAccounts';
import AdminShippingHub, { SHIPPING_HUB_ROUTE } from '../pages/admin/AdminShippingHub';
import AdminGifts, { GIFTS_ROUTE } from '../pages/admin/AdminGifts';
import AdminGiftDetail from '../pages/admin/AdminGiftDetail';
import AdminNotificationBell from '../components/AdminNotificationBell';

const TICKETS_ROUTE = '/admin/tickets';
const ACCOUNTS_ROUTE = '/admin/administrateurs';
const ticketsNavItem = { route: TICKETS_ROUTE, label: 'Tickets de livraison', icon: Ticket };
const accountsNavItem = { route: ACCOUNTS_ROUTE, label: 'Administrateurs', icon: UserCog };

const adminNavItems = [
  { route: '/admin', label: 'Tableau de bord', icon: LayoutDashboard },
  { route: '/admin/commandes', label: 'Commandes', icon: ShoppingBag },
  ticketsNavItem,
  { route: '/admin/reclamations', label: 'Réclamations', icon: AlertTriangle },
  { route: GIFTS_ROUTE, label: 'Collabs et concours', icon: Gift },
  { route: '/admin/produits', label: 'Produits', icon: Package },
  { route: '/admin/avis', label: 'Avis', icon: Star },
  { route: '/admin/notifications-promo', label: 'Promo', icon: Megaphone },
  { route: '/admin/boutiques', label: 'Boutiques', icon: Store },
  { route: '/admin/fournisseurs', label: 'Fournisseurs', icon: PackageSearch },
  { route: SHIPPING_HUB_ROUTE, label: 'Livraison et expédition', icon: Truck },
  { route: '/admin/contenu', label: 'Contenu', icon: Layers },
  { route: '/admin/finances', label: 'Finances', icon: Wallet },
  { route: '/admin/paiements', label: 'Paiements', icon: Landmark },
];

export default function AdminLayout() {
  const { route, navigate, logout, adminScope } = usePro();
  const [menuOpen, setMenuOpen] = useState(false);

  // Personne « opérations » (invitée, absente de public.admins) : uniquement les tickets de livraison.
  // Une portée inconnue est traitée de la même façon (jamais de pages qui liraient des données réservées).
  const isOps = adminScope !== 'owner' && adminScope !== 'admin';
  const isOwner = adminScope === 'owner';
  const navItems = isOps ? [ticketsNavItem] : isOwner ? [...adminNavItems, accountsNavItem] : adminNavItems;
  const homeRoute = isOps ? TICKETS_ROUTE : '/admin';
  const headerSubtitle = isOps ? 'Opérations' : 'Supervision';
  const HeaderIcon = isOps ? ClipboardList : LayoutDashboard;

  const clean = route.split('?')[0];
  const goTo = (r: string) => { setMenuOpen(false); navigate(r); };
  // Sur admin.ezial.net, « Marketplace » mène au vrai site public (autre domaine).
  const goToMarketplace = () => { if (getStaffSpace()) window.location.href = `${publicSiteOrigin()}/`; else navigateTo('/'); };
  const onNotificationNavigate = (url: string) => { setMenuOpen(false); navigate(url.replace(/^\/pro/, '')); };

  const orderDetailMatch = clean.match(/^\/admin\/commandes\/(.+)$/);
  const claimDetailMatch = clean.match(/^\/admin\/reclamations\/(.+)$/);
  const shopDetailMatch = clean.match(/^\/admin\/boutiques\/(.+)$/);
  const deliveryDetailMatch = clean.match(/^\/admin\/livraisons\/(.+)$/);
  const supplierDetailMatch = clean.match(/^\/admin\/fournisseurs\/(.+)$/);
  const driverDetailMatch = clean.match(/^\/admin\/livreurs\/(.+)$/);
  const financeDetailMatch = clean.match(/^\/admin\/finances\/(.+)$/);
  const blogEditMatch = clean.match(/^\/admin\/blog\/modifier\/(.+)$/);
  const blogPreviewMatch = clean.match(/^\/admin\/blog\/apercu\/(.+)$/);
  const giftDetailMatch = clean.match(/^\/admin\/colis-offerts\/([^/]+)$/);
  const ticketDetailMatch = clean.match(/^\/admin\/tickets\/([^/]+)$/);

  // null = route inconnue de l'espace admin.
  const renderPage = () => {
    // Tickets : ouverts à toutes les portées (la base revérifie l'accès à chaque appel).
    if (clean === TICKETS_ROUTE) return <AdminTickets />;
    if (ticketDetailMatch) return <AdminTicketDetail orderId={ticketDetailMatch[1]} />;
    // Garde de route « opérations » : toute autre page de l'administration affiche les tickets.
    if (isOps) return null;
    if (clean === ACCOUNTS_ROUTE) {
      return isOwner ? <AdminAccounts /> : (
        <div className="card p-8 text-center">
          <h1 className="font-display text-xl font-semibold text-ink">Administrateurs</h1>
          <p className="mt-2 text-sm text-ink/55">Accès réservé au compte principal.</p>
        </div>
      );
    }
    if (clean === '/admin') return <AdminDashboard />;
    if (clean === '/admin/commandes') return <AdminOrders />;
    if (orderDetailMatch) return <AdminOrderDetail orderId={orderDetailMatch[1]} />;
    if (clean === GIFTS_ROUTE) return <AdminGifts />;
    if (giftDetailMatch) return <AdminGiftDetail orderId={giftDetailMatch[1]} />;
    if (clean === '/admin/reclamations') return <AdminClaims />;
    if (claimDetailMatch) return <AdminClaimDetail claimId={claimDetailMatch[1]} />;
    if (clean === '/admin/produits') return <AdminProducts />;
    if (clean === '/admin/avis') return <AdminReviews />;
    if (clean === '/admin/notifications-promo') return <AdminPushCampaigns />;
    if (clean === '/admin/boutiques') return <AdminShops />;
    if (shopDetailMatch) return <AdminShopDetail shopId={shopDetailMatch[1]} />;
    if (clean === '/admin/fournisseurs') return <AdminSupplierHub tab="fiches" />;
    if (clean === '/admin/fournisseurs/demandes' || clean === '/admin/demandes-fournisseurs') return <AdminSupplierHub tab="demandes" />;
    if (clean === '/admin/fournisseurs/versements' || clean === '/admin/versements-fournisseurs') return <AdminSupplierHub tab="versements" />;
    if (clean === '/admin/fournisseurs/marge' || clean === '/admin/finance-fournisseurs') return <AdminSupplierHub tab="marge" />;
    if (supplierDetailMatch) return <AdminSuppliers supplierId={supplierDetailMatch[1]} />;
    if (clean === '/admin/contenu') return <AdminContent />;
    if (clean === '/admin/blog') return <AdminBlog />;
    if (clean === '/admin/blog/categories') return <AdminBlogCategories />;
    if (clean === '/admin/blog/nouveau') return <AdminBlogForm />;
    if (blogEditMatch) return <AdminBlogForm postId={blogEditMatch[1]} />;
    if (blogPreviewMatch) return <AdminBlogPreview postId={blogPreviewMatch[1]} />;
    if (clean === SHIPPING_HUB_ROUTE || clean === '/admin/livraisons') return <AdminShippingHub tab="livraisons" />;
    if (clean === `${SHIPPING_HUB_ROUTE}/pickup` || clean === '/admin/livraisons/pickup') return <AdminShippingHub tab="pickup" />;
    if (deliveryDetailMatch) return <AdminDeliveryDetail missionId={deliveryDetailMatch[1]} />;
    if (clean === `${SHIPPING_HUB_ROUTE}/gp`) return <AdminShippingHub tab="gp" />;
    if (clean === `${SHIPPING_HUB_ROUTE}/livreurs` || clean === '/admin/livreurs') return <AdminShippingHub tab="livreurs" />;
    if (clean === `${SHIPPING_HUB_ROUTE}/destinations`) return <AdminShippingHub tab="destinations" />;
    if (driverDetailMatch) return <AdminDriverDetail driverId={driverDetailMatch[1]} />;
    if (clean === '/admin/finances') return <AdminFinances />;
    if (financeDetailMatch) return <AdminShopFinanceDetail shopId={financeDetailMatch[1]} />;
    if (clean === '/admin/paiements') return <AdminPayments />;
    if (clean === '/admin/remboursements') return <AdminFinances initialTab="refunds" />;
    return null;
  };

  const page = renderPage();
  const isUnknownRoute = page === null;

  // Route inconnue (section retirée comme /admin/selection, encore présente dans d'anciennes notifications, ou
  // lien erroné) : le tableau de bord s'affiche immédiatement, puis l'URL
  // est remplacée par /pro/admin — replaceState et non pushState, pour que
  // le bouton Retour ne ramène pas sur la route inconnue en boucle. Le
  // popstate synthétique resynchronise ProContext et AppContext, comme le
  // fait déjà navigateTo().
  useEffect(() => {
    if (!isUnknownRoute) return;
    // Jamais de retour forcé dans l'admin si l'URL a déjà quitté Ezial Pro
    // (ex. « Retourner sur Ezial Marketplace »).
    if (!window.location.pathname.startsWith('/pro')) return;
    window.history.replaceState(null, '', `/pro${homeRoute}`);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, [isUnknownRoute, homeRoute]);

  const isActive = (itemRoute: string) => {
    if (itemRoute === homeRoute && isUnknownRoute) return true;
    if (itemRoute === '/admin') return clean === '/admin';
    // The blog screens belong to « Contenu ».
    if (itemRoute === '/admin/contenu' && clean.startsWith('/admin/blog')) return true;
    // Les remboursements sont un onglet de « Finances ».
    if (itemRoute === '/admin/finances' && clean.startsWith('/admin/remboursements')) return true;
    // Livreurs (fiches et détail), livraisons et GP appartiennent à « Livraison et expédition ».
    if (itemRoute === SHIPPING_HUB_ROUTE && (clean.startsWith('/admin/livreurs') || clean.startsWith('/admin/livraisons'))) return true;
    return clean.startsWith(itemRoute);
  };

  return (
    <div className="min-h-screen bg-cream/30 lg:flex">
      {/* Sidebar — desktop */}
      <aside className="hidden lg:flex w-64 flex-shrink-0 flex-col border-r border-line bg-white lg:sticky lg:top-0 lg:z-30 lg:h-screen lg:self-start">
        <div className="p-5 border-b border-line">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg bg-burgundy text-white">
              <HeaderIcon size={20} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-ink truncate">Ezial Admin</p>
              <p className="text-xs text-ink/40">{headerSubtitle}</p>
            </div>
            {/* Notifications d'administration : données réservées aux administrateurs. */}
            {!isOps && <AdminNotificationBell onNavigate={onNotificationNavigate} />}
          </div>
        </div>
        <nav className="flex-1 overflow-y-auto p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.route}
                onClick={() => navigate(item.route)}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${isActive(item.route) ? 'bg-burgundy/10 text-burgundy' : 'text-ink/60 hover:bg-cream hover:text-ink'}`}
              >
                <Icon size={18} /> {item.label}
              </button>
            );
          })}
        </nav>
        <div className="p-3 border-t border-line space-y-1">
          <button onClick={goToMarketplace} className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-ink/50 hover:bg-cream hover:text-ink transition-colors">
            <ArrowLeft size={18} /> Retourner sur Ezial Marketplace
          </button>
          <button onClick={logout} className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-ink/50 hover:bg-burgundy/5 hover:text-burgundy transition-colors">
            <LogOut size={18} /> Déconnexion
          </button>
        </div>
      </aside>

      {/* Mobile / tablet top bar — same pattern as the seller space: menu
          button on the left, notification bell and the marketplace-return
          control (compact text on phone) on the right. Déconnexion lives as
          an explicit text entry in the menu drawer below. */}
      <div className="lg:hidden sticky top-0 z-20 border-b border-line bg-white px-3 py-2.5 pt-[calc(0.625rem+env(safe-area-inset-top))] flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <button onClick={() => setMenuOpen(true)} aria-label="Ouvrir le menu" className="-ml-1 flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full text-ink hover:bg-cream">
            <Menu size={22} />
          </button>
          <span className="truncate text-sm font-semibold text-ink">Ezial Admin</span>
        </div>
        <div className="flex flex-shrink-0 items-center gap-1.5">
          {!isOps && <AdminNotificationBell onNavigate={onNotificationNavigate} />}
          <button
            onClick={goToMarketplace}
            className="flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-xs font-medium text-ink/60 hover:border-burgundy/30 hover:text-burgundy transition-colors"
          >
            <ArrowLeft size={14} />
            <span className="hidden sm:inline">Retourner sur Ezial Marketplace</span>
            <span className="sm:hidden">Marketplace</span>
          </button>
        </div>
      </div>

      {/* Mobile / tablet menu drawer — replaces the old fixed bottom tab bar;
          carries every admin section, opened on demand from the left. */}
      {menuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-ink/30 fade-in" onClick={() => setMenuOpen(false)} />
          <div className="absolute left-0 top-0 h-full w-[82%] max-w-xs bg-white slide-up flex flex-col">
            <div className="flex items-center justify-between border-b border-line px-4 py-4 pt-[calc(1rem+env(safe-area-inset-top))]">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-burgundy text-white">
                  <HeaderIcon size={18} />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink">Ezial Admin</p>
                  <p className="truncate text-xs text-ink/40">{headerSubtitle}</p>
                </div>
              </div>
              <button onClick={() => setMenuOpen(false)} className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full hover:bg-cream" aria-label="Fermer le menu">
                <X size={20} />
              </button>
            </div>
            <nav className="flex-1 space-y-1 overflow-y-auto p-3">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = isActive(item.route);
                return (
                  <button
                    key={item.route}
                    onClick={() => goTo(item.route)}
                    className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${active ? 'bg-burgundy/10 text-burgundy' : 'text-ink/60 hover:bg-cream hover:text-ink'}`}
                  >
                    <Icon size={18} /> {item.label}
                  </button>
                );
              })}
            </nav>
            {/* Explicit text entries — never hidden, never icon-only — so
                both actions are always reachable from the mobile menu. */}
            <div className="border-t border-line p-3 space-y-1">
              <button
                onClick={() => { setMenuOpen(false); goToMarketplace(); }}
                className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-ink/60 hover:bg-cream hover:text-ink transition-colors"
              >
                <ArrowLeft size={18} /> Retourner sur Ezial Marketplace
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
        <main className="p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto pb-8">
          {page ?? (isOps ? <AdminTickets /> : <AdminDashboard />)}
        </main>
      </div>
    </div>
  );
}
