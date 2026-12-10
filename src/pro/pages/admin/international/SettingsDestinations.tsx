import { useEffect, useState } from 'react';
import { ChevronDown, Loader2, Mail, MapPin, Navigation, Plus, Trash2 } from 'lucide-react';
import {
  adminIntlSetPickupOnArrival, fetchAdminPickupOnArrival, formatDays, formatMoney, pickupDirectionsUrl,
  type AdminCity, type AdminCountry, type AdminOverview, type AdminPoint,
} from '@/lib/supabaseInternational';
import { cityState, formatXof, numToField, parseNumberField } from '@/lib/adminInternationalCore';
import { Badge, ErrorNote, Field, SuccessNote, btnSm, btnSmPrimary, inputSm } from './ui';
import { useIntlSave } from './useIntlSave';

// Réglages › Destinations : pays (activation, devise, délais), villes (tarifs, partenaire, délais) et points de retrait.

type Reload = () => Promise<void>;
const DAYS = { min: 1, max: 90, integer: true } as const;

function CountryForm({ country, reload }: { country: AdminCountry; reload: Reload }) {
  const s = useIntlSave(reload);
  const [f, setF] = useState({ name: country.name, enabled: country.enabled, currency: country.currency, minDays: numToField(country.minDays), maxDays: numToField(country.maxDays) });
  const submit = () => {
    if (!/^[A-Za-z]{3}$/.test(f.currency.trim())) return s.fail('Devise invalide (code à 3 lettres, ex. EUR, CAD).');
    const min = parseNumberField(f.minDays, { label: 'Délai minimum', ...DAYS });
    if (!min.ok) return s.fail(min.error);
    const max = parseNumberField(f.maxDays, { label: 'Délai maximum', ...DAYS });
    if (!max.ok) return s.fail(max.error);
    if (min.value !== null && max.value !== null && min.value > max.value) return s.fail('Le délai minimum dépasse le délai maximum.');
    if (f.enabled && !country.enabled && !window.confirm(`Activer ${country.name} ? Les villes actives et complètes seront proposées aux clients (si l’offre générale est activée).`)) return;
    void s.save('country', { code: country.code, name: f.name.trim() || country.name, enabled: f.enabled, currency: f.currency.trim().toUpperCase(), minDays: min.value ?? '', maxDays: max.value ?? '' }, `${country.name} enregistré.`);
  };
  return (
    <div className="space-y-3 rounded-lg bg-cream/60 p-3">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Field label="Nom affiché"><input className={inputSm} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Devise affichée"><input className={`${inputSm} uppercase`} maxLength={3} value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })} /></Field>
        <Field label="Délai min. (jours)"><input className={inputSm} inputMode="numeric" value={f.minDays} onChange={(e) => setF({ ...f, minDays: e.target.value })} /></Field>
        <Field label="Délai max. (jours)"><input className={inputSm} inputMode="numeric" value={f.maxDays} onChange={(e) => setF({ ...f, maxDays: e.target.value })} /></Field>
        <label className="col-span-2 flex items-center gap-2 self-end pb-2 text-sm text-ink sm:col-span-1">
          <input type="checkbox" className="h-4 w-4 accent-burgundy" checked={f.enabled} onChange={(e) => setF({ ...f, enabled: e.target.checked })} /> Pays actif
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button className={btnSmPrimary} disabled={s.busy} onClick={submit}>{s.busy && <Loader2 size={14} className="animate-spin" />} Enregistrer le pays</button>
        <span className="text-[11px] text-ink/45">Les délais d’une ville, s’ils sont renseignés, remplacent ceux du pays.</span>
      </div>
      <ErrorNote message={s.error} /><SuccessNote message={s.done} />
    </div>
  );
}

