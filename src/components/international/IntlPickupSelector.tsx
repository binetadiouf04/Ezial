import { useState, type ReactNode } from 'react';
import { AlertCircle, AlertTriangle, ChevronDown, Clock, CreditCard, Globe2, Loader2, Mail, MapPin, Package, Phone, Trash2, Truck, User } from 'lucide-react';
import { countryIn } from '@/shared/internationalLinks';
import PhoneField from '@/components/PhoneField';
import { formatFCFA } from '@/data/products';
import { formatDays, formatMoney } from '@/lib/supabaseInternational';
import { intlPhoneError, UNSERVED_CITY_MESSAGE } from '@/lib/intlCheckoutCore';
import { POST_FORWARDING_OPTION, type IntlCheckoutState, type ReceptionMode } from './useIntlCheckout';
import PickupPointDetails from './PickupPointDetails';

// Pastille de sélection, identique à celle du checkout.
function Radio({ active }: { active: boolean }) {
  return (
    <span aria-hidden="true" className={`ml-auto flex h-[18px] w-[18px] flex-shrink-0 items-center justify-center rounded-full border ${active ? 'border-burgundy' : 'border-ink/30'}`}>
      {active && <span className="h-2.5 w-2.5 rounded-full bg-burgundy" />}
    </span>
  );
}

/** Choix « Livraison à Dakar » / « Retrait GP », affiché seulement quand l'offre existe. */
export function ReceptionModeChoice({ mode, onChange }: { mode: ReceptionMode; onChange: (m: ReceptionMode) => void }) {
  return (
    <div className="space-y-2" role="radiogroup" aria-label="Mode de réception">
      <button type="button" role="radio" aria-checked={mode === 'dakar'} onClick={() => onChange('dakar')} className={`opt-row items-center ${mode === 'dakar' ? 'opt-row-active' : ''}`}>
        <Truck size={17} className={`flex-shrink-0 ${mode === 'dakar' ? 'text-burgundy' : 'text-ink/40'}`} aria-hidden="true" />
        <span className="text-left">
          <span className="block text-sm font-medium text-ink">Livraison à Dakar</span>
          <span className="block text-xs text-ink/55">Livraison Ezial ou retrait en boutique</span>
        </span>
        <Radio active={mode === 'dakar'} />
      </button>
      <button type="button" role="radio" aria-checked={mode === 'gp'} onClick={() => onChange('gp')} className={`opt-row items-center ${mode === 'gp' ? 'opt-row-active' : ''}`}>
        <Globe2 size={17} className={`flex-shrink-0 ${mode === 'gp' ? 'text-burgundy' : 'text-ink/40'}`} aria-hidden="true" />
        <span className="text-left">
          <span className="block text-sm font-medium text-ink">Retrait GP</span>
          <span className="block text-xs text-ink/55">France, Canada · récupération dans la ville de destination</span>
        </span>
        <Radio active={mode === 'gp'} />
      </button>
    </div>
  );
}

function Select({ label, value, onChange, placeholder, children }: { label: string; value: string; onChange: (v: string) => void; placeholder: string; children: ReactNode }) {
  return (
    <div>
      <label className="co-label">{label}</label>
      <div className="relative">
        <select className="co-input appearance-none pr-10" value={value} onChange={(e) => onChange(e.target.value)}>
          {!value && <option value="">{placeholder}</option>}
          {children}
        </select>
        <ChevronDown size={16} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-ink/45" aria-hidden="true" />
      </div>
    </div>
  );
}

/** Libellé de l'option « Autre ville » dans le choix de la ville. */
function postOptionLabel(countryCode: string, countryName: string, fromCity: string): string {
  return `${countryCode === 'FR' ? 'Autre ville de France' : `Autre ville (${countryName})`} — votre colis part de ${fromCity} par la Poste`;
}

/** Texte de l'envoi par la Poste depuis la ville de départ (frais réglés directement avec la personne qui remet le colis). */
function postForwardingText(fromCity: string): string {
  return `Votre colis arrive à ${fromCity}, puis la personne qui vous le remet l’envoie par la Poste jusqu’à chez vous. Vous recevrez un e-mail avec son contact dès l’arrivée à ${fromCity}. Les frais de la Poste se règlent directement avec elle.`;
}

