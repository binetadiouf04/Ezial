// Navigateurs intégrés à une application (Instagram, Facebook, TikTok, Snapchat). Constat du 29 déc. 2026 : les 4 clientes
// qui ont commandé depuis Instagram ou Facebook n'ont pas pu payer, car ces navigateurs n'ouvrent pas Wave ni Max It.
// On leur propose donc d'ouvrir la page de paiement dans Safari ou Chrome. Fonctions pures, testées.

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
