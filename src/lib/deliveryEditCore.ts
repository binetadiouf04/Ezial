// Admin : modifier le créneau ou l'adresse d'une commande (docs/sql/admin-modifier-livraison.sql). Code pur, testé ; la base revérifie tout.
import { formatDeliveryWish } from './deliveryDay.ts';

export interface DeliveryDraft { date: string; slot: string; neighborhood: string; address: string; notes: string; lat: number | null; lng: number | null }

const DAY_MS = 86_400_000;
const iso = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** Fin d'un créneau : « 13h–15h » → 15. */
const slotEnd = (slot: string): number => Number(/–(\d+)h/.exec(slot)?.[1] ?? 24);

/** Créneaux encore possibles ce jour-là (heure de Dakar = UTC). */
export function openSlots(date: string, windows: string[], now = Date.now()): string[] {
  return date === iso(now) ? windows.filter((w) => new Date(now).getUTCHours() < slotEnd(w)) : windows;
}

/** Jours proposés : aujourd'hui s'il reste un créneau, puis les 14 suivants, plus le jour déjà choisi. */
export function editableDays(windows: string[], current: string, now = Date.now()): string[] {
  const days = Array.from({ length: 15 }, (_, i) => iso(now + i * DAY_MS)).filter((d) => openSlots(d, windows, now).length > 0);
  return current && !days.includes(current) ? [current, ...days] : days;
}

/** Seulement ce qui a changé ; null si rien n'a changé. */
export function deliveryChanges(before: DeliveryDraft, after: DeliveryDraft): Record<string, string | number> | null {
  const c: Record<string, string | number> = {};
  if (before.date !== after.date || before.slot !== after.slot) { c.date = after.date; c.slot = after.slot; }
  for (const k of ['neighborhood', 'address', 'notes'] as const) if (before[k].trim() !== after[k].trim()) c[k] = after[k].trim();
  if (after.lat !== null && after.lng !== null && (before.lat !== after.lat || before.lng !== after.lng)) { c.lat = after.lat; c.lng = after.lng; }
  return Object.keys(c).length > 0 ? c : null;
}

/** Distance à vol d'oiseau entre l'ancienne et la nouvelle position, en km. */
export function movedKm(before: DeliveryDraft, after: DeliveryDraft): number {
  if (before.lat === null || before.lng === null || after.lat === null || after.lng === null) return 0;
  const r = Math.PI / 180;
  const a = Math.sin(((after.lat - before.lat) * r) / 2) ** 2
    + Math.cos(before.lat * r) * Math.cos(after.lat * r) * Math.sin(((after.lng - before.lng) * r) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(a));
}

/** Message WhatsApp prêt à envoyer à la cliente. */
export function deliveryChangeMessage(firstName: string, d: DeliveryDraft): string {
  const address = d.address.trim(), quartier = d.neighborhood.trim();
  const place = address.toLowerCase().includes(quartier.toLowerCase()) ? address : [address, quartier].filter(Boolean).join(', ');
  return [`Bonjour ${firstName.trim()}, votre livraison Ezial est modifiée.`.replace(' ,', ','),
    `Quand : ${formatDeliveryWish(d.date, d.slot) || 'dès que possible'}`,
    place && `Où : ${place}`, 'Le livreur vous appelle avant de passer.'].filter(Boolean).join('\n');
}
