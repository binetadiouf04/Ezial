import { useState } from 'react';
import { Check, Copy, MessageCircle } from 'lucide-react';
import { whatsappSaveLink } from '@/lib/guestCheckoutCore';

/** Garder le lien de suivi : sur WhatsApp ou copié. */
export default function SaveTrackingLink({ orderNumber, link }: { orderNumber: string; link: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setCopied(true); window.setTimeout(() => setCopied(false), 2500); } catch { window.prompt('Copiez votre lien de suivi :', link); }
  };
  return (
    <>
      <div className="flex flex-col gap-2.5 sm:flex-row">
        <a href={whatsappSaveLink(orderNumber, link)} target="_blank" rel="noopener noreferrer" className="btn-primary flex-1 gap-2"><MessageCircle size={17} aria-hidden="true" /> Garder sur WhatsApp</a>
        <button type="button" onClick={() => void copy()} className="btn-outline flex-1 gap-2">{copied ? <><Check size={16} /> Lien copié</> : <><Copy size={16} aria-hidden="true" /> Copier le lien</>}</button>
      </div>
      <p className="mt-3 text-xs text-ink/55">Ce lien montre votre code de livraison : ne l’envoyez qu’à une personne de confiance.</p>
    </>
  );
}
