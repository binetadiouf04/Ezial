// Fournisseurs d'Ezial Boutique : calculs et validations purs (testés par src/lib/supplierCore.test.mjs).
// Le prix fournisseur et la marge restent réservés à l'administration et à la fiche produit de la boutique
// officielle : ce fichier ne doit jamais être utilisé côté client.
import { supplierNameError, normalizeSupplierName } from './supplierName.ts';

export type PaymentProvider = 'wave' | 'orange_money';
/** Choix du fournisseur : un seul moyen, ou « les deux » (payé alors par le moyen que l'acheteur a utilisé). */
export type PaymentChoice = PaymentProvider | 'both';
export const PAYMENT_PROVIDER_LABELS: Record<PaymentChoice, string> = { wave: 'Wave', orange_money: 'Orange Money', both: 'Les deux (selon le paiement de l’acheteur)' };

/** Marge brute avant frais = prix de vente − prix fournisseur. null si l'un des deux manque. */
export function grossMargin(salePrice: number | null | undefined, unitCost: number | null | undefined): number | null {
  if (salePrice == null || unitCost == null || !Number.isFinite(salePrice) || !Number.isFinite(unitCost)) return null;
  return Math.round(salePrice) - Math.round(unitCost);
}

/** Marge en pourcentage du prix de vente (arrondi à l'entier). null si non calculable. */
export function marginPercent(salePrice: number | null | undefined, unitCost: number | null | undefined): number | null {
  const m = grossMargin(salePrice, unitCost);
  if (m === null || !salePrice || salePrice <= 0) return null;
  return Math.round((m / salePrice) * 100);
}

export function formatFcfa(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—';
  return `${Math.round(n).toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ')} FCFA`;
}

/** Marge affichée : « 2 500 FCFA (25 %) » ou « — ». */
export function formatMargin(salePrice: number | null | undefined, unitCost: number | null | undefined): string {
  const m = grossMargin(salePrice, unitCost);
  if (m === null) return '—';
  const pct = marginPercent(salePrice, unitCost);
  return `${formatFcfa(m)}${pct === null ? '' : ` (${pct} %)`}`;
}

/** Prix fournisseur saisi : entier > 0, ou null si vide ; NaN-safe (undefined = invalide). */
export function parseUnitCost(raw: string): { value: number | null; error?: string } {
  const t = raw.replace(/[\s\u00a0\u202f]/g, '');
  if (t === '') return { value: null };
  if (!/^\d+$/.test(t)) return { value: null, error: 'Le prix fournisseur doit être un nombre entier de FCFA.' };
  const n = parseInt(t, 10);
  if (n <= 0) return { value: null, error: 'Le prix fournisseur doit être supérieur à 0.' };
  if (n > 100_000_000) return { value: null, error: 'Le prix fournisseur est trop élevé.' };
  return { value: n };
}

/** Numéro sénégalais : 9 chiffres commençant par 7 (+221 / 00221 toléré). Renvoie les 9 chiffres ou null. */
export function normalizeSenegalPhone(raw: string | null | undefined): string | null {
  let d = (raw ?? '').replace(/[^\d+]/g, '');
  if (d.startsWith('+221')) d = d.slice(4);
  else if (d.startsWith('00221')) d = d.slice(5);
  else if (d.startsWith('221') && d.length === 12) d = d.slice(3);
  return /^7\d{8}$/.test(d) ? d : null;
}

/** Lien WhatsApp (wa.me) ; null si le numéro n'est pas valide. */
export function whatsappLink(raw: string | null | undefined): string | null {
  const p = normalizeSenegalPhone(raw);
  return p ? `https://wa.me/221${p}` : null;
}
export function telLink(raw: string | null | undefined): string | null {
  const p = normalizeSenegalPhone(raw);
  return p ? `tel:+221${p}` : null;
}