function CityForm({ city, country, overview, reload }: { city: AdminCity; country: AdminCountry; overview: AdminOverview; reload: Reload }) {
  const s = useIntlSave(reload);
  const [f, setF] = useState({
    name: city.name, enabled: city.enabled, partnerId: city.partnerId ?? '',
    customerRatePerKg: numToField(city.customerRatePerKg), customerFixed: numToField(city.customerFixed), customerFixedXof: numToField(city.customerFixedXof),
    minBillableKg: numToField(city.minBillableKg), supplierRatePerKg: numToField(city.supplierRatePerKg), internalCostXof: numToField(city.internalCostXof),
    minDays: numToField(city.minDays), maxDays: numToField(city.maxDays), note: city.note ?? '',
  });
  const bind = (k: keyof typeof f) => ({ value: f[k] as string, onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }) });
  const partners = overview.partners.filter((p) => p.active || p.id === city.partnerId);

  const submit = () => {
    const rules: [keyof typeof f, Parameters<typeof parseNumberField>[1]][] = [
      ['customerRatePerKg', { label: 'Tarif client / kg', min: 0, max: 100000 }],
      ['customerFixed', { label: 'Forfait client (devise)', min: 0, max: 100000 }],
      ['customerFixedXof', { label: 'Forfait client (FCFA)', min: 0, max: 10000000, integer: true }],
      ['minBillableKg', { label: 'Minimum facturable', min: 0, max: 1000 }],
      ['supplierRatePerKg', { label: 'Tarif fournisseur / kg', min: 0, max: 100000 }],
      ['internalCostXof', { label: 'Coût interne', min: 0, max: 10000000, integer: true }],
      ['minDays', { label: 'Délai minimum', ...DAYS }],
      ['maxDays', { label: 'Délai maximum', ...DAYS }],
    ];
    const data: Record<string, unknown> = { id: city.id, name: f.name.trim(), enabled: f.enabled, partnerId: f.partnerId, note: f.note.trim() };
    for (const [k, rule] of rules) {
      const r = parseNumberField(f[k] as string, rule);
      if (!r.ok) return s.fail(r.error);
      data[k] = r.value ?? '';
    }
    if (typeof data.minDays === 'number' && typeof data.maxDays === 'number' && data.minDays > data.maxDays) return s.fail('Le délai minimum dépasse le délai maximum.');
    if (!f.name.trim()) return s.fail('Le nom de la ville est obligatoire.');
    if (f.enabled && !city.enabled && !window.confirm(`Activer ${city.name} ? La ville ne sera proposée aux clients qu’une fois complète${city.missing.length ? ` (il manque : ${city.missing.join(', ')})` : ''}.`)) return;
    void s.save('city', data, `${f.name.trim()} enregistrée.`);
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label="Nom"><input className={inputSm} {...bind('name')} /></Field>
        <Field label="Partenaire GP" className="col-span-1 sm:col-span-2">
          <select className={inputSm} value={f.partnerId} onChange={(e) => setF({ ...f, partnerId: e.target.value })}>
            <option value="">— Aucun —</option>
            {partners.map((p) => <option key={p.id} value={p.id}>{p.name}{p.active ? '' : ' (inactif)'}</option>)}
          </select>
        </Field>
        <label className="flex items-center gap-2 self-end pb-2 text-sm text-ink">
          <input type="checkbox" className="h-4 w-4 accent-burgundy" checked={f.enabled} onChange={(e) => setF({ ...f, enabled: e.target.checked })} /> Ville active
        </label>
        <Field label={`Tarif client / kg (${country.currency})`}><input className={inputSm} inputMode="decimal" {...bind('customerRatePerKg')} /></Field>
        <Field label={`Forfait client (${country.currency})`}><input className={inputSm} inputMode="decimal" {...bind('customerFixed')} /></Field>
        <Field label="Forfait client (FCFA)" hint="Frais logistiques, non détaillés au client"><input className={inputSm} inputMode="numeric" {...bind('customerFixedXof')} /></Field>
        <Field label="Minimum facturable (kg)"><input className={inputSm} inputMode="decimal" {...bind('minBillableKg')} /></Field>
        <Field label={`Coût GP / kg (${country.currency})`} hint="Coût facturé par le partenaire, interne"><input className={inputSm} inputMode="decimal" {...bind('supplierRatePerKg')} /></Field>
        <Field label="Coût interne / commande (FCFA)" hint="Collecte, sac, étiquette"><input className={inputSm} inputMode="numeric" {...bind('internalCostXof')} /></Field>
        <Field label="Délai min. (jours)"><input className={inputSm} inputMode="numeric" {...bind('minDays')} placeholder={numToField(country.minDays)} /></Field>
        <Field label="Délai max. (jours)"><input className={inputSm} inputMode="numeric" {...bind('maxDays')} placeholder={numToField(country.maxDays)} /></Field>
      </div>
      <Field label="Note interne" hint="Jamais montrée aux clients (ex. tarif à confirmer)">
        <textarea className={`${inputSm} min-h-[56px]`} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} maxLength={500} />
      </Field>
      {city.missing.length > 0 ? (
        <p className="rounded-lg bg-amber-50 p-2.5 text-xs text-amber-800">Non proposée aux clients tant qu’il manque : {city.missing.join(', ')}.</p>
      ) : (
        <p className="rounded-lg bg-green-50 p-2.5 text-xs text-green-800">Configuration complète{city.enabled && country.enabled ? ' : proposée aux clients.' : ' : activez la ville et le pays pour la proposer.'}</p>
      )}
      <p className="text-[11px] text-ink/45">Prix client = max(minimum facturable, poids estimé) × tarif client/kg + forfait (devise), converti en FCFA, + forfait FCFA (frais logistiques). Le coût GP sert au budget et à la marge, jamais au prix client.</p>
      <button className={btnSmPrimary} disabled={s.busy} onClick={submit}>{s.busy && <Loader2 size={14} className="animate-spin" />} Enregistrer la ville</button>
      <ErrorNote message={s.error} /><SuccessNote message={s.done} />
    </div>
  );
}

