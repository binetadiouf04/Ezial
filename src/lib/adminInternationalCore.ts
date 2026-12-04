// Ezial Admin — International (Retrait GP) : logique pure de l'onglet « International » des Livraisons
// (filtres, contrôles des sélections, validation des saisies, formats). Testé par adminInternationalCore.test.mjs.
// Le serveur reste seul juge (admin_intl_*) : ces contrôles évitent seulement un aller-retour inutile et
// expliquent tout de suite pourquoi une action groupée ne peut pas être faite.

// ─── Types minimaux (structurels, compatibles avec src/lib/supabaseInternational.ts) ─────────────────────────────

export interface IntlOrderLike {
  orderId: string;
  orderNumber: string;
  parcelCode: string | null;
  status: string;
  incident: string | null;
  batchId: string | null;
  countryCode: string;
  country: string;
  cityId: string;
  city: string;
  partnerId: string | null;
  paid: boolean;
  readyToShip: boolean;
  weightGrams: number | null;
  estimatedWeightG: number | null;
}

export interface PartnerLike { id: string; name: string; allowsMultiDestination: boolean }

// ─── Formats ──────────────────────────────────────────────────────────────────────────────────────────────────

const NBSP = /[\u00a0\u202f]/g; // espaces insécables (séparateur de milliers fr-FR)

export function formatXof(n: number): string {
  return `${Math.round(n).toLocaleString('fr-FR').replace(NBSP, ' ')} FCFA`;
}

export function formatSignedXof(n: number): string {
  if (n === 0) return formatXof(0);
  return `${n > 0 ? '+' : '−'}${formatXof(Math.abs(n))}`;
}

/** 850 → « 850 g » ; 1250 → « 1,25 kg ». */
export function formatGrams(g: number | null | undefined): string {
  if (g === null || g === undefined || !Number.isFinite(g)) return '—';
  if (Math.abs(g) < 1000) return `${Math.round(g)} g`;
  const kg = Math.round(g / 10) / 100;
  return `${kg.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} kg`;
}

export function formatKg(kg: number): string {
  return `${(Math.round(kg * 1000) / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 3 })} kg`;
}

export function formatPercent(p: number | null | undefined): string {
  if (p === null || p === undefined || !Number.isFinite(p)) return '—';
  return `${p.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %`;
}

export type Tone = 'positive' | 'negative' | 'neutral';
/** Couleur d'une marge : rouge si négative. */
export function marginTone(n: number | null | undefined): Tone {
  if (n === null || n === undefined || !Number.isFinite(n) || n === 0) return 'neutral';
  return n < 0 ? 'negative' : 'positive';
}

// ─── Saisies ──────────────────────────────────────────────────────────────────────────────────────────────────

/** Nombre décimal saisi en français (« 12,5 », « 1 500 »). '' → null ; texte invalide → NaN. */
export function parseDecimalInput(raw: string): number | null {
  const s = raw.replace(NBSP, '').replace(/\s/g, '').replace(',', '.');
  if (s === '') return null;
  if (!/^-?\d+(\.\d+)?$/.test(s) && !/^-?\.\d+$/.test(s)) return Number.NaN;
  return Number(s);
}

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

interface NumberRule { label: string; min?: number; max?: number; integer?: boolean; required?: boolean }

/** Valide un nombre saisi ; '' → null (sauf si obligatoire). */
export function parseNumberField(raw: string, rule: NumberRule): Parsed<number | null> {
  const n = parseDecimalInput(raw);
  if (n === null) return rule.required ? { ok: false, error: `${rule.label} : valeur obligatoire.` } : { ok: true, value: null };
  if (!Number.isFinite(n)) return { ok: false, error: `${rule.label} : nombre invalide.` };
  if (rule.integer && !Number.isInteger(n)) return { ok: false, error: `${rule.label} : nombre entier attendu.` };
  if (rule.min !== undefined && n < rule.min) return { ok: false, error: `${rule.label} : minimum ${rule.min.toLocaleString('fr-FR')}.` };
  if (rule.max !== undefined && n > rule.max) return { ok: false, error: `${rule.label} : maximum ${rule.max.toLocaleString('fr-FR')}.` };
  return { ok: true, value: n };
}

