import { useEffect, useState } from 'react';
import { Download, Loader2, Share2, X } from 'lucide-react';
import type { GiftOrder } from '@/lib/giftOrdersCore';
import { drawGiftSheet } from '@/lib/giftSheet';

/** Photo du colis : nom, adresse, numéro et articles, à envoyer à la personne qui prépare. */
export default function GiftSheetDialog({ order, onClose }: { order: GiftOrder; onClose: () => void }) {
  const [sheet, setSheet] = useState<{ file: File; url: string } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    let url = '';
    void drawGiftSheet(order).catch(() => null).then((file) => {
      if (cancelled) return;
      if (!file) { setFailed(true); return; }
      url = URL.createObjectURL(file);
      setSheet({ file, url });
    });
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url); };
  }, [order]);
  const canShare = sheet !== null && typeof navigator.canShare === 'function' && navigator.canShare({ files: [sheet.file] });
  const share = () => { if (sheet) void navigator.share({ files: [sheet.file] }).catch(() => { /* fermé par la personne */ }); };
  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-ink/60" role="dialog" aria-modal="true" aria-label="Photo du colis">
      <div className="flex items-center justify-between gap-2 bg-white px-4 py-3 pt-[calc(0.75rem+env(safe-area-inset-top))]">
        <p className="text-sm font-semibold text-ink">Photo du colis</p>
        <button type="button" onClick={onClose} aria-label="Fermer" className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-cream"><X size={20} /></button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {sheet ? <img src={sheet.url} alt={`Colis ${order.number}`} className="mx-auto w-full max-w-lg rounded-lg bg-white" />
          : <div className="card mx-auto max-w-lg p-10 text-center text-sm text-ink/60">{failed ? 'Photo impossible à créer. Fermez et réessayez.' : <><Loader2 size={20} className="mx-auto mb-2 animate-spin text-ink/30" />Je prépare la photo…</>}</div>}
      </div>
      {sheet && (
        <div className="flex gap-2 bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          {canShare && <button type="button" onClick={share} className="btn-primary min-h-[48px] flex-1"><Share2 size={16} /> Envoyer ou enregistrer</button>}
          <a href={sheet.url} download={sheet.file.name} className={`${canShare ? 'btn-outline' : 'btn-primary flex-1'} min-h-[48px]`}><Download size={16} /> Télécharger</a>
        </div>
      )}
    </div>
  );
}
