export const INTERNATIONAL_ROUTE: string;
export const INTERNATIONAL_PATH: string;
export const INTERNATIONAL_NAME: string;
export const INTERNATIONAL_POSITIONING: string;
export const INTERNATIONAL_SOON: { title: string; description: string; heading: string; text: string };

export function formatMoney(amount: number, currency: string): string;
export function formatDays(min: number | null, max: number | null): string | null;

export interface IntlInfoCity { id?: string; name: string; fromXof: number; fromDisplay: number; minDays: number | null; maxDays: number | null; pickupPoints: unknown[] }
export interface IntlInfoCountry { code: string; name: string; currency: string; minDays: number | null; maxDays: number | null; cities: IntlInfoCity[] }
export interface IntlInfoRule { country: string; category: string; subcategory: string; eligible: boolean; note: string | null }
export interface IntlPublicInfo { enabled: boolean; countries: IntlInfoCountry[]; categories: IntlInfoRule[] }

export function parsePublicInternationalInfo(raw: unknown): IntlPublicInfo;
export function isInternationalPublished(info: { enabled: boolean } | null | undefined): boolean;
export function countryWithArticle(country: { code: string; name: string }): string;
export function joinFr(items: string[], conjunction?: string): string;

export interface CategoryLabels { categories: Record<string, string>; subcategories: Record<string, string> }
export function shippableCategories(rules: IntlInfoRule[], countryCode: string, labels: CategoryLabels): { eligible: string[]; excluded: string[] };

export interface IntlCityContent { name: string; fromLabel: string | null; fromXofLabel: string | null; delay: string | null; pickupCount: number; pickupLabel: string }
export interface IntlCountryContent {
  code: string; name: string; withArticle: string; currency: string; currencyName: string;
  minDisplay: number | null; minXof: number | null; fromLabel: string | null; fromXofLabel: string | null; delay: string | null;
  cities: IntlCityContent[];
}
export interface InternationalContent {
  path: string;
  title: string;
  description: string;
  eyebrow: string;
  h1: string;
  intro: string[];
  summary: string[];
  steps: { title: string; text: string }[];
  countries: IntlCountryContent[];
  products: { groups: { countries: string[]; eligible: string[]; excluded: string[] }[]; lines: string[]; check: string };
  faq: { q: string; a: string }[];
  closing: string;
}
export function buildInternationalContent(info: Pick<IntlPublicInfo, 'countries' | 'categories'> | null | undefined, labels: CategoryLabels): InternationalContent;
export function internationalFaqJsonLd(content: InternationalContent): Record<string, unknown>;
export function internationalServiceJsonLd(content: InternationalContent, siteUrl: string): Record<string, unknown>;
export function internationalJsonLd(content: InternationalContent, siteUrl: string): Record<string, unknown>[];