/**
 * Poids réel saisi : grammes (« 850 », « 1 250 ») ou kilogrammes explicites (« 1,25 kg »).
 * '' → null (efface le poids réel). Limites de la base : 1 à 100 000 g.
 */
export function parseGramsInput(raw: string): Parsed<number | null> {
  const s = raw.replace(NBSP, '').replace(/\s/g, '').toLowerCase();
  if (s === '') return { ok: true, value: null };
  const kg = /^(\d+(?:[.,]\d+)?)kg$/.exec(s);
  const g = /^(\d+)g?$/.exec(s);
  let grams: number;
  if (kg) grams = Math.round(Number(kg[1].replace(',', '.')) * 1000);
  else if (g) grams = Number(g[1]);
  else return { ok: false, error: 'Poids invalide : saisissez des grammes (ex. 850).' };
  if (grams < 1 || grams > 100000) return { ok: false, error: 'Poids invalide : entre 1 g et 100 000 g.' };
  return { ok: true, value: grams };
}

/** Liste de poids (simulateur) : « 500, 800 1200 ; 300 ». */
export function parseWeightList(raw: string): Parsed<number[]> {
  const parts = raw.split(/[\s,;]+/).filter(Boolean);
  if (parts.length === 0) return { ok: true, value: [] };
  const out: number[] = [];
  for (const p of parts) {
    if (!/^\d+$/.test(p)) return { ok: false, error: `Poids invalide dans la liste : « ${p} » (grammes entiers).` };
    const n = Number(p);
    if (n < 1 || n > 100000) return { ok: false, error: `Poids hors limites dans la liste : ${p} g.` };
    out.push(n);
  }
  if (out.length > 500) return { ok: false, error: 'Liste trop longue (500 colis maximum).' };
  return { ok: true, value: out };
}

export interface TierRow { fromKg: string; ratePerKg: string }
/** Paliers dégressifs : lignes vides ignorées, « à partir de » unique, triés. */
export function parseTierRows(rows: TierRow[]): Parsed<{ fromKg: number; ratePerKg: number }[]> {
  const out: { fromKg: number; ratePerKg: number }[] = [];
  for (const r of rows) {
    if (r.fromKg.trim() === '' && r.ratePerKg.trim() === '') continue;
    const f = parseNumberField(r.fromKg, { label: 'Palier « à partir de »', min: 0, required: true });
    if (!f.ok) return f;
    const t = parseNumberField(r.ratePerKg, { label: 'Tarif du palier', min: 0, required: true });
    if (!t.ok) return t;
    out.push({ fromKg: f.value as number, ratePerKg: t.value as number });
  }
  out.sort((a, b) => a.fromKg - b.fromKg);
  for (let i = 1; i < out.length; i++) {
    if (out[i].fromKg === out[i - 1].fromKg) return { ok: false, error: `Deux paliers commencent à ${out[i].fromKg} kg.` };
  }
  return { ok: true, value: out };
}

/** Texte compact des paliers (simulateur) : « 0:12 ; 10:10 » → [{0,12},{10,10}]. */
export function parseTierText(raw: string): Parsed<{ fromKg: number; ratePerKg: number }[]> {
  const rows = raw.split(/[;\n]+/).map((s) => s.trim()).filter(Boolean).map((s) => {
    const [a = '', b = ''] = s.split(/[:=→]/);
    return { fromKg: a.trim(), ratePerKg: b.trim() };
  });
  return parseTierRows(rows);
}

