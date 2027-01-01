export const RETURN_FEE_FCFA: number;
export const RETURN_FEE_LABEL: string;
export const RETURN_FEE_SINCE: string;
export const RETURN_RULES: { title: string; text: string }[];
export function suggestedReturnFee(motif: string | null | undefined, createdAt: string | null | undefined): number;
export const FINAL_SALE_TEXT: string;
export function isOurFault(motif: string | null | undefined): boolean;
export function isFinalSale(category: string | null | undefined, subcategory: string | null | undefined): boolean;
export function isUnopenedOnly(category: string | null | undefined): boolean;
