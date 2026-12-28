import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

/** Ligne « Copier le lien » d'une commande sans compte ; l'avertissement n'apparaît qu'une fois le lien copié. */
export default function SaveTrackingLink({ link }: { link: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setCopied(true); } catch { window.prompt('Copiez votre lien de suivi :', link); }
  };
  return (
    <div>
      <button type="button" onClick={() => void copy()} className="flex min-h-[44px] w-full items-center gap-2 text-left text-sm text-ink/75 hover:text-burgundy">
        {copied ? <Check size={15} className="text-green-700" aria-hidden="true" /> : <Copy size={15} className="text-ink/40" aria-hidden="true" />} {copied ? 'Lien copié' : 'Copier le lien de ma commande'}
      </button>
      {copied && <p className="pb-2.5 text-xs text-ink/55">Ce lien montre votre code de livraison : ne le partagez pas.</p>}
    </div>
  );
}