export interface PackagingRow { name: string; weightG: string; maxContentG: string }
export function parsePackagingRows(rows: PackagingRow[]): Parsed<{ name: string; weightG: number; maxContentG: number | null }[]> {
  const out: { name: string; weightG: number; maxContentG: number | null }[] = [];
  for (const r of rows) {
    if (!r.name.trim() && !r.weightG.trim() && !r.maxContentG.trim()) continue;
    if (!r.name.trim()) return { ok: false, error: 'Chaque format d’emballage doit avoir un nom.' };
    const w = parseNumberField(r.weightG, { label: `Poids de « ${r.name.trim()} »`, min: 0, max: 50000, integer: true, required: true });
    if (!w.ok) return w;
    const m = parseNumberField(r.maxContentG, { label: `Contenu maximum de « ${r.name.trim()} »`, min: 1, max: 100000, integer: true });
    if (!m.ok) return m;
    out.push({ name: r.name.trim(), weightG: w.value as number, maxContentG: m.value });
  }
  if (out.length === 0) return { ok: false, error: 'Au moins un format d’emballage est nécessaire.' };
  // Le serveur retient le premier format dont la capacité convient : du plus petit au plus grand, « sans limite » en dernier.
  out.sort((a, b) => (a.maxContentG ?? Infinity) - (b.maxContentG ?? Infinity));
  return { ok: true, value: out };
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface BatchPaymentForm {
  paidAmount: string;
  paidCurrency: string;
  paymentMethod: string;
  paymentReference: string;
  receiptUrl: string;
  departureDate: string;
  carrierReference: string;
  extraFeesXof: string;
  notes: string;
}

/** Formulaire « Paiement au GP » → champs attendus par admin_intl_batch_update ('' = effacer). */
export function buildBatchPaymentPatch(f: BatchPaymentForm): Parsed<Record<string, unknown>> {
  const amount = parseNumberField(f.paidAmount, { label: 'Montant payé', min: 0, max: 100000000 });
  if (!amount.ok) return amount;
  const currency = f.paidCurrency.trim().toUpperCase();
  if (currency && !/^[A-Z]{3}$/.test(currency)) return { ok: false, error: 'Devise invalide (code à 3 lettres, ex. EUR).' };
  const extra = parseNumberField(f.extraFeesXof, { label: 'Frais supplémentaires', min: 0, max: 100000000, integer: true });
  if (!extra.ok) return extra;
  const url = f.receiptUrl.trim();
  if (url && !/^https?:\/\/\S+$/i.test(url)) return { ok: false, error: 'Lien du reçu invalide (il doit commencer par https://).' };
  const date = f.departureDate.trim();
  if (date && !DATE_RE.test(date)) return { ok: false, error: 'Date de départ invalide.' };
  return {
    ok: true,
    value: {
      paidAmount: amount.value === null ? '' : amount.value,
      paidCurrency: currency,
      paymentMethod: f.paymentMethod.trim(),
      paymentReference: f.paymentReference.trim(),
      receiptUrl: url,
      departureDate: date,
      carrierReference: f.carrierReference.trim(),
      extraFeesXof: extra.value === null ? '' : extra.value,
      notes: f.notes.trim(),
    },
  };
}

export function batchPaymentForm(b: {
  paidAmount: number | null; paidCurrency: string | null; paymentMethod: string | null; paymentReference: string | null; receiptUrl: string | null;
  departureDate: string | null; carrierReference: string | null; extraFeesXof: number | null; notes: string | null;
}, defaultCurrency: string): BatchPaymentForm {
  const s = (v: number | null) => (v === null ? '' : String(v).replace('.', ','));
  return {
    paidAmount: s(b.paidAmount), paidCurrency: b.paidCurrency ?? defaultCurrency, paymentMethod: b.paymentMethod ?? '',
    paymentReference: b.paymentReference ?? '', receiptUrl: b.receiptUrl ?? '', departureDate: (b.departureDate ?? '').slice(0, 10),
    carrierReference: b.carrierReference ?? '', extraFeesXof: b.extraFeesXof === null ? '' : String(b.extraFeesXof), notes: b.notes ?? '',
  };
}

/** Valeur numérique → texte d'un champ (virgule décimale, vide si null). */
export function numToField(v: number | null | undefined): string {
  return v === null || v === undefined ? '' : String(v).replace('.', ',');
}

// ─── Commandes : filtres ────────────────────────────────────────────────────────────────────────────────────────

export type IntlOrderFilter = 'to_group' | 'in_batch' | 'in_transit' | 'available' | 'incidents' | 'all';

export const INTL_ORDER_FILTERS: { id: IntlOrderFilter; label: string }[] = [
  { id: 'to_group', label: 'À grouper' },
  { id: 'in_batch', label: 'Dans un groupage' },
  { id: 'in_transit', label: 'En transit' },
  { id: 'available', label: 'Disponibles' },
  { id: 'incidents', label: 'Incidents' },
  { id: 'all', label: 'Toutes' },
];

export function matchesIntlFilter(o: IntlOrderLike, f: IntlOrderFilter): boolean {
  switch (f) {
    case 'to_group': return o.batchId === null && o.status === 'collecting';
    case 'in_batch': return o.batchId !== null && o.status === 'collecting';
    case 'in_transit': return o.status === 'handed_over' || o.status === 'in_transit';
    case 'available': return o.status === 'available';
    case 'incidents': return o.incident !== null;
    default: return true;
  }
}

export interface DestinationFilter { country: string; cityId: string }

function matchesDestination(o: IntlOrderLike, d: DestinationFilter): boolean {
  return (!d.country || o.countryCode === d.country) && (!d.cityId || o.cityId === d.cityId);
}

export function filterIntlOrders<T extends IntlOrderLike>(orders: T[], f: IntlOrderFilter, d: DestinationFilter): T[] {
  return orders.filter((o) => matchesDestination(o, d) && matchesIntlFilter(o, f));
}

export function countIntlOrders(orders: IntlOrderLike[], d: DestinationFilter): Record<IntlOrderFilter, number> {
  const counts = { to_group: 0, in_batch: 0, in_transit: 0, available: 0, incidents: 0, all: 0 } as Record<IntlOrderFilter, number>;
  for (const o of orders) {
    if (!matchesDestination(o, d)) continue;
    for (const f of INTL_ORDER_FILTERS) if (matchesIntlFilter(o, f.id)) counts[f.id] += 1;
  }
  return counts;
}

/** Pays et villes présents dans les commandes (pour les filtres), triés par nom. */
export function destinationOptions(orders: IntlOrderLike[]): { code: string; name: string; cities: { id: string; name: string }[] }[] {
  const map = new Map<string, { code: string; name: string; cities: Map<string, string> }>();
  for (const o of orders) {
    const c = map.get(o.countryCode) ?? { code: o.countryCode, name: o.country, cities: new Map<string, string>() };
    c.cities.set(o.cityId, o.city);
    map.set(o.countryCode, c);
  }
  return [...map.values()]
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
    .map((c) => ({ code: c.code, name: c.name, cities: [...c.cities].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'fr')) }));
}

