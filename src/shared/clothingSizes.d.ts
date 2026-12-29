export interface SizeSystem { id: string; label: string; sizes: string[] }
export const SIZE_SYSTEMS: SizeSystem[];
export const LEGACY_CLOTHING_SIZES: string[];
export const OTHER_SIZE_SYSTEM_IDS: string[];
export const ALL_CLOTHING_SIZES: string[];
export const CUSTOM_SIZE_MAX_LENGTH: number;
export function sizeSystemOf(size: string): string;
export function sortSizes(values: string[]): string[];
export function normalizeCustomSize(input: string): string | null;
export const BRA_BANDS: string[];
export const BRA_CUPS: string[];
export const BRA_SIZES: string[];
export const KIDS_SIZES: string[];
export const KIDS_SHOE_SIZES: string[];
export function normalizeBraSize(input: string): string | null;