const emptyPoint = {
  name: '', address: '', postalCode: '', phone: '', hours: '', instructions: '', note: '', enabled: false,
  whatsapp: '', latitude: '', longitude: '', mapsUrl: '',
};

/** Coordonnée GPS saisie (virgule ou point décimal) : null si vide, NaN si ce n'est pas un nombre. */
function parseCoord(v: string): number | null {
  const t = v.trim().replace(',', '.');
  if (!t) return null;
  return /^-?\d{1,3}(\.\d+)?$/.test(t) ? Number(t) : Number.NaN;
}

/** Rappel en lecture seule des réglages de la ville (modifiables dans le formulaire de la ville, au-dessus). */
function CityReminder({ city, country, partnerName }: { city: AdminCity; country: AdminCountry; partnerName: string | null }) {
  const cityDelay = formatDays(city.minDays, city.maxDays);
  const countryDelay = formatDays(country.minDays, country.maxDays);
  const delay = cityDelay ?? (countryDelay ? `${countryDelay} (délai du pays)` : 'non renseigné');
  const rate = city.customerRatePerKg === null ? 'non renseigné' : formatMoney(city.customerRatePerKg, country.currency);
  return (
    <div className="rounded-lg bg-ink/5 p-2.5 text-xs text-ink/65">
      <p className="font-medium text-ink/75">Rappel de la ville {city.name}</p>
      <p className="mt-0.5">Partenaire GP : {partnerName ?? 'aucun'} · Tarif client / kg : {rate} · Devise : {country.currency} · Délai : {delay}</p>
      <p className="mt-0.5 text-[11px] text-ink/45">Ces valeurs se modifient dans le formulaire de la ville, juste au-dessus.</p>
    </div>
  );
}

