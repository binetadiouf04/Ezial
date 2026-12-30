import { createPortal } from 'react-dom';
import { AlertCircle, X } from 'lucide-react';
import type { Notice } from '@/lib/useAttentionNotice';

// Message bien visible en haut de l'écran quand il manque une information pour commander (taille, couleur, adresse…).
// Il s'ajoute au champ entouré en rouge : la cliente voit tout de suite quoi faire et où. Voir missingInfoCore.ts.
export default function AttentionNotice({ notice, onClose }: { notice: Notice | null; onClose: () => void }) {
  if (!notice) return null;
  return createPortal(
    <div className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+0.75rem)] z-[70] flex justify-center px-4">
      <div key={notice.id} role="alert" className="attention-pop pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-xl bg-red-700 py-3.5 pl-4 pr-2 text-white shadow-xl">
        <AlertCircle size={22} className="mt-px flex-shrink-0" aria-hidden="true" />
        <p className="min-w-0 flex-1 text-[15px] font-semibold leading-snug">{notice.text}</p>
        <button type="button" onClick={onClose} aria-label="Fermer le message" className="-my-2 flex h-10 w-10 flex-shrink-0 items-center justify-center text-white/85 hover:text-white"><X size={18} /></button>
      </div>
    </div>,
    document.body,
  );
}
