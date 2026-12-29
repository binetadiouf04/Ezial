import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { browserName, externalBrowserUrl, type InAppBrowser } from '@/lib/inAppBrowser';

// Secours, sous les boutons de paiement, dans Instagram, Facebook, Snapchat… (29 déc. 2026). Le paiement s'y lance directement,
// comme ailleurs : une cliente a payé avec Wave depuis Instagram en 5 secondes. Mais si l'application ne s'ouvre pas, la même
// commande continue dans Safari ou Chrome. Jamais ouvert tout seul : cela couperait un paiement qui marche.
export default function OpenInBrowser({ link, browser }: { link: string; browser: InAppBrowser }) {
  const [copied, setCopied] = useState(false);
  const name = browserName(browser.os);
  const url = externalBrowserUrl(link, browser.os);
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setCopied(true); } catch { window.prompt('Copiez ce lien :', link); }
  };
  return (
    <section className="card p-5 text-center" aria-label="Le paiement ne s’ouvre pas">
      <p className="text-sm font-semibold text-ink">Rien ne s’ouvre ?</p>
      {url && <a href={url} className="btn-outline mt-3 w-full">Continuer dans {name}</a>}
      <button type="button" onClick={() => void copy()} className={url ? 'mt-2 inline-flex min-h-[44px] items-center gap-2 text-sm font-medium text-ink/60 underline underline-offset-2' : 'btn-outline mt-3 w-full gap-2'}>
        {copied ? <><Check size={15} aria-hidden="true" /> Lien copié, collez-le dans {name}</> : <><Copy size={15} aria-hidden="true" /> Copier le lien</>}
      </button>
    </section>
  );
}
