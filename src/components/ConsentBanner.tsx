import { useEffect, useState } from 'react';
import { useApp } from '@/store/AppContext';
import { getConsent, openConsentEvent, setConsent } from '@/lib/tracking';

// Sur la fiche produit (téléphone), le bandeau se pose AU-DESSUS des boutons d'achat (.consent-bar, src/index.css) : il les cachait
// à la première visite (28 déc. 2026).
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
    <div role="dialog" aria-modal="false" aria-label="Cookies" className="consent-bar fixed inset-x-0 bottom-0 z-[60] flex items-center gap-2 border-t border-line bg-white px-3 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-[0_-4px_16px_rgba(0,0,0,0.06)] sm:inset-x-auto sm:bottom-4 sm:left-4 sm:max-w-md sm:rounded-2xl sm:border">
      <p className="min-w-0 flex-1 text-[11px] leading-snug text-ink/70">
        Cookies d’audience et de publicité. Aucune donnée personnelle transmise. Vous pouvez refuser.{' '}
        <a href="/info/confidentialite/" onClick={(e) => { e.preventDefault(); navigate('/info/confidentialite'); }} className="font-medium text-burgundy underline">En savoir plus</a>
      </p>
      <button type="button" onClick={() => choose(false)} className="btn-outline shrink-0 px-3 py-1.5 text-xs">Refuser</button>
      <button type="button" onClick={() => choose(true)} className="btn-primary shrink-0 px-3 py-1.5 text-xs">Accepter</button>
    </div>
  );
}
