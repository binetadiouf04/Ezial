import { useState, useEffect, useCallback } from 'react';
import { usePro } from '../../ProContext';
import { fetchAdminShopDetail, updateShopStatus, type AdminShopDetail as AdminShopDetailData } from '@/lib/supabaseAdminData';
import { formatFCFA, shopModerationReasons } from '../../data';
import { StatusChip } from '../../components/StatusChip';
import FlagModal from '../../components/FlagModal';
import AdminPremiumGrantsSection from '../../components/AdminPremiumGrantsSection';
import { createModerationFlag, fetchModerationFlags, resolveModerationFlag, latestUnresolvedFlag, type ModerationFlagRow } from '@/lib/supabaseModeration';
import { fetchShopReports, type AdminShopReport, type ShopReportReason } from '@/lib/supabaseShopReports';
import { fetchShopCancellationStats, type ShopCancellationStats } from '@/lib/supabaseAdminRefunds';
import { ArrowLeft, Phone, MapPin, Loader2, Flag, Check, User, Ban, AlertOctagon } from 'lucide-react';
import SmartImage from '@/components/SmartImage';
import { fetchSellerContacts, NO_PAYOUT_CONTACT, type SellerContact } from '@/lib/supabaseAdminSellerContacts';
import { PayoutBadge, SellerContactButtons } from '../../components/SellerContact';
import SellerWhatsAppCard from '../../components/SellerWhatsAppCard';
import { adminHasDelegation } from '@/lib/supabaseDelegation';

const suspensionReasons = ['Produits suspects ou contrefaits', 'Informations trompeuses', 'Comportement inapproprié', 'Non-conformité répétée'];

// Statut 'paused' : boutique mise en pause par son propre vendeur (masquée
// du site public), distinct d'une désactivation par Ezial ('suspended').
const PAUSED_BY_SELLER_LABEL = 'En pause (par le vendeur)';
// Plus de validation par Ezial : une boutique en brouillon attend seulement
// la confirmation de l'e-mail de son propriétaire.
const DRAFT_LABEL = 'E-mail non confirmé';

const shopReportReasonLabels: Record<ShopReportReason, string> = {
  contrefait: 'Produit suspect ou contrefait',
  trompeur: 'Informations trompeuses',
  comportement: 'Comportement inapproprié',
  autre: 'Autre',
};

