import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { MAX_READY_DAYS } from '@/lib/productServiceCore';

/** Deux questions à la vendeuse : livraison en 4 heures (sinon, délai), et cadeau avec l'article. */
export default function ProductServiceEditor({ shopId, productId, urgentOk, onUrgentOk, readyDays, onReadyDays, giftId, onGift, error }: {
  shopId: string | null; productId: string | null; urgentOk: boolean | null; onUrgentOk: (v: boolean) => void;
  readyDays: string; onReadyDays: (v: string) => void; giftId: string; onGift: (id: string) => void; error?: string;
}) {
  const [giftOpen, setGiftOpen] = useState(false);
  const [choices, setChoices] = useState<{ id: string; name: string }[] | null>(null);
  const open = giftOpen || giftId !== '';
  useEffect(() => {
    if (!open || !shopId || choices) return;
    let alive = true;
    void supabase.from('products').select('id, name').eq('shop_id', shopId).eq('status', 'active').is('archived_at', null).order('name').limit(1000)
      .then(({ data }) => { if (alive) setChoices((data ?? []) as { id: string; name: string }[]); });
    return () => { alive = false; };
  }, [open, shopId, choices]);
  const answer = (value: boolean, label: string) => (
    <button
      type="button" role="radio" aria-checked={urgentOk === value} onClick={() => onUrgentOk(value)}
      className={`min-h-[44px] flex-1 rounded-lg border px-3 text-sm font-medium transition-colors ${urgentOk === value ? 'border-burgundy bg-burgundy text-white' : 'border-line bg-white text-ink/70'}`}
    >{label}</button>
  );
  return (
    <>
      <div className="card space-y-3 p-5">
        <h2 className="text-sm font-semibold text-ink">Pouvez-vous faire livrer cet article en 4 heures ?</h2>
        <div className="flex gap-2" role="radiogroup" aria-label="Livraison possible en 4 heures">{answer(true, 'Oui')}{answer(false, 'Non')}</div>
        {error && <p className="text-xs text-burgundy">{error}</p>}
        {urgentOk === false && (
          <>
            <label className="flex items-center gap-2 text-sm text-ink/70">
              Prêt sous
              <select className="input-field w-40 py-1.5 text-sm" value={readyDays} onChange={(e) => onReadyDays(e.target.value)}>
                <option value="">Je ne sais pas</option>
                {Array.from({ length: MAX_READY_DAYS }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n} jour{n > 1 ? 's' : ''}</option>)}
              </select>
            </label>
            <p className="text-xs text-ink/55">La livraison urgente ne sera pas proposée. Vos clientes verront le délai avant de commander.</p>
          </>
        )}
      </div>
      <div className="card space-y-3 p-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-ink">Offrir un cadeau avec cet article ?</h2>
            <p className="mt-0.5 text-xs text-ink/55">Facultatif. Exemple : une colle offerte avec des faux cils.</p>
          </div>
          <button
            type="button" role="switch" aria-checked={open} aria-label="Offrir un cadeau" onClick={() => { if (open) onGift(''); setGiftOpen(!open); }}
            className={`relative h-6 w-11 flex-shrink-0 rounded-full transition-colors ${open ? 'bg-burgundy' : 'bg-ink/15'}`}
          >
            <span className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${open ? 'translate-x-5' : 'translate-x-0'}`} />
          </button>
        </div>
        {open && (
          <>
            <select className="input-field w-full" aria-label="Article offert" value={giftId} onChange={(e) => onGift(e.target.value)}>
              <option value="">{choices ? 'Choisir l’article offert' : 'Chargement…'}</option>
              {(choices ?? []).filter((c) => c.id !== productId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <p className="text-xs text-ink/55">Un cadeau par commande, pris dans votre stock, tant qu’il en reste. Il est ajouté tout seul.</p>
          </>
        )}
      </div>
    </>
  );
}