/** Rappel pour une ville à retrait annoncé : adresse et numéro envoyés par e-mail à l'arrivée ; envoi par la Poste possible. */
function ArrivalNotice({ cityName, postFromCity, compact = false }: { cityName: string; postFromCity: string | null; compact?: boolean }) {
  const arrived = postFromCity && postFromCity === cityName ? `à ${cityName}` : 'arrivé';
  return (
    <div className={`space-y-1.5 ${compact ? 'text-xs text-ink/65' : 'rounded-lg bg-cream/60 p-3.5 text-sm leading-relaxed text-ink/80'}`} aria-live="polite">
      <p className="flex items-start gap-1.5">
        <Mail size={compact ? 13 : 15} className="mt-0.5 flex-shrink-0 text-burgundy" aria-hidden="true" />
        <span>Vous recevrez un e-mail avec l’adresse et le numéro de téléphone de récupération dès que votre colis sera arrivé à {cityName}.</span>
      </p>
      {postFromCity && (
        <p className="flex items-start gap-1.5">
          <Truck size={compact ? 13 : 15} className="mt-0.5 flex-shrink-0 text-burgundy" aria-hidden="true" />
          <span>Livraison à domicile possible : une fois le colis {arrived}, la personne qui vous le remet peut vous l’envoyer par la Poste (frais de la Poste réglés directement avec elle).</span>
        </p>
      )}
    </div>
  );
}

export interface IntlCartLine { key: string; productId: string; name: string; /** Position de la ligne dans le panier (pour la retirer). */ cartIndex?: number }

/** Récapitulatif de l'expédition (étapes Livraison et Paiement) : uniquement des données du serveur. */
export function IntlOrderRecap({ intl, total }: { intl: IntlCheckoutState; total: number }) {
  const { country, city, point, quote, quoteLoading, postForwarding, postAddress, postOption, pickupOnArrival } = intl;
  if (!country || !city) return null;
  const delay = formatDays(quote?.minDays ?? city.minDays ?? country.minDays, quote?.maxDays ?? city.maxDays ?? country.maxDays);
  return (
    <div className="space-y-2.5 rounded-lg border border-ink/15 bg-cream/40 p-4 text-sm">
      <h3 className="flex items-center gap-2 text-[15px] font-semibold text-ink"><Package size={17} className="text-burgundy" aria-hidden="true" /> Votre expédition</h3>
      {postForwarding ? (
        <>
          <div className="flex justify-between gap-3"><span className="text-ink/60">Destination</span><span className="text-right font-medium text-ink">{postAddress.city.trim() || 'Votre ville'}, {country.name}</span></div>
          <div className="flex justify-between gap-3"><span className="flex-shrink-0 text-ink/60">Acheminement</span><span className="text-right font-medium text-ink">GP jusqu’à {city.name}, puis la Poste</span></div>
        </>
      ) : (
        <div className="flex justify-between gap-3"><span className="text-ink/60">Destination</span><span className="text-right font-medium text-ink">{city.name}, {country.name}</span></div>
      )}
      {pickupOnArrival && (
        <div className="flex justify-between gap-3"><span className="flex-shrink-0 text-ink/60">Retrait</span><span className="text-right font-medium text-ink">Adresse envoyée par e-mail à l’arrivée</span></div>
      )}
      {!postForwarding && !pickupOnArrival && point && (
        <div className="flex justify-between gap-3">
          <span className="flex-shrink-0 text-ink/60">Point de retrait</span>
          <PickupPointDetails point={point} cityName={city.name} compact showActions={false} className="text-right [&_p]:justify-end" />
        </div>
      )}
      {delay && <div className="flex justify-between gap-3"><span className="text-ink/60">Délai estimé</span><span className="font-medium text-ink">{delay}</span></div>}
      <div className="flex justify-between gap-3">
        <span className="text-ink/60">Frais d’expédition</span>
        <span className="text-right font-medium text-ink">
          {quoteLoading ? <Loader2 size={14} className="inline animate-spin text-ink/40" aria-label="Calcul en cours" /> : quote ? `${formatMoney(quote.priceDisplay, quote.currency)} · ${formatFCFA(quote.priceXof)}` : '—'}
        </span>
      </div>
      <p className="text-xs text-ink/50">Calculés selon le poids estimé du colis.</p>
      {postForwarding && (
        <p className="text-xs text-ink/60">Frais de la Poste non inclus : ils se règlent directement avec la personne qui vous remet le colis à {city.name}.</p>
      )}
      {pickupOnArrival && <ArrivalNotice cityName={city.name} postFromCity={postOption?.cityName ?? null} compact />}
      <div className="flex items-baseline justify-between rounded-lg bg-burgundy/[0.06] px-3 py-3">
        <span className="text-sm font-semibold text-ink">Total de la commande</span>
        <span className="text-lg font-bold leading-none text-burgundy">{quote ? formatFCFA(total) : '—'}</span>
      </div>
    </div>
  );
}

