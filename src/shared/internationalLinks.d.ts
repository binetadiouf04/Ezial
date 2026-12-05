export const INTERNATIONAL_ROUTE: string;
export const INTERNATIONAL_PATH: string;
export const INTERNATIONAL_LEGACY_ROUTE: string;
export const INTERNATIONAL_NAME: string;

interface CountryLike { code: string; name: string }
interface InfoLike { enabled: boolean; countries: (CountryLike & { cities: unknown[] })[]; categories?: { country: string; category: string; subcategory: string; eligible: boolean }[] }

export interface OfferedCountry { code: string; name: string; withArticle: string; inCountry: string; slug: string; path: string }

export function countryWithArticle(country: CountryLike): string;
export function countryIn(country: CountryLike): string;
export function countrySlug(country: CountryLike): string;
export function countryPath(country: CountryLike): string;
export function findCountryBySlug<T extends CountryLike & { cities: unknown[] }>(info: { countries: T[] } | null | undefined, slug: string): T | null;
export function cityAnchor(name: string): string;
export function joinFr(items: string[], conjunction?: string): string;
export function isInternationalPublished(info: { enabled: boolean } | null | undefined): boolean;
export function offeredCountries(info: InfoLike | null | undefined): OfferedCountry[];
export function pickRule<R extends { country: string; category: string; subcategory: string }>(rules: R[], countryCode: string, category: string, subcategory: string): R | null;
export function countriesShippingCategory(info: InfoLike | null | undefined, categoryId: string, subcategoryId?: string): OfferedCountry[];
