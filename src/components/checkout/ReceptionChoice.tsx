import { Globe2, Store, Truck, type LucideIcon } from 'lucide-react';
import type { Fulfillment } from '@/lib/receptionCore';

export type ReceptionChoiceId = Fulfillment | 'gp';

function Option({ icon: Icon, title, detail, active, onClick }: { icon: LucideIcon; title: string; detail?: string; active: boolean; onClick: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={active} onClick={onClick} className={`opt-row items-center ${active ? 'opt-row-active' : ''}`}>
      <Icon size={17} className={`flex-shrink-0 ${active ? 'text-burgundy' : 'text-ink/40'}`} aria-hidden="true" />
      <span className="min-w-0 text-left">
        <span className="block text-sm font-medium text-ink">{title}</span>
        {detail && <span className="block text-xs text-ink/55">{detail}</span>}
      </span>
      <span aria-hidden="true" className={`ml-auto flex h-[18px] w-[18px] flex-shrink-0 items-center justify-center rounded-full border ${active ? 'border-burgundy' : 'border-ink/30'}`}>
        {active && <span className="h-2.5 w-2.5 rounded-full bg-burgundy" />}
      </span>
    </button>
  );
}

/** Un seul choix : livraison à Dakar, retrait (si la boutique l'accepte), hors du Sénégal (si l'offre existe). */
export default function ReceptionChoice({ value, onChange, delivery, pickup, pickupDetail, gp }: {
  value: ReceptionChoiceId; onChange: (v: ReceptionChoiceId) => void; delivery: boolean; pickup: boolean; pickupDetail?: string; gp: boolean;
}) {
  if (!pickup && !gp) return null;
  return (
    <div className="space-y-2" role="radiogroup" aria-label="Comment recevoir votre commande ?">
      {delivery && <Option icon={Truck} title="Livraison à Dakar" active={value === 'delivery'} onClick={() => onChange('delivery')} />}
      {pickup && <Option icon={Store} title="Retrait en boutique" detail={pickupDetail} active={value === 'pickup'} onClick={() => onChange('pickup')} />}
      {gp && <Option icon={Globe2} title="Hors du Sénégal" detail="Envoi par GP" active={value === 'gp'} onClick={() => onChange('gp')} />}
    </div>
  );
}

/** Panier de plusieurs boutiques : livraison ou retrait, une ligne par boutique qui accepte le retrait. */
export function ShopReceptionRow({ name, address, delivery, value, onChange }: { name: string; delivery: boolean; address?: string; value: Fulfillment; onChange: (v: Fulfillment) => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-3">
      <div className="min-w-0">
        <p className="text-sm font-medium text-ink">{name}</p>
        {address && <p className="text-xs text-ink/55">{address}</p>}
      </div>
      <div className="flex rounded-full border border-ink/15 p-0.5" role="radiogroup" aria-label={`Réception : ${name}`}>
        {(delivery ? ['delivery', 'pickup'] as const : ['pickup'] as const).map((v) => (
          <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)} className={`min-h-[36px] rounded-full px-3.5 text-xs font-medium ${value === v ? 'bg-burgundy text-white' : 'text-ink/60'}`}>
            {v === 'delivery' ? 'Livraison' : 'Retrait'}
          </button>
        ))}
      </div>
    </div>
  );
}
