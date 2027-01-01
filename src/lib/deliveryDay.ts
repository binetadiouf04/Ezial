// Jour de livraison souhaité, stocké « AAAA-MM-JJ » (champ date du paiement) :
// affiché en clair, « dimanche 22 novembre ». Date du calendrier, sans fuseau horaire
// (jamais décalée d'un jour). Toute autre valeur est rendue telle quelle.
export function formatDeliveryDay(value: string | null | undefined): string {
  const v = (value ?? '').trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return v;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));
  if (Number.isNaN(d.getTime()) || d.getUTCDate() !== Number(m[3])) return v;
  return d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
}

/** « dimanche 22 novembre · 09h–12h » ; le créneau seul ou le jour seul si l'autre manque. */
export function formatDeliveryWish(date: string | null | undefined, window: string | null | undefined): string {
  return [formatDeliveryDay(date), (window ?? '').trim()].filter(Boolean).join(' · ');
}

const DAY_MS = 86_400_000;
const isoDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** Jours proposés en livraison normale : à partir de DEMAIN à Dakar (UTC toute l'année), quel que soit le fuseau du téléphone. */
export const NORMAL_DELIVERY_DAYS = 30;
export function normalDeliveryDays(now: number = Date.now(), count = NORMAL_DELIVERY_DAYS, readyDays = 1): string[] {
  // `readyDays` : délai du plus long article à préparer (1 = demain).
  return Array.from({ length: count }, (_, i) => isoDay(now + (i + Math.max(1, readyDays)) * DAY_MS));
}

/** Aujourd'hui, un jour passé ou trop lointain : refusé (aujourd'hui = livraison urgente seulement ; la base le vérifie aussi). */
export function isNormalDeliveryDay(date: string | null | undefined, now: number = Date.now(), readyDays = 1): boolean {
  return Boolean(date) && normalDeliveryDays(now, NORMAL_DELIVERY_DAYS, readyDays).includes(date as string);
}

/** « Demain · mardi 29 décembre », puis « mercredi 30 décembre ». */
export function normalDayLabel(date: string, now: number = Date.now()): string {
  return date === isoDay(now + DAY_MS) ? `Demain · ${formatDeliveryDay(date)}` : formatDeliveryDay(date);
}
