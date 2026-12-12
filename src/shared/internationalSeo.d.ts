export {
  INTERNATIONAL_ROUTE, INTERNATIONAL_PATH, INTERNATIONAL_LEGACY_ROUTE, INTERNATIONAL_NAME, isInternationalPublished, countryWithArticle, countryIn,
  countrySlug, countryPath, findCountryBySlug, cityAnchor, joinFr, offeredCountries, countriesShippingCategory, type OfferedCountry,
} from './internationalLinks';
export const INTERNATIONAL_POSITIONING: string;
export const INTERNATIONAL_PRODUCTS_TEXT: string[];
export const INTERNATIONAL_SOON: { title: string; description: string; heading: string; text: string };

export function formatMoney(amount: number, currency: string): string;
export function formatDays(min: number | null, max: number | null): string | null;

export interface IntlInfoCity { id?: string; name: string; fromXof: number; fromDisplay: number; minDays: number | null; maxDays: number | null; pickupOnArrival?: boolean; pickupPoints: unknown[] }
export interface IntlInfoCountry { code: string; name: string; currency: string; minDays: number | null; maxDays: number | null; cities: IntlInfoCity[] }
export interface IntlInfoRule { country: string; category: string; subcategory: string; eligible: boolean; note: string | null }
export interface IntlSeoEntry { title: string | null; description: string | null; h1: string | null; intro: string | null; faq: { q: string; a: string }[] }
export interface IntlAttributeRule { country: string; category: string; attribute: string; value: string; eligible: boolean; priority: number }
/** Envoi par la Poste proposé depuis une ville de départ (intl_post_forwarding_info, sans la grille de prix). */
export interface IntlPostForwardingCity { countryCode: string; cityName: string }
export interface IntlPublicInfo {
  enabled: boolean; countries: IntlInfoCountry[]; categories: IntlInfoRule[]; attributeRules?: IntlAttributeRule[]; seo?: Record<string, IntlSeoEntry>;
  postForwarding?: IntlPostForwardingCity[];
}

export function parsePublicInternationalInfo(raw: unknown): IntlPublicInfo & { seo: Record<string, IntlSeoEntry>; attributeRules: IntlAttributeRule[] };
export function parsePostForwardingCities(raw: unknown): IntlPostForwardingCity[];
export const ARRIVAL_LABEL: string;

export interface CategoryLabels { categories: Record<string, string>; subcategories: Record<string, string> }
export function shippableCategories(rules: IntlInfoRule[], countryCode: string, labels: CategoryLabels, attributeRules?: IntlAttributeRule[]): { eligible: string[]; excluded: string[]; eligibleIds: { id: string; label: string }[] };

export interface IntlPointContent {
  name: string; address: string | null; street: string | null; postalCode: string | null; hours: string | null;
  latitude: number | null; longitude: number | null; directionsUrl: string | null;
}
export interface IntlCityContent {
  name: string; anchor: string; fromDisplay: number | null; fromLabel: string | null; fromXofLabel: string | null; delay: string | null;
  pickupOnArrival: boolean; pickupCount: number; pickupLabel: string;
  points: IntlPointContent[];
}
export function pointDirectionsUrl(
  p: { address?: string | null; postalCode?: string | null; latitude?: number | null; longitude?: number | null; mapsUrl?: string | null },
  cityName?: string | null,
): string | null;
export interface IntlCountryContent {
  code: string; name: string; slug: string; path: string; withArticle: string; inCountry: string; currency: string; currencyName: string;
  minDisplay: number | null; minXof: number | null; fromLabel: string | null; fromXofLabel: string | null; delay: string | null;
  pickupMode: 'points' | 'arrival' | 'mixed';
  postForwarding: { fromCity: string; optionLabel: string } | null;
  cities: IntlCityContent[];
}
export function publishedCountries(info: Pick<IntlPublicInfo, 'countries' | 'postForwarding'> | null | undefined): IntlCountryContent[];

interface ContentBase {
  path: string;
  title: string;
  description: string;
  eyebrow: string;
  h1: string;
  intro: string[];
  summary: string[];
  advantages: { title: string; text: string }[];
  steps: { title: string; text: string }[];
  countries: IntlCountryContent[];
  products: { groups: { countries: string[]; eligible: string[]; excluded: string[] }[]; lines: string[]; check: string };
  faq: { q: string; a: string }[];
  closing: string;
}
export interface InternationalContent extends ContentBase { kind: 'main' }
export interface CountryContent extends ContentBase {
  kind: 'country';
  code: string;
  country: IntlCountryContent;
  otherCountries: IntlCountryContent[];
  categories: { eligible: string[]; excluded: string[]; links: { id: string; label: string }[] };
  pickup: { text: string };
}
export type AnyInternationalContent = InternationalContent | CountryContent;

export function buildInternationalContent(info: Pick<IntlPublicInfo, 'countries' | 'categories' | 'seo' | 'postForwarding'> | null | undefined, labels: CategoryLabels): InternationalContent;
export function buildCountryContent(info: IntlPublicInfo | null | undefined, countryCode: string, labels: CategoryLabels): CountryContent | null;
export function internationalFaqJsonLd(content: AnyInternationalContent): Record<string, unknown>;
export function internationalServiceJsonLd(content: AnyInternationalContent, siteUrl: string): Record<string, unknown>;
export function internationalJsonLd(content: AnyInternationalContent, siteUrl: string): Record<string, unknown>[];