export interface SupplierForm {
  name: string;
  phone: string;
  whatsappPhone: string;
  addressText: string;
  zone: string;
  neighborhood: string;
  latitude: string;
  longitude: string;
  pickupInstructions: string;
  preferredPaymentProvider: PaymentChoice | '';
  paymentPhone: string;
  paymentBeneficiaryName: string;
  autoPaymentsEnabled: boolean;
  isActive: boolean;
  notes: string;
  /** Vérification déjà faite (payment_verified_at renseigné) et toujours valable pour ces coordonnées. */
  paymentVerified: boolean;
}

export const EMPTY_SUPPLIER_FORM: SupplierForm = {
  name: '', phone: '', whatsappPhone: '', addressText: '', zone: '', neighborhood: '', latitude: '', longitude: '',
  pickupInstructions: '', preferredPaymentProvider: '', paymentPhone: '', paymentBeneficiaryName: '',
  autoPaymentsEnabled: false, isActive: true, notes: '', paymentVerified: false,
};

function parseCoord(raw: string): number | null {
  const t = raw.trim().replace(',', '.');
  if (t === '' || !/^-?\d+(\.\d+)?$/.test(t)) return NaN;
  return Number(t);
}

/** Raisons pour lesquelles le paiement automatique ne peut pas être activé (liste vide = autorisé). */
export function autoPaymentBlockers(f: SupplierForm): string[] {
  const out: string[] = [];
  if (!f.isActive) out.push('la fiche doit être active');
  if (!f.preferredPaymentProvider) out.push('choisissez un moyen de paiement (Wave, Orange Money ou les deux)');
  if (!normalizeSenegalPhone(f.paymentPhone)) out.push('indiquez le numéro du compte de paiement');
  if (!f.paymentBeneficiaryName.trim()) out.push('indiquez le nom du bénéficiaire');
  if (!f.paymentVerified) out.push('vérifiez les coordonnées de paiement par appel puis cliquez sur « Marquer comme vérifié »');
  return out;
}

/** Validation du formulaire : { champ: message }. Vide = valide. */
export function validateSupplierForm(f: SupplierForm): Record<string, string> {
  const e: Record<string, string> = {};
  const name = normalizeSupplierName(f.name);
  if (!name) e.name = 'Le nom du fournisseur est obligatoire.';
  else {
    const m = supplierNameError(name);
    if (m) e.name = m;
  }
  if (f.phone.trim() && !normalizeSenegalPhone(f.phone)) e.phone = 'Numéro sénégalais attendu : 9 chiffres commençant par 7 (ex. 77 123 45 67).';
  if (f.whatsappPhone.trim() && !normalizeSenegalPhone(f.whatsappPhone)) e.whatsappPhone = 'Numéro WhatsApp sénégalais attendu : 9 chiffres commençant par 7.';
  if (f.paymentPhone.trim() && !normalizeSenegalPhone(f.paymentPhone)) e.paymentPhone = 'Numéro de compte de paiement attendu : 9 chiffres commençant par 7.';
  const hasLat = f.latitude.trim() !== '';
  const hasLng = f.longitude.trim() !== '';
  if (hasLat !== hasLng) {
    e.gps = 'Renseignez la latitude ET la longitude, ou aucune des deux.';
  } else if (hasLat) {
    const lat = parseCoord(f.latitude);
    const lng = parseCoord(f.longitude);
    if (Number.isNaN(lat) || Number.isNaN(lng) || lat === null || lng === null) e.gps = 'Coordonnées GPS invalides (nombres décimaux, ex. 14.7167 et -17.4677).';
    else if (lat < -90 || lat > 90) e.gps = 'La latitude doit être comprise entre -90 et 90.';
    else if (lng < -180 || lng > 180) e.gps = 'La longitude doit être comprise entre -180 et 180.';
  }
  if (f.preferredPaymentProvider && f.preferredPaymentProvider !== 'wave' && f.preferredPaymentProvider !== 'orange_money' && f.preferredPaymentProvider !== 'both') e.preferredPaymentProvider = 'Moyen de paiement : Wave, Orange Money ou les deux.';
  if (f.autoPaymentsEnabled) {
    const blockers = autoPaymentBlockers(f);
    if (blockers.length) e.autoPaymentsEnabled = `Paiement automatique impossible : ${blockers.join(' ; ')}.`;
  }
  return e;
}
