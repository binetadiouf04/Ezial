import { useState } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import type { AdminFxRate, AdminOverview } from '@/lib/supabaseInternational';
import { fxAgeDays, missingFxCurrencies, parseNumberField } from '@/lib/adminInternationalCore';
import { Badge, ErrorNote, Field, SuccessNote, btnSm, btnSmPrimary, inputSm } from './ui';
import { useIntlSave } from './useIntlSave';

// Réglages › Taux de change. EUR : parité fixe. Autres devises (CAD) : taux automatique BCE (moins de 7 jours),
// remplacé par un taux saisi tant qu'il existe. Sans taux valable, la destination n'est pas proposée.

type Reload = () => Promise<void>;

const fmtRate = (n: number | null) => (n === null ? '—' : `${n.toLocaleString('fr-FR', { maximumFractionDigits: 4 })} FCFA`);
const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');

function RateRow({ rate, reload }: { rate: AdminFxRate; reload: Reload }) {
  const s = useIntlSave(reload);
  const [manual, setManual] = useState(rate.manual === null ? '' : String(rate.manual).replace('.', ','));
  const age = fxAgeDays(rate.fetchedAt);
  const autoValid = rate.auto !== null && age !== null && age < 7;

  const saveManual = () => {
    const r = parseNumberField(manual, { label: 'Taux manuel', min: 0.0001, max: 100000, required: true });
    if (!r.ok) return s.fail(r.error);
    if (!window.confirm(`Utiliser 1 ${rate.currency} = ${r.value} FCFA pour tous les nouveaux prix ? Les commandes passées ne changent pas.`)) return;
    void s.save('fx', { currency: rate.currency, manualXofPerUnit: r.value }, 'Taux manuel enregistré : il est prioritaire.');
  };
  const clearManual = async () => {
    if (!window.confirm(`Effacer le taux manuel ${rate.currency} ? Le taux automatique (BCE) sera utilisé s’il date de moins de 7 jours.`)) return;
    if (await s.save('fx', { currency: rate.currency, manualXofPerUnit: '' }, 'Taux manuel effacé.')) setManual('');
  };

  return (
    <div className="space-y-2 rounded-lg border border-line p-3">
      <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">
        1 {rate.currency} = {fmtRate(rate.effective)}
        {rate.effective === null ? <Badge tone="red">Aucun taux valable</Badge> : rate.fixed ? <Badge>Parité fixe</Badge> : rate.manual !== null ? <Badge tone="violet">Taux manuel</Badge> : <Badge tone="green">Taux automatique</Badge>}
      </p>
      {rate.fixed ? (
        <p className="text-xs text-ink/50">{rate.source ?? 'Parité fixe'} : non modifiable.</p>
      ) : (
        <>
          <p className="text-xs text-ink/55">
            Automatique : {fmtRate(rate.auto)} · {rate.source ?? 'source inconnue'} · {fmtDate(rate.fetchedAt)}
            {rate.auto !== null && !autoValid && <span className="text-amber-700"> · trop ancien (plus de 7 jours), ignoré</span>}
          </p>
          {rate.manual !== null && <p className="text-xs text-ink/55">Manuel : {fmtRate(rate.manual)} · saisi le {fmtDate(rate.manualAt)}</p>}
          <div className="flex flex-wrap items-end gap-2">
            <Field label={`Taux manuel (FCFA pour 1 ${rate.currency})`}><input className={`${inputSm} w-40`} inputMode="decimal" value={manual} onChange={(e) => setManual(e.target.value)} placeholder="ex. 445,20" /></Field>
            <button className={btnSmPrimary} disabled={s.busy} onClick={saveManual}>{s.busy && <Loader2 size={14} className="animate-spin" />} Enregistrer</button>
            {rate.manual !== null && <button className={btnSm} disabled={s.busy} onClick={() => void clearManual()}>Effacer le taux manuel</button>}
          </div>
        </>
      )}
      <ErrorNote message={s.error} /><SuccessNote message={s.done} />
    </div>
  );
}

export default function SettingsRates({ overview, reload }: { overview: AdminOverview; reload: Reload }) {
  const missing = missingFxCurrencies(overview.countries, overview.fx);
  return (
    <div className="space-y-3">
      {missing.length > 0 && (
        <p className="flex items-start gap-1.5 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
          <AlertTriangle size={15} className="mt-0.5 flex-shrink-0" /> Aucun taux valable pour {missing.join(', ')} : les destinations concernées ne sont pas proposées aux clients. Saisissez un taux manuel ou attendez la mise à jour automatique.
        </p>
      )}
      {overview.fx.map((r) => <RateRow key={r.currency} rate={r} reload={reload} />)}
    </div>
  );
}
