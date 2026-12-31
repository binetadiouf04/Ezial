// Aides de navigation du livreur : « Itinéraire » ouvre l'application de cartes du téléphone.
// Aucune distance n'est calculée ici : celle affichée est la distance routière du devis (driver_mission_distance).

export interface GeoPoint {
  latitude: number;
  longitude: number;
}

export type NavigationApp = 'google' | 'apple' | 'waze';

export const navigationAppLabels: Record<NavigationApp, string> = {
  google: 'Google Maps',
  apple: 'Plans (Apple)',
  waze: 'Waze',
};

/**
 * Deep link for one specific navigation app, pointed at exact GPS
 * coordinates — never a routing engine Ezial operates or pays for. Each
 * link falls back to that app's own web/store behavior when the native app
 * isn't installed on the driver's phone, so there's never a dead link —
 * which app is actually installed is for the driver to know, not us, hence
 * letting them pick rather than guessing from the platform.
 */
export function navigationUrl(app: NavigationApp, point: GeoPoint, label?: string): string {
  const { latitude, longitude } = point;
  const encodedLabel = label ? encodeURIComponent(label) : '';
  switch (app) {
    case 'apple':
      return `https://maps.apple.com/?daddr=${latitude},${longitude}${label ? `&q=${encodedLabel}` : ''}`;
    case 'waze':
      return `https://waze.com/ul?ll=${latitude},${longitude}&navigate=yes`;
    case 'google':
    default:
      return `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}${label ? `&destination_place_id=&q=${encodedLabel}` : ''}`;
  }
}

/** Destination d'un itinéraire : coordonnées GPS si connues, sinon adresse écrite. */
export interface NavigationTarget { latitude?: number | null; longitude?: number | null; address?: string | null }

/** true si la cible permet d'ouvrir un itinéraire (GPS complet ou adresse non vide). */
export function hasNavigationTarget(t: NavigationTarget): boolean {
  return (typeof t.latitude === 'number' && typeof t.longitude === 'number') || Boolean(t.address && t.address.trim());
}

/**
 * Lien d'itinéraire pour une application précise, depuis un GPS ou, à défaut, une adresse écrite. Aucune application n'est
 * imposée : l'écran propose toujours Google Maps, Plans (Apple) et Waze (NavigationAppPicker). null sans GPS ni adresse.
 */
export function navigationUrlFor(app: NavigationApp, t: NavigationTarget, label?: string): string | null {
  if (typeof t.latitude === 'number' && typeof t.longitude === 'number') return navigationUrl(app, { latitude: t.latitude, longitude: t.longitude }, label);
  const q = t.address ? encodeURIComponent(t.address.trim()) : '';
  if (!q) return null;
  switch (app) {
    case 'apple': return `https://maps.apple.com/?daddr=${q}`;
    case 'waze': return `https://waze.com/ul?q=${q}&navigate=yes`;
    case 'google':
    default: return `https://www.google.com/maps/dir/?api=1&destination=${q}`;
  }
}

/** tel: link target — lets the phone's own dialer handle formatting/calling. */
export function telHref(phone: string): string {
  return `tel:${phone.replace(/[^0-9+]/g, '')}`;
}
