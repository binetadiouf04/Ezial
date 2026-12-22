import { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2, ArrowUp, ArrowDown, Pencil, Loader2, ImagePlus } from 'lucide-react';
import SmartImage from '@/components/SmartImage';
import {
  fetchAllHeroSlidesForAdmin, createHeroSlide, updateHeroSlide, deleteHeroSlide, uploadSiteContentImage, resolveSiteContentUrl,
  type HeroSlideRow, type HeroSlideInput,
} from '@/lib/supabaseHomeContent';
import { fetchActiveCollections } from '@/lib/supabaseCollections';
import { cropImageToFormat, isTooSmallForFormat } from '@/utils/imageCrop';
import ConfirmDialog from '../../components/blog/ConfirmDialog';

// Bannières de l'accueil : une photo par format (téléphone, iPad, ordinateur). L'administratrice choisit n'importe quelle
// photo : le site la recadre au format exact et la réduit avant l'envoi. Sans photo iPad/ordinateur, celle du téléphone sert.
const FORMATS = [
  { key: 'imageUrl', label: 'Téléphone', hint: '750 × 600', w: 750, h: 600 },
  { key: 'imageUrlTablet', label: 'iPad', hint: '1024 × 520', w: 1024, h: 520 },
  { key: 'imageUrlDesktop', label: 'Ordinateur', hint: '1600 × 600', w: 1600, h: 600 },
] as const;
type FormatKey = (typeof FORMATS)[number]['key'];

const BASE_LINKS: { label: string; route: string }[] = [
  { label: 'Vêtements femme', route: '/categorie/vetements/femme' }, { label: 'Vêtements homme', route: '/categorie/vetements/homme' },
  { label: 'Chaussures', route: '/categorie/chaussures' }, { label: 'Sacs & maroquinerie', route: '/categorie/sacs' },
  { label: 'Beauté', route: '/categorie/beaute' }, { label: 'Parfums', route: '/categorie/parfums' },
  { label: 'Bijoux & accessoires', route: '/categorie/bijoux' }, { label: 'Pyjamas & lingerie', route: '/categorie/lingerie' },
  { label: 'Promotions', route: '/promos' }, { label: 'Tendances', route: '/tendances' },
  { label: 'Livraison', route: '/info/livraison' }, { label: 'Page d’accueil', route: '/' },
];
const CUSTOM = '__custom';

interface Draft { id: string | null; title: string; link: string; imageUrl: string; imageUrlTablet: string; imageUrlDesktop: string; isActive: boolean; sortOrder: number }

function rowToInput(r: HeroSlideRow, patch: Partial<HeroSlideInput> = {}): HeroSlideInput {
  return {
    imageUrl: r.image_url, imageUrlTablet: r.image_url_tablet ?? null, imageUrlDesktop: r.image_url_desktop ?? null,
    title: r.title, subtitle: r.subtitle ?? '', ctaLabel: r.cta_label, ctaLink: r.cta_link, sortOrder: r.sort_order, isActive: r.is_active, ...patch,
  };
}

