import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Gift, Loader2, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { formatDateTime, formatFCFA } from '../../data';
import { bonusInputError } from '@/lib/driverWalletCore';
import {
  MAX_PICKUP_ITEMS, MAX_PICKUP_STOPS, PICKUP_STATUS_LABEL, emptyStop, pickupError, placeKey, suggestedStops,
  type Pickup, type PickupPlace, type PickupStatus, type PickupStopDraft,
} from '@/lib/pickupCore';
import { closePickup, createPickup, fetchAdminPickups, fetchPickupPlaces } from '@/lib/supabasePickups';
import { fetchAdminDrivers, giveDriverBonus, type AdminDriverSummary } from '@/lib/supabaseAdminDrivers';

const STATUS_STYLE: Record<PickupStatus, string> = {
  available: 'bg-amber-50 text-amber-800 border-amber-100',
  accepted: 'bg-violet-50 text-violet-700 border-violet-100',
  deposited: 'bg-green-50 text-green-700 border-green-100',
  cancelled: 'bg-ink/5 text-ink/55 border-line',
};

function PickupForm({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const [places, setPlaces] = useState<PickupPlace[] | null>(null);
  const [drivers, setDrivers] = useState<AdminDriverSummary[]>([]);
  const [driverId, setDriverId] = useState('');
  const [note, setNote] = useState('');
  const [stops, setStops] = useState<PickupStopDraft[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const requestId = useRef(crypto.randomUUID());

  useEffect(() => {
    let cancelled = false;
    void Promise.all([fetchPickupPlaces(), fetchAdminDrivers()]).then(([list, people]) => {
      if (cancelled) return;
      const found = list ? suggestedStops(list) : [];
      if (!list) setError('Lieux non chargés. Fermez et réessayez.');
      setPlaces(list ?? []);
      setStops(found.length > 0 ? found : [emptyStop()]);
      setDrivers(people.filter((d) => !d.isSuspended));
    });
    return () => { cancelled = true; };
  }, []);

  const change = (i: number, patch: Partial<PickupStopDraft>) => setStops((all) => all.map((s, k) => (k === i ? { ...s, ...patch } : s)));
  const choosePlace = (i: number, key: string) => {
    const todo = places?.find((p) => placeKey(p) === key)?.todo ?? '';
    change(i, { place: key, ...(stops[i].items.trim() ? {} : { items: todo.slice(0, MAX_PICKUP_ITEMS) }) });
  };
  const send = async () => {
    const problem = pickupError(stops);
    if (problem) { setError(problem); return; }
    setBusy(true); setError('');
    const failed = await createPickup(requestId.current, driverId || null, note, stops);
    setBusy(false);
    if (failed) setError(failed); else onDone();
  };

  if (!places) return <div className="card p-8 text-center"><Loader2 size={20} className="mx-auto animate-spin text-ink/30" /></div>;
  return (
    <form className="card space-y-4 p-4 sm:p-5" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <h2 className="text-base font-semibold text-ink">Nouveau pick up</h2>
      {stops.map((s, i) => (
        <fieldset key={i} className="space-y-2 rounded-xl border border-line p-3">
          <legend className="px-1 text-sm font-semibold text-ink">Arrêt {i + 1}</legend>
          <div className="flex gap-2">
            <select className="input-field min-w-0 flex-1" aria-label={`Lieu de l’arrêt ${i + 1}`} value={s.place} onChange={(e) => choosePlace(i, e.target.value)}>
              <option value="">Choisir le lieu</option>
              <optgroup label="Fournisseurs">{places.filter((p) => p.kind === 'supplier').map((p) => <option key={p.id} value={placeKey(p)}>{p.name}</option>)}</optgroup>
              <optgroup label="Boutiques">{places.filter((p) => p.kind === 'shop').map((p) => <option key={p.id} value={placeKey(p)}>{p.name}</option>)}</optgroup>
              <option value="other">Autre adresse</option>
            </select>
            {stops.length > 1 && <button type="button" aria-label={`Enlever l’arrêt ${i + 1}`} onClick={() => setStops((all) => all.filter((_, k) => k !== i))} className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-lg border border-line text-ink/50 hover:text-burgundy"><Trash2 size={16} /></button>}
          </div>
          {s.place === 'other' && (
            <>
              <input className="input-field" aria-label="Nom du lieu" placeholder="Nom" maxLength={80} value={s.name} onChange={(e) => change(i, { name: e.target.value })} />
              <input className="input-field" aria-label="Adresse du lieu" placeholder="Adresse" maxLength={200} value={s.address} onChange={(e) => change(i, { address: e.target.value })} />
              <input className="input-field" aria-label="Téléphone du lieu" placeholder="Téléphone (facultatif)" inputMode="tel" maxLength={30} value={s.phone} onChange={(e) => change(i, { phone: e.target.value })} />
            </>
          )}
          <label className="block text-sm text-ink/60">Quoi récupérer, un article par ligne
            <textarea className="input-field mt-1" rows={Math.min(8, Math.max(2, s.items.split('\n').length * 2))} maxLength={MAX_PICKUP_ITEMS} value={s.items} onChange={(e) => change(i, { items: e.target.value })} />
          </label>
        </fieldset>
      ))}
      {stops.length < MAX_PICKUP_STOPS && <button type="button" onClick={() => setStops((all) => [...all, emptyStop()])} className="btn-outline min-h-[44px] w-full"><Plus size={16} /> Ajouter un arrêt</button>}
      <label className="block text-sm text-ink/60">Livreur
        <select className="input-field mt-1" value={driverId} onChange={(e) => setDriverId(e.target.value)}>
          <option value="">Tous, le premier qui accepte</option>
          {drivers.map((d) => <option key={d.id} value={d.id}>{`${d.firstName} ${d.lastName}`.trim() || d.username}</option>)}
        </select>
      </label>
      <label className="block text-sm text-ink/60">Message au livreur (facultatif)
        <input className="input-field mt-1" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {error && <p role="alert" className="text-sm text-burgundy">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className="btn-primary min-h-[48px] flex-1">{busy ? 'Envoi…' : 'Envoyer au livreur'}</button>
        <button type="button" disabled={busy} onClick={onCancel} className="btn-outline min-h-[48px]">Annuler</button>
      </div>
    </form>
  );
}

function PickupCard({ pickup, onChanged }: { pickup: Pickup; onChanged: () => Promise<void> }) {
  const [mode, setMode] = useState<'idle' | 'cancel' | 'deposit' | 'bonus'>('idle');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const value = amount.trim() === '' ? null : Number(amount.replace(/\s/g, ''));
  const firstName = pickup.driverName.split(' ')[0] || 'au livreur';
  const act = async (action: () => Promise<string | null>) => {
    if (busy) return;
    setBusy(true); setError('');
    const problem = await action();
    if (problem) setError(problem); else { setMode('idle'); await onChanged(); }
    setBusy(false);
  };
  // L'identifiant de la prime est celui du pick up : la base n'en accepte qu'une.
  const give = () => act(async () => {
    if (value === null || !pickup.driverId) return 'Prime non enregistrée.';
    return (await giveDriverBonus(pickup.driverId, value, 'Pick up', pickup.id)).error ?? null;
  });
  const open = pickup.status === 'available' || pickup.status === 'accepted';

  return (
    <li className="card space-y-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-ink">{pickup.kind === 'return' && 'Retour · '}{pickup.driverName || 'Tous les livreurs'}</p>
          <p className="text-xs text-ink/50">{formatDateTime(pickup.createdAt)}</p>
        </div>
        <span className={`flex-shrink-0 rounded-full border px-2.5 py-1 text-xs font-medium ${STATUS_STYLE[pickup.status]}`}>{PICKUP_STATUS_LABEL[pickup.status]}</span>
      </div>
      <ul className="space-y-2">
        {pickup.stops.map((s) => (
          <li key={s.id} className="text-sm">
            <p className="font-medium text-ink">{s.name}{s.done && <span className="font-normal text-green-700"> · récupéré</span>}</p>
            <p className="whitespace-pre-line break-words text-ink/60">{s.items.join('\n')}</p>
          </li>
        ))}
      </ul>
      {pickup.note && <p className="text-sm text-ink/60">{pickup.note}</p>}
      {pickup.bonus !== null && <p className="text-sm font-medium text-ink">Prime donnée : {formatFCFA(pickup.bonus)}</p>}
      {error && <p role="alert" className="text-sm text-burgundy">{error}</p>}

      {mode === 'idle' && open && (
        <div className="flex flex-wrap gap-2">
          {pickup.status === 'accepted' && <button type="button" onClick={() => setMode('deposit')} className="btn-outline min-h-[44px]">J’ai reçu le dépôt</button>}
          <button type="button" onClick={() => setMode('cancel')} className="min-h-[44px] px-2 text-sm text-burgundy">Annuler le pick up</button>
        </div>
      )}
      {mode === 'idle' && pickup.status === 'deposited' && pickup.bonus === null && pickup.driverId && (
        <button type="button" onClick={() => setMode('bonus')} className="btn-primary min-h-[48px] w-full"><Gift size={16} aria-hidden="true" /> Donner la prime</button>
      )}
      {(mode === 'cancel' || mode === 'deposit') && (
        <div className="space-y-2 rounded-lg bg-cream p-3">
          <p className="text-sm text-ink">{mode === 'cancel' ? (pickup.kind === 'return' ? 'Annuler ce retour ? La somme restera à décider dans Remboursements.' : 'Annuler ce pick up ?') : pickup.kind === 'return' ? 'L’article est arrivé au siège ? La cliente sera remboursée.' : 'Tous les articles sont arrivés au siège ?'}</p>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => void act(() => closePickup(pickup.id, mode))} className="btn-primary min-h-[44px] flex-1">Oui</button>
            <button type="button" disabled={busy} onClick={() => setMode('idle')} className="btn-outline min-h-[44px] flex-1">Non</button>
          </div>
        </div>
      )}
      {mode === 'bonus' && (
        <form className="space-y-2 rounded-lg bg-cream p-3" onSubmit={(e) => { e.preventDefault(); const problem = bonusInputError(value); if (problem) setError(problem); else void give(); }}>
          <label className="block text-sm text-ink">Prime pour {firstName} (FCFA)
            <input autoFocus className="input-field mt-1" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d\s]/g, ''))} />
          </label>
          <p className="text-xs text-ink/55">Elle s’ajoute à son solde, et {firstName} reçoit une notification.</p>
          <div className="flex gap-2">
            <button type="submit" disabled={busy || value === null} className="btn-primary min-h-[44px] flex-1">{busy ? 'Enregistrement…' : value !== null && !bonusInputError(value) ? `Donner ${formatFCFA(value)}` : 'Donner'}</button>
            <button type="button" disabled={busy} onClick={() => setMode('idle')} className="btn-outline min-h-[44px]">Annuler</button>
          </div>
        </form>
      )}
    </li>
  );
}