// ─── Commandes : actions groupées ────────────────────────────────────────────────────────────────────────────────

export interface SelectionSummary { count: number; estimatedG: number; realG: number; missingWeights: number; budgetG: number }

export function summarizeSelection(selected: IntlOrderLike[]): SelectionSummary {
  let estimatedG = 0; let realG = 0; let missingWeights = 0; let budgetG = 0;
  for (const o of selected) {
    estimatedG += o.estimatedWeightG ?? 0;
    if (o.weightGrams === null) missingWeights += 1; else realG += o.weightGrams;
    budgetG += o.weightGrams ?? o.estimatedWeightG ?? 0;
  }
  return { count: selected.length, estimatedG, realG, missingWeights, budgetG };
}

const listNumbers = (orders: IntlOrderLike[]) => orders.map((o) => o.orderNumber || o.orderId.slice(0, 8)).join(', ');

/** Règles de admin_intl_batch_create : un pays, un partenaire, plusieurs villes si le partenaire l'accepte, commandes payées et prêtes. */
export function checkBatchSelection(selected: IntlOrderLike[], partners: PartnerLike[]): Parsed<{ partnerId: string; countryCode: string; cityIds: string[] }> {
  if (selected.length === 0) return { ok: false, error: 'Sélectionnez au moins une commande.' };
  const inBatch = selected.filter((o) => o.batchId !== null);
  if (inBatch.length) return { ok: false, error: `Déjà dans un groupage : ${listNumbers(inBatch)}.` };
  const notCollecting = selected.filter((o) => o.status !== 'collecting');
  if (notCollecting.length) return { ok: false, error: `Déjà expédiées : ${listNumbers(notCollecting)}.` };
  const notReady = selected.filter((o) => !o.paid || !o.readyToShip);
  if (notReady.length) return { ok: false, error: `Commandes non payées ou boutiques pas encore prêtes : ${listNumbers(notReady)}.` };
  const countries = new Set(selected.map((o) => o.countryCode));
  if (countries.size > 1) return { ok: false, error: 'Un groupage regroupe un seul pays : affinez la sélection.' };
  const noPartner = selected.filter((o) => !o.partnerId);
  if (noPartner.length) return { ok: false, error: `Aucun partenaire GP associé à la destination (${[...new Set(noPartner.map((o) => o.city))].join(', ')}) : choisissez-le dans Réglages › Destinations.` };
  const partnerIds = new Set(selected.map((o) => o.partnerId as string));
  if (partnerIds.size > 1) return { ok: false, error: 'Un groupage regroupe un seul partenaire GP : ces destinations ont des partenaires différents.' };
  const partnerId = [...partnerIds][0];
  const cityIds = [...new Set(selected.map((o) => o.cityId))];
  if (cityIds.length > 1) {
    const p = partners.find((x) => x.id === partnerId);
    if (!p?.allowsMultiDestination) return { ok: false, error: `${p?.name ?? 'Ce partenaire'} n’accepte pas plusieurs villes dans un même groupage.` };
  }
  return { ok: true, value: { partnerId, countryCode: [...countries][0], cityIds } };
}

