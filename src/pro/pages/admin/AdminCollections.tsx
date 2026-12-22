import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Search, Trash2, ArrowUp, ArrowDown, X, Loader2, ExternalLink, Pencil, Package } from 'lucide-react';
import { useApp } from '@/store/AppContext';
import SmartImage from '@/components/SmartImage';
import { formatFCFA } from '../../data';
import { getShop } from '@/data/shops';
import { collectionSlugFromTitle, moveItem } from '@/lib/collectionCore';
import {
  fetchAdminCollections, saveCollection, setCollectionActive, deleteCollection, type AdminCollection,
} from '@/lib/supabaseCollections';
import ConfirmDialog from '../../components/blog/ConfirmDialog';

// Collections d'événements (Korité, Tabaski…) : l'administratrice crée une collection, choisit ses produits et l'active ;
// active, elle s'affiche tout en haut de l'accueil et sur sa propre page. Désactivée, elle disparaît sans rien perdre.
type Draft = { id: string | null; title: string; subtitle: string; slug: string; productIds: string[] };
const emptyDraft: Draft = { id: null, title: '', subtitle: '', slug: '', productIds: [] };

export default function AdminCollections() {
  const { catalogProducts } = useApp();
  const [items, setItems] = useState<AdminCollection[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<AdminCollection | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetchAdminCollections();
    setItems(res.items);
    setError(res.error ?? '');
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const byId = useMemo(() => new Map(catalogProducts.map((p) => [p.id, p])), [catalogProducts]);
  const results = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!draft || q.length < 2) return [];
    const taken = new Set(draft.productIds);
    return catalogProducts
      .filter((p) => !taken.has(p.id) && (p.name.toLowerCase().includes(q) || p.reference.toLowerCase().includes(q)))
      .slice(0, 12);
  }, [catalogProducts, draft, search]);

  const toggle = async (c: AdminCollection) => {
    setBusy(true); setError('');
    const res = await setCollectionActive(c.id, !c.active);
    if (res.error) setError(res.error); else await load();
    setBusy(false);
  };

  const save = async () => {
    if (!draft) return;
    if (draft.title.trim().length < 2) { setError('Donnez un titre à la collection.'); return; }
    setBusy(true); setError('');
    const res = await saveCollection({ ...draft, title: draft.title.trim(), slug: draft.slug || collectionSlugFromTitle(draft.title) });
    if (res.error) { setError(res.error); setBusy(false); return; }
    setDraft(null); setSearch('');
    await load();
    setBusy(false);
  };

  const remove = async () => {
    if (!confirmDelete) return;
    setBusy(true);
    const res = await deleteCollection(confirmDelete.id);
    setBusy(false);
    setConfirmDelete(null);
    if (res.error) setError(res.error); else await load();
  };

  if (draft) {
    return (
      <div className="space-y-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-xl font-semibold text-ink">{draft.id ? 'Modifier la collection' : 'Nouvelle collection'}</h2>
          <button onClick={() => { setDraft(null); setSearch(''); setError(''); }} className="text-sm text-ink/55 hover:text-ink">Annuler</button>
        </div>
        {error && <p className="rounded-lg bg-burgundy/5 px-4 py-3 text-sm text-burgundy">{error}</p>}
        <div className="card space-y-4 p-5">
          <label className="block">
            <span className="text-xs font-medium text-ink/60">Titre (affiché sur l’accueil)</span>
            <input className="input-field mt-1 w-full" maxLength={80} placeholder="Ex. Collection Korité" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
          </label>
          <label className="block">
            <span className="text-xs font-medium text-ink/60">Sous-titre (facultatif)</span>
            <input className="input-field mt-1 w-full" maxLength={160} placeholder="Ex. Nos plus belles tenues pour la fête" value={draft.subtitle} onChange={(e) => setDraft({ ...draft, subtitle: e.target.value })} />
          </label>
          {!draft.id && draft.title.trim().length >= 2 && (
            <p className="text-xs text-ink/45">Adresse de la page : /collection/{collectionSlugFromTitle(draft.title)}</p>
          )}
        </div>

        <div className="card space-y-4 p-5">
          <h3 className="text-sm font-semibold text-ink">Produits de la collection ({draft.productIds.length})</h3>
          {draft.productIds.length === 0 && <p className="text-sm text-ink/50">Aucun produit pour l’instant. Cherchez un produit ci-dessous pour l’ajouter.</p>}
          <ul className="divide-y divide-line">
            {draft.productIds.map((id, i) => {
              const p = byId.get(id);
              return (
                <li key={id} className="flex items-center gap-3 py-2.5">
                  <div className="h-12 w-10 flex-shrink-0 overflow-hidden rounded bg-cream">
                    {p ? <SmartImage src={p.thumbnailUrl || p.images[0]} alt="" className="h-full w-full object-cover" /> : <div className="flex h-full w-full items-center justify-center text-ink/20"><Package size={16} /></div>}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-1 text-sm font-medium text-ink">{p ? p.name : 'Produit indisponible (retiré de la vente)'}</p>
                    {p && <p className="text-xs text-ink/45">{p.reference} · {getShop(p.shopId)?.name ?? ''} · {formatFCFA(p.price)}</p>}
                  </div>
                  <button aria-label="Monter" disabled={i === 0} onClick={() => setDraft({ ...draft, productIds: moveItem(draft.productIds, i, -1) })} className="rounded p-1.5 text-ink/50 hover:bg-cream disabled:opacity-25"><ArrowUp size={16} /></button>
                  <button aria-label="Descendre" disabled={i === draft.productIds.length - 1} onClick={() => setDraft({ ...draft, productIds: moveItem(draft.productIds, i, 1) })} className="rounded p-1.5 text-ink/50 hover:bg-cream disabled:opacity-25"><ArrowDown size={16} /></button>
                  <button aria-label="Retirer" onClick={() => setDraft({ ...draft, productIds: draft.productIds.filter((x) => x !== id) })} className="rounded p-1.5 text-ink/50 hover:bg-burgundy/5 hover:text-burgundy"><X size={16} /></button>
                </li>
              );
            })}
          </ul>
          <div>
            <div className="relative">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink/35" />
              <input className="input-field w-full pl-9" placeholder="Chercher un produit (nom ou référence)…" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            {search.trim().length >= 2 && results.length === 0 && <p className="mt-2 text-sm text-ink/50">Aucun produit trouvé.</p>}
            {results.length > 0 && (
              <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
                {results.map((p) => (
                  <li key={p.id} className="flex items-center gap-3 p-2.5">
                    <div className="h-12 w-10 flex-shrink-0 overflow-hidden rounded bg-cream"><SmartImage src={p.thumbnailUrl || p.images[0]} alt="" className="h-full w-full object-cover" /></div>
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-1 text-sm font-medium text-ink">{p.name}</p>
                      <p className="text-xs text-ink/45">{p.reference} · {getShop(p.shopId)?.name ?? ''} · {formatFCFA(p.price)}</p>
                    </div>
                    <button onClick={() => { if (draft.productIds.length >= 60) { setError('Une collection contient 60 produits au maximum.'); return; } setDraft({ ...draft, productIds: [...draft.productIds, p.id] }); }} className="flex items-center gap-1 rounded-full border border-burgundy/30 px-3 py-1.5 text-xs font-medium text-burgundy hover:bg-burgundy/5"><Plus size={14} /> Ajouter</button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        <div className="flex gap-3">
          <button onClick={() => { setDraft(null); setSearch(''); setError(''); }} className="btn-outline flex-1">Annuler</button>
          <button onClick={() => void save()} disabled={busy} className="btn-primary flex flex-1 items-center justify-center gap-2 disabled:opacity-50">{busy && <Loader2 size={16} className="animate-spin" />} Enregistrer</button>
        </div>
        <p className="text-xs text-ink/45">Une fois enregistrée, la collection reste cachée tant que vous ne l’activez pas depuis la liste.</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h2 className="font-display text-xl font-semibold text-ink">Collections d’événements</h2>
          <p className="mt-1 text-sm text-ink/55">Korité, Tabaski, fêtes… Une collection active apparaît tout en haut de l’accueil.</p>
        </div>
        <button onClick={() => { setDraft(emptyDraft); setError(''); }} className="btn-primary flex items-center gap-2"><Plus size={16} /> Nouvelle collection</button>
      </div>
      {error && <p className="rounded-lg bg-burgundy/5 px-4 py-3 text-sm text-burgundy">{error}</p>}
      <div className="card divide-y divide-line">
        {loading ? (
          <p className="p-8 text-center text-sm text-ink/50">Chargement…</p>
        ) : items.length === 0 ? (
          <p className="p-8 text-center text-sm text-ink/55">Aucune collection pour l’instant.</p>
        ) : items.map((c) => (
          <div key={c.id} className="flex flex-wrap items-center gap-3 p-4">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-ink">{c.title}</p>
              <p className="text-xs text-ink/45">{c.productIds.length} produit{c.productIds.length > 1 ? 's' : ''}{c.subtitle ? ` · ${c.subtitle}` : ''}</p>
            </div>
            <button
              role="switch" aria-checked={c.active} aria-label={c.active ? 'Désactiver la collection' : 'Activer la collection'}
              disabled={busy} onClick={() => void toggle(c)}
              className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${c.active ? 'border-green-600/30 bg-green-50 text-green-700' : 'border-line text-ink/55'}`}
            >
              <span className={`h-2.5 w-2.5 rounded-full ${c.active ? 'bg-green-600' : 'bg-ink/25'}`} /> {c.active ? 'Active' : 'Désactivée'}
            </button>
            <a href={`/collection/${c.slug}`} target="_blank" rel="noreferrer" title="Voir la page" className="rounded-lg p-2 text-ink/45 hover:bg-cream hover:text-ink"><ExternalLink size={16} /></a>
            <button title="Modifier" onClick={() => { setDraft({ id: c.id, title: c.title, subtitle: c.subtitle ?? '', slug: c.slug, productIds: c.productIds }); setError(''); }} className="rounded-lg p-2 text-ink/45 hover:bg-cream hover:text-ink"><Pencil size={16} /></button>
            <button title="Supprimer" onClick={() => setConfirmDelete(c)} className="rounded-lg p-2 text-ink/45 hover:bg-burgundy/5 hover:text-burgundy"><Trash2 size={16} /></button>
          </div>
        ))}
      </div>
      {confirmDelete && (
        <ConfirmDialog
          title="Supprimer cette collection ?" message={`« ${confirmDelete.title} » sera supprimée. Les produits ne sont pas touchés.`}
          confirmLabel="Supprimer" danger busy={busy} onConfirm={() => void remove()} onCancel={() => setConfirmDelete(null)}
        />
      )}
    </div>
  );
}