function formatDate(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatDateTime(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export default function AdminShopDetail({ shopId }: { shopId: string }) {
  const { navigate } = usePro();
  const [delegated, setDelegated] = useState<boolean | null>(null);
  useEffect(() => { let off = false; void adminHasDelegation(shopId).then((v) => { if (!off) setDelegated(v); }); return () => { off = true; }; }, [shopId]);
  const [shop, setShop] = useState<AdminShopDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [flags, setFlags] = useState<ModerationFlagRow[]>([]);
  const [reports, setReports] = useState<AdminShopReport[]>([]);
  const [cancelStats, setCancelStats] = useState<ShopCancellationStats | null>(null);
  const [contact, setContact] = useState<SellerContact | null>(null);
  const [showFlagModal, setShowFlagModal] = useState(false);
  const [showSuspendModal, setShowSuspendModal] = useState(false);
  const [acting, setActing] = useState(false);
  const [actionError, setActionError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [detail, flagRows, reportRows, stats, contacts] = await Promise.all([fetchAdminShopDetail(shopId), fetchModerationFlags('shop', shopId), fetchShopReports(shopId), fetchShopCancellationStats(), fetchSellerContacts()]);
      setShop(detail);
      setContact(contacts ? (contacts.get(shopId) ?? NO_PAYOUT_CONTACT) : null);
      setCancelStats(stats ? (stats.get(shopId) ?? { last30Days: 0, total: 0, lastCancelledAt: null }) : null);
      setFlags(flagRows);
      setReports(reportRows);
      if (!detail) setLoadError('Boutique introuvable.');
    } catch {
      setLoadError('Impossible de charger la boutique. Réessayez.');
    } finally {
      setLoading(false);
    }
  }, [shopId]);

  useEffect(() => { void load(); }, [load]);

  const handleFlag = async (note: string) => {
    const result = await createModerationFlag('shop', shopId, note);
    if (!result.error) {
      setShowFlagModal(false);
      await load();
    }
  };

  const handleResolve = async (flagId: string) => {
    await resolveModerationFlag(flagId);
    await load();
  };

  const act = async (status: 'active' | 'rejected' | 'suspended', reason?: string) => {
    setActing(true);
    setActionError('');
    const result = await updateShopStatus(shopId, status, reason);
    setActing(false);
    if (result.error) { setActionError(result.error); return; }
    setShop((s) => (s ? { ...s, status, suspensionReason: status === 'suspended' ? (reason ?? null) : null } : s));
  };

  const confirmSuspend = async (reason: string) => {
    await act('suspended', reason);
    setShowSuspendModal(false);
  };

  const activeFlag = latestUnresolvedFlag(flags);

  if (loading) {
    return <div className="py-16 text-center"><Loader2 size={20} className="mx-auto animate-spin text-ink/30" /></div>;
  }

  if (loadError || !shop) {
    return (
      <div className="text-center py-16">
        <p className="text-sm text-ink/55">{loadError || 'Boutique introuvable'}</p>
        <button onClick={() => navigate('/admin/boutiques')} className="btn-outline mt-4">Retour</button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <button onClick={() => navigate('/admin/boutiques')} className="flex items-center gap-1.5 text-sm text-ink/50 hover:text-ink">
        <ArrowLeft size={16} /> Boutiques
      </button>

      {/* Shop header */}
      <div className="card overflow-hidden">
        {shop.bannerUrl && <SmartImage src={shop.bannerUrl} alt="" className="h-28 w-full object-cover" />}
        <div className="p-5 flex items-center gap-4">
          {shop.logoUrl && <SmartImage src={shop.logoUrl} alt="" className="h-16 w-16 rounded-xl bg-white object-contain flex-shrink-0" />}
          <div className="flex-1 min-w-0">
            <h1 className="font-display text-lg font-semibold text-ink truncate">{shop.name}</h1>
            {shop.sellerCode && <p className="text-xs text-ink/45 font-mono mt-0.5">{shop.sellerCode}</p>}
          </div>
          <StatusChip status={shop.status} size="md" label={shop.status === 'paused' ? PAUSED_BY_SELLER_LABEL : shop.status === 'draft' ? DRAFT_LABEL : undefined} />
        </div>
      </div>

      {actionError && <p className="text-sm text-burgundy">{actionError}</p>}

      {/* Contact de la vendeuse et état de ses informations de paiement. */}
      <div className="card p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-ink">Contacter la vendeuse</h2>
          {contact && <PayoutBadge state={contact.payout} />}
          {contact?.payoutMethods && <span className="text-xs text-ink/45">{contact.payoutMethods}</span>}
        </div>
        <SellerContactButtons phone={contact?.ownerPhone ?? contact?.shopPhone ?? shop.phone} email={contact?.ownerEmail ?? shop.ownerEmail} payout={contact?.payout ?? null} />
      </div>

      <SellerWhatsAppCard shopId={shopId} />

      {/* Ajouter des produits pour cette boutique : seulement si elle en a donné l'autorisation. */}
      <div className="card p-4 space-y-2">
        <h2 className="text-sm font-semibold text-ink">Ajouter des produits pour cette boutique</h2>
        {delegated === null ? <p className="text-sm text-ink/45">Vérification de l’autorisation…</p> : delegated ? (
          <>
            <p className="text-xs text-green-700">La boutique a donné son autorisation.</p>
            <button onClick={() => navigate(`/admin/boutiques/${shopId}/nouveau-produit`)} className="btn-primary !py-2 text-sm">Ajouter un produit</button>
          </>
        ) : (
          <p className="text-sm text-ink/55">Pas d’autorisation. La boutique doit l’activer dans son espace vendeur (« Laisser Ezial ajouter mes produits »).</p>
        )}
      </div>

      {/* Annulations de commandes par la boutique : information seulement, aucune pénalité automatique. */}
      {cancelStats && (
        <div className="card p-4">
          <h2 className="text-sm font-semibold text-ink">Annulations par la boutique</h2>
          <p className="mt-1 text-sm text-ink/70">{cancelStats.last30Days} sur 30 jours · {cancelStats.total} au total</p>
          {cancelStats.lastCancelledAt && <p className="mt-0.5 text-xs text-ink/45">Dernière : {formatDate(cancelStats.lastCancelledAt)}</p>}
        </div>
      )}

      {shop.status === 'active' && (
        <button onClick={() => setShowSuspendModal(true)} disabled={acting} className="btn-outline w-full flex items-center justify-center gap-1.5">
          <Ban size={15} /> Désactiver la boutique
        </button>
      )}

      {shop.status === 'suspended' && (
        <div className="card border-red-200 bg-red-50/40 p-4 space-y-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-red-700"><Ban size={14} /> Boutique désactivée</p>
          {shop.suspensionReason && <p className="text-sm text-red-800">Motif : {shop.suspensionReason}</p>}
          <button onClick={() => void act('active')} disabled={acting} className="btn-primary mt-1 flex items-center gap-1.5">
            {acting ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} Réactiver la boutique
          </button>
        </div>
      )}

      {shop.status === 'paused' && (
        <div className="card p-4 space-y-2">
          <p className="text-sm text-ink/70">Mise en pause par le vendeur : masquée du site.</p>
          <button onClick={() => void act('active')} disabled={acting} className="btn-primary flex items-center gap-1.5">
            {acting ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} Activer la boutique
          </button>
        </div>
      )}

      {/* Plus de file d'approbation : l'activation est automatique à la
          confirmation de l'e-mail. Ce bloc reste un filet de sécurité pour
          toute boutique ni active, ni suspendue, ni en pause. */}
      {!['active', 'suspended', 'paused'].includes(shop.status) && (
        <div className="card border-amber-200 bg-amber-50/30 p-4 space-y-2">
          <p className="text-sm text-ink/70">
            {shop.status === 'draft'
              ? "E-mail non confirmé : mise en ligne automatique à la confirmation."
              : <>Statut : <span className="font-medium">{shop.status}</span> (hors ligne).</>}
          </p>
          <button onClick={() => void act('active')} disabled={acting} className="btn-primary flex items-center gap-1.5">
            {acting ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} Activer la boutique
          </button>
        </div>
      )}

      {reports.length > 0 && (
        <div className="card border-orange-200 bg-orange-50/40 p-4 space-y-3">
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-orange-700"><AlertOctagon size={14} /> Signalements clients ({reports.length})</p>
          <div className="space-y-2">
            {reports.map((r) => (
              <div key={r.id} className="rounded-lg bg-white/70 p-2.5 text-sm">
                <p className="font-medium text-ink">{shopReportReasonLabels[r.reason]}</p>
                {r.details && <p className="mt-0.5 text-ink/70">{r.details}</p>}
                <p className="mt-1 text-xs text-ink/40">{formatDateTime(r.createdAt)}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeFlag ? (
        <div className="card border-orange-200 bg-orange-50 p-4 space-y-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-orange-700"><Flag size={14} /> Signalée</p>
          <p className="text-sm text-orange-800">« {activeFlag.note} »</p>
          <p className="text-xs text-orange-600/70">{formatDateTime(activeFlag.createdAt)}</p>
          <button onClick={() => handleResolve(activeFlag.id)} className="btn-outline text-sm mt-1">Marquer comme résolu</button>
        </div>
      ) : (
        <button onClick={() => setShowFlagModal(true)} className="flex items-center gap-1.5 text-sm font-medium text-burgundy hover:underline">
          <Flag size={14} /> Signaler cette boutique
        </button>
      )}

      {/* Info */}
      <div className="card divide-y divide-line">
        {shop.ownerName && (
          <div className="flex items-center justify-between p-4">
            <span className="text-sm text-ink/55 flex items-center gap-1.5"><User size={13} className="text-ink/35" /> Propriétaire</span>
            <span className="text-sm font-medium text-ink text-right">{shop.ownerName}{shop.ownerEmail ? ` · ${shop.ownerEmail}` : ''}</span>
          </div>
        )}
        {shop.createdAt && (
          <div className="flex items-center justify-between p-4">
            <span className="text-sm text-ink/55">Inscrite le</span>
            <span className="text-sm font-medium text-ink">{formatDate(shop.createdAt)}</span>
          </div>
        )}
        {shop.description && (
          <div className="flex items-start justify-between gap-4 p-4">
            <span className="text-sm text-ink/55 flex-shrink-0">Description</span>
            <span className="text-sm text-ink text-right">{shop.description}</span>
          </div>
        )}
        {shop.phone && (
          <div className="flex items-center justify-between p-4">
            <span className="text-sm text-ink/55 flex items-center gap-1.5"><Phone size={13} className="text-ink/35" /> Téléphone</span>
            <span className="text-sm font-medium text-ink">{shop.phone}</span>
          </div>
        )}
        {(shop.address || shop.neighborhood) && (
          <div className="flex items-center justify-between p-4">
            <span className="text-sm text-ink/55 flex items-center gap-1.5"><MapPin size={13} className="text-ink/35" /> Adresse</span>
            <span className="text-sm font-medium text-ink text-right">{[shop.address, shop.neighborhood].filter(Boolean).join(', ')}</span>
          </div>
        )}
      </div>

      {/* Accès Ezial Plus offert (partenaires, collaborations) */}
      <AdminPremiumGrantsSection shopId={shop.id} shopName={shop.name} shopIsOfficial={shop.isOfficial} />

      {/* Products */}
      <div>
        <h2 className="text-sm font-semibold text-ink mb-3">Produits ({shop.products.length})</h2>
        <div className="space-y-3">
          {shop.products.length === 0 ? (
            <div className="card p-6 text-center"><p className="text-sm text-ink/45">Aucun produit.</p></div>
          ) : (
            shop.products.map((product) => (
              <div key={product.id} className="card p-3 flex items-center gap-3">
                {product.imageUrl && <SmartImage src={product.imageUrl} alt="" className="h-12 w-12 rounded-lg object-cover flex-shrink-0" />}
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-ink truncate">{product.name}</p>
                  <p className="text-xs text-ink/45">{formatFCFA(product.price)} · Stock : {product.stock}</p>
                </div>
                <StatusChip status={product.status} />
              </div>
            ))
          )}
        </div>
      </div>

      {showFlagModal && (
        <FlagModal title="Signaler cette boutique" quickReasons={shopModerationReasons} onCancel={() => setShowFlagModal(false)} onConfirm={handleFlag} />
      )}

      {showSuspendModal && (
        <FlagModal title="Désactiver la boutique" quickReasons={suspensionReasons} confirmLabel="Désactiver" onCancel={() => setShowSuspendModal(false)} onConfirm={confirmSuspend} />
      )}
    </div>
  );
}
