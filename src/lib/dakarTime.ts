// Heure de Dakar (Africa/Dakar, UTC+0 toute l'année), quel que soit le réglage
// de l'appareil : la direction peut gérer Ezial depuis un autre pays.
export const DAKAR_TZ = 'Africa/Dakar';

/** Champ « datetime-local » saisi en heure de Dakar → ISO (null si vide ou invalide). */
export function dakarLocalToIso(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value)) return null;
  const d = new Date(`${value}Z`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Premier instant du mois en cours à Dakar. */
export function dakarMonthStartIso(now: Date = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
}

/** Les deux instants tombent-ils le même jour à Dakar ? */
export function sameDakarDay(a: Date, b: Date): boolean {
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return false;
  return a.toISOString().slice(0, 10) === b.toISOString().slice(0, 10);
}