/** Livraisons > Pick up : envoyer un livreur récupérer des articles et les déposer au siège, puis lui donner sa prime. */
export default function AdminPickups() {
  const [pickups, setPickups] = useState<Pickup[] | null>(null);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const load = useCallback(async () => {
    const list = await fetchAdminPickups();
    if (list) { setPickups(list); setError(''); } else setError('Pick up non chargés. Réessayez.');
  }, []);
  useEffect(() => { void load(); }, [load]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-semibold text-ink">Pick up</h1>
        <button type="button" onClick={() => void load()} aria-label="Actualiser" className="flex h-11 w-11 items-center justify-center rounded-full border border-line bg-white text-ink/55 hover:text-ink"><RefreshCw size={15} /></button>
      </div>
      {creating
        ? <PickupForm onCancel={() => setCreating(false)} onDone={() => { setCreating(false); void load(); }} />
        : <button type="button" onClick={() => setCreating(true)} className="btn-primary min-h-[48px] w-full sm:w-auto"><Plus size={16} /> Nouveau pick up</button>}
      {error && <p role="alert" className="flex items-start gap-1.5 rounded-lg bg-burgundy/5 p-3 text-sm text-burgundy"><AlertCircle size={15} className="mt-0.5 flex-shrink-0" /> {error}</p>}
      {pickups === null && !error && <div className="card p-10 text-center"><Loader2 size={20} className="mx-auto animate-spin text-ink/30" /></div>}
      {pickups?.length === 0 && !creating && <p className="card p-6 text-center text-sm text-ink/50">Aucun pick up.</p>}
      {pickups && pickups.length > 0 && <ul className="space-y-3">{pickups.map((p) => <PickupCard key={p.id} pickup={p} onChanged={load} />)}</ul>}
    </div>
  );
}
