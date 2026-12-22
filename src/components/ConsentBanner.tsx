import { useEffect, useState } from 'react';
import { useApp } from '@/store/AppContext';
import { getConsent, openConsentEvent, setConsent } from '@/lib/tracking';

// Choix des traceurs (mesure d'audience Google Analytics, publicité Meta) : « Accepter » et « Refuser » ont le même poids.
// Tant qu'aucun choix n'est fait, rien n'est accepté (voir index.html). Le choix se change à tout moment depuis le pied de page.
export default function ConsentBanner() {
  const { navigate } = useApp();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!getConsent()) setOpen(true);
    const reopen = () => setOpen(true);
    window.addEventListener(openConsentEvent, reopen);
    return () => window.removeEventListener(openConsentEvent, reopen);
  }, []);
  if (!open) return null;
  const choose = (accept: boolean) => { setConsent(accept); setOpen(false); };
  return (
    <div role="dialog" aria-modal="false" aria-labelledby="consent-title" className="fixed inset-x-0 bottom-0 z-[60] border-t border-line bg-white p-4 shadow-[0_-8px_30px_rgba(0,0,0,0.08)] sm:inset-x-auto sm:bottom-4 sm:left-4 sm:max-w-md sm:rounded-2xl sm:border">
      <p id="consent-title" className="text-sm font-semibold text-ink">Vos choix sur les cookies</p>
      <p className="mt-1.5 text-xs leading-relaxed text-ink/65">
        Ezial mesure son audience (Google Analytics) et mesure l’efficacité de ses publicités (Meta : Facebook et Instagram). Aucun nom, téléphone ni e-mail n’est transmis. Vous pouvez refuser, et changer d’avis à tout moment en bas de page.{' '}
        <a href="/info/confidentialite/" onClick={(e) => { e.preventDefault(); navigate('/info/confidentialite'); }} className="font-medium text-burgundy underline">En savoir plus</a>
      </p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button type="button" onClick={() => choose(false)} className="btn-outline px-4 py-2.5 text-sm">Refuser</button>
        <button type="button" onClick={() => choose(true)} className="btn-primary px-4 py-2.5 text-sm">Accepter</button>
      </div>
    </div>
  );
}