export const SHIPMENT_FLOW = ['collecting', 'handed_over', 'in_transit', 'available', 'picked_up'] as const;

/** Changement de statut groupé : passer au-delà de « payée / en collecte » exige des commandes payées et prêtes. */
export function checkStatusChange(selected: IntlOrderLike[], status: string): Parsed<true> {
  if (selected.length === 0) return { ok: false, error: 'Sélectionnez au moins une commande.' };
  if (!(SHIPMENT_FLOW as readonly string[]).includes(status)) return { ok: false, error: 'Statut invalide.' };
  const unpaid = selected.filter((o) => !o.paid);
  if (unpaid.length) return { ok: false, error: `Commandes non payées : ${listNumbers(unpaid)}.` };
  if (status !== 'collecting') {
    const notReady = selected.filter((o) => !o.readyToShip);
    if (notReady.length) return { ok: false, error: `Toutes les boutiques ne sont pas prêtes : ${listNumbers(notReady)}.` };
  }
  return { ok: true, value: true };
}

/** Prochaine commande à peser après `currentId` dans la liste affichée (sans poids réel), sinon null. */
export function nextWeightTargetId(visible: IntlOrderLike[], currentId: string): string | null {
  const i = visible.findIndex((o) => o.orderId === currentId);
  for (let k = i + 1; k < visible.length; k++) if (visible[k].weightGrams === null) return visible[k].orderId;
  return null;
}

/** Écart poids réel − poids estimé (g), null si l'un manque. */
export function weightGap(o: { weightGrams: number | null; estimatedWeightG: number | null }): number | null {
  return o.weightGrams === null || o.estimatedWeightG === null ? null : o.weightGrams - o.estimatedWeightG;
}

export const SHOP_STATUS_LABELS: Record<string, string> = {
  pending: 'En attente', confirmed: 'Confirmée', preparing: 'En préparation', ready: 'Prête',
  collected: 'Récupérée', picked_up: 'Récupérée', cancelled: 'Annulée',
};
export function shopStatusLabel(s: string): string {
  return SHOP_STATUS_LABELS[s] ?? s;
}

