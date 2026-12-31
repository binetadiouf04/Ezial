import { useEffect, useState, type ReactNode } from 'react';
import { CheckCircle2, Loader2, X } from 'lucide-react';
import { supabase } from '@/lib/supabaseClient';
import { customerChanges, sizeOption, variantChoices, warnAfterItemChange, type CustomerDraft, type VariantChoice } from '@/lib/orderFixCore';

const errorText = (e: { code?: string; message: string }) => (e.code === 'P0001' ? e.message : 'Modification impossible pour le moment. Réessayez.');

function Shell({ title, busy, onClose, children }: { title: string; busy: boolean; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-4 sm:items-center" role="presentation" onClick={() => !busy && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className="card max-h-[90vh] w-full max-w-md space-y-4 overflow-y-auto p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <h3 className="font-display text-lg font-semibold text-ink">{title}</h3>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Fermer" className="flex min-h-[44px] min-w-[44px] items-center justify-end text-ink/50 hover:text-ink"><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Done({ text, onClose }: { text: string; onClose: () => void }) {
  return (
    <>
      <p className="flex items-start gap-2 rounded-xl bg-green-50 p-3 text-sm text-green-700" role="status"><CheckCircle2 size={16} className="mt-0.5 shrink-0" /> {text}</p>
      <button type="button" onClick={onClose} className="btn-outline w-full">Fermer</button>
    </>
  );
}

/** Admin : corriger le nom ou le téléphone de la cliente. */
export function CustomerFixDialog({ orderId, initial, onClose, onSaved }: { orderId: string; initial: CustomerDraft; onClose: () => void; onSaved: () => void }) {
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const changes = customerChanges(initial, draft);
  const close = () => { if (done) onSaved(); onClose(); };
  const save = async () => {
    if (!changes || busy) return;
    setBusy(true); setError('');
    const { data, error: e } = await supabase.rpc('admin_update_order_customer', { p_order_id: orderId, p_changes: changes });
    setBusy(false);
    if (e) { setError(errorText(e)); return; }
    setDone(data?.driverNotified === true ? 'Enregistré. Le livreur est prévenu.' : 'Enregistré.');
  };
  return (
    <Shell title="Corriger la cliente" busy={busy} onClose={close}>
      {done ? <Done text={done} onClose={close} /> : (
        <>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs text-ink/55">Prénom<input className="input-field mt-1 w-full" maxLength={80} value={draft.firstName} onChange={(e) => setDraft({ ...draft, firstName: e.target.value })} /></label>
            <label className="text-xs text-ink/55">Nom<input className="input-field mt-1 w-full" maxLength={80} value={draft.lastName} onChange={(e) => setDraft({ ...draft, lastName: e.target.value })} /></label>
          </div>
          <label className="block text-xs text-ink/55">Téléphone<input className="input-field mt-1 w-full" type="tel" inputMode="tel" maxLength={24} value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} /></label>
          {changes?.phone && <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">En cas de remboursement, l’argent partira vers ce nouveau numéro.</p>}
          {error && <p className="rounded-xl bg-burgundy/5 p-3 text-sm text-burgundy" role="alert">{error}</p>}
          <button type="button" className="btn-primary w-full" disabled={!changes || busy} onClick={() => void save()}>{busy ? <Loader2 size={16} className="animate-spin" /> : 'Enregistrer'}</button>
        </>
      )}
    </Shell>
  );
}

const OTHER = '__autre__';

/** Admin : changer la taille ou la couleur d'un article déjà commandé, au même prix. */
export function ItemFixDialog({ itemId, productName, options, onClose, onSaved }: { itemId: string; productName: string; options: Record<string, string>; onClose: () => void; onSaved: () => void }) {
  const [choices, setChoices] = useState<VariantChoice[] | null>(null);
  const [picked, setPicked] = useState('');
  const [other, setOther] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const option = sizeOption(options);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { data: item } = await supabase.from('order_items').select('product_id').eq('id', itemId).maybeSingle();
      const { data, error: e } = item ? await supabase.from('product_variants').select('id, attributes, stock').eq('product_id', item.product_id as string) : { data: null, error: true };
      if (cancelled) return;
      setChoices(e || !data ? [] : variantChoices(data as { id: string; attributes: Record<string, string> | null; stock: number }[], options));
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemId]);
  const ready = picked === OTHER ? other.trim() !== '' : picked !== '';
  const close = () => { if (done) onSaved(); onClose(); };
  const save = async () => {
    if (!ready || busy) return;
    setBusy(true); setError('');
    const free = picked === OTHER;
    const { data, error: e } = await supabase.rpc('admin_change_order_item', { p_item_id: itemId, p_variant_id: free ? null : picked, p_option: free ? option : null, p_value: free ? other.trim() : null });
    setBusy(false);
    if (e) { setError(errorText(e)); return; }
    setDone(`Enregistré. ${warnAfterItemChange(typeof data?.supplier === 'string' ? data.supplier : null, data?.driverNotified === true)}`);
  };
  return (
    <Shell title="Changer l’article" busy={busy} onClose={close}>
      {done ? <Done text={done} onClose={close} /> : (
        <>
          <p className="text-sm text-ink">{productName} <span className="font-semibold text-burgundy">{Object.values(options).join(' · ')}</span></p>
          {choices === null ? <Loader2 size={18} className="mx-auto animate-spin text-ink/40" /> : (
            <label className="block text-xs text-ink/55">Remplacer par
              <select className="input-field mt-1 w-full" value={picked} onChange={(e) => setPicked(e.target.value)}>
                <option value="">Choisir</option>
                {choices.filter((c) => !c.current).map((c) => <option key={c.id} value={c.id} disabled={c.stock <= 0}>{c.label}{c.stock <= 0 ? ' (rupture)' : ` (${c.stock} en stock)`}</option>)}
                {option && <option value={OTHER}>Autre {option.toLowerCase()}, pas sur le site</option>}
              </select>
            </label>
          )}
          {picked === OTHER && option && (
            <label className="block text-xs text-ink/55">{option}
              <input className="input-field mt-1 w-full" maxLength={30} placeholder="Ex : 2XL" value={other} onChange={(e) => setOther(e.target.value)} />
              <span className="mt-1 block">Vérifiez d’abord avec la boutique ou le fournisseur : le stock du site ne change pas.</span>
            </label>
          )}
          <p className="text-xs text-ink/55">Le prix payé ne change pas.</p>
          {error && <p className="rounded-xl bg-burgundy/5 p-3 text-sm text-burgundy" role="alert">{error}</p>}
          <button type="button" className="btn-primary w-full" disabled={!ready || busy} onClick={() => void save()}>{busy ? <Loader2 size={16} className="animate-spin" /> : 'Enregistrer'}</button>
        </>
      )}
    </Shell>
  );
}
