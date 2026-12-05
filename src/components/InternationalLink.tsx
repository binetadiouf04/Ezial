import type { MouseEvent, ReactNode } from 'react';
import { useApp } from '@/store/AppContext';
import { INTERNATIONAL_PATH } from '@/shared/internationalLinks';

// Liens discrets vers les pages « Livraison internationale ». Rendus seulement
// par des composants qui ont vérifié que l'offre est activée en base
// (usePublicInternationalInfo()?.enabled === true) : rien n'apparaît sinon.

// Un vrai <a href> (suivi par les moteurs, ouvrable dans un nouvel onglet) ;
// un clic simple navigue dans l'application.
// countries : avec un seul pays proposé, le lien mène à la page de ce pays ;
// sinon (ou sans countries) à la page principale. Adresses avec barre finale.
export default function InternationalLink({ countries, className, children }: { countries?: { path: string }[]; className?: string; children: ReactNode }) {
  const { navigate } = useApp();
  const path = countries?.length === 1 ? countries[0].path : INTERNATIONAL_PATH;
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(path.replace(/\/+$/, '') || '/');
  };
  return <a href={path} onClick={onClick} className={className}>{children}</a>;
}
