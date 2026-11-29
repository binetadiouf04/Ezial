import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePro } from '../../ProContext';
import { StatusChip } from '../../components/StatusChip';
import { formatDateTime } from '../../data';
import {
  fetchSuppliers, fetchSupplier, createSupplier, updateSupplier, markPaymentVerified, setSupplierActive,
  fetchSupplierProducts, fetchSupplierOrderLines, supplierToForm,
  type SupplierListItem, type SupplierRow, type SupplierProduct, type SupplierOrderLine,
} from '@/lib/supabaseAdminSuppliers';
import {
  EMPTY_SUPPLIER_FORM, PAYMENT_PROVIDER_LABELS, validateSupplierForm, autoPaymentBlockers, telLink, whatsappLink,
  formatFcfa, formatMargin, grossMargin, normalizeSenegalPhone, type SupplierForm,
} from '@/lib/supplierCore';
import { Search, Loader2, AlertCircle, Plus, ArrowLeft, Phone, MessageCircle, MapPin, BadgeCheck, CheckCircle2 } from 'lucide-react';

// Fournisseurs d'Ezial Boutique : fiches, prix fournisseur et commandes à passer. Réservé à l'administration.
// Les onglets WhatsApp, collectes, paiements et incidents attendent l'automatisation (aucune donnée affichée).

const FUTURE_TABS = [
  { id: 'whatsapp', label: 'Réponses WhatsApp', text: 'Disponible avec l’automatisation WhatsApp (non encore activée). Les réponses des fournisseurs apparaîtront ici.' },
  { id: 'collects', label: 'Collectes', text: 'Disponible avec l’automatisation WhatsApp (non encore activée). Les collectes de produits chez le fournisseur apparaîtront ici.' },
  { id: 'payments', label: 'Paiements', text: 'Disponible avec les versements aux fournisseurs (non encore activés). L’historique des paiements apparaîtra ici.' },
  { id: 'incidents', label: 'Incidents', text: 'Disponible avec l’automatisation WhatsApp et les versements (non encore activés). Les incidents signalés apparaîtront ici.' },
] as const;

type TabId = 'fiche' | 'products' | 'orders' | (typeof FUTURE_TABS)[number]['id'];

function paymentSummary(s: SupplierRow): string {
  if (!s.preferredPaymentProvider) return 'Paiement non renseigné';
  const provider = PAYMENT_PROVIDER_LABELS[s.preferredPaymentProvider];
  return `${provider} · ${s.paymentVerifiedAt ? 'vérifié' : 'non vérifié'}${s.autoPaymentsEnabled ? ' · automatique' : ''}`;
}

function ContactButtons({ phone }: { phone: string }) {
  const tel = telLink(phone);
  const wa = whatsappLink(phone);
  if (!tel || !wa) return null;
  return (
    <span className="inline-flex gap-2">
      <a href={tel} className="btn-outline !px-3 !py-2"><Phone size={14} /> Appeler</a>
      <a href={wa} target="_blank" rel="noopener noreferrer" className="btn-outline !px-3 !py-2"><MessageCircle size={14} /> WhatsApp</a>
    </span>
  );
}

// ───────────────────────── Liste ─────────────────────────

