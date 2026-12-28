import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

/** Copier le lien de suivi d'une commande sans compte. */
export default function SaveTrackingLink({ link }: { link: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setCopied(true); window.setTimeout(() => setCopied(false), 2500); } catch { window.prompt('Copiez votre lien de suivi :', link); }
  };
  return (
    <>
      <button type="button" onClick={() => void copy()} className="btn-primary w-full gap-2">{copied ? <><Check size={16} aria-hidden="true" /> Lien copié</> : <><Copy size={16} aria-hidden="true" /> Copier le lien</>}</button>
      <p className="mt-3 text-xs text-ink/55">Ce lien montre votre code de livraison : ne le partagez pas.</p>
    </>
  );
}
