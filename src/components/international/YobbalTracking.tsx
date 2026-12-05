import { useCallback, useEffect, useState } from 'react';
import { Loader2, RefreshCw, Truck } from 'lucide-react';
import { fetchYobbalTracking, type YobbalStatus, type YobbalTracking as Tracking } from '@/lib/supabaseOps';

// Suivi du transport groupé Yóbbal GP (France, Maroc, New York uniquement ; rien pour le Canada).
// Libellés affichés tels que fournis par Yóbbal (aucune logique codée sur les noms). La remise à la cliente
// n'est confirmée QUE par le parcours Ezial (statut « récupéré »), jamais par un statut Yóbbal.
// Un seul appel à l'ouverture, puis « Actualiser » manuel : quota de 60 requêtes/minute pour toute l'entreprise.

const normalize = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]+/g, ' ').trim();
const YOBBAL_COUNTRIES = new Set(['france', 'maroc', 'morocco', 'etats unis', 'etats unis d amerique', 'usa', 'united states', 'fr', 'ma', 'us']);

function formatDate(value: string | null, withTime: boolean): string {
  if (!value) return '';
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const d = new Date(dateOnly ? `${value}T00:00:00Z` : value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString('fr-FR', {
    day: 'numeric', month: 'long', year: 'numeric',
    ...(withTime && !dateOnly ? { hour: '2-digit', minute: '2-digit' } : {}),
    ...(dateOnly ? { timeZone: 'UTC' } : {}),
  });
}

/** Ordre chronologique (date du statut, sinon position Yóbbal), sans modifier les libellés. */
function chronological(statuses: YobbalStatus[]): YobbalStatus[] {
  return statuses
    .map((s, i) => ({ s, i, t: s.at ? new Date(s.at).getTime() : NaN }))
    .sort((a, b) => (Number.isFinite(a.t) && Number.isFinite(b.t) && a.t !== b.t ? a.t - b.t : (a.s.position ?? a.i) - (b.s.position ?? b.i) || a.i - b.i))
    .map((x) => x.s);
}

export default function YobbalTracking({ orderId, country }: { orderId: string; country: string }) {
  const eligible = YOBBAL_COUNTRIES.has(normalize(country));
  const [data, setData] = useState<Tracking | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (isAlive: () => boolean = () => true) => {
    setLoading(true);
    const r = await fetchYobbalTracking(orderId);
    if (!isAlive()) return;
    if ('error' in r) { setFailed(true); } else { setFailed(false); setData(r); }
    setLoading(false);
  }, [orderId]);

  useEffect(() => {
    if (!eligible) return;
    let alive = true;
    setData(null); setFailed(false);
    void load(() => alive);
    return () => { alive = false; };
  }, [eligible, load]);

  if (!eligible) return null;

  const tracked = data && data.linked && !('error' in data) ? data : null;
  const current = tracked?.currentStatus ?? null;
  const history = tracked ? chronological(tracked.statuses) : [];
  const waiting = !failed && data !== null && !current;

  return (
    <section className="space-y-3 rounded-lg bg-cream/60 p-3.5 text-sm" aria-labelledby="suivi-yobbal">
      <div className="flex items-center justify-between gap-2">
        <h3 id="suivi-yobbal" className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-ink/55">
          <Truck size={13} className="text-burgundy" aria-hidden="true" /> Suivi du transport Yóbbal
        </h3>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex flex-shrink-0 items-center gap-1 rounded-full border border-line bg-white px-2.5 py-1 text-xs font-medium text-ink/70 hover:border-ink/30 hover:text-ink disabled:opacity-50"
        >
          {loading ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={12} aria-hidden="true" />} Actualiser
        </button>
      </div>

      {data === null && !failed ? (
        <p className="flex items-center gap-1.5 text-ink/50"><Loader2 size={13} className="animate-spin" aria-hidden="true" /> Chargement du suivi…</p>
      ) : failed ? (
        <p className="text-xs text-ink/55">Suivi Yóbbal momentanément indisponible.</p>
      ) : (
        <>
          {tracked?.reference && (
            <p className="text-ink/70">Numéro de suivi Yóbbal : <span className="font-mono font-semibold text-ink">{tracked.reference}</span></p>
          )}
          {waiting ? (
            <p role="status" className="text-ink/65">En attente du premier statut Yóbbal</p>
          ) : current && (
            <p role="status" className="font-medium text-ink">
              {current.name}
              {current.at && <span className="ml-1 font-normal text-ink/50">· {formatDate(current.at, true)}</span>}
            </p>
          )}
          {history.length > 0 && (
            <ol className="space-y-1.5 border-l-2 border-line pl-3" aria-label="Historique du transport Yóbbal">
              {history.map((s, i) => (
                <li key={`${s.code}-${s.at ?? ''}-${i}`} className="text-xs">
                  <span className="text-ink/50">{s.at ? formatDate(s.at, true) : 'Date non communiquée'}</span>
                  <span className="text-ink/80"> · {s.name}</span>
                </li>
              ))}
            </ol>
          )}
        </>
      )}

      <p className="text-[11px] text-ink/50">La remise de votre colis est confirmée par Ezial au point de retrait.</p>
    </section>
  );
}
