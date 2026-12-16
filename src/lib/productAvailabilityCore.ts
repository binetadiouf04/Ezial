// Stock propre d'Ezial disponible à une date (products.available_from, réglée par
// l'équipe Ezial). Code pur, testé par productAvailabilityCore.test.mjs.
// Heure de Dakar = UTC toute l'année (Africa/Dakar, UTC+0, sans heure d'été) :
// les calculs utilisent donc les champs UTC, sans dépendre du fuseau de l'appareil.

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

export const NOTIFY_ME_LABEL = 'Me prévenir quand il est disponible';
export const ALERT_ON_LABEL = 'Alerte activée';

function toTime(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
}

/** Vrai tant que la date de disponibilité n'est pas atteinte. */
export function isPendingAvailability(availableFrom: string | null | undefined, now: number = Date.now()): boolean {
  const t = toTime(availableFrom);
  return t !== null && t > now;
}

/** « 21 décembre » (année ajoutée si elle diffère de l'année en cours, heure de Dakar). */
export function availabilityDayLabel(availableFrom: string, now: number = Date.now()): string {
  const t = toTime(availableFrom);
  if (t === null) return '';
  const d = new Date(t);
  const label = `${d.getUTCDate() === 1 ? '1er' : d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  return d.getUTCFullYear() === new Date(now).getUTCFullYear() ? label : `${label} ${d.getUTCFullYear()}`;
}

/** « Ce produit sera disponible le 21 décembre. » */
export function availabilityMessage(availableFrom: string, now: number = Date.now()): string {
  return `Ce produit sera disponible le ${availabilityDayLabel(availableFrom, now)}.`;
}

/** Valeur d'un champ date (AAAA-MM-JJ) à partir d'une date enregistrée, jour de Dakar. */
export function dakarDateInputValue(availableFrom: string | null | undefined): string {
  const t = toTime(availableFrom);
  return t === null ? '' : new Date(t).toISOString().slice(0, 10);
}

/** Jour choisi (AAAA-MM-JJ) → minuit à Dakar, en ISO. Null si la saisie est invalide. */
export function dakarDateToIso(day: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const iso = `${day}T00:00:00.000Z`;
  const t = Date.parse(iso);
  return Number.isFinite(t) && new Date(t).toISOString() === iso ? iso : null;
}
