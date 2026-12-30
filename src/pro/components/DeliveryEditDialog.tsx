import { useMemo, useState } from 'react';
import { CheckCircle2, Loader2, MessageCircle, X } from 'lucide-react';
import { supabase } from '@/lib/supabaseClient';
import { useAddressSearch } from '@/lib/useAddressSearch';
import { reverseGeocode } from '@/lib/geocoding';
import { formatDeliveryDay } from '@/lib/deliveryDay';
import { deliveryChangeMessage, deliveryChanges, editableDays, movedKm, openSlots, type DeliveryDraft } from '@/lib/deliveryEditCore';
import { whatsappLink } from '@/lib/sellerContactCore';
import { deliveryWindows, quartierToZone } from '@/store/AppContext';
import GoogleLocationPickerMap from '@/components/GoogleLocationPickerMap';

interface Props {
  orderId: string;
  orderNumber: string;
  firstName: string;
  phone: string | null;
  urgent: boolean;
  initial: DeliveryDraft;
  onClose: () => void;
  onSaved: () => void;
}

// Admin : la cliente appelle pour changer de créneau ou d'adresse. Le prix payé et le gain du livreur ne bougent pas ;
// la base prévient le livreur et la cliente (docs/sql/admin-modifier-livraison.sql).
export default function DeliveryEditDialog({ orderId, orderNumber, firstName, phone, urgent, initial, onClose, onSaved }: Props) {
  const [draft, setDraft] = useState<DeliveryDraft>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<{ driverNotified: boolean } | null>(null);
  const search = useAddressSearch();
  const set = (patch: Partial<DeliveryDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const days = useMemo(() => editableDays(deliveryWindows, initial.date), [initial.date]);
  const slots = draft.date ? openSlots(draft.date, deliveryWindows) : [];
  const shownSlots = draft.slot && !slots.includes(draft.slot) ? [draft.slot, ...slots] : slots;
  const quartiers = Object.keys(quartierToZone);
  const changes = deliveryChanges(initial, draft);
  const km = movedKm(initial, draft);

  const pickDay = (date: string) => {
    const open = date ? openSlots(date, deliveryWindows) : [];
    set({ date, slot: date ? (open.includes(draft.slot) ? draft.slot : open[0] ?? '') : '' });
  };
  const pickOnMap = (lat: number, lng: number) => {
    // L'ancienne adresse écrite ne reste jamais à côté d'une nouvelle position.
    set({ lat, lng, address: 'Position choisie sur la carte' });
    void reverseGeocode(lat, lng).then((label) => setDraft((d) => (label && d.lat === lat && d.lng === lng ? { ...d, address: label } : d)));
  };

  const save = async () => {
    if (!changes || busy) return;
    setBusy(true); setError('');
    const { data, error: e } = await supabase.rpc('admin_update_order_delivery', { p_order_id: orderId, p_changes: changes });
    setBusy(false);
    if (e) { setError(e.code === 'P0001' ? e.message : 'Modification impossible pour le moment. Réessayez.'); return; }
    setDone({ driverNotified: data?.driverNotified === true });
  };
  const close = () => { if (busy) return; if (done) onSaved(); onClose(); };
  const message = whatsappLink(phone, deliveryChangeMessage(firstName, draft));

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-4 sm:items-center" role="presentation" onClick={close}>
      <div role="dialog" aria-modal="true" aria-label="Modifier la livraison" className="card max-h-[90vh] w-full max-w-md space-y-4 overflow-y-auto p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="font-display text-lg font-semibold text-ink">{done ? 'Livraison modifiée' : 'Modifier la livraison'}</h3>
            <p className="text-xs text-ink/55">Commande {orderNumber}</p>
          </div>
          <button type="button" onClick={close} disabled={busy} aria-label="Fermer" className="flex min-h-[44px] min-w-[44px] items-center justify-end text-ink/50 hover:text-ink"><X size={18} /></button>
        </div>

        {done ? (
          <>
            <p className="flex items-start gap-2 rounded-xl bg-green-50 p-3 text-sm text-green-700" role="status"><CheckCircle2 size={16} className="mt-0.5 shrink-0" />
              {done.driverNotified ? 'Enregistré. Le livreur est prévenu.' : 'Enregistré. Pas encore de livreur sur cette commande.'}</p>
            {message && <a href={message} target="_blank" rel="noopener noreferrer" className="btn-primary w-full gap-2"><MessageCircle size={16} aria-hidden="true" /> Confirmer à la cliente</a>}
            <button type="button" onClick={close} className="btn-outline w-full">Fermer</button>
          </>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs text-ink/55">Jour
                <select className="input-field mt-1 w-full" value={draft.date} onChange={(e) => pickDay(e.target.value)}>
                  {!urgent && <option value="">Dès que possible</option>}
                  {days.map((d) => <option key={d} value={d}>{formatDeliveryDay(d)}</option>)}
                </select>
              </label>
              <label className="text-xs text-ink/55">Créneau
                <select className="input-field mt-1 w-full" value={draft.slot} disabled={!draft.date} onChange={(e) => set({ slot: e.target.value })}>
                  {!draft.date && <option value="">—</option>}
                  {shownSlots.map((w) => <option key={w} value={w}>{w}</option>)}
                </select>
              </label>
            </div>

            <label className="block text-xs text-ink/55">Quartier
              <select className="input-field mt-1 w-full" value={draft.neighborhood} onChange={(e) => set({ neighborhood: e.target.value })}>
                {!quartiers.includes(draft.neighborhood) && <option value={draft.neighborhood}>{draft.neighborhood || '—'}</option>}
                {quartiers.map((q) => <option key={q} value={q}>{q}</option>)}
              </select>
            </label>

            <div className="space-y-2">
              <label className="block text-xs text-ink/55">Nouvelle adresse
                <input className="input-field mt-1 w-full" placeholder="Rechercher un lieu, une rue…" value={search.query} onChange={(e) => search.setQuery(e.target.value)} />
              </label>
              {search.searching && <p className="flex items-center gap-1.5 text-xs text-ink/50"><Loader2 size={12} className="animate-spin" /> Recherche…</p>}
              {search.error && <p className="text-xs text-burgundy">{search.error}</p>}
              {search.results && (
                <div className="divide-y divide-ink/10 overflow-hidden rounded-lg border border-ink/15">
                  {search.results.map((r) => (
                    <button key={r.id} type="button" onClick={() => { set({ lat: r.lat, lng: r.lng, address: r.label }); search.reset(); }} className="block min-h-[44px] w-full px-3 py-2.5 text-left text-sm text-ink/75 hover:bg-cream/60">{r.label}</button>
                  ))}
                </div>
              )}
              {draft.address && <p className="text-sm text-ink">{draft.address}</p>}
              <GoogleLocationPickerMap position={draft.lat !== null && draft.lng !== null ? { lat: draft.lat, lng: draft.lng } : null} onChange={pickOnMap} />
              {km >= 0.1 && <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">Déplacée de {km.toFixed(1).replace('.', ',')} km. Le prix payé et le gain du livreur ne changent pas.</p>}
            </div>

            <label className="block text-xs text-ink/55">Instructions pour le livreur
              <textarea className="input-field mt-1 w-full" rows={2} maxLength={500} placeholder="Point de repère, autre personne à appeler…" value={draft.notes} onChange={(e) => set({ notes: e.target.value })} />
            </label>

            {error && <p className="rounded-xl bg-burgundy/5 p-3 text-sm text-burgundy" role="alert">{error}</p>}
            <button type="button" className="btn-primary w-full" disabled={!changes || busy} onClick={() => void save()}>
              {busy ? <Loader2 size={16} className="animate-spin" /> : 'Enregistrer'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
