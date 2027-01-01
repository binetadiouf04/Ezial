import { useEffect, useRef, useState } from 'react';
import { useApp } from '@/store/AppContext';
import { getConsent, openConsentEvent, setConsent } from '@/lib/tracking';

// Demande de la personne (31 déc. 2026) : proposé seulement sur la page d'accueil, jamais sur une fiche produit, le panier ou le
// paiement. Rouvert depuis le pied de page (« Cookies »), il s'affiche sur la page en cours, au-dessus des boutons d'achat ; sa hauteur est réservée en bas de page (--consent-bar-h) et la barre « Payer » se pose au-dessus de lui.
// Choix des traceurs (mesure d'audience Google Analytics, publicité Meta) : « Accepter » et « Refuser » ont le même poids.
// Tant qu'aucun choix n'est fait, rien n'est accepté (voir index.html). Le choix se change à tout moment depuis le pied de page.
const isHomeRoute = (route: string): boolean => ['', '/'].includes(route.split('?')[0]);

export default function ConsentBanner() {
  const { navigate, route } = useApp();
  const [pending, setPending] = useState(false);
  const [reopened, setReopened] = useState(false);
  const open = reopened || (pending && isHomeRoute(route));
  useEffect(() => {
    if (!getConsent()) setPending(true);
    const reopen = () => setReopened(true);
    window.addEventListener(openConsentEvent, reopen);
    return () => window.removeEventListener(openConsentEvent, reopen);
  }, []);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!open || !el) return;
    const root = document.documentElement;
    const apply = () => root.style.setProperty('--consent-bar-h', `${Math.ceil(el.getBoundingClientRect().height)}px`);
    apply();
    root.classList.add('has-consent-bar');
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(apply) : null;
    ro?.observe(el);
    return () => {
      ro?.disconnect();
      root.classList.remove('has-consent-bar');
      root.style.removeProperty('--consent-bar-h');
    };
  }, [open]);
  if (!open) return null;
  const choose = (accept: boolean) => { setConsent(accept); setPending(false); setReopened(false); };
  return (
    <div ref={ref} role="dialog" aria-modal="false" aria-label="Cookies" className="consent-bar fixed inset-x-0 bottom-0 z-[60] flex items-center gap-2 border-t border-line bg-white px-3 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-[0_-4px_16px_rgba(0,0,0,0.06)] sm:inset-x-auto sm:bottom-4 sm:left-4 sm:max-w-md sm:rounded-2xl sm:border">
      <p className="min-w-0 flex-1 text-[11px] leading-snug text-ink/70">
        Cookies d’audience et de publicité. Aucune donnée personnelle transmise. Vous pouvez refuser.{' '}
        <a href="/info/confidentialite/" onClick={(e) => { e.preventDefault(); navigate('/info/confidentialite'); }} className="font-medium text-burgundy underline">En savoir plus</a>
      </p>
      <button type="button" onClick={() => choose(false)} className="btn-outline shrink-0 px-3 py-1.5 text-xs">Refuser</button>
      <button type="button" onClick={() => choose(true)} className="btn-primary shrink-0 px-3 py-1.5 text-xs">Accepter</button>
    </div>
  );
}