export default function AdminHeroBanners() {
  const [rows, setRows] = useState<HeroSlideRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [uploading, setUploading] = useState<FormatKey | null>(null);
  const [notices, setNotices] = useState<Partial<Record<FormatKey, string>>>({});
  const [links, setLinks] = useState(BASE_LINKS);
  const [confirmDelete, setConfirmDelete] = useState<HeroSlideRow | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetchAllHeroSlidesForAdmin();
    setRows(res.rows);
    setError(res.error ? 'Impossible de charger les bannières.' : '');
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    void fetchActiveCollections().then((list) => setLinks([...BASE_LINKS, ...list.map((c) => ({ label: `Collection : ${c.title}`, route: `/collection/${c.slug}` }))]));
  }, []);

  const choose = async (key: FormatKey, file: File | undefined) => {
    if (!draft || !file) return;
    const fmt = FORMATS.find((f) => f.key === key)!;
    setUploading(key); setError(''); setNotices((n) => ({ ...n, [key]: '' }));
    const cropped = await cropImageToFormat(file, fmt.w, fmt.h);
    if ('error' in cropped) { setError(cropped.error); setUploading(null); return; }
    const up = await uploadSiteContentImage(cropped.file, 'hero');
    setUploading(null);
    if ('error' in up) { setError(up.error); return; }
    setDraft((d) => (d ? { ...d, [key]: up.url } : d));
    if (isTooSmallForFormat(cropped.srcW, fmt.w)) setNotices((n) => ({ ...n, [key]: 'Photo un peu petite pour ce format : elle peut paraître floue. Une plus grande photo sera plus nette.' }));
  };

  const save = async () => {
    if (!draft) return;
    if (!draft.imageUrl) { setError('Ajoutez au moins la photo « Téléphone ».'); return; }
    if (draft.title.trim().length < 3) { setError('Ajoutez une courte description de la bannière.'); return; }
    if (!draft.link.trim().startsWith('/')) { setError('Choisissez où mène la bannière.'); return; }
    setBusy(true); setError('');
    const input: HeroSlideInput = {
      imageUrl: draft.imageUrl, imageUrlTablet: draft.imageUrlTablet || null, imageUrlDesktop: draft.imageUrlDesktop || null,
      title: draft.title.trim(), subtitle: '', ctaLabel: 'Découvrir', ctaLink: draft.link.trim(), sortOrder: draft.sortOrder, isActive: draft.isActive,
    };
    const res = draft.id ? await updateHeroSlide(draft.id, input) : await createHeroSlide(input);
    setBusy(false);
    if (res.error) { setError('Enregistrement impossible. Réessayez.'); return; }
    setDraft(null); setNotices({});
    await load();
  };

  const patchRow = async (r: HeroSlideRow, patch: Partial<HeroSlideInput>) => {
    setBusy(true); setError('');
    const res = await updateHeroSlide(r.id, rowToInput(r, patch));
    if (res.error) setError('Modification impossible. Réessayez.'); else await load();
    setBusy(false);
  };

  const move = async (index: number, delta: -1 | 1) => {
    const a = rows[index]; const b = rows[index + delta];
    if (!a || !b) return;
    setBusy(true); setError('');
    const [r1, r2] = await Promise.all([
      updateHeroSlide(a.id, rowToInput(a, { sortOrder: b.sort_order === a.sort_order ? b.sort_order + delta : b.sort_order })),
      updateHeroSlide(b.id, rowToInput(b, { sortOrder: a.sort_order })),
    ]);
    if (r1.error || r2.error) setError('Changement d’ordre impossible. Réessayez.'); else await load();
    setBusy(false);
  };

  const remove = async () => {
    if (!confirmDelete) return;
    setBusy(true);
    const res = await deleteHeroSlide(confirmDelete.id);
    setBusy(false); setConfirmDelete(null);
    if (res.error) setError('Suppression impossible. Réessayez.'); else await load();
  };

  if (draft) {
    const known = links.some((l) => l.route === draft.link);
    const selectValue = !draft.link ? '' : known ? draft.link : CUSTOM;
    return (
      <div className="space-y-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-xl font-semibold text-ink">{draft.id ? 'Modifier la bannière' : 'Nouvelle bannière'}</h2>
          <button onClick={() => { setDraft(null); setError(''); setNotices({}); }} className="text-sm text-ink/55 hover:text-ink">Annuler</button>
        </div>
        {error && <p className="rounded-lg bg-burgundy/5 px-4 py-3 text-sm text-burgundy">{error}</p>}
        <div className="card space-y-4 p-5">
          <label className="block">
            <span className="text-xs font-medium text-ink/60">Description de la bannière (lue par Google et les lecteurs d’écran)</span>
            <input className="input-field mt-1 w-full" maxLength={140} placeholder="Ex. Collection Korité : les plus belles tenues" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
          </label>
          <label className="block">
            <span className="text-xs font-medium text-ink/60">Où mène la bannière ?</span>
            <select className="input-field mt-1 w-full" value={selectValue} onChange={(e) => setDraft({ ...draft, link: e.target.value === CUSTOM ? '/' : e.target.value })}>
              <option value="" disabled>Choisir…</option>
              {links.map((l) => <option key={l.route} value={l.route}>{l.label}</option>)}
              <option value={CUSTOM}>Autre adresse du site…</option>
            </select>
            {selectValue === CUSTOM && <input className="input-field mt-2 w-full" placeholder="/categorie/bijoux/colliers" value={draft.link} onChange={(e) => setDraft({ ...draft, link: e.target.value })} />}
          </label>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {FORMATS.map((f) => {
            const url = draft[f.key];
            return (
              <div key={f.key} className="card space-y-3 p-4">
                <div>
                  <p className="text-sm font-semibold text-ink">{f.label}{f.key === 'imageUrl' ? ' *' : ''}</p>
                  <p className="text-xs text-ink/45">{f.hint}{f.key !== 'imageUrl' ? ' · facultatif' : ''}</p>
                </div>
                <div className="relative overflow-hidden rounded-lg bg-cream" style={{ aspectRatio: `${f.w} / ${f.h}` }}>
                  {url ? <SmartImage src={resolveSiteContentUrl(url)} alt="" className="h-full w-full object-cover" /> : <div className="flex h-full w-full items-center justify-center text-ink/25"><ImagePlus size={28} /></div>}
                  {uploading === f.key && <div className="absolute inset-0 flex items-center justify-center bg-white/70"><Loader2 className="animate-spin text-burgundy" /></div>}
                </div>
                <label className="btn-outline block cursor-pointer text-center text-xs">
                  {url ? 'Changer la photo' : 'Choisir une photo'}
                  <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={uploading !== null} onChange={(e) => { void choose(f.key, e.target.files?.[0]); e.target.value = ''; }} />
                </label>
                {url && f.key !== 'imageUrl' && <button onClick={() => setDraft({ ...draft, [f.key]: '' })} className="w-full text-xs text-ink/45 hover:text-burgundy">Retirer (utiliser la photo téléphone)</button>}
                {notices[f.key] && <p className="text-xs text-amber-700">{notices[f.key]}</p>}
              </div>
            );
          })}
        </div>
        <p className="text-xs text-ink/50">Choisissez n’importe quelle photo : elle est recadrée automatiquement au bon format (centrée) et réduite. Si le recadrage coupe un élément important, choisissez une photo déjà dans les proportions.</p>
        <label className="flex items-center gap-2 text-sm text-ink"><input type="checkbox" checked={draft.isActive} onChange={(e) => setDraft({ ...draft, isActive: e.target.checked })} /> Afficher cette bannière sur l’accueil</label>
        <div className="flex gap-3">
          <button onClick={() => { setDraft(null); setError(''); setNotices({}); }} className="btn-outline flex-1">Annuler</button>
          <button onClick={() => void save()} disabled={busy || uploading !== null} className="btn-primary flex flex-1 items-center justify-center gap-2 disabled:opacity-50">{busy && <Loader2 size={16} className="animate-spin" />} Enregistrer</button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h2 className="font-display text-xl font-semibold text-ink">Bannières de l’accueil</h2>
          <p className="mt-1 text-sm text-ink/55">Le grand bandeau en haut de l’accueil. Une photo par format : téléphone, iPad, ordinateur.</p>
        </div>
        <button onClick={() => { setDraft({ id: null, title: '', link: '', imageUrl: '', imageUrlTablet: '', imageUrlDesktop: '', isActive: true, sortOrder: (rows.length > 0 ? rows[rows.length - 1].sort_order : -1) + 1 }); setError(''); }} className="btn-primary flex items-center gap-2"><Plus size={16} /> Nouvelle bannière</button>
      </div>
      {error && <p className="rounded-lg bg-burgundy/5 px-4 py-3 text-sm text-burgundy">{error}</p>}
      <div className="card divide-y divide-line">
        {loading ? <p className="p-8 text-center text-sm text-ink/50">Chargement…</p>
          : rows.length === 0 ? <p className="p-8 text-center text-sm text-ink/55">Aucune bannière : l’accueil affiche les bannières d’origine.</p>
          : rows.map((r, i) => (
            <div key={r.id} className="flex flex-wrap items-center gap-3 p-4">
              <div className="h-14 w-32 flex-shrink-0 overflow-hidden rounded-lg bg-cream">
                <SmartImage src={resolveSiteContentUrl(r.image_url_desktop || r.image_url)} alt="" className="h-full w-full object-cover" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="line-clamp-2 text-sm font-medium text-ink">{r.title}</p>
                <p className="text-xs text-ink/45">Mène vers {r.cta_link}</p>
              </div>
              <button role="switch" aria-checked={r.is_active} disabled={busy} onClick={() => void patchRow(r, { isActive: !r.is_active })}
                className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium disabled:opacity-50 ${r.is_active ? 'border-green-600/30 bg-green-50 text-green-700' : 'border-line text-ink/55'}`}>
                <span className={`h-2.5 w-2.5 rounded-full ${r.is_active ? 'bg-green-600' : 'bg-ink/25'}`} /> {r.is_active ? 'Affichée' : 'Masquée'}
              </button>
              <button aria-label="Monter" disabled={busy || i === 0} onClick={() => void move(i, -1)} className="rounded p-1.5 text-ink/50 hover:bg-cream disabled:opacity-25"><ArrowUp size={16} /></button>
              <button aria-label="Descendre" disabled={busy || i === rows.length - 1} onClick={() => void move(i, 1)} className="rounded p-1.5 text-ink/50 hover:bg-cream disabled:opacity-25"><ArrowDown size={16} /></button>
              <button title="Modifier" onClick={() => { setDraft({ id: r.id, title: r.title, link: r.cta_link, imageUrl: r.image_url, imageUrlTablet: r.image_url_tablet ?? '', imageUrlDesktop: r.image_url_desktop ?? '', isActive: r.is_active, sortOrder: r.sort_order }); setError(''); }} className="rounded-lg p-2 text-ink/45 hover:bg-cream hover:text-ink"><Pencil size={16} /></button>
              <button title="Supprimer" onClick={() => setConfirmDelete(r)} className="rounded-lg p-2 text-ink/45 hover:bg-burgundy/5 hover:text-burgundy"><Trash2 size={16} /></button>
            </div>
          ))}
      </div>
      {rows.length > 0 && rows.every((r) => !r.is_active) && <p className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800">Toutes les bannières sont masquées : l’accueil affiche les bannières d’origine.</p>}
      {confirmDelete && <ConfirmDialog title="Supprimer cette bannière ?" message={`« ${confirmDelete.title} » sera supprimée de l’accueil.`} confirmLabel="Supprimer" danger busy={busy} onConfirm={() => void remove()} onCancel={() => setConfirmDelete(null)} />}
    </div>
  );
}