function PointForm({ point, city, country, partnerName, reload, onDone }: { point?: AdminPoint; city: AdminCity; country: AdminCountry; partnerName: string | null; reload: Reload; onDone?: () => void }) {
  const s = useIntlSave(reload);
  const cityId = city.id;
  const countryCode = country.code;
  const [f, setF] = useState(point ? {
    name: point.name, address: point.address ?? '', postalCode: point.postalCode ?? '', phone: point.phone ?? '', hours: point.hours ?? '',
    instructions: point.instructions ?? '', note: point.note ?? '', enabled: point.enabled,
    whatsapp: point.whatsapp ?? '', latitude: numToField(point.latitude), longitude: numToField(point.longitude), mapsUrl: point.mapsUrl ?? '',
  } : emptyPoint);
  const bind = (k: keyof typeof emptyPoint) => ({ value: f[k] as string, onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }) });

  const submit = async () => {
    if (f.name.trim().length < 2) return s.fail('Le nom du point est obligatoire.');
    const whatsapp = f.whatsapp.replace(/[\s().-]/g, '');
    if (whatsapp && !/^\+[1-9]\d{7,14}$/.test(whatsapp)) return s.fail('WhatsApp : numéro au format international, par exemple +14187170636.');
    const lat = parseCoord(f.latitude);
    const lng = parseCoord(f.longitude);
    if ((lat === null) !== (lng === null)) return s.fail('Coordonnées GPS : saisissez la latitude et la longitude ensemble.');
    if (lat !== null && lng !== null && (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180)) {
      return s.fail('Coordonnées GPS invalides : latitude entre -90 et 90, longitude entre -180 et 180 (ex. 45,8127 et -71,2245).');
    }
    const mapsUrl = f.mapsUrl.trim();
    if (mapsUrl && !/^https:\/\//i.test(mapsUrl)) return s.fail('Lien Google Maps : collez un lien https://maps.app.goo.gl/… ou https://www.google.com/maps/…');
    if (f.enabled && !point?.enabled) {
      const extra = countryCode === 'CA' ? ' Au Canada, vérifiez d’abord l’adresse et les horaires avec le partenaire.' : '';
      if (!window.confirm(`Valider « ${f.name.trim()} » ? Il sera proposé aux clients dès que la ville est active.${extra}`)) return;
    }
    const ok = await s.save('point', {
      id: point?.id ?? '', cityId, ...f, name: f.name.trim(),
      whatsapp, latitude: lat === null ? '' : String(lat), longitude: lng === null ? '' : String(lng), mapsUrl,
    }, point ? 'Point enregistré.' : 'Point ajouté.');
    if (ok && !point) { setF(emptyPoint); onDone?.(); }
  };
  const remove = async () => {
    if (!point || !window.confirm(`Supprimer « ${point.name} » ? S’il a déjà servi à une commande, il est seulement désactivé.`)) return;
    await s.save('point', { id: point.id, delete: true }, 'Point supprimé ou désactivé.');
  };

  return (
    <div className="space-y-3">
      <CityReminder city={city} country={country} partnerName={partnerName} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Field label="Nom du point"><input className={inputSm} {...bind('name')} /></Field>
        <Field label="Adresse" className="sm:col-span-2"><input className={inputSm} {...bind('address')} /></Field>
        <Field label="Code postal"><input className={inputSm} {...bind('postalCode')} /></Field>
        <Field label="Téléphone"><input className={inputSm} type="tel" inputMode="tel" {...bind('phone')} /></Field>
        <Field label="WhatsApp" hint="Format international, seulement si le point répond sur WhatsApp"><input className={inputSm} type="tel" inputMode="tel" {...bind('whatsapp')} placeholder="+14187170636" /></Field>
        <Field label="Horaires" className="col-span-2 sm:col-span-2"><input className={inputSm} {...bind('hours')} /></Field>
        <Field label="Latitude" hint="À saisir avec la longitude"><input className={inputSm} inputMode="decimal" {...bind('latitude')} placeholder="45,8127" /></Field>
        <Field label="Longitude" hint="À saisir avec la latitude"><input className={inputSm} inputMode="decimal" {...bind('longitude')} placeholder="-71,2245" /></Field>
        <Field label="Lien Google Maps" hint="Prioritaire sur le GPS et l’adresse pour l’itinéraire" className="col-span-2 sm:col-span-1"><input className={inputSm} type="url" inputMode="url" {...bind('mapsUrl')} placeholder="https://maps.app.goo.gl/…" /></Field>
        <Field label="Instructions pour le client" className="col-span-2 sm:col-span-3"><input className={inputSm} {...bind('instructions')} /></Field>
        <Field label="Note interne (jamais montrée au client)" className="col-span-2 sm:col-span-3"><input className={inputSm} {...bind('note')} placeholder="ex. adresse à confirmer" /></Field>
      </div>
      <label className="flex items-start gap-2 text-sm text-ink">
        <input type="checkbox" className="mt-0.5 h-4 w-4 accent-burgundy" checked={f.enabled} onChange={(e) => setF({ ...f, enabled: e.target.checked })} />
        <span>Point validé et actif<span className="block text-[11px] text-ink/45">Proposé aux clients seulement s’il est coché. À ne cocher qu’après vérification avec le partenaire.</span></span>
      </label>
      <div className="flex flex-wrap gap-2">
        <button className={btnSmPrimary} disabled={s.busy} onClick={() => void submit()}>{s.busy && <Loader2 size={14} className="animate-spin" />} {point ? 'Enregistrer le point' : 'Ajouter le point'}</button>
        {point && <button className={btnSm} disabled={s.busy} onClick={() => void remove()}><Trash2 size={14} /> Supprimer</button>}
      </div>
      <ErrorNote message={s.error} /><SuccessNote message={s.done} />
    </div>
  );
}

