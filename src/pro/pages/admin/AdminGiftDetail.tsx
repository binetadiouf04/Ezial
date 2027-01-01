import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Check, Image as ImageIcon, Link2, Loader2, MessageCircle, Pencil, Plus, Printer, Trash2 } from 'lucide-react';
import SmartImage from '@/components/SmartImage';
import { resolveImageUrl } from '@/lib/supabaseCatalog';
import { trackingLink } from '@/lib/guestCheckoutCore';
import { whatsappLink } from '@/lib/sellerContactCore';
import { giftCanChange, giftError, giftTrackingMessage, giftValue, optionsText, personName, type GiftKind, type GiftOrder, type GiftPerson } from '@/lib/giftOrdersCore';
import { addGiftItems, cancelGift, fetchGiftOrders, removeGiftItem, updateGift } from '@/lib/supabaseGifts';
import { usePro } from '../../ProContext';
import { formatFCFA } from '../../data';
import CollabStepCard from '../../components/CollabStepCard';
import GiftItemPicker from '../../components/GiftItemPicker';
import GiftPersonFields from '../../components/GiftPersonFields';
import GiftSheetDialog from '../../components/GiftSheetDialog';
import { GIFTS_ROUTE } from './AdminGifts';

/** Un colis offert : articles, adresse, photo pour la préparation, lien de suivi et étapes. */
export default function AdminGiftDetail({ orderId }: { orderId: string }) {
  const { navigate } = usePro();
  const [order, setOrder] = useState<GiftOrder | null | undefined>(undefined);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<{ kind: GiftKind; person: GiftPerson } | null>(null);
  const [confirm, setConfirm] = useState('');
  const [sheet, setSheet] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const list = await fetchGiftOrders();
    if (list) setOrder(list.find((o) => o.id === orderId) ?? null);
    else { setError('Colis non chargé. Réessayez.'); setOrder((o) => o ?? null); }
  }, [orderId]);
  useEffect(() => { void load(); }, [load]);
  const act = async (action: () => Promise<string | null>, done?: () => void) => {
    if (busy) return;
    setBusy(true); setError('');
    const problem = await action();
    if (problem) setError(problem); else { setConfirm(''); done?.(); await load(); }
    setBusy(false);
  };

  const back = <button type="button" onClick={() => navigate(GIFTS_ROUTE)} className="flex min-h-[44px] items-center gap-1.5 text-sm text-ink/50 hover:text-ink"><ArrowLeft size={16} /> Collabs et concours</button>;
  if (order === undefined) return <div className="py-16 text-center"><Loader2 size={20} className="mx-auto animate-spin text-ink/30" /></div>;
  if (order === null) return <div>{back}<p className="card p-8 text-center text-sm text-ink/55">{error || 'Colis introuvable.'}</p></div>;

  const open = giftCanChange(order);
  const link = order.trackingKey ? trackingLink(order.number, order.trackingKey) : '';
  const whatsapp = link ? whatsappLink(order.phone, giftTrackingMessage(order.firstName, link)) : null;
  const copy = () => { void navigator.clipboard.writeText(link).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 2500); }).catch(() => setError('Copie impossible. Réessayez.')); };
  const save = () => {
    if (!editing) return;
    const problem = giftError(editing.person, null);
    if (problem) { setError(problem); return; }
    void act(() => updateGift(order.id, editing.kind, editing.person), () => setEditing(null));
  };

  return (
    <div className="space-y-4">
      {back}
      <div>
        <h1 className="font-display text-2xl font-semibold text-ink">{personName(order)}</h1>
        <p className="text-sm text-ink/55">{order.kind === 'contest' ? 'Jeu concours' : 'Collab'} · {order.number} · valeur {formatFCFA(giftValue(order.items))}</p>
      </div>
      {error && <p role="alert" className="rounded-lg bg-burgundy/5 p-3 text-sm text-burgundy">{error}</p>}
      {order.step === 'cancelled' ? <p className="card p-4 text-sm text-ink/60">Colis annulé. Le stock a été rendu.</p> : (
        <div className="space-y-2">
          <button type="button" onClick={() => setSheet(true)} className="btn-primary min-h-[48px] w-full"><ImageIcon size={16} /> Photo du colis</button>
          {link && (
            <div className="flex gap-2">
              <button type="button" onClick={copy} className="btn-outline min-h-[44px] flex-1 px-3">{copied ? <><Check size={16} /> Lien copié</> : <><Link2 size={16} /> Copier le suivi</>}</button>
              {whatsapp && <a href={whatsapp} target="_blank" rel="noopener noreferrer" className="btn-outline min-h-[44px] flex-1 px-3"><MessageCircle size={16} /> Envoyer</a>}
            </div>
          )}
        </div>
      )}

      <section className="card space-y-3 p-4" aria-label="Destinataire">
        {editing ? (
          <>
            <GiftPersonFields kind={editing.kind} person={editing.person} onKind={(kind) => setEditing({ ...editing, kind })} onPerson={(person) => setEditing({ ...editing, person })} />
            <div className="flex gap-2">
              <button type="button" disabled={busy} onClick={save} className="btn-primary min-h-[48px] flex-1">{busy ? 'Enregistrement…' : 'Enregistrer'}</button>
              <button type="button" disabled={busy} onClick={() => { setEditing(null); setError(''); }} className="btn-outline min-h-[48px]">Annuler</button>
            </div>
          </>
        ) : (
          <>
            <div className="text-sm">
              <p className={order.address ? 'text-ink' : 'font-medium text-burgundy'}>{order.address || 'Adresse à compléter'}</p>
              {order.notes && <p className="text-ink/60">{order.notes}</p>}
              <p className={order.phone ? 'text-ink/60' : 'font-medium text-burgundy'}>{order.phone || 'Téléphone à compléter'}</p>
            </div>
            {open && <button type="button" onClick={() => setEditing({ kind: order.kind, person: { firstName: order.firstName, lastName: order.lastName, phone: order.phone, address: order.address, notes: order.notes } })} className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-medium text-burgundy"><Pencil size={15} /> Modifier</button>}
          </>
        )}
      </section>

      <section className="card space-y-3 p-4" aria-labelledby="articles-colis">
        <h2 id="articles-colis" className="text-sm font-semibold text-ink">{order.items.length} article{order.items.length > 1 ? 's' : ''}</h2>
        {order.items.map((i) => (
          <div key={i.id} className="rounded-xl border border-line bg-white p-2">
            <div className="flex items-center gap-3">
              {i.photo ? <SmartImage src={resolveImageUrl(i.photo)} alt="" className="h-20 w-16 flex-shrink-0 rounded-lg object-cover" /> : <span className="flex h-20 w-16 flex-shrink-0 items-center justify-center rounded-lg bg-ink/5 text-center text-xs text-ink/40">Sans photo</span>}
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-medium text-ink">{i.quantity > 1 && `${i.quantity} × `}{i.name}</p>
                {optionsText(i.options) && <p className="text-ink/60">{optionsText(i.options)}</p>}
                {i.note && <p className="font-medium text-burgundy">{i.note}</p>}
                <p className="text-ink/45">{i.offSite ? 'Pas sur le site' : i.owned ? 'Déjà avec vous' : i.place ? `À récupérer : ${i.place}` : 'Chez Ezial'}</p>
              </div>
              {open && <button type="button" aria-label={`Enlever ${i.name}`} onClick={() => setConfirm(i.id)} className="flex h-11 w-11 flex-shrink-0 items-center justify-center text-ink/50 hover:text-burgundy"><Trash2 size={17} /></button>}
            </div>
            {confirm === i.id && (
              <div className="mt-2 flex items-center gap-2 rounded-lg bg-cream p-2 text-sm">
                <span className="flex-1 text-ink">Enlever cet article ?</span>
                <button type="button" disabled={busy} onClick={() => void act(() => removeGiftItem(i.id))} className="btn-primary min-h-[44px] px-4 py-2">Oui</button>
                <button type="button" disabled={busy} onClick={() => setConfirm('')} className="btn-outline min-h-[44px] px-4 py-2">Non</button>
              </div>
            )}
          </div>
        ))}
        {open && (adding
          ? <div className="space-y-2"><GiftItemPicker onAdd={(d) => void act(() => addGiftItems(order.id, [d]), () => setAdding(false))} /><button type="button" onClick={() => setAdding(false)} className="min-h-[44px] text-sm text-ink/55">Fermer</button></div>
          : <button type="button" disabled={busy} onClick={() => setAdding(true)} className="btn-outline min-h-[48px] w-full">{busy ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />} Ajouter un article</button>)}
      </section>

      <CollabStepCard key={order.step} orderId={order.id} onChanged={() => void load()} />
      <button type="button" onClick={() => navigate(`/admin/commandes/${order.id}`)} className="btn-outline min-h-[48px] w-full"><Printer size={16} /> Étiquette et fiche commande</button>
      {open && (confirm === 'cancel' ? (
        <div className="card space-y-2 p-4">
          <p className="text-sm text-ink">Annuler ce colis ? Les articles reviennent en stock.</p>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => void act(() => cancelGift(order.id))} className="btn-primary min-h-[44px] flex-1">Oui, annuler</button>
            <button type="button" disabled={busy} onClick={() => setConfirm('')} className="btn-outline min-h-[44px] flex-1">Non</button>
          </div>
        </div>
      ) : <button type="button" onClick={() => setConfirm('cancel')} className="min-h-[44px] w-full text-sm text-burgundy">Annuler ce colis</button>)}
      {sheet && <GiftSheetDialog order={order} onClose={() => setSheet(false)} />}
    </div>
  );
}
