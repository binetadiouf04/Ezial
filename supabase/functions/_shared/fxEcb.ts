// Taux de change de référence de la Banque centrale européenne (BCE), publiés chaque jour ouvré vers 16 h (heure d'Europe centrale) :
// https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml — « 1 EUR = x unités de devise ».
// Le franc CFA (XOF) est arrimé à l'euro (1 EUR = 655,957 FCFA), donc 1 unité de devise = 655,957 / x FCFA.
// TypeScript pur (testable avec node).

export const ECB_DAILY_URL = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml';
export const XOF_PER_EUR = 655.957;

// Bornes de vraisemblance (unités de devise pour 1 EUR) : un taux hors bornes est refusé plutôt qu'enregistré.
const BOUNDS: Record<string, [number, number]> = { CAD: [1, 2.5], USD: [0.7, 1.8], GBP: [0.6, 1.2], CHF: [0.6, 1.6] };

export type EcbRates = { date: string | null; rates: Record<string, number> };

/** Lit la date et les taux d'un fichier eurofxref-daily.xml. */
export function parseEcbDaily(xml: string): EcbRates {
  const date = /<Cube\s+time=['"](\d{4}-\d{2}-\d{2})['"]/.exec(xml)?.[1] ?? null;
  const rates: Record<string, number> = {};
  const re = /<Cube\s+currency=['"]([A-Z]{3})['"]\s+rate=['"]([0-9]+(?:\.[0-9]+)?)['"]\s*\/>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) rates[m[1]] = Number(m[2]);
  return { date, rates };
}

/** FCFA pour une unité de devise, ou null si le taux est absent ou invraisemblable. */
export function xofPerUnit(currency: string, perEur: number | undefined): number | null {
  if (typeof perEur !== 'number' || !Number.isFinite(perEur) || perEur <= 0) return null;
  const [lo, hi] = BOUNDS[currency] ?? [0.0001, 100000];
  if (perEur < lo || perEur > hi) return null;
  return Math.round((XOF_PER_EUR / perEur) * 1e6) / 1e6;
}

/** Publication trop ancienne (plus de 5 jours : week-ends et jours fériés compris) : ne pas l'enregistrer comme taux du jour. */
export function isStale(date: string | null, now: Date): boolean {
  if (!date) return true;
  const t = Date.parse(`${date}T00:00:00Z`);
  return !Number.isFinite(t) || now.getTime() - t > 5 * 86400000 || t - now.getTime() > 86400000;
}
