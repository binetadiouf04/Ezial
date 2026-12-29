import { useEffect, useState, type ReactNode } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { browserName, externalBrowserUrl, type InAppBrowser } from '@/lib/inAppBrowser';

// Paiement demandé depuis Instagram, Facebook… : un gros bouton pour continuer dans Safari ou Chrome, le lien à copier si le
// bouton ne marche pas, et la possibilité de payer quand même sur place (`children`).
export default function OpenInBrowser({ link, browser, children }: { link: string; browser: InAppBrowser; children: ReactNode }) {
  const [copied, setCopied] = useState(false);
  const [stay, setStay] = useState(false);
  const name = browserName(browser.os);
  const url = externalBrowserUrl(link, browser.os);
  // iPhone : Safari est ouvert tout de suite, une seule fois par commande (demande de la personne, 29 déc. 2026). Si
  // l'application le refuse, rien ne se passe et le bouton reste là. Android : seulement au toucher, sinon certaines
  // applications affichent une page d'erreur à la place de la commande.
  useEffect(() => {
    if (browser.os !== 'ios' || !url) return;
    const key = `ezial-safari-ouvert-${link.split('?')[0]}`;
    try {
      if (window.sessionStorage.getItem(key)) return;
      window.sessionStorage.setItem(key, '1');
    } catch { return; } // sans mémoire, on risquerait de le rouvrir en boucle
    window.location.assign(url);
  }, [browser.os, url, link]);
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setCopied(true); } catch { window.prompt('Copiez ce lien :', link); }
  };
  return (
    <>
      <section className="card border-2 border-burgundy p-5" aria-labelledby="ouvrir-navigateur">
        <h2 id="ouvrir-navigateur" className="text-lg font-semibold text-ink">Pour payer, ouvrez cette page dans {name}</h2>
        <p className="mt-1 text-sm text-ink/70">Wave et Orange Money s’ouvrent mal dans {browser.app}. Votre commande est bien gardée.</p>
        {url && <a href={url} className="btn-primary mt-4 w-full gap-2"><ExternalLink size={17} aria-hidden="true" /> Ouvrir dans {name}</a>}
        <button type="button" onClick={() => void copy()} className={`${url ? 'btn-outline mt-3' : 'btn-primary mt-4'} w-full gap-2`}>
          {copied ? <><Check size={16} aria-hidden="true" /> Lien copié : collez-le dans {name}</> : <><Copy size={16} aria-hidden="true" /> Copier le lien de paiement</>}
        </button>
        <p className="mt-3 text-sm text-ink/60">Rien ne s’ouvre ? Touchez ••• en haut de l’écran, puis « Ouvrir dans le navigateur ».</p>
        {!stay && <button type="button" onClick={() => setStay(true)} className="mt-2 min-h-[44px] w-full text-center text-sm font-medium text-ink/60 underline underline-offset-2">Payer ici quand même</button>}
      </section>
      {stay && children}
    </>
  );
}
