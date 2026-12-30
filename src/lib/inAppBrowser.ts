// Navigateurs intégrés à une application (Instagram, Facebook, TikTok, Snapchat). Le paiement y marche souvent (Wave payé depuis
// Instagram le 29 déc. 2026), mais bien moins qu'ailleurs : on y ajoute un secours pour continuer la même commande dans Safari
// ou Chrome si l'application de paiement ne s'ouvre pas. Fonctions pures, testées.

export interface InAppBrowser { app: 'Instagram' | 'Facebook' | 'TikTok' | 'Snapchat'; os: 'ios' | 'android' | 'autre' }

export function detectInAppBrowser(userAgent: string): InAppBrowser | null {
  const ua = userAgent || '';
  const app = /Instagram/i.test(ua) ? 'Instagram'
    : /FBAN|FBAV|FB_IAB|MessengerForiOS/i.test(ua) ? 'Facebook'
    : /musical_ly|BytedanceWebview|TikTok|\btrill/i.test(ua) ? 'TikTok'
    : /Snapchat/i.test(ua) ? 'Snapchat' : null;
  if (!app) return null;
  return { app, os: /iPhone|iPad|iPod/i.test(ua) ? 'ios' : /Android/i.test(ua) ? 'android' : 'autre' };
}

/** Ouvrir l'application de paiement toute seule après « Payer » ? Jamais dans une application comme Instagram : la page
 *  partirait avant de montrer « Continuer dans Safari », et iPhone ouvre mieux Wave quand la personne touche le bouton. */
export function shouldAutoOpenPayment(asked: boolean | undefined, userAgent: string): boolean {
  return asked === true && detectInAppBrowser(userAgent) === null;
}

/** Adresse qui ouvre `link` dans le navigateur du téléphone ; null si ce n'est pas possible (copie du lien à la place). */
export function externalBrowserUrl(link: string, os: InAppBrowser['os']): string | null {
  if (!/^https:\/\/www\.ezial\.net\//.test(link)) return null;
  const bare = link.slice('https://'.length);
  if (os === 'ios') return `x-safari-https://${bare}`;
  if (os === 'android') return `intent://${bare}#Intent;scheme=https;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;end`;
  return null;
}

export function browserName(os: InAppBrowser['os']): string {
  return os === 'ios' ? 'Safari' : os === 'android' ? 'Chrome' : 'votre navigateur';
}
