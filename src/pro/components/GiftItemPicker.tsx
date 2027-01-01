import { useEffect, useState } from 'react';
import { Camera, Loader2, Minus, Plus, Search } from 'lucide-react';
import SmartImage from '@/components/SmartImage';
import { resolveImageUrl } from '@/lib/supabaseCatalog';
import { giftPhoto, optionsText, suggestedNote, type GiftDraft, type GiftProduct } from '@/lib/giftOrdersCore';
import { searchGiftProducts, uploadGiftPhoto } from '@/lib/supabaseGifts';
import { formatFCFA } from '../data';

const Quantity = ({ value, onChange }: { value: number; onChange: (n: number) => void }) => (
  <div className="flex items-center gap-3">
    <span className="text-sm text-ink/60">Quantité</span>
    <button type="button" aria-label="Moins" disabled={value <= 1} onClick={() => onChange(value - 1)} className="flex h-11 w-11 items-center justify-center rounded-full border border-line disabled:opacity-40"><Minus size={16} /></button>
    <span className="min-w-[1.5rem] text-center text-base font-semibold text-ink">{value}</span>
    <button type="button" aria-label="Plus" disabled={value >= 20} onClick={() => onChange(value + 1)} className="flex h-11 w-11 items-center justify-center rounded-full border border-line disabled:opacity-40"><Plus size={16} /></button>
  </div>
);

function ProductChoice({ product, onAdd, onClose }: { product: GiftProduct; onAdd: (d: GiftDraft) => void; onClose: () => void }) {
  const [variantId, setVariantId] = useState(product.variants.length === 1 ? product.variants[0].id : '');
  const [quantity, setQuantity] = useState(1);
  const [note, setNote] = useState(suggestedNote(product.name));
  const [owned, setOwned] = useState(false);
  const variant = product.variants.find((v) => v.id === variantId);
  const short = variant !== undefined && variant.stock < quantity;
  const photo = giftPhoto(product, variant);
  return (
    <div className="space-y-3 rounded-xl border border-burgundy/30 bg-cream/60 p-3">
      <div className="flex gap-3">
        {photo && <SmartImage src={resolveImageUrl(photo)} alt={product.name} className="h-24 w-20 flex-shrink-0 rounded-lg object-cover" />}
        <div className="min-w-0"><p className="text-sm font-semibold text-ink">{product.name}</p><p className="text-sm text-ink/55">{product.shop}</p></div>
      </div>
      {product.variants.length > 1 && (
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Taille ou couleur">
          {product.variants.map((v) => (
            <button key={v.id} type="button" role="radio" aria-checked={v.id === variantId} onClick={() => { setVariantId(v.id); setOwned(false); }}
              className={`min-h-[44px] rounded-full border px-4 text-sm ${v.id === variantId ? 'border-burgundy bg-burgundy text-white' : v.stock > 0 ? 'border-line bg-white text-ink' : 'border-line bg-white text-ink/40'}`}>
              {optionsText(v.options) || 'Taille standard'} · {v.stock > 0 ? v.stock : 'épuisé'}
            </button>
          ))}
        </div>
      )}
      <Quantity value={quantity} onChange={setQuantity} />
      <label className="block text-sm text-ink/60">Note pour préparer le colis (facultatif)
        <input className="input-field mt-1" maxLength={120} placeholder="Ex. 1 seule, pas les 2 du lot" value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {short && (
        <label className="flex min-h-[44px] items-center gap-3 rounded-lg bg-white p-3 text-sm text-ink">
          <input type="checkbox" className="h-5 w-5 flex-shrink-0 accent-burgundy" checked={owned} onChange={(e) => setOwned(e.target.checked)} />
          <span>{variant.stock > 0 ? `Il en reste ${variant.stock} sur le site.` : 'Épuisé sur le site.'} Je l’ai déjà avec moi.</span>
        </label>
      )}
      <div className="flex gap-2">
        <button type="button" disabled={!variant || (short && !owned)} className="btn-primary min-h-[48px] flex-1"
          onClick={() => { if (variant) onAdd({ key: crypto.randomUUID(), variantId: variant.id, name: product.name, photo, optionsText: optionsText(variant.options), quantity, note, owned: short && owned, price: product.price }); }}>
          {variant ? 'Ajouter au colis' : 'Choisissez d’abord'}
        </button>
        <button type="button" onClick={onClose} className="btn-outline min-h-[48px]">Retour</button>
      </div>
    </div>
  );
}

