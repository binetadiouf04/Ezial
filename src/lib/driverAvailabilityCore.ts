// Disponibilité des livreurs vue par l'admin (Admin > Livreurs). Code pur, testé par driverAvailabilityCore.test.mjs.
export interface DriverAvailability { available: boolean | null; updatedAt: string | null; active: number }

export function parseAvailability(data: unknown): Map<string, DriverAvailability> {
  const out = new Map<string, DriverAvailability>();
  for (const r of Array.isArray(data) ? data : []) {
    if (!r || typeof r !== 'object' || typeof (r as { driverId?: unknown }).driverId !== 'string') continue;
    const row = r as { driverId: string; available?: unknown; updatedAt?: unknown; active?: unknown };
    out.set(row.driverId, {
      available: typeof row.available === 'boolean' ? row.available : null,
      updatedAt: typeof row.updatedAt === 'string' ? row.updatedAt : null,
      active: Number.isFinite(Number(row.active)) ? Number(row.active) : 0,
    });
  }
  return out;
}

/** Ce que l'admin lit : une course en cours passe avant tout ; jamais indiqué = dit tel quel, rien n'est supposé. */
export function availabilityLabel(a: DriverAvailability | undefined): { text: string; tone: 'green' | 'amber' | 'grey' } {
  if (!a) return { text: 'Disponibilité inconnue', tone: 'grey' };
  const since = a.updatedAt && !Number.isNaN(new Date(a.updatedAt).getTime())
    ? ` depuis le ${new Date(a.updatedAt).toLocaleString('fr-FR', { timeZone: 'Africa/Dakar', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : '';
  if (a.active > 0) return { text: `En course (${a.active})${a.available === false ? ', indisponible ensuite' : ''}`, tone: 'amber' };
  if (a.available === true) return { text: `Disponible${since}`, tone: 'green' };
  if (a.available === false) return { text: `Indisponible${since}`, tone: 'grey' };
  return { text: 'Disponibilité pas encore indiquée', tone: 'grey' };
}
