import { useEffect, useState, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';
import { browserName, externalBrowserUrl, type InAppBrowser } from '@/lib/inAppBrowser';

// Paiement demandé depuis Instagram, Facebook… : un gros bouton pour continuer dans Safari ou Chrome, le lien à copier si le
// bouton ne marche pas, et la possibilité de payer quand même sur place (`children`).
export default function OpenInBrowser({ link, browser, children }: { link: string; browser: InAppBrowser; children: ReactNode }) {
  const [copied, setCopied] = useState(false);
  const [help, setHelp] = useState(false);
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
  // Volontairement très court : une phrase, un bouton. Le reste n'apparaît que si rien ne s'ouvre.
  return (
    <>
      <section className="card p-5 text-center" aria-label="Payer ma commande">
        <p className="text-base text-ink/75">Touchez le bouton pour payer.</p>
        {url && <a href={url} className="btn-primary mt-4 min-h-[52px] w-full text-base">Payer ma commande</a>}
        {!url || help ? (
          <div className="mt-4 space-y-2">
            <button type="button" onClick={() => void copy()} className={`${url ? 'btn-outline' : 'btn-primary'} w-full gap-2`}>
              {copied ? <><Check size={16} aria-hidden="true" /> Lien copié</> : <><Copy size={16} aria-hidden="true" /> Copier le lien</>}
            </button>
            <p className="text-sm text-ink/60">Collez-le dans {name}.</p>
            {!stay && <button type="button" onClick={() => setStay(true)} className="min-h-[44px] w-full text-sm font-medium text-ink/60 underline underline-offset-2">Payer ici quand même</button>}
          </div>
        ) : (
          <button type="button" onClick={() => setHelp(true)} className="mt-2 min-h-[44px] w-full text-sm font-medium text-ink/60 underline underline-offset-2">Rien ne s’ouvre ?</button>
        )}
      </section>
      {stay && children}
    </>
  );
}