/** Réglage par ville : adresse de retrait communiquée à l'arrivée (admin_intl_set_pickup_on_arrival), enregistré aussitôt.
 * value = null : réglage illisible (lecture impossible) ; la case n'est alors pas proposée pour ne rien afficher de faux. */
function PickupOnArrivalToggle({ city, value, reload }: { city: AdminCity; value: boolean | null; reload: Reload }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  if (value === null) {
    return <p className="rounded-lg bg-ink/5 p-2.5 text-xs text-ink/60">Réglage « adresse de retrait communiquée à l’arrivée » illisible pour le moment : rechargez la page.</p>;
  }
  const change = async (next: boolean) => {
    const msg = next
      ? `${city.name} : ne plus demander de point de retrait à la commande ? Les clientes recevront l’adresse et le numéro par e-mail à l’arrivée du colis.`
      : `${city.name} : demander de nouveau un point de retrait à la commande ? La ville ne sera proposée qu’avec au moins un point validé.`;
    if (!window.confirm(msg)) return;
    setBusy(true); setError(''); setDone('');
    const res = await adminIntlSetPickupOnArrival(city.id, next);
    if (res.error) { setError(res.error); setBusy(false); return; }
    await reload();
    setDone(next ? 'Enregistré : adresse communiquée à l’arrivée.' : 'Enregistré : point de retrait demandé à la commande.');
    setBusy(false);
  };
  return (
    <div className="space-y-2 rounded-lg border border-line bg-white p-3">
      <label className="flex items-start gap-2 text-sm text-ink">
        <input type="checkbox" className="mt-0.5 h-4 w-4 flex-shrink-0 accent-burgundy" checked={value} disabled={busy} onChange={(e) => void change(e.target.checked)} />
        <span>
          Adresse de retrait communiquée à l’arrivée (pas de point de retrait à choisir)
          <span className="block text-[11px] text-ink/50">
            La cliente ne choisit pas de point : à l’arrivée du colis, saisissez l’adresse et le numéro dans Commandes (« Colis arrivé : envoyer l’adresse »), elle les reçoit par notification et par e-mail. Aucun point validé n’est alors exigé pour ouvrir la ville.
          </span>
        </span>
        {busy && <Loader2 size={14} className="mt-0.5 flex-shrink-0 animate-spin text-ink/40" />}
      </label>
      <ErrorNote message={error} /><SuccessNote message={done} />
    </div>
  );
}

