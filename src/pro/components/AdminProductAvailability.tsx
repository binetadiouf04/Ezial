import { useState } from 'react';
import { adminSetProductAvailableFrom } from '@/lib/supabaseProductAvailability';
import { dakarDateInputValue, dakarDateToIso, isPendingAvailability, availabilityDayLabel } from '@/lib/productAvailabilityCore';
import { CalendarClock, Loader2 } from 'lucide-react';

// Ezial Admin : date de disponibilité du stock propre d'Ezial (produit de la boutique
// officielle sans fournisseur). Avant cette date (00:00, heure de Dakar), la fiche
// affiche « Ce produit sera disponible le … » et la base refuse toute commande.
export default function AdminProductAvailability({ productId, availableFrom, onSaved }: {
  productId: string;
  availableFrom: string | null;
  onSaved: (availableFrom: string | null) => void;
}) {
  const [day, setDay] = useState(dakarDateInputValue(availableFrom));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  const save = async (value: string | null) => {
    setSaving(true);
    setMessage('');
    const result = await adminSetProductAvailableFrom(productId, value);
    setSaving(false);
    if (result.error) { setMessage(result.error); return; }
    if (value === null) setDay('');
    onSaved(value);
    setMessage('Enregistré.');
  };

  const handleSave = () => {
    const iso = dakarDateToIso(day);
    if (!iso) { setMessage('Choisissez une date.'); return; }
    void save(iso);
  };

  const pending = isPendingAvailability(availableFrom);

  return (
    <div className="rounded-lg border border-ink/10 bg-cream/40 px-3 py-2.5 text-xs text-ink/70">
      <p className="flex items-center gap-1.5 font-semibold text-ink/80">
        <CalendarClock size={13} aria-hidden="true" /> Stock propre d’Ezial
        {pending && availableFrom && <span className="font-normal text-burgundy">· disponible le {availabilityDayLabel(availableFrom)}</span>}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1.5">
          <span>Disponible à partir du</span>
          <input type="date" value={day} onChange={(e) => { setDay(e.target.value); setMessage(''); }} className="rounded-md border border-ink/20 bg-white px-2 py-1 text-sm text-ink" />
        </label>
        <button type="button" onClick={handleSave} disabled={saving} className="rounded-md bg-burgundy px-2.5 py-1 font-medium text-white disabled:opacity-50">
          {saving ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : 'Enregistrer'}
        </button>
        {availableFrom && (
          <button type="button" onClick={() => void save(null)} disabled={saving} className="font-medium text-burgundy hover:underline disabled:opacity-50">Disponible maintenant</button>
        )}
      </div>
      {message && <p role="status" className="mt-1.5 text-ink/60">{message}</p>}
    </div>
  );
}