// ─── Groupages ──────────────────────────────────────────────────────────────────────────────────────────────────

export const BATCH_FLOW = ['open', 'handed_over', 'in_transit', 'available', 'closed'] as const;

export function nextBatchStatus(s: string): string | null {
  const i = (BATCH_FLOW as readonly string[]).indexOf(s);
  return i >= 0 && i < BATCH_FLOW.length - 1 ? BATCH_FLOW[i + 1] : null;
}

// ─── Étiquettes ─────────────────────────────────────────────────────────────────────────────────────────────────

/** Contenu du QR code d'une étiquette : code colis et n° de commande, lisibles par n'importe quel lecteur. */
export function labelQrPayload(o: { parcelCode: string | null; orderNumber: string }): string {
  return `EZIAL|COLIS:${o.parcelCode ?? '-'}|CMD:${o.orderNumber || '-'}`;
}

// ─── Réglages ───────────────────────────────────────────────────────────────────────────────────────────────────

export type CityState = 'active' | 'disabled' | 'incomplete';
/** Ville « incomplète » : prix non calculable (tarif client ou taux de change manquant). */
export function cityState(c: { enabled: boolean; fromXof: number | null; missing?: string[] }): CityState {
  if (c.fromXof === null || (c.missing?.length ?? 0) > 0) return 'incomplete';
  return c.enabled ? 'active' : 'disabled';
}

/** Devises utilisées par des pays sans taux valable (les destinations concernées ne sont pas proposées). */
export function missingFxCurrencies(countries: { currency: string }[], fx: { currency: string; effective: number | null }[]): string[] {
  const used = [...new Set(countries.map((c) => c.currency))];
  return used.filter((cur) => !fx.some((r) => r.currency === cur && r.effective !== null && r.effective > 0)).sort();
}

/** Âge d'un taux automatique en jours entiers (null si inconnu). Au-delà de 7 jours, la base l'ignore. */
export function fxAgeDays(fetchedAt: string | null, now: Date = new Date()): number | null {
  if (!fetchedAt) return null;
  const t = Date.parse(fetchedAt);
  return Number.isNaN(t) ? null : Math.floor((now.getTime() - t) / 86400000);
}

// ─── Rentabilité ────────────────────────────────────────────────────────────────────────────────────────────────

/** Période des N derniers jours (fin = maintenant). */
export function lastDaysRange(days: number, now: Date = new Date()): { fromIso: string; toIso: string } {
  return { fromIso: new Date(now.getTime() - days * 86400000).toISOString(), toIso: now.toISOString() };
}

/** Champ date (AAAA-MM-JJ, heure de Dakar = UTC) → ISO ; fin de journée si `end`. null si vide ou invalide. */
export function dateInputToIso(value: string, end = false): string | null {
  if (!DATE_RE.test(value)) return null;
  const d = new Date(`${value}T${end ? '23:59:59.999' : '00:00:00.000'}Z`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function sortGroupsByRevenue<T extends { revenueXof: number; orders: number }>(groups: T[]): T[] {
  return [...groups].sort((a, b) => b.revenueXof - a.revenueXof || b.orders - a.orders);
}

// ─── Simulateur ─────────────────────────────────────────────────────────────────────────────────────────────────

/** Différence entre deux scénarios (B − A) pour les indicateurs comparés. */
export function compareScenarios(a: { revenueXof: number; supplierCostXof: number; internalCostXof: number; marginXof: number },
  b: { revenueXof: number; supplierCostXof: number; internalCostXof: number; marginXof: number }) {
  return {
    revenueXof: b.revenueXof - a.revenueXof,
    supplierCostXof: b.supplierCostXof - a.supplierCostXof,
    internalCostXof: b.internalCostXof - a.internalCostXof,
    marginXof: b.marginXof - a.marginXof,
  };
}
