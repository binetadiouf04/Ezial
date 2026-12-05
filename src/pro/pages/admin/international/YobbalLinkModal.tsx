import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Link2, Loader2, Truck, X } from 'lucide-react';
import { fetchYobbalParcels, linkYobbalParcel, type YobbalParcel } from '@/lib/supabaseOps';
import { Badge, ErrorNote, SuccessNote, btnSm, btnSmPrimary } from './ui';

// Association, en une action, de colis d'une même ville à un envoi déjà enregistré dans Yóbbal Pro.
// Chaque colis garde son identifiant Ezial et son QR ; la base refuse les villes différentes, les colis déjà
// dans un autre envoi actif et les commandes non prêtes (message affiché tel quel).

/** Comparaison des villes insensible aux accents, à la casse et aux espaces. */
const normalize = (v: string | null | undefined) =>
  (v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Date de départ au format fr-FR (une date seule « AAAA-MM-JJ » n'est pas décalée par le fuseau). */
function formatDeparture(value: string | null): string {
  if (!value) return 'date non renseignée';
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const d = new Date(dateOnly ? `${value}T00:00:00Z` : value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', ...(dateOnly ? { timeZone: 'UTC' } : {}) });
}

function ParcelRow({ parcel, checked, onSelect }: { parcel: YobbalParcel; checked: boolean; onSelect: () => void }) {
  const destination = [parcel.destinationCity, parcel.destinationCountry].filter(Boolean).join(' · ') || 'Destination non renseignée';
  return (
    <li>
      <label className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${checked ? 'border-burgundy/50 bg-burgundy/[0.04]' : 'border-line bg-white hover:border-ink/25'}`}>
        <input type="radio" name="yobbal-parcel" className="mt-1 h-4 w-4 flex-shrink-0 accent-burgundy" checked={checked} onChange={onSelect} />
        <span className="min-w-0 flex-1 space-y-0.5">
          <span className="block font-mono text-sm font-bold text-ink">{parcel.reference || 'Référence non renseignée'}</span>
          <span className="block text-sm text-ink/75">{destination}</span>
          <span className="block text-xs text-ink/55">Départ : {formatDeparture(parcel.departureDate)}</span>
          <span className="block pt-0.5">
            {parcel.currentStatus?.name
              ? <Badge tone={parcel.currentStatus.terminal ? 'neutral' : 'violet'}>{parcel.currentStatus.name}</Badge>
              : <Badge>En attente du premier statut Yóbbal</Badge>}
          </span>
        </span>
      </label>
    </li>
  );
}

export default function YobbalLinkModal({
  orderIds, cityName, onClose, onLinked,
}: {
  orderIds: string[];
  cityName: string;
  onClose: () => void;
  /** Appelé après une association réussie (rechargement de la liste des commandes). */
  onLinked: () => Promise<void>;
}) {
  const [parcels, setParcels] = useState<YobbalParcel[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [showOthers, setShowOthers] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  // Un seul appel à l'ouverture (quota Yóbbal partagé par toute l'entreprise).
  useEffect(() => {
    let alive = true;
    void fetchYobbalParcels().then((r) => {
      if (!alive) return;
      if (Array.isArray(r)) setParcels(r); else { setParcels([]); setLoadError(r.error); }
    });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const { matching, others } = useMemo(() => {
    const city = normalize(cityName);
    const list = parcels ?? [];
    return {
      matching: list.filter((p) => city !== '' && normalize(p.destinationCity) === city),
      others: list.filter((p) => city === '' || normalize(p.destinationCity) !== city),
    };
  }, [parcels, cityName]);

  const selected = (parcels ?? []).find((p) => p.parcelId === selectedId) ?? null;
  const n = orderIds.length;

  const associate = async () => {
    if (!selected || busy) return;
    setBusy(true); setError(''); setDone('');
    const res = await linkYobbalParcel(orderIds, selected);
    if (res.error) { setError(res.error); setBusy(false); return; }
    const count = res.linked ?? n;
    setDone(`${count} colis de ${cityName} associé${count > 1 ? 's' : ''} à l’envoi Yóbbal ${selected.reference}.`);
    await onLinked();
    setBusy(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/60 sm:items-center sm:p-4" onClick={() => { if (!busy) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="yobbal-link-title" className="flex max-h-[92vh] w-full max-w-lg flex-col rounded-t-2xl bg-cream sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 border-b border-line p-4">
          <div className="min-w-0">
            <h2 id="yobbal-link-title" className="flex items-center gap-2 font-display text-lg font-semibold text-ink"><Truck size={18} className="text-burgundy" aria-hidden="true" /> Associer à un envoi Yóbbal</h2>
            <p className="mt-0.5 text-xs text-ink/55">{n} colis · {cityName}. Chaque colis garde son identifiant Ezial et son QR.</p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} className="rounded-full p-1.5 text-ink/50 hover:bg-ink/5 disabled:opacity-40" aria-label="Fermer"><X size={18} /></button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          <ErrorNote message={loadError || error} />
          <SuccessNote message={done} />

          {parcels === null ? (
            <div className="py-8 text-center"><Loader2 size={20} className="mx-auto animate-spin text-ink/30" /><p className="mt-2 text-xs text-ink/45">Chargement des envois Yóbbal…</p></div>
          ) : parcels.length === 0 ? (
            !loadError && <p className="rounded-lg bg-white p-4 text-sm text-ink/65">Aucun envoi Yóbbal enregistré à votre nom pour le moment. Créez l’envoi dans Yóbbal Pro, puis revenez ici.</p>
          ) : !done && (
            <>
              <section aria-labelledby="yobbal-matching">
                <h3 id="yobbal-matching" className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-ink/55">Envois vers {cityName} ({matching.length})</h3>
                {matching.length === 0
                  ? <p className="text-sm text-ink/55">Aucun envoi Yóbbal vers {cityName}. Vérifiez la destination dans Yóbbal Pro, ou choisissez parmi les autres envois.</p>
                  : <ul className="space-y-2">{matching.map((p) => <ParcelRow key={p.parcelId} parcel={p} checked={selectedId === p.parcelId} onSelect={() => setSelectedId(p.parcelId)} />)}</ul>}
              </section>

              {others.length > 0 && (
                <section>
                  <button type="button" onClick={() => setShowOthers((v) => !v)} aria-expanded={showOthers} className="flex w-full items-center justify-between gap-2 py-1.5 text-left text-sm font-medium text-ink/70 hover:text-ink">
                    Autres envois ({others.length})
                    <ChevronDown size={16} className={`flex-shrink-0 text-ink/40 transition-transform ${showOthers ? 'rotate-180' : ''}`} />
                  </button>
                  {showOthers && <ul className="mt-2 space-y-2">{others.map((p) => <ParcelRow key={p.parcelId} parcel={p} checked={selectedId === p.parcelId} onSelect={() => setSelectedId(p.parcelId)} />)}</ul>}
                </section>
              )}
            </>
          )}
        </div>

        <div className="space-y-2 border-t border-line p-4">
          {selected && !done && (
            <p className="text-sm text-ink/75">
              {n} colis de {cityName} {n > 1 ? 'seront associés' : 'sera associé'} à<span className="font-mono font-semibold text-ink">{selected.reference}</span>.
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} disabled={busy} className={btnSm}>{done ? 'Fermer' : 'Annuler'}</button>
            {!done && (
              <button type="button" onClick={() => void associate()} disabled={!selected || busy} className={btnSmPrimary}>
                {busy ? <Loader2 size={15} className="animate-spin" /> : <Link2 size={15} />} Associer
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
