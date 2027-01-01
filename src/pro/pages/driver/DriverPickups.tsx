import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, MapPin, Navigation, Package, Phone } from 'lucide-react';
import NavigationAppPicker from '@/components/NavigationAppPicker';
import { HQ_DESTINATION } from '@/lib/driverMissionsCore';
import { allCollected, type Pickup, type PickupStop } from '@/lib/pickupCore';
import { acceptPickup, collectPickupStop, depositPickup, fetchDriverPickups } from '@/lib/supabasePickups';
import { telHref, type NavigationTarget } from '@/utils/geo';

/** Pick up demandés par Ezial : récupérer, puis déposer au siège. Aucun code, aucun prix. Rien à l'écran s'il n'y en a pas. */
export default function DriverPickups({ available }: { available: boolean }) {
  const [pickups, setPickups] = useState<Pickup[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  // Retour d'une cliente : le remboursement part à la récupération, d'où une confirmation.
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [nav, setNav] = useState<{ point: NavigationTarget; label: string } | null>(null);

  const load = useCallback(async () => { const list = await fetchDriverPickups(); if (list) setPickups(list); }, []);
  useEffect(() => {
    void load();
    const onVisible = () => { if (document.visibilityState === 'visible') void load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [load]);

  const act = async (key: string, action: () => Promise<string | null>) => {
    if (busy) return;
    setBusy(key); setError('');
    const problem = await action();
    if (problem) setError(problem);
    await load();
    setBusy(null);
  };
  const stopTarget = (s: PickupStop): NavigationTarget | null =>
    s.latitude !== null && s.longitude !== null ? { latitude: s.latitude, longitude: s.longitude } : s.address ? { address: `${s.address}, Dakar, Sénégal` } : null;

  // Indisponible : plus de nouvelle demande, mais un pick up accepté reste affiché jusqu'au dépôt.
  const shown = pickups.filter((p) => p.status === 'accepted' || available);
  if (shown.length === 0 && !error) return null;

  return (
    <section aria-label="Pick up" className="space-y-3">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-ink/40">Pick up</h2>
      {error && <p className="text-sm text-burgundy" role="alert">{error}</p>}
      {shown.map((p) => p.status === 'available' ? (
        <div key={p.id} className="card space-y-3 p-4">
          <p className="text-sm font-semibold text-ink">{p.kind === 'return' ? 'Retour d’une cliente' : `${p.stops.length} arrêt${p.stops.length > 1 ? 's' : ''}`}, à déposer au siège Ezial</p>
          <ul className="space-y-1 text-sm text-ink/65">
            {p.stops.map((s) => <li key={s.id} className="flex items-start gap-1.5"><MapPin size={14} className="mt-0.5 flex-shrink-0 text-ink/35" /> <span>{s.name}{s.address && `, ${s.address}`}</span></li>)}
          </ul>
          {p.note && <p className="rounded-lg bg-cream/70 p-3 text-sm text-ink/75">{p.note}</p>}
          <button type="button" disabled={busy !== null} onClick={() => void act(p.id, () => acceptPickup(p.id))} className="btn-primary min-h-[48px] w-full">{busy === p.id ? 'Acceptation…' : p.kind === 'return' ? 'Accepter le retour' : 'Accepter le pick up'}</button>
        </div>
      ) : (
        <div key={p.id} className="card space-y-3 border-burgundy/30 bg-burgundy/5 p-4">
          {p.kind === 'return' && !allCollected(p) && <p className="text-sm font-semibold text-ink">Retour : appelez la cliente pour fixer le rendez-vous.</p>}
          {p.note && <p className="rounded-lg bg-white p-3 text-sm text-ink/75">{p.note}</p>}
          <ol className="space-y-3">
            {p.stops.map((s, i) => {
              const target = stopTarget(s);
              return (
                <li key={s.id} className={`rounded-xl border p-4 ${s.done ? 'border-green-200 bg-green-50' : 'border-line bg-white'}`}>
                  <p className="flex items-center gap-2 text-base font-semibold text-ink">
                    {s.done ? <CheckCircle2 size={20} className="flex-shrink-0 text-green-600" aria-hidden="true" /> : <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-burgundy text-xs text-white">{i + 1}</span>}
                    <span className="min-w-0 break-words">{s.done ? 'Récupéré chez ' : ''}{s.name}</span>
                  </p>
                  {!s.done && s.address && <p className="mt-1 text-sm text-ink/60">{s.address}</p>}
                  <ul className="mt-2 space-y-0.5 text-sm text-ink">{s.items.map((line, k) => <li key={k} className="break-words">{line}</li>)}</ul>
                  {!s.done && (
                    <>
                      <div className="mt-3 flex gap-2">
                        <button type="button" disabled={!target} onClick={() => target && setNav({ point: target, label: s.name })} className="btn-outline min-h-[44px] flex-1 px-3 disabled:cursor-not-allowed disabled:opacity-40"><Navigation size={16} /> Itinéraire</button>
                        {s.phone
                          ? <a href={telHref(s.phone)} className="btn-outline min-h-[44px] flex-1 px-3"><Phone size={16} /> Appeler</a>
                          : <button type="button" disabled className="btn-outline min-h-[44px] flex-1 cursor-not-allowed px-3 opacity-40"><Phone size={16} /> Appeler</button>}
                      </div>
                      {confirmId === s.id && <p className="mt-3 text-sm text-ink">Vous avez bien l’article en main ? La cliente sera remboursée.</p>}
                      <button type="button" disabled={busy !== null} onClick={() => { if (p.kind === 'return' && confirmId !== s.id) { setConfirmId(s.id); return; } void act(s.id, () => collectPickupStop(s.id)); }} className="btn-primary mt-2 min-h-[48px] w-full"><Package size={18} /> {busy === s.id ? 'Enregistrement…' : confirmId === s.id ? 'Oui, je l’ai' : p.kind === 'return' ? 'Article récupéré' : 'Colis récupéré'}</button>
                      {confirmId === s.id && <button type="button" disabled={busy !== null} onClick={() => setConfirmId(null)} className="btn-outline mt-2 min-h-[44px] w-full">Pas encore</button>}
                    </>
                  )}
                </li>
              );
            })}
          </ol>
          {allCollected(p) && (
            <div className="space-y-2 rounded-xl border border-line bg-white p-4">
              <p className="text-base font-semibold text-ink">Déposer au siège Ezial</p>
              <p className="text-sm text-ink/60">{HQ_DESTINATION.address}</p>
              <button type="button" onClick={() => setNav({ point: { latitude: HQ_DESTINATION.latitude, longitude: HQ_DESTINATION.longitude }, label: HQ_DESTINATION.name })} className="btn-outline min-h-[44px] w-full"><Navigation size={16} /> Itinéraire</button>
              <button type="button" disabled={busy !== null} onClick={() => void act(p.id, () => depositPickup(p.id))} className="btn-primary min-h-[48px] w-full"><CheckCircle2 size={18} /> {busy === p.id ? 'Confirmation…' : 'Confirmer le dépôt'}</button>
            </div>
          )}
        </div>
      ))}
      {nav && <NavigationAppPicker target={nav.point} label={nav.label} onClose={() => setNav(null)} />}
    </section>
  );
}
