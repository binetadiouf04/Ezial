import { CheckCircle2, Clock, Info, MapPin, Navigation, Package, Phone } from 'lucide-react';
import { telHref } from '@/utils/geo';
import type { SupplierStopItem } from '@/lib/driverSupplierStopsCore';
import DriverItemList from './DriverItemList';

// Un arrêt de collecte = UNE carte (demande de la personne, 30 déc. 2026 : « trop d'infos inutiles et de répétitions »).
// Même carte pour une boutique et pour un fournisseur : où aller, quoi prendre, un seul bouton. Jamais de prix.
interface Props {
  number: number;
  name: string;
  place: string;
  phone?: string;
  slotText?: string;
  instructions?: string;
  items: readonly SupplierStopItem[];
  done: boolean;
  /** Colis récupéré mais tournée pas finie : on garde les articles sous les yeux (sacs sans étiquette). */
  showItemsWhenDone?: boolean;
  /** Boutique qui n'a pas encore marqué la commande « prête ». */
  notReady?: boolean;
  busy: boolean;
  disabled: boolean;
  onNavigate?: () => void;
  onCollect: () => void;
  onIncident: () => void;
}

export default function CollectCard({ number, name, place, phone, slotText, instructions, items, done, showItemsWhenDone, notReady, busy, disabled, onNavigate, onCollect, onIncident }: Props) {
  if (done) {
    return (
      <li className="rounded-xl border border-green-200 bg-green-50 px-4 py-3">
        <p className="flex min-h-[28px] items-center gap-3 text-sm font-medium text-green-800"><CheckCircle2 size={22} className="flex-shrink-0 text-green-600" /> <span className="min-w-0 truncate">Récupéré chez {name}</span></p>
        {showItemsWhenDone && <DriverItemList items={items} />}
      </li>
    );
  }
  return (
    <li className="rounded-xl border-2 border-burgundy bg-white p-4">
      <div className="flex items-start gap-3">
        <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-burgundy text-xs font-semibold text-white">{number}</span>
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold text-ink">Récupérer chez {name}</h2>
          {place && <p className="mt-0.5 flex items-start gap-1 text-sm text-ink/60"><MapPin size={14} className="mt-0.5 flex-shrink-0 text-ink/40" /> {place}</p>}
          {slotText && <p className="mt-0.5 flex items-center gap-1 text-sm text-ink/60"><Clock size={14} className="flex-shrink-0 text-ink/40" /> {slotText}</p>}
          {notReady && <p className="mt-1 text-sm font-medium text-orange-700">Pas encore prête</p>}
        </div>
      </div>
      {instructions && (
        <p className="mt-3 flex items-start gap-1.5 rounded-lg bg-cream/70 p-3 text-sm text-ink/75"><Info size={15} className="mt-0.5 flex-shrink-0 text-ink/40" /> {instructions}</p>
      )}
      <DriverItemList items={items} />
      {/* Toujours les deux mêmes boutons, boutique ou fournisseur ; grisé si l'information n'est pas enregistrée. */}
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={onNavigate} disabled={!onNavigate} className="btn-outline min-h-[44px] flex-1 px-3 disabled:cursor-not-allowed disabled:opacity-40"><Navigation size={16} /> Itinéraire</button>
        {phone
          ? <a href={telHref(phone)} className="btn-outline min-h-[44px] flex-1 px-3"><Phone size={16} /> Appeler</a>
          : <button type="button" disabled className="btn-outline min-h-[44px] flex-1 cursor-not-allowed px-3 opacity-40"><Phone size={16} /> Appeler</button>}
      </div>
      {!onNavigate && <p className="mt-2 text-sm text-ink/60">{phone ? 'Position non enregistrée : appelez pour l’adresse.' : 'Position non enregistrée : contactez Ezial.'}</p>}
      <button type="button" onClick={onCollect} disabled={disabled} className="btn-primary mt-2 min-h-[52px] w-full text-base disabled:cursor-not-allowed">
        <Package size={18} /> {busy ? 'Enregistrement…' : 'Colis récupéré'}
      </button>
      <button type="button" onClick={onIncident} className="mt-1 min-h-[44px] w-full text-center text-sm text-ink/50 hover:text-burgundy">Signaler un problème</button>
    </li>
  );
}