function SuppliersList() {
  const { navigate } = usePro();
  const [rows, setRows] = useState<SupplierListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [supported, setSupported] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetchSuppliers();
    if (!res.supported) setSupported(false);
    else { setRows(res.rows); setError(res.error ?? ''); }
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => [r.name, r.zone, r.neighborhood].some((v) => (v ?? '').toLowerCase().includes(q)));
  }, [rows, search]);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-semibold text-ink">Fournisseurs</h1>
        <button className="btn-primary !px-4 !py-2.5" onClick={() => navigate('/admin/fournisseurs/nouveau')}><Plus size={16} /> Nouveau</button>
      </div>
      <p className="text-sm text-ink/55">Les fournisseurs d’Ezial Boutique. Leurs coordonnées et prix ne sont jamais visibles par les clients : seul leur nom apparaît sur la fiche produit.</p>

      {error && <p className="flex items-start gap-1.5 rounded-lg bg-burgundy/5 p-3 text-sm text-burgundy"><AlertCircle size={15} className="mt-0.5 flex-shrink-0" /> {error}</p>}

      {loading ? (
        <div className="card p-10 text-center"><Loader2 size={20} className="mx-auto animate-spin text-ink/30" /></div>
      ) : !supported ? (
        <div className="card p-8 text-center"><p className="text-sm text-ink/55">Le module Fournisseurs n’est pas encore installé en production.</p></div>
      ) : (
        <>
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink/30" />
            <input className="input-field pl-9" placeholder="Rechercher un fournisseur, une zone" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div className="space-y-3">
            {filtered.length === 0 ? (
              <div className="card p-8 text-center"><p className="text-sm text-ink/45">Aucun fournisseur trouvé.</p></div>
            ) : filtered.map((s) => (
              <button key={s.id} onClick={() => navigate(`/admin/fournisseurs/${s.id}`)} className="card flex w-full items-center gap-3 p-4 text-left">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink">{s.name}</p>
                  <p className="mt-0.5 text-xs text-ink/45">{[s.zone, s.neighborhood].filter(Boolean).join(' · ') || 'Zone non renseignée'}</p>
                  <p className="mt-1 text-xs text-ink/55">{paymentSummary(s)}</p>
                  <p className="mt-1 text-xs text-ink/45">{s.productCount} produit{s.productCount > 1 ? 's' : ''}</p>
                </div>
                <StatusChip status={s.isActive ? 'active' : 'inactive'} size="md" label={s.isActive ? 'Actif' : 'Inactif'} />
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// ───────────────────────── Onglets de données ─────────────────────────

function ProductsTab({ supplierId }: { supplierId: string }) {
  const [rows, setRows] = useState<SupplierProduct[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let cancelled = false;
    void fetchSupplierProducts(supplierId).then((r) => { if (!cancelled) { setRows(r.rows); setError(r.error ?? ''); } });
    return () => { cancelled = true; };
  }, [supplierId]);
  if (rows === null) return <div className="card p-8 text-center"><Loader2 size={18} className="mx-auto animate-spin text-ink/30" /></div>;
  const missing = rows.filter((r) => r.costMissing).length;
  return (
    <div className="space-y-3">
      {error && <p className="rounded-lg bg-burgundy/5 p-3 text-sm text-burgundy">{error}</p>}
      {missing > 0 && <p className="flex items-start gap-1.5 rounded-lg bg-amber-50 p-3 text-sm text-amber-800"><AlertCircle size={15} className="mt-0.5 flex-shrink-0" /> Prix fournisseur manquant sur {missing} produit{missing > 1 ? 's' : ''} : renseignez-le sur la fiche produit pour calculer la marge.</p>}
      {rows.length === 0 ? <div className="card p-8 text-center"><p className="text-sm text-ink/45">Aucun produit rattaché à ce fournisseur.</p></div> : rows.map((p) => (
        <div key={p.productId} className="card p-4">
          <div className="flex items-start justify-between gap-2">
            <p className="min-w-0 flex-1 text-sm font-semibold text-ink">{p.name}</p>
            <StatusChip status={p.status} />
          </div>
          <dl className="mt-2 grid grid-cols-3 gap-2 text-xs">
            <div><dt className="text-ink/45">Prix de vente</dt><dd className="font-medium text-ink">{formatFcfa(p.salePrice)}</dd></div>
            <div><dt className="text-ink/45">Prix fournisseur</dt><dd className="font-medium text-ink">{p.costMissing ? <span className="text-amber-700">Manquant</span> : formatFcfa(p.cost)}</dd></div>
            <div><dt className="text-ink/45">Marge brute</dt><dd className={`font-medium ${(grossMargin(p.salePrice, p.cost) ?? 1) <= 0 ? 'text-red-700' : 'text-ink'}`}>{formatMargin(p.salePrice, p.cost)}</dd></div>
          </dl>
        </div>
      ))}
      <p className="text-xs text-ink/45">Marge brute avant frais = prix de vente − prix fournisseur. Les prix par variante se modifient sur la fiche produit.</p>
    </div>
  );
}

const CLOSED_ORDER_STATUSES = ['delivered', 'collected', 'cancelled', 'refunded', 'completed'];

function optionsText(options: unknown): string {
  if (!options || typeof options !== 'object') return '';
  return Object.entries(options as Record<string, unknown>).map(([k, v]) => `${k} : ${String(v)}`).join(' · ');
}

function OrdersTab({ supplierId }: { supplierId: string }) {
  const { navigate } = usePro();
  const [rows, setRows] = useState<SupplierOrderLine[] | null>(null);
  const [error, setError] = useState('');
  const [onlyOpen, setOnlyOpen] = useState(true);
  useEffect(() => {
    let cancelled = false;
    void fetchSupplierOrderLines(supplierId, 200).then((r) => { if (!cancelled) { setRows(r.rows); setError(r.error ?? ''); } });
    return () => { cancelled = true; };
  }, [supplierId]);
  if (rows === null) return <div className="card p-8 text-center"><Loader2 size={18} className="mx-auto animate-spin text-ink/30" /></div>;
  const shown = onlyOpen ? rows.filter((l) => !CLOSED_ORDER_STATUSES.includes(l.orderStatus ?? '')) : rows;
  return (
    <div className="space-y-3">
      {error && <p className="rounded-lg bg-burgundy/5 p-3 text-sm text-burgundy">{error}</p>}
      <div className="flex gap-2">
        <button className={`chip ${onlyOpen ? 'chip-active' : ''}`} onClick={() => setOnlyOpen(true)}>En cours</button>
        <button className={`chip ${!onlyOpen ? 'chip-active' : ''}`} onClick={() => setOnlyOpen(false)}>Toutes ({rows.length})</button>
      </div>
      {shown.length === 0 ? <div className="card p-8 text-center"><p className="text-sm text-ink/45">Aucune ligne de commande{onlyOpen ? ' en cours' : ''} pour ce fournisseur.</p></div> : shown.map((l) => (
        <div key={l.id} className="card p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-ink">{l.productName ?? 'Produit'} × {l.quantity}</p>
              {optionsText(l.options) && <p className="mt-0.5 text-xs text-ink/55">{optionsText(l.options)}</p>}
              <button className="mt-1 text-xs font-medium text-burgundy underline" onClick={() => navigate(`/admin/commandes/${l.orderId}`)}>Commande {l.orderNumber ?? ''}</button>
            </div>
            {l.orderStatus && <StatusChip status={l.orderStatus} />}
          </div>
          <p className="mt-2 text-xs text-ink/60">
            {l.costMissing ? <span className="text-amber-700">Prix fournisseur manquant au moment de la commande</span>
              : <>Prix fournisseur copié : {formatFcfa(l.unitCost)} l’unité · total {formatFcfa(l.lineCost)}</>}
          </p>
          <p className="mt-1 text-xs text-ink/40">{formatDateTime(l.createdAt)}{l.paymentStatus ? ` · paiement : ${l.paymentStatus}` : ''}</p>
        </div>
      ))}
    </div>
  );
}

// ───────────────────────── Fiche ─────────────────────────

function Field({ label, error, hint, children }: { label: string; error?: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="mb-1.5 block text-xs font-medium text-ink/60">{label}</label>
      {children}
      {hint && <p className="mt-1 text-xs text-ink/45">{hint}</p>}
      {error && <p className="mt-1 text-xs text-burgundy">{error}</p>}
    </div>
  );
}

function SupplierDetail({ supplierId }: { supplierId: string }) {
  const { navigate } = usePro();
  const isNew = supplierId === 'nouveau';
  const [row, setRow] = useState<SupplierRow | null>(null);
  const [form, setForm] = useState<SupplierForm>(EMPTY_SUPPLIER_FORM);
  const [loading, setLoading] = useState(!isNew);
  const [loadError, setLoadError] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [tab, setTab] = useState<TabId>('fiche');
  const [geoBusy, setGeoBusy] = useState(false);

  useEffect(() => {
    if (isNew) return;
    let cancelled = false;
    void fetchSupplier(supplierId).then((res) => {
      if (cancelled) return;
      if (res.row) { setRow(res.row); setForm(supplierToForm(res.row)); } else setLoadError(res.error ?? 'Fournisseur introuvable.');
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [supplierId, isNew]);

  const set = <K extends keyof SupplierForm>(key: K, value: SupplierForm[K]) => setForm((f) => ({ ...f, [key]: value }));

  // La vérification ne vaut que pour les coordonnées de paiement enregistrées : toute modification les rend « à revérifier ».
  const paymentChanged = row !== null && (
    (row.preferredPaymentProvider ?? '') !== form.preferredPaymentProvider
    || (row.paymentPhone ?? '') !== (normalizeSenegalPhone(form.paymentPhone) ?? form.paymentPhone.trim())
    || (row.paymentBeneficiaryName ?? '') !== form.paymentBeneficiaryName.trim());
  const effective: SupplierForm = { ...form, paymentVerified: form.paymentVerified && !paymentChanged };
  const blockers = autoPaymentBlockers(effective);
  const autoAllowed = blockers.length === 0;

  const applyRow = (r: SupplierRow) => { setRow(r); setForm(supplierToForm(r)); };

  const save = async () => {
    const toSave = { ...effective, autoPaymentsEnabled: effective.autoPaymentsEnabled && autoAllowed };
    const e = validateSupplierForm(toSave);
    setErrors(e);
    if (Object.keys(e).length) { setMessage({ kind: 'error', text: 'Corrigez les champs signalés.' }); return; }
    setSaving(true);
    setMessage(null);
    const res = isNew ? await createSupplier(toSave) : await updateSupplier(supplierId, toSave);
    setSaving(false);
    if (res.error || !res.row) { setMessage({ kind: 'error', text: res.error ?? 'Enregistrement impossible.' }); return; }
    if (isNew) { navigate(`/admin/fournisseurs/${res.row.id}`); return; }
    applyRow(res.row);
    setMessage({ kind: 'ok', text: 'Fiche enregistrée.' });
  };

  const verify = async () => {
    if (!row) return;
    setSaving(true);
    setMessage(null);
    const res = await markPaymentVerified(row.id);
    setSaving(false);
    if (res.error || !res.row) { setMessage({ kind: 'error', text: res.error ?? 'Vérification impossible.' }); return; }
    applyRow(res.row);
    setMessage({ kind: 'ok', text: 'Coordonnées de paiement marquées comme vérifiées.' });
  };

  const toggleActive = async () => {
    if (!row) return;
    setSaving(true);
    setMessage(null);
    const res = await setSupplierActive(row.id, !row.isActive);
    setSaving(false);
    if (res.error || !res.row) { setMessage({ kind: 'error', text: res.error ?? 'Changement impossible.' }); return; }
    applyRow(res.row);
    setMessage({ kind: 'ok', text: res.row.isActive ? 'Fournisseur activé.' : 'Fournisseur désactivé : il n’est plus proposé sur les fiches produit.' });
  };

  const useMyPosition = () => {
    if (!('geolocation' in navigator)) { setMessage({ kind: 'error', text: 'La localisation n’est pas disponible sur cet appareil.' }); return; }
    setGeoBusy(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => { setForm((f) => ({ ...f, latitude: pos.coords.latitude.toFixed(6), longitude: pos.coords.longitude.toFixed(6) })); setGeoBusy(false); },
      () => { setGeoBusy(false); setMessage({ kind: 'error', text: 'Position refusée ou indisponible. Saisissez les coordonnées à la main.' }); },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  if (loading) return <div className="card p-10 text-center"><Loader2 size={20} className="mx-auto animate-spin text-ink/30" /></div>;
  if (loadError) return (
    <div className="space-y-4">
      <button className="btn-ghost" onClick={() => navigate('/admin/fournisseurs')}><ArrowLeft size={16} /> Fournisseurs</button>
      <p className="flex items-start gap-1.5 rounded-lg bg-burgundy/5 p-3 text-sm text-burgundy"><AlertCircle size={15} className="mt-0.5 flex-shrink-0" /> {loadError}</p>
    </div>
  );

  const tabs: { id: TabId; label: string }[] = [
    { id: 'fiche', label: 'Fiche' },
    ...(isNew ? [] : [{ id: 'products' as TabId, label: 'Produits' }, { id: 'orders' as TabId, label: 'Commandes' }, ...FUTURE_TABS.map((t) => ({ id: t.id as TabId, label: t.label }))]),
  ];
  const future = FUTURE_TABS.find((t) => t.id === tab);

  return (
    <div className="space-y-5">
      <button className="btn-ghost -ml-3" onClick={() => navigate('/admin/fournisseurs')}><ArrowLeft size={16} /> Fournisseurs</button>
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-semibold text-ink">{isNew ? 'Nouveau fournisseur' : row?.name}</h1>
        {row && <StatusChip status={row.isActive ? 'active' : 'inactive'} size="md" label={row.isActive ? 'Actif' : 'Inactif'} />}
      </div>

      {message && (
        <p className={`flex items-start gap-1.5 rounded-lg p-3 text-sm ${message.kind === 'ok' ? 'bg-green-50 text-green-800' : 'bg-burgundy/5 text-burgundy'}`}>
          {message.kind === 'ok' ? <CheckCircle2 size={15} className="mt-0.5 flex-shrink-0" /> : <AlertCircle size={15} className="mt-0.5 flex-shrink-0" />} {message.text}
        </p>
      )}

      {tabs.length > 1 && (
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          {tabs.map((t) => <button key={t.id} onClick={() => setTab(t.id)} className={`chip flex-shrink-0 ${tab === t.id ? 'chip-active' : ''}`}>{t.label}</button>)}
        </div>
      )}

      {tab === 'products' && row && <ProductsTab supplierId={row.id} />}
      {tab === 'orders' && row && <OrdersTab supplierId={row.id} />}
      {future && <div className="card p-8 text-center"><p className="text-sm text-ink/55">{future.text}</p></div>}

      {tab === 'fiche' && (
        <div className="space-y-5">
          <section className="card space-y-4 p-4">
            <h2 className="font-display text-lg font-semibold text-ink">Coordonnées</h2>
            <Field label="Nom du fournisseur" error={errors.name} hint="Nom affiché aux clients sur la fiche produit : jamais de téléphone, d’e-mail ni de lien.">
              <input className="input-field" maxLength={80} value={form.name} onChange={(e) => set('name', e.target.value)} />
            </Field>
            <Field label="Téléphone" error={errors.phone} hint="9 chiffres commençant par 7 (+221 accepté).">
              <input className="input-field" inputMode="tel" placeholder="77 123 45 67" value={form.phone} onChange={(e) => set('phone', e.target.value)} />
              {form.phone && <div className="mt-2"><ContactButtons phone={form.phone} /></div>}
            </Field>
            <Field label="Numéro WhatsApp" error={errors.whatsappPhone}>
              <input className="input-field" inputMode="tel" placeholder="77 123 45 67" value={form.whatsappPhone} onChange={(e) => set('whatsappPhone', e.target.value)} />
              {form.whatsappPhone && <div className="mt-2"><ContactButtons phone={form.whatsappPhone} /></div>}
            </Field>
          </section>

          <section className="card space-y-4 p-4">
            <h2 className="font-display text-lg font-semibold text-ink">Collecte</h2>
            <Field label="Adresse réelle de collecte" hint="Là où le livreur récupère les produits : indépendante de l’adresse d’Ezial.">
              <textarea className="input-field" rows={2} value={form.addressText} onChange={(e) => set('addressText', e.target.value)} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Zone"><input className="input-field" placeholder="Ex. Dakar" value={form.zone} onChange={(e) => set('zone', e.target.value)} /></Field>
              <Field label="Quartier"><input className="input-field" value={form.neighborhood} onChange={(e) => set('neighborhood', e.target.value)} /></Field>
            </div>
            <div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Latitude"><input className="input-field" inputMode="decimal" placeholder="14.716700" value={form.latitude} onChange={(e) => set('latitude', e.target.value)} /></Field>
                <Field label="Longitude"><input className="input-field" inputMode="decimal" placeholder="-17.467700" value={form.longitude} onChange={(e) => set('longitude', e.target.value)} /></Field>
              </div>
              {errors.gps && <p className="mt-1 text-xs text-burgundy">{errors.gps}</p>}
              <button type="button" className="btn-outline mt-3 !px-4 !py-2" onClick={useMyPosition} disabled={geoBusy}>
                {geoBusy ? <Loader2 size={14} className="animate-spin" /> : <MapPin size={14} />} Utiliser ma position
              </button>
              <p className="mt-1 text-xs text-ink/45">À utiliser seulement si vous êtes sur place chez le fournisseur.</p>
            </div>
            <Field label="Instructions de collecte" hint="Ex. repère, horaires, personne à demander.">
              <textarea className="input-field" rows={3} value={form.pickupInstructions} onChange={(e) => set('pickupInstructions', e.target.value)} />
            </Field>
          </section>

          <section className="card space-y-4 p-4">
            <h2 className="font-display text-lg font-semibold text-ink">Paiement du fournisseur</h2>
            <Field label="Moyen de paiement préféré" error={errors.preferredPaymentProvider}>
              <select className="input-field" value={form.preferredPaymentProvider} onChange={(e) => set('preferredPaymentProvider', e.target.value as SupplierForm['preferredPaymentProvider'])}>
                <option value="">Non renseigné</option>
                <option value="wave">Wave</option>
                <option value="orange_money">Orange Money</option>
              </select>
            </Field>
            <Field label="Numéro du compte de paiement" error={errors.paymentPhone}>
              <input className="input-field" inputMode="tel" placeholder="77 123 45 67" value={form.paymentPhone} onChange={(e) => set('paymentPhone', e.target.value)} />
            </Field>
            <Field label="Nom du bénéficiaire">
              <input className="input-field" value={form.paymentBeneficiaryName} onChange={(e) => set('paymentBeneficiaryName', e.target.value)} />
            </Field>

            {!isNew && (
              <div className="rounded-xl bg-cream/60 p-3">
                <p className="flex items-center gap-1.5 text-sm font-medium text-ink">
                  <BadgeCheck size={16} className={effective.paymentVerified ? 'text-green-700' : 'text-ink/30'} />
                  {effective.paymentVerified ? 'Coordonnées de paiement vérifiées' : 'Coordonnées de paiement non vérifiées'}
                </p>
                <p className="mt-1 text-xs text-ink/55">À faire seulement après avoir appelé le fournisseur pour confirmer le numéro et le nom du bénéficiaire. Toute modification de ces trois champs retire la vérification.</p>
                {paymentChanged && <p className="mt-1 text-xs text-amber-700">Enregistrez d’abord la fiche, puis marquez les nouvelles coordonnées comme vérifiées.</p>}
                <button type="button" className="btn-outline mt-3 !px-4 !py-2" onClick={() => void verify()} disabled={saving || paymentChanged || effective.paymentVerified || !form.preferredPaymentProvider || !form.paymentPhone.trim() || !form.paymentBeneficiaryName.trim()}>
                  <BadgeCheck size={14} /> Marquer comme vérifié
                </button>
              </div>
            )}

            <div>
              <label className={`flex items-center justify-between gap-3 ${autoAllowed ? '' : 'opacity-60'}`}>
                <span className="text-sm font-medium text-ink">Paiements automatiques</span>
                <input type="checkbox" className="h-5 w-5 accent-burgundy" checked={form.autoPaymentsEnabled && autoAllowed} disabled={!autoAllowed} onChange={(e) => set('autoPaymentsEnabled', e.target.checked)} />
              </label>
              {!autoAllowed && <p className="mt-1 text-xs text-ink/55">Indisponible tant que la fiche est incomplète : {blockers.join(' ; ')}.</p>}
              {errors.autoPaymentsEnabled && <p className="mt-1 text-xs text-burgundy">{errors.autoPaymentsEnabled}</p>}
            </div>
          </section>

          <section className="card space-y-4 p-4">
            <h2 className="font-display text-lg font-semibold text-ink">Statut et notes</h2>
            <label className="flex items-center justify-between gap-3">
              <span className="text-sm font-medium text-ink">Fournisseur actif</span>
              <input type="checkbox" className="h-5 w-5 accent-burgundy" checked={form.isActive} onChange={(e) => set('isActive', e.target.checked)} />
            </label>
            <p className="text-xs text-ink/45">Un fournisseur inactif n’est plus proposé sur les fiches produit et ne peut plus recevoir de paiement automatique. Il n’est jamais supprimé : l’historique des commandes le référence.</p>
            <Field label="Notes internes"><textarea className="input-field" rows={3} value={form.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
          </section>

          <div className="flex flex-wrap gap-3">
            <button className="btn-primary" onClick={() => void save()} disabled={saving}>{saving && <Loader2 size={16} className="animate-spin" />} {isNew ? 'Créer le fournisseur' : 'Enregistrer'}</button>
            {row && <button className="btn-outline" onClick={() => void toggleActive()} disabled={saving}>{row.isActive ? 'Désactiver maintenant' : 'Réactiver maintenant'}</button>}
          </div>
        </div>
      )}
    </div>
  );
}

export default function AdminSuppliers({ supplierId }: { supplierId?: string }) {
  return supplierId ? <SupplierDetail key={supplierId} supplierId={supplierId} /> : <SuppliersList />;
}
