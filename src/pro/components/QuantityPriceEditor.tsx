import { Plus, Trash2 } from 'lucide-react';
import { MAX_TIERS, type TierDraft } from '@/lib/quantityPriceCore';

/** « 3 pour 2 500 F, 12 pour 9 500 F » : la vendeuse règle elle-même ses prix de lot, par contenance si l'article en a plusieurs. */
export default function QuantityPriceEditor({ drafts, onChange, values, problem, mixesScents }: {
  drafts: TierDraft[]; onChange: (next: TierDraft[]) => void; values: string[]; problem: (d: TierDraft) => string | null; mixesScents: boolean;
}) {
  const on = drafts.length > 0;
  const patch = (key: string, change: Partial<TierDraft>) => onChange(drafts.map((d) => (d.key === key ? { ...d, ...change } : d)));
  const add = () => onChange([...drafts, { key: `t${Date.now()}${drafts.length}`, value: drafts[drafts.length - 1]?.value || values[0] || '', qty: '', price: '' }]);
  return (
    <div className="card space-y-4 p-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-ink">Moins cher par quantité ?</h2>
          <p className="mt-0.5 text-xs text-ink/55">Facultatif. Exemple : 1 à 1 000 FCFA, 3 pour 2 500, 12 pour 9 500. Vos clientes le voient sous le prix.</p>
        </div>
        <button
          type="button" role="switch" aria-checked={on} aria-label="Vendre moins cher par quantité"
          onClick={() => (on ? onChange([]) : add())}
          className={`relative h-6 w-11 flex-shrink-0 rounded-full transition-colors ${on ? 'bg-burgundy' : 'bg-ink/15'}`}
        >
          <span className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${on ? 'translate-x-5' : 'translate-x-0'}`} />
        </button>
      </div>
      {on && (
        <div className="space-y-3">
          {drafts.map((d) => {
            const error = problem(d);
            return (
              <div key={d.key} className="space-y-2 rounded-lg border border-line p-3">
                  {values.length > 0 && (
                    <select className="input-field w-full py-1.5 text-sm" aria-label="Contenance" value={values.includes(d.value) ? d.value : ''} onChange={(e) => patch(d.key, { value: e.target.value })}>
                      <option value="">Toutes les contenances</option>
                      {values.map((v) => <option key={v} value={v}>{v}</option>)}
                    </select>
                  )}
                <div className="flex items-center gap-2 text-sm text-ink/70">
                  <input className="input-field w-16 py-1.5 text-center text-sm" inputMode="numeric" aria-label="Nombre de pièces" placeholder="12" value={d.qty} onChange={(e) => patch(d.key, { qty: e.target.value.replace(/\D/g, '') })} />
                  <span>pour</span>
                  <input className="input-field min-w-0 max-w-[7rem] flex-1 py-1.5 text-sm" inputMode="numeric" aria-label="Prix du lot en FCFA" placeholder="9500" value={d.price} onChange={(e) => patch(d.key, { price: e.target.value.replace(/\D/g, '') })} />
                  <span className="text-xs text-ink/45">FCFA</span>
                  <button type="button" onClick={() => onChange(drafts.filter((x) => x.key !== d.key))} aria-label="Retirer ce prix" className="ml-auto flex h-11 w-11 items-center justify-center text-ink/40 hover:text-burgundy"><Trash2 size={16} /></button>
                </div>
                {error && <p className="text-xs text-burgundy">{error}</p>}
              </div>
            );
          })}
          {drafts.length < MAX_TIERS && (
            <button type="button" onClick={add} className="inline-flex h-11 items-center gap-1 text-sm font-medium text-burgundy"><Plus size={15} /> Ajouter une quantité</button>
          )}
          <p className="rounded-lg bg-cream px-3 py-2.5 text-xs text-ink/65">
            {mixesScents ? 'La cliente peut mélanger les senteurs. ' : ''}Le prix s’applique tout seul dans son panier, et vous êtes payée sur ce prix.
          </p>
        </div>
      )}
    </div>
  );
}
