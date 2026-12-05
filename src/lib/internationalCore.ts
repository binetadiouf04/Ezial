// Ezial International — calculs purs (testés par internationalCore.test.mjs).

/** Parité fixe franc CFA / euro (1 € = 655,957 FCFA). Le client paie en FCFA (XOF) ; l'euro n'est qu'un affichage. */
export const XOF_PER_EUR = 655.957;

export function xofToEur(xof: number): number {
  return Math.round((xof / XOF_PER_EUR) * 100) / 100;
}

export function formatEur(eur: number): string {
  return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: Number.isInteger(eur) ? 0 : 2, maximumFractionDigits: 2 }).format(eur);
}

/** Montant dans la devise d'affichage de la destination (EUR, CAD…), sans décimales inutiles. */
export function formatMoney(amount: number, currency: string): string {
  return new Intl.NumberFormat('fr-FR', { style: 'currency', currency, minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 }).format(amount);
}

export function formatDays(min: number | null, max: number | null): string | null {
  if (min && max) return min === max ? `${min} jours` : `${min} à ${max} jours`;
  if (max) return `${max} jours maximum`;
  return null;
}

/** Retire les accents et met en minuscules, pour comparer une ville saisie à une ville desservie. */
export function normalizeCity(value: string): string {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '');
}

/** Ville desservie correspondant à la ville de résidence saisie (accents, casse et tirets ignorés), sinon null. */
export function matchServedCity<T extends { name: string }>(residenceCity: string | null | undefined, cities: T[]): T | null {
  const key = normalizeCity(residenceCity ?? '');
  if (!key) return null;
  return cities.find((c) => normalizeCity(c.name) === key) ?? null;
}

// ─── Points de retrait : liens de contact et d'itinéraire ───

interface PointLinkSource {
  address?: string | null; postalCode?: string | null; phone?: string | null; whatsapp?: string | null;
  latitude?: number | null; longitude?: number | null; mapsUrl?: string | null;
}

/** Lien Google Maps du point : lien saisi dans l'Admin, sinon itinéraire vers les coordonnées GPS, sinon vers l'adresse ; null sans aucune de ces informations. */
export function pickupDirectionsUrl(p: PointLinkSource, cityName?: string | null): string | null {
  if (p.mapsUrl && /^https:\/\//i.test(p.mapsUrl)) return p.mapsUrl;
  if (typeof p.latitude === 'number' && typeof p.longitude === 'number') {
    return `https://www.google.com/maps/dir/?api=1&destination=${p.latitude},${p.longitude}`;
  }
  const address = [p.address, p.postalCode, cityName].filter((x) => x && String(x).trim()).join(', ');
  return p.address ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}` : null;
}

/** Lien d'appel (tel:) à partir d'un numéro saisi ; null si vide. */
export function telUrl(phone: string | null | undefined): string | null {
  const n = String(phone ?? '').replace(/[^\d+]/g, '');
  return n.length >= 6 ? `tel:${n}` : null;
}

/** Lien WhatsApp (wa.me) à partir d'un numéro international ; null si vide ou invalide. */
export function whatsappUrl(phone: string | null | undefined): string | null {
  const digits = String(phone ?? '').replace(/\D/g, '');
  return digits.length >= 8 ? `https://wa.me/${digits}` : null;
}