/** Étape Livraison en mode « Retrait GP » : destination, point de retrait, personne qui récupère, prix. */
export default function IntlPickupSelector({ intl, lines, total, showErrors, onGoToCart, onRemoveLine }: {
  intl: IntlCheckoutState;
  lines: IntlCartLine[];
  total: number;
  showErrors: boolean;
  onGoToCart: () => void;
  /** Retire une ligne du panier (article non expédiable vers le pays choisi). */
  onRemoveLine?: (cartIndex: number) => void;
}) {
  const { offer, country, city, point, quote, postOption, postForwarding, pickupOnArrival } = intl;
  const [phoneTouched, setPhoneTouched] = useState(false);
  if (!offer) return null;
  const phoneError = intlPhoneError(intl.recipientPhone);
  const nameError = intl.recipientName.trim().length < 2 ? 'Indiquez le nom de la personne qui récupère la commande.' : '';
  const badIds = new Set(intl.ineligibleIds);
  const badLines = lines.filter((l) => badIds.has(l.productId));

  return (
    <div className="fade-in space-y-5">
      {/* Destination */}
      <div className="space-y-3 rounded-lg border border-ink/15 p-4">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold text-ink"><Globe2 size={16} className="text-burgundy" aria-hidden="true" /> Où récupérer votre commande ?</h3>
        <div>
          <label className="co-label">Votre ville de résidence <span className="normal-case tracking-normal text-ink/40">(optionnel)</span></label>
          <input className="co-input" placeholder="Ex. : Paris, Montréal" value={intl.residenceCity} onChange={(e) => intl.setResidenceCity(e.target.value)} autoComplete="address-level2" />
          {intl.unserved && <p className="mt-1.5 flex items-start gap-1.5 text-xs text-amber-700"><AlertTriangle size={13} className="mt-0.5 flex-shrink-0" aria-hidden="true" /> {UNSERVED_CITY_MESSAGE}</p>}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Select label="Pays" value={intl.countryCode} onChange={intl.chooseCountry} placeholder="Choisir un pays">
            {offer.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
          </Select>
          {country && (
            <Select label="Ville" value={postForwarding ? POST_FORWARDING_OPTION : intl.cityId} onChange={intl.chooseCity} placeholder="Choisir une ville">
              {country.cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              {postOption && <option value={POST_FORWARDING_OPTION}>{postOptionLabel(country.code, country.name, postOption.cityName)}</option>}
            </Select>
          )}
        </div>
        {showErrors && !intl.cityId && <p className="text-xs text-burgundy">Choisissez la ville où récupérer votre commande.</p>}
      </div>

      {/* Envoi par la Poste depuis la ville de départ : seule la ville de la cliente est demandée */}
      {postForwarding && postOption && country && (
        <div className="space-y-3 rounded-lg border border-ink/15 p-4">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-ink"><Mail size={16} className="text-burgundy" aria-hidden="true" /> Livraison par la Poste</h3>
          <p className="rounded-lg bg-cream/60 p-3.5 text-sm leading-relaxed text-ink/80" aria-live="polite">{postForwardingText(postOption.cityName)}</p>
          <div>
            <label className="co-label" htmlFor="intl-post-city">Votre ville</label>
            <input
              id="intl-post-city"
              className="co-input"
              value={intl.postAddress.city}
              onChange={(e) => intl.setPostAddress('city', e.target.value)}
              autoComplete="address-level2"
              maxLength={80}
              required
              aria-invalid={showErrors && !!intl.postErrors.city}
              placeholder={country.code === 'FR' ? 'Ex. : Nantes' : undefined}
            />
            {showErrors && intl.postErrors.city && <p className="mt-1 text-xs text-burgundy">{intl.postErrors.city}</p>}
          </div>
        </div>
      )}

      {/* Ville à retrait annoncé : pas de point à choisir, adresse et numéro envoyés par e-mail à l'arrivée */}
      {city && pickupOnArrival && (
        <div className="space-y-3 rounded-lg border border-ink/15 p-4">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-ink"><MapPin size={16} className="text-burgundy" aria-hidden="true" /> Récupération à {city.name}</h3>
          <ArrivalNotice cityName={city.name} postFromCity={postOption?.cityName ?? null} />
        </div>
      )}

      {/* Point de retrait */}
      {city && !postForwarding && !pickupOnArrival && (
        <div className="space-y-3 rounded-lg border border-ink/15 p-4">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-ink"><MapPin size={16} className="text-burgundy" aria-hidden="true" /> Point de retrait</h3>
          {city.pickupPoints.length === 0 ? (
            <p className="text-sm text-ink/60">Aucun point de retrait n’est ouvert dans cette ville pour le moment.</p>
          ) : (
            <div className="space-y-2">
              {city.pickupPoints.map((p) => (
                <button key={p.id} type="button" onClick={() => intl.setPickupPointId(p.id)} className={`opt-row ${intl.pickupPointId === p.id ? 'opt-row-active' : ''}`}>
                  <MapPin size={16} className={`mt-px flex-shrink-0 ${intl.pickupPointId === p.id ? 'text-burgundy' : 'text-ink/40'}`} aria-hidden="true" />
                  <span className="min-w-0 text-left">
                    <span className="block text-sm font-medium text-ink">{p.name}</span>
                    {(p.address || p.postalCode) && <span className="block text-xs text-ink/60">{[p.address, p.postalCode].filter(Boolean).join(', ')}</span>}
                    {p.phone && <span className="mt-0.5 flex items-center gap-1 text-xs text-ink/60"><Phone size={11} aria-hidden="true" /> {p.phone}</span>}
                    {p.hours && <span className="mt-0.5 flex items-center gap-1 text-xs text-ink/50"><Clock size={11} aria-hidden="true" /> {p.hours}</span>}
                  </span>
                  <Radio active={intl.pickupPointId === p.id} />
                </button>
              ))}
            </div>
          )}
          {point && (
            <div className="rounded-lg bg-cream/60 p-3.5" aria-live="polite">
              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-ink/55">Point choisi</p>
              <PickupPointDetails point={point} cityName={city.name} showContact={false} />
            </div>
          )}
          {showErrors && city.pickupPoints.length > 0 && !point && <p className="text-xs text-burgundy">Choisissez un point de retrait.</p>}
        </div>
      )}

      {/* Personne qui récupère */}
      <div className="space-y-3 rounded-lg border border-ink/15 p-4">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold text-ink"><User size={16} className="text-burgundy" aria-hidden="true" /> {postForwarding ? 'Destinataire du colis' : 'Personne qui récupère la commande'}</h3>
        <div>
          <label className="co-label">Nom et prénom</label>
          <input className="co-input" value={intl.recipientName} onChange={(e) => intl.setRecipientName(e.target.value)} autoComplete="name" />
          {showErrors && nameError && <p className="mt-1 text-xs text-burgundy">{nameError}</p>}
        </div>
        <div>
          <label className="co-label">Téléphone</label>
          <div className="co-phone" onBlur={() => setPhoneTouched(true)}><PhoneField className="co-input" value={intl.recipientPhone} onChange={intl.setRecipientPhone} /></div>
          {(showErrors || phoneTouched) && phoneError
            ? <p className="mt-1 text-xs text-burgundy">{phoneError}</p>
            : <p className="mt-1 text-xs text-ink/50">Numéro joignable sur place, par exemple +33… ou +1….</p>}
        </div>
      </div>

      {/* Articles non expédiables vers le pays choisi (ex. sacs et sneakers vers la France) : signalés dès le choix
          du pays ; la cliente peut les retirer et continuer avec les articles admissibles. Jamais retirés sans son geste. */}
      {badLines.length > 0 && country && (
        <div role="alert" className="space-y-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm">
          <ul className="space-y-2.5">
            {badLines.map((l) => (
              <li key={l.key} className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium text-ink">{l.name}</p>
                  <p className="mt-0.5 flex items-start gap-1.5 text-xs font-medium text-red-700"><AlertCircle size={13} className="mt-0.5 flex-shrink-0" aria-hidden="true" /> Cet article ne peut pas être expédié {countryIn(country)}.</p>
                </div>
                {onRemoveLine && typeof l.cartIndex === 'number' && (
                  <button type="button" onClick={() => onRemoveLine(l.cartIndex as number)} className="flex min-h-[36px] flex-shrink-0 items-center gap-1 rounded-full border border-red-200 bg-white px-3 text-xs font-semibold text-red-700 hover:bg-red-100">
                    <Trash2 size={13} aria-hidden="true" /> Retirer
                  </button>
                )}
              </li>
            ))}
          </ul>
          <p className="text-xs text-ink/60">Retirez ces articles pour poursuivre votre commande avec les articles admissibles, ou choisissez une autre destination.</p>
          <button type="button" onClick={onGoToCart} className="text-xs font-medium text-burgundy underline underline-offset-2">Modifier mon panier</button>
        </div>
      )}

      {intl.cityId && !intl.quoteLoading && !quote && (
        <p className="flex items-start gap-1.5 text-xs text-burgundy"><AlertCircle size={13} className="mt-0.5 flex-shrink-0" aria-hidden="true" /> L’expédition vers cette ville est momentanément indisponible.</p>
      )}

      <IntlOrderRecap intl={intl} total={total} />

      <p className="flex items-center gap-1.5 text-xs text-ink/55"><CreditCard size={13} className="text-ink/40" aria-hidden="true" /> Paiement par carte bancaire uniquement pour le Retrait GP.</p>
    </div>
  );
}