function OffSiteItem({ onAdd, onClose }: { onAdd: (d: GiftDraft) => void; onClose: () => void }) {
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [photo, setPhoto] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true); setError('');
    const r = await uploadGiftPhoto(file);
    setBusy(false);
    if ('error' in r) setError(r.error); else setPhoto(r.path);
  };
  return (
    <div className="space-y-3 rounded-xl border border-burgundy/30 bg-cream/60 p-3">
      <label className="block text-sm text-ink/60">Nom de l’article<input className="input-field mt-1" maxLength={120} placeholder="Ex. Crayon vert doré" value={name} onChange={(e) => setName(e.target.value)} /></label>
      <div className="flex items-center gap-3">
        {photo && <SmartImage src={resolveImageUrl(photo)} alt="" className="h-24 w-20 flex-shrink-0 rounded-lg object-cover" />}
        <label className="btn-outline min-h-[44px] cursor-pointer">
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Camera size={16} />} {photo ? 'Changer la photo' : 'Ajouter une photo'}
          <input type="file" accept="image/*" className="sr-only" disabled={busy} onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
      </div>
      <Quantity value={quantity} onChange={setQuantity} />
      <label className="block text-sm text-ink/60">Note pour préparer le colis (facultatif)<input className="input-field mt-1" maxLength={120} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      {error && <p role="alert" className="text-sm text-burgundy">{error}</p>}
      <div className="flex gap-2">
        <button type="button" disabled={!name.trim() || busy} className="btn-primary min-h-[48px] flex-1"
          onClick={() => onAdd({ key: crypto.randomUUID(), variantId: '', name: name.trim(), photo, optionsText: '', quantity, note, owned: false, price: 0 })}>Ajouter au colis</button>
        <button type="button" onClick={onClose} className="btn-outline min-h-[48px]">Retour</button>
      </div>
    </div>
  );
}

/** Chercher un article du site, ou en écrire un qui n'y est pas. */
export default function GiftItemPicker({ onAdd }: { onAdd: (d: GiftDraft) => void }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GiftProduct[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [chosen, setChosen] = useState<GiftProduct | null>(null);
  const [offSite, setOffSite] = useState(false);

  useEffect(() => {
    const q = query.trim();
    setError('');
    if (q.length < 2) { setResults(null); setLoading(false); return; }
    let cancelled = false;
    setLoading(true);
    const timer = window.setTimeout(() => {
      void searchGiftProducts(q).then((list) => {
        if (cancelled) return;
        setLoading(false);
        if (list) setResults(list); else { setResults(null); setError('Recherche impossible. Réessayez.'); }
      });
    }, 350);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [query]);

  const add = (d: GiftDraft) => { setChosen(null); setOffSite(false); setQuery(''); onAdd(d); };
  if (chosen) return <ProductChoice key={chosen.id} product={chosen} onAdd={add} onClose={() => setChosen(null)} />;
  if (offSite) return <OffSiteItem onAdd={add} onClose={() => setOffSite(false)} />;
  return (
    <div className="space-y-2">
      <div className="relative">
        <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink/40" aria-hidden="true" />
        <input type="search" className="input-field pl-9" aria-label="Chercher un article" placeholder="Chercher un article, une référence…" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      {loading && <p className="flex items-center gap-2 text-sm text-ink/50"><Loader2 size={15} className="animate-spin" /> Recherche…</p>}
      {error && <p role="alert" className="text-sm text-burgundy">{error}</p>}
      {!loading && results?.length === 0 && <p className="text-sm text-ink/50">Aucun article trouvé.</p>}
      {results && results.length > 0 && (
        <ul className="max-h-96 space-y-2 overflow-y-auto">
          {results.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => setChosen(p)} className="flex w-full items-center gap-3 rounded-xl border border-line bg-white p-2 text-left">
                {p.photos[0] ? <SmartImage src={resolveImageUrl(p.photos[0].path)} alt="" className="h-16 w-14 flex-shrink-0 rounded-lg object-cover" /> : <span className="h-16 w-14 flex-shrink-0 rounded-lg bg-ink/5" />}
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-ink">{p.name}</span>
                  <span className="block text-sm text-ink/55">{formatFCFA(p.price)} · {p.stock > 0 ? `${p.stock} en stock` : 'épuisé'}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" onClick={() => setOffSite(true)} className="min-h-[44px] text-sm font-medium text-burgundy underline">Article pas sur le site</button>
    </div>
  );
}
