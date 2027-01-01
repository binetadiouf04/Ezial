import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, ChevronRight, Loader2, Plus, RefreshCw, Trash2 } from 'lucide-react';
import SmartImage from '@/components/SmartImage';
import { resolveImageUrl } from '@/lib/supabaseCatalog';
import { GIFT_KINDS, GIFT_STEP_LABEL, giftError, giftPickups, giftValue, personName, type GiftDraft, type GiftKind, type GiftOrder, type GiftPerson } from '@/lib/giftOrdersCore';
import { createGift, fetchGiftOrders } from '@/lib/supabaseGifts';
import { usePro } from '../../ProContext';
import { formatDateTime, formatFCFA } from '../../data';
import GiftItemPicker from '../../components/GiftItemPicker';
import GiftPersonFields from '../../components/GiftPersonFields';

export const GIFTS_ROUTE = '/admin/colis-offerts';
const NOBODY: GiftPerson = { firstName: '', lastName: '', phone: '', address: '', notes: '' };

function NewGift({ onCreated, onCancel }: { onCreated: (id: string) => void; onCancel: () => void }) {
  const [kind, setKind] = useState<GiftKind>('collab');
  const [person, setPerson] = useState(NOBODY);
  const [items, setItems] = useState<GiftDraft[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const requestId = useRef(crypto.randomUUID());
  const create = async () => {
    const problem = giftError(person, items);
    if (problem) { setError(problem); return; }
    setBusy(true); setError('');
    const r = await createGift(requestId.current, kind, person, items);
    setBusy(false);
    if ('error' in r) setError(r.error); else onCreated(r.id);
  };
  return (
    <div className="card space-y-5 p-4 sm:p-5">
      <h2 className="text-base font-semibold text-ink">Nouveau colis</h2>
      <GiftPersonFields kind={kind} person={person} onKind={setKind} onPerson={setPerson} />
      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-ink">Articles{items.length > 0 && ` · ${formatFCFA(items.reduce((s, i) => s + i.price * i.quantity, 0))}`}</h3>
        {items.map((i) => (
          <div key={i.key} className="flex items-center gap-3 rounded-xl border border-line bg-white p-2">
            {i.photo ? <SmartImage src={resolveImageUrl(i.photo)} alt="" className="h-16 w-14 flex-shrink-0 rounded-lg object-cover" /> : <span className="h-16 w-14 flex-shrink-0 rounded-lg bg-ink/5" />}
            <div className="min-w-0 flex-1 text-sm">
              <p className="font-medium text-ink">{i.quantity > 1 && `${i.quantity} × `}{i.name}</p>
              {i.optionsText && <p className="text-ink/60">{i.optionsText}</p>}
              {i.note.trim() && <p className="font-medium text-burgundy">{i.note}</p>}
            </div>
            <button type="button" aria-label={`Enlever ${i.name}`} onClick={() => setItems((all) => all.filter((x) => x.key !== i.key))} className="flex h-11 w-11 flex-shrink-0 items-center justify-center text-ink/50 hover:text-burgundy"><Trash2 size={17} /></button>
          </div>
        ))}
        <GiftItemPicker onAdd={(d) => { setItems((all) => [...all, d]); setError(''); }} />
      </div>
      <p className="text-sm text-ink/55">Le stock est retiré à la création. Vous pourrez encore ajouter, enlever ou compléter l’adresse.</p>
      {error && <p role="alert" className="text-sm text-burgundy">{error}</p>}
      <div className="flex gap-2">
        <button type="button" disabled={busy} onClick={() => void create()} className="btn-primary min-h-[48px] flex-1">{busy ? 'Création…' : 'Créer le colis'}</button>
        <button type="button" disabled={busy} onClick={onCancel} className="btn-outline min-h-[48px]">Annuler</button>
      </div>
    </div>
  );
}

/** Collabs et jeux concours : l'admin prépare elle-même ses colis offerts (0 F, sans versement ni livreur). */
export default function AdminGifts() {
  const { navigate } = usePro();
  const [orders, setOrders] = useState<GiftOrder[] | null>(null);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [filter, setFilter] = useState<GiftKind | 'all'>('all');
  const load = useCallback(async () => {
    const list = await fetchGiftOrders();
    if (list) { setOrders(list); setError(''); } else setError('Colis non chargés. Réessayez.');
  }, []);
  useEffect(() => { void load(); }, [load]);
  const shown = (orders ?? []).filter((o) => filter === 'all' || o.kind === filter);
  const pickups = giftPickups(orders ?? []);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-semibold text-ink">Collabs et concours</h1>
        <button type="button" onClick={() => void load()} aria-label="Actualiser" className="flex h-11 w-11 items-center justify-center rounded-full border border-line bg-white text-ink/55 hover:text-ink"><RefreshCw size={15} /></button>
      </div>
      {creating ? <NewGift onCancel={() => setCreating(false)} onCreated={(id) => navigate(`${GIFTS_ROUTE}/${id}`)} />
        : <button type="button" onClick={() => setCreating(true)} className="btn-primary min-h-[48px] w-full sm:w-auto"><Plus size={16} /> Nouveau colis</button>}
      {error && <p role="alert" className="flex items-start gap-1.5 rounded-lg bg-burgundy/5 p-3 text-sm text-burgundy"><AlertCircle size={15} className="mt-0.5 flex-shrink-0" /> {error}</p>}
      {orders === null && !error && <div className="card p-10 text-center"><Loader2 size={20} className="mx-auto animate-spin text-ink/30" /></div>}
      {!creating && orders && (
        <>
          {pickups.length > 0 && (
            <details className="card p-4">
              <summary className="cursor-pointer text-sm font-semibold text-ink">À récupérer dans {pickups.length} lieu{pickups.length > 1 ? 'x' : ''}</summary>
              <ul className="mt-3 space-y-3">
                {pickups.map((p) => <li key={p.place} className="text-sm"><p className="font-semibold text-ink">{p.place}</p>{p.lines.map((l) => <p key={l} className="text-ink/65">{l}</p>)}</li>)}
              </ul>
            </details>
          )}
          <div className="flex gap-2" role="group" aria-label="Filtrer les colis">
            {[{ id: 'all' as const, label: 'Tous' }, ...GIFT_KINDS].map((k) => <button key={k.id} type="button" aria-pressed={filter === k.id} onClick={() => setFilter(k.id)} className={`chip min-h-[40px] ${filter === k.id ? 'chip-active' : ''}`}>{k.label}</button>)}
          </div>
          {shown.length === 0 && <p className="card p-6 text-center text-sm text-ink/50">Aucun colis ici.</p>}
          <ul className="space-y-3">
            {shown.map((o) => (
              <li key={o.id}>
                <button type="button" onClick={() => navigate(`${GIFTS_ROUTE}/${o.id}`)} className="card flex w-full items-center gap-3 p-4 text-left">
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2"><span className="truncate text-base font-semibold text-ink">{personName(o)}</span>
                      <span className={`flex-shrink-0 rounded-full border px-2.5 py-1 text-xs font-medium ${o.step === 'cancelled' ? 'border-line bg-ink/5 text-ink/50' : o.step === 'delivered' || o.step === 'picked_up' ? 'border-green-100 bg-green-50 text-green-700' : 'border-amber-100 bg-amber-50 text-amber-800'}`}>{GIFT_STEP_LABEL[o.step] ?? o.step}</span></span>
                    <span className="mt-1 block text-sm text-ink/60">{o.kind === 'contest' ? 'Jeu concours' : 'Collab'} · {o.items.length} article{o.items.length > 1 ? 's' : ''} · {formatFCFA(giftValue(o.items))}</span>
                    <span className="block text-xs text-ink/45">{o.number} · {formatDateTime(o.createdAt)}</span>
                    {!o.address && o.step !== 'cancelled' && <span className="mt-1 block text-sm font-medium text-burgundy">Adresse à compléter</span>}
                  </span>
                  <ChevronRight size={18} className="flex-shrink-0 text-ink/25" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
