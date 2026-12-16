export const PERCENT_CODE_ALL_DISCOUNTED_MESSAGE: string;
export const PERCENT_CODE_ALL_DISCOUNTED_SERVER_MESSAGE: string;
export const PERCENT_CODE_PARTIAL_NOTE: string;
export interface PromoLine { lineTotal: number; discounted: boolean; targeted?: boolean }
export interface PromoRule { kind: 'percent' | 'fixed' | string; value: number; minAmount?: number; maxDiscount?: number | null }
export interface PromoResult { ok: boolean; discount: number; eligibleAmount: number; targetedAmount: number; excludedDiscounted: boolean; message: string | null }
export function isDiscountedLine(line: { unitPrice?: number | null; originalUnitPrice?: number | null }): boolean;
export function promoCodeDiscount(promo: PromoRule, lines: PromoLine[]): PromoResult;
export function percentCodeNote(kind: string | null | undefined, lines: { discounted: boolean }[]): string;
export function promoMessageForDisplay<T extends string | null>(message: T): T;