function CityBlock({ city, country, overview, reload, pickupOnArrival }: { city: AdminCity; country: AdminCountry; overview: AdminOverview; reload: Reload; pickupOnArrival: boolean | null }) {
  const [open, setOpen] = useState(false);
  const [openPoint, setOpenPoint] = useState<string | null>(null);
  const state = cityState(city);
  const partner = overview.partners.find((p) => p.id === city.partnerId);
  const activePoints = city.points.filter((p) => p.enabled).length;
  const partnerName = partner?.name ?? null;
  return (
    <div className="rounded-lg border border-line">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full items-center justify-between gap-3 p-3 text-left">
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">
            {city.name}
            {state === 'incomplete' ? <Badge tone="amber">Incomplète</Badge> : state === 'active' ? <Badge tone="green">Active</Badge> : <Badge>Désactivée</Badge>}
            {pickupOnArrival ? <Badge tone="violet">Adresse à l’arrivée</Badge> : activePoints === 0 && <Badge tone="amber">Aucun point actif</Badge>}
          </span>
          <span className="mt-0.5 block text-xs text-ink/50">
            {city.fromXof === null ? 'Prix non calculable (tarif client ou taux de change manquant)' : `À partir de ${formatXof(city.fromXof)}`} · GP : {partner?.name ?? 'aucun'} · {city.points.length} point{city.points.length > 1 ? 's' : ''}
          </span>
        </span>
        <ChevronDown size={16} className={`flex-shrink-0 text-ink/35 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="space-y-4 border-t border-line p-3">
          <CityForm city={city} country={country} overview={overview} reload={reload} />
          <PickupOnArrivalToggle city={city} value={pickupOnArrival} reload={reload} />
          <div className="space-y-2">
            <h4 className="flex items-center gap-1.5 text-sm font-semibold text-ink"><MapPin size={14} className="text-burgundy" /> Points de retrait</h4>
            {pickupOnArrival && (
              <p className="flex items-start gap-1.5 text-[11px] text-ink/50"><Mail size={12} className="mt-0.5 flex-shrink-0" /> Non proposés à la commande tant que l’adresse est communiquée à l’arrivée.</p>
            )}
            {city.points.map((p) => (
              <div key={p.id} className="rounded-lg border border-line">
                <div className="flex items-start gap-1">
                  <button type="button" onClick={() => setOpenPoint(openPoint === p.id ? null : p.id)} aria-expanded={openPoint === p.id} className="flex min-w-0 flex-1 items-center justify-between gap-2 p-2.5 text-left">
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">
                        {p.name}
                        {p.enabled ? <Badge tone="green">Validé</Badge> : <Badge tone="amber">{country.code === 'CA' ? 'À valider' : 'Désactivé'}</Badge>}
                      </span>
                      <span className="block truncate text-xs text-ink/50">{[p.address, p.postalCode].filter(Boolean).join(', ') || 'Adresse non renseignée'}</span>
                      {p.note && <span className="block text-xs text-amber-800">Note interne : {p.note}</span>}
                    </span>
                    <ChevronDown size={14} className={`flex-shrink-0 text-ink/35 transition-transform ${openPoint === p.id ? 'rotate-180' : ''}`} />
                  </button>
                  {(() => {
                    const url = pickupDirectionsUrl(p, city.name);
                    return url && (
                      <a href={url} target="_blank" rel="noopener noreferrer" className="mr-1 mt-1.5 inline-flex min-h-[40px] flex-shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-xs font-medium text-burgundy hover:bg-burgundy/5">
                        <Navigation size={13} aria-hidden="true" /> Tester l’itinéraire
                      </a>
                    );
                  })()}
                </div>
                {openPoint === p.id && <div className="border-t border-line p-2.5"><PointForm point={p} city={city} country={country} partnerName={partnerName} reload={reload} /></div>}
              </div>
            ))}
            <details className="rounded-lg border border-dashed border-line">
              <summary className="flex cursor-pointer items-center gap-1.5 p-2.5 text-sm font-medium text-burgundy"><Plus size={14} /> Ajouter un point de retrait</summary>
              <div className="border-t border-line p-2.5"><PointForm city={city} country={country} partnerName={partnerName} reload={reload} /></div>
            </details>
          </div>
        </div>
      )}
    </div>
  );
}

function AddCity({ country, reload }: { country: AdminCountry; reload: Reload }) {
  const s = useIntlSave(reload);
  const [name, setName] = useState('');
  const submit = async () => {
    if (name.trim().length < 2) return s.fail('Nom de ville obligatoire.');
    if (await s.save('city', { countryCode: country.code, name: name.trim() }, `${name.trim()} ajoutée (désactivée, à compléter).`)) setName('');
  };
  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <input className={inputSm} value={name} onChange={(e) => setName(e.target.value)} placeholder={`Nouvelle ville (${country.name})`} aria-label="Nouvelle ville" />
        <button className={btnSm} disabled={s.busy} onClick={() => void submit()}><Plus size={14} /> Ajouter</button>
      </div>
      <ErrorNote message={s.error} /><SuccessNote message={s.done} />
    </div>
  );
}

function AddCountry({ reload }: { reload: Reload }) {
  const s = useIntlSave(reload);
  const [f, setF] = useState({ code: '', name: '', currency: '' });
  const submit = async () => {
    const code = f.code.trim().toUpperCase(); const currency = f.currency.trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(code)) return s.fail('Code pays : 2 lettres (ex. US, MA).');
    if (f.name.trim().length < 2) return s.fail('Nom du pays obligatoire.');
    if (!/^[A-Z]{3}$/.test(currency)) return s.fail('Devise : 3 lettres (ex. USD, MAD).');
    if (await s.save('country', { code, name: f.name.trim(), currency, enabled: false }, `${f.name.trim()} ajouté (désactivé, à compléter).`)) setF({ code: '', name: '', currency: '' });
  };
  return (
    <div className="space-y-2 rounded-xl border border-dashed border-line p-3">
      <p className="text-sm font-medium text-ink">Ajouter un pays</p>
      <div className="grid grid-cols-3 gap-2">
        <input className={`${inputSm} uppercase`} maxLength={2} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} placeholder="Code (US)" aria-label="Code pays" />
        <input className={inputSm} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Nom" aria-label="Nom du pays" />
        <input className={`${inputSm} uppercase`} maxLength={3} value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })} placeholder="Devise (USD)" aria-label="Devise" />
      </div>
      <button className={btnSm} disabled={s.busy} onClick={() => void submit()}><Plus size={14} /> Ajouter le pays</button>
      <ErrorNote message={s.error} /><SuccessNote message={s.done} />
    </div>
  );
}

export default function SettingsDestinations({ overview, reload }: { overview: AdminOverview; reload: Reload }) {
  // Retrait annoncé à l'arrivée, par ville (absent de admin_intl_overview) : relu à chaque rechargement des réglages.
  const [arrivalByCity, setArrivalByCity] = useState<Record<string, boolean> | null>(null);
  useEffect(() => {
    let alive = true;
    void fetchAdminPickupOnArrival().then((m) => { if (alive) setArrivalByCity(m); });
    return () => { alive = false; };
  }, [overview]);
  return (
    <div className="space-y-5">
      {overview.countries.map((c) => (
        <div key={c.code} className="space-y-3">
          <h4 className="flex flex-wrap items-center gap-2 text-base font-semibold text-ink">
            {c.name} <span className="text-xs font-normal text-ink/45">{c.code} · {c.currency}</span>
            {c.enabled ? <Badge tone="green">Actif</Badge> : <Badge>Désactivé</Badge>}
          </h4>
          <CountryForm country={c} reload={reload} />
          <div className="space-y-2">
            {c.cities.map((ci) => (
              <CityBlock key={ci.id} city={ci} country={c} overview={overview} reload={reload} pickupOnArrival={arrivalByCity ? arrivalByCity[ci.id] === true : null} />
            ))}
          </div>
          <AddCity country={c} reload={reload} />
        </div>
      ))}
      {overview.countries.length === 0 && <p className="text-sm text-ink/50">Aucun pays configuré.</p>}
      <AddCountry reload={reload} />
    </div>
  );
}
