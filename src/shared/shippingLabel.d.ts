export const LABEL_WIDTH_PT: number;
export const LABEL_HEIGHT_PT: number;
export interface ShippingLabelData {
  kind: 'standard' | 'gp';
  parcelIndex: number;
  parcelCount: number;
  destination: string;
  recipientName: string;
  recipientPhone?: string | null;
  address?: string | null;
  landmark?: string | null;
  instructions?: string | null;
  pickupName?: string | null;
  /** Envoi par la Poste depuis la ville de départ : rubrique « ENVOI LA POSTE » au lieu de « POINT DE RETRAIT ». */
  postForwarding?: boolean;
  pickupAddress?: string | null;
  gpContact?: string | null;
  parcelCode: string;
  orderNumber?: string | null;
  shopName?: string | null;
  footer?: string | null;
  /** Papillon officiel en noir (URL ou data: URL), affiché devant « Ezial ». */
  logoHref?: string | null;
}
export function labelQrPayload(parcelCode: string | null | undefined, orderNumber: string | null | undefined): string;
export function labelDestination(kind: 'standard' | 'gp', place: string | null | undefined, country?: string | null): string;
export function shippingLabelSvg(data: ShippingLabelData, qrModules: boolean[][] | null, measure: (text: string, sizePt: number, bold: boolean) => number): string;
