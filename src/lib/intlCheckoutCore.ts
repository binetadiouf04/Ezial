// Retrait GP au checkout — calculs purs (testés par intlCheckoutCore.test.mjs).
// Aucune règle de prix ici : le prix d'expédition vient toujours du serveur (international_quote)
// et create_international_order le recalcule. Ce fichier ne fait que la présélection, l'affichage
// du total et les contrôles avant l'envoi.

import { matchServedCity } from './internationalCore.ts';

interface CityLike { id: string; name: string; pickupPoints: { id: string }[] }
interface CountryLike { code: string; cities: CityLike[] }

/** Même règle que create_international_order : « + », indicatif sans zéro initial, 7 à 15 chiffres. */
export const INTL_PHONE_PATTERN = /^\+[1-9][0-9]{6,14}$/;

export const UNSERVED_CITY_MESSAGE = 'Votre ville n’est pas encore desservie. Vous pouvez sélectionner une autre ville pour récupérer votre commande.';

export function isValidIntlPhone(phone: string): boolean {
  return INTL_PHONE_PATTERN.test(phone.trim());
}

/** Message affiché sous le téléphone de la personne qui récupère ; '' si le numéro est valide. */
export function intlPhoneError(phone: string): string {
  const v = phone.trim();
  if (!v) return 'Indiquez le téléphone de la personne qui récupère la commande.';
  if (!isValidIntlPhone(v)) return 'Numéro invalide : indiquez-le au format international, par exemple +33 6 12 34 56 78, +1 514 555 0123 ou +212 6 12 34 56 78.';
  return '';
}

/** Pays suggéré d'après l'indicatif d'un numéro (+33 → FR, +212 → MA, +1 → CA ou US), seulement s'il est proposé.
 * +1 est commun au Canada et aux États-Unis : aucune présélection si les deux sont proposés. */
export function countryFromPhone(phone: string | null | undefined, countries: { code: string }[]): string | null {
  const v = (phone ?? '').replace(/\s/g, '');
  const offered = (code: string) => countries.some((c) => c.code === code);
  if (v.startsWith('+33')) return offered('FR') ? 'FR' : null;
  if (v.startsWith('+212')) return offered('MA') ? 'MA' : null;
  if (v.startsWith('+1')) {
    const ca = offered('CA'); const us = offered('US');
    return ca && us ? null : ca ? 'CA' : us ? 'US' : null;
  }
  return null;
}

/** Pays sans point de retrait (canada-retrait-courriel.sql, 15 déc. 2026) : comme en France, l'adresse et le numéro de
 * récupération sont envoyés par e-mail à l'arrivée ; la base refuse un point pour ces pays. */
export const COUNTRIES_WITHOUT_PICKUP_POINTS: readonly string[] = ['CA'];

/** Aucun point à choisir : ville « adresse communiquée à l'arrivée » ou pays sans point de retrait. */
export function pickupOnArrivalFor(countryCode: string | null | undefined, city: { pickupOnArrival?: boolean } | null | undefined): boolean {
  return COUNTRIES_WITHOUT_PICKUP_POINTS.includes(countryCode ?? '') || !!city?.pickupOnArrival;
}

/** Point de retrait présélectionné : le seul point de la ville, sinon aucun ; jamais pour un pays sans point de retrait
 * (une ancienne sélection, ville enregistrée sur l'appareil, ne ramène donc jamais un point canadien). */
export function defaultPickupPointId(city: (CityLike & { pickupOnArrival?: boolean }) | null | undefined, countryCode?: string): string {
  if (pickupOnArrivalFor(countryCode, city)) return '';
  return city && city.pickupPoints.length === 1 ? city.pickupPoints[0].id : '';
}

export interface IntlSelection { countryCode: string; cityId: string; pickupPointId: string; unserved: boolean }

/**
 * Présélection du pays, de la ville et du point. La ville de résidence ne fixe jamais la destination :
 * elle ne sert qu'à présélectionner la ville desservie du même nom. Si elle n'est pas desservie,
 * `unserved` vaut true et le client choisit lui-même une ville.
 */
export function initialSelection(countries: CountryLike[], residenceCity: string | null | undefined, buyerPhone?: string | null): IntlSelection {
  const empty: IntlSelection = { countryCode: '', cityId: '', pickupPointId: '', unserved: false };
  if (countries.length === 0) return empty;
  for (const country of countries) {
    const match = matchServedCity(residenceCity, country.cities);
    if (match) return { countryCode: country.code, cityId: match.id, pickupPointId: defaultPickupPointId(match, country.code), unserved: false };
  }
  const unserved = (residenceCity ?? '').trim() !== '';
  const countryCode = countryFromPhone(buyerPhone, countries) ?? (countries.length === 1 ? countries[0].code : '');
  const country = countries.find((c) => c.code === countryCode);
  const city = country && country.cities.length === 1 ? country.cities[0] : null;
  return { countryCode, cityId: city?.id ?? '', pickupPointId: defaultPickupPointId(city, countryCode), unserved };
}

/** Total affiché en FCFA, comme le serveur : produits − remises produits + frais d'expédition (jamais négatif). */
export function intlOrderTotal(productsSubtotal: number, productDiscount: number, shippingXof: number | null): number {
  return Math.max(0, productsSubtotal - productDiscount) + (shippingXof ?? 0);
}

/** Lignes du panier non expédiables vers le pays choisi (signalées, jamais retirées). */
export function ineligibleLines<T extends { productId: string }>(lines: T[], ineligibleProductIds: string[]): T[] {
  if (ineligibleProductIds.length === 0) return [];
  const bad = new Set(ineligibleProductIds);
  return lines.filter((l) => bad.has(l.productId));
}

export interface IntlReadiness {
  cityId: string;
  pickupPointId: string;
  recipientName: string;
  recipientPhone: string;
  quoteLoading: boolean;
  /** Prix calculé par le serveur ; null si pas encore reçu ou indisponible. */
  quotePriceXof: number | null;
  ineligibleCount: number;
}

/** Raison qui empêche de valider la commande Retrait GP, ou null si tout est prêt. */
export function intlBlockReason(r: IntlReadiness): string | null {
  if (!r.cityId) return 'Choisissez la ville où récupérer votre commande.';
  if (!r.pickupPointId) return 'Choisissez un point de retrait.';
  if (r.recipientName.trim().length < 2) return 'Indiquez le nom de la personne qui récupère la commande.';
  if (intlPhoneError(r.recipientPhone)) return intlPhoneError(r.recipientPhone);
  if (r.ineligibleCount > 0) return 'Certains articles ne peuvent pas être expédiés vers ce pays. Retirez-les de votre panier ou choisissez une autre destination.';
  if (r.quoteLoading) return 'Calcul des frais d’expédition en cours…';
  if (r.quotePriceXof === null) return 'L’expédition vers cette ville est momentanément indisponible. Choisissez une autre ville ou réessayez plus tard.';
  return null;
}

/**
 * Détail du frais de collecte (Retrait GP) affiché sous « Frais d'expédition » : « dont collecte : 3 boutiques × 500 FCFA ».
 * null si la base ne renvoie aucune collecte ou aucune boutique : rien n'est inventé.
 */
export function collectBreakdownText(shopCount: number, collectXof: number, formatXof: (n: number) => string): string | null {
  if (!Number.isFinite(shopCount) || !Number.isFinite(collectXof) || shopCount <= 0 || collectXof <= 0) return null;
  const per = Math.round(collectXof / shopCount);
  return `dont collecte : ${shopCount} ${shopCount > 1 ? 'boutiques' : 'boutique'} × ${formatXof(per)}`;
}
