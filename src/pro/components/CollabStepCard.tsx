import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabaseClient';
import { adminIntlSetArrival, arrivalInputError } from '@/lib/supabaseInternational';
import { collabSteps, readCollabState, type CollabState } from '@/lib/collabStepCore';

/** Colis offert (COLLAB01) : pas de livreur, c'est l'admin qui fait avancer le suivi vu par la personne. Rien pour les autres commandes. */
export default function CollabStepCard({ orderId, onChanged }: { orderId: string; onChanged: () => void }) {
  const [state, setState] = useState<CollabState | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [arrival, setArrival] = useState<{ address: string; phone: string; note: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setState(null);
    void supabase.rpc('admin_collab_step', { p_order_id: orderId }).then(({ data, error: e }) => { if (!cancelled && !e) setState(readCollabState(data)); });
    return () => { cancelled = true; };
  }, [orderId]);
  if (!state || state.step === 'cancelled') return null;

  const steps = collabSteps(state.international);
  const current = steps.findIndex((s) => s.id === state.step);
  const go = async (step: string) => {
    setBusy(step);
    setError('');
    const { data, error: e } = await supabase.rpc('admin_collab_step', { p_order_id: orderId, p_step: step });
    setBusy(null);
    const next = e ? null : readCollabState(data);
    if (!next) { setError(e?.code === 'P0001' ? e.message : 'Changement impossible. Réessayez.'); return; }
    setState(next);
    onChanged();
  };
  const saveArrival = async () => {
    if (!arrival) return;
    const invalid = arrivalInputError(arrival.address, arrival.phone, arrival.note);
    if (invalid) { setError(invalid); return; }
    setBusy('available');
    setError('');
    const r = await adminIntlSetArrival([orderId], arrival.address, arrival.phone, arrival.note);
    setBusy(null);
    if ('error' in r) { setError(r.error); return; }
    setState({ ...state, step: 'available' });
    setArrival(null);
    onChanged();
  };

  return (
    <section className="card space-y-3 p-5" aria-labelledby="suivi-collab">
      <div>
        <h2 id="suivi-collab" className="text-sm font-semibold text-ink">Suivi du colis offert</h2>
        <p className="text-xs text-ink/55">La page de suivi change dès que vous touchez une étape.</p>
      </div>
      <div className="space-y-2">
        {steps.map((s, i) => (
          <button key={s.id} type="button" disabled={i <= current || busy !== null} aria-current={i === current ? 'step' : undefined}
            onClick={() => (s.id === 'available' ? setArrival({ address: '', phone: '', note: '' }) : void go(s.id))}
            className={`flex min-h-[44px] w-full items-center justify-between rounded-lg border px-4 text-sm font-medium ${i === current ? 'border-burgundy bg-burgundy text-white' : i < current ? 'border-line bg-cream text-ink/45' : 'border-line bg-white text-ink hover:border-burgundy/40'}`}>
            {s.label}
            {busy === s.id ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : i === current ? <span className="text-xs font-normal">Étape actuelle</span> : null}
          </button>
        ))}
      </div>
      {arrival && (
        <div className="space-y-2 rounded-lg bg-cream p-3">
          <p className="text-sm font-medium text-ink">Où récupérer le colis ?</p>
          <input className="input-field" aria-label="Adresse de récupération" placeholder="Adresse" value={arrival.address} onChange={(e) => setArrival({ ...arrival, address: e.target.value })} />
          <input className="input-field" aria-label="Téléphone sur place" inputMode="tel" placeholder="Téléphone, ex. +212 6 12 34 56 78" value={arrival.phone} onChange={(e) => setArrival({ ...arrival, phone: e.target.value })} />
          <input className="input-field" aria-label="Information en plus" placeholder="Horaires ou repère (facultatif)" value={arrival.note} onChange={(e) => setArrival({ ...arrival, note: e.target.value })} />
          <div className="flex gap-2">
            <button type="button" className="btn-primary min-h-[44px] flex-1" disabled={busy !== null} onClick={() => void saveArrival()}>Enregistrer</button>
            <button type="button" className="btn-outline min-h-[44px]" onClick={() => setArrival(null)}>Annuler</button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-burgundy">{error}</p>}
    </section>
  );
}
