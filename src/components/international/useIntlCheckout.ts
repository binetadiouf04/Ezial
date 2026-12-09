import { useEffect, useRef, useState } from 'react';
import {
  fetchCountryIneligibleIds, fetchInternationalOffer, fetchInternationalQuote, fetchPostForwardingInfo, matchServedCity, postEstimate,
  type IntlCountry, type InternationalOrderInput, type InternationalQuote, type PostAddress, type PostForwardingInfo,
} from '@/lib/supabaseInternational';
import { defaultPickupPointId, initialSelection, intlBlockReason } from '@/lib/intlCheckoutCore';

// État du mode « Retrait GP » du checkout. Tout reste inactif tant que la base ne propose pas l'offre
// (fetchInternationalOffer() = null) : le checkout de Dakar est alors strictement inchangé.

export type ReceptionMode = 'dakar' | 'gp';

// Ville de résidence saisie par l'acheteur (le profil n'en a pas) : gardée sur l'appareil pour la
// commande suivante, comme le brouillon des coordonnées. Elle sert seulement à présélectionner une ville.
const RESIDENCE_KEY = 'ezial-intl-residence-v1';
function loadResidence(): string {
  try { return localStorage.getItem(RESIDENCE_KEY) ?? ''; } catch { return ''; }
}
function saveResidence(v: string): void {
  try { localStorage.setItem(RESIDENCE_KEY, v); } catch { /* sans stockage, le champ fonctionne quand même */ }
}

interface QuoteLine { productId: string; variantId?: string; quantity: number }

/** Valeur de l'option « Autre ville — envoi par la Poste » dans le choix de la ville (jamais un identifiant de ville). */
export const POST_FORWARDING_OPTION = '__envoi_poste__';

export type PostAddressErrors = Partial<Record<keyof PostAddress, string>>;

/** Mêmes règles que create_international_order (international-8-envoi-poste.sql) ; {} si l'adresse est complète. */
export function postAddressErrors(a: PostAddress, countryCode: string): PostAddressErrors {
  const errors: PostAddressErrors = {};
  const address = a.address.trim();
  const cp = a.postalCode.replace(/\s+/g, '');
  const city = a.city.trim();
  if (address.length < 5 || address.length > 200) errors.address = 'Indiquez le numéro et la rue (adresse postale complète).';
  if (countryCode === 'FR' ? !/^[0-9]{5}$/.test(cp) : cp.length < 3 || cp.length > 12) {
    errors.postalCode = countryCode === 'FR' ? 'Code postal invalide : 5 chiffres, par exemple 44000.' : 'Code postal invalide.';
  }
  if (city.length < 2 || city.length > 80) errors.city = 'Indiquez la ville de livraison.';
  return errors;
}

const EMPTY_POST_ADDRESS: PostAddress = { address: '', postalCode: '', city: '' };

export function useIntlCheckout({ enabled, cart, buyerName, buyerPhone }: { enabled: boolean; cart: QuoteLine[]; buyerName: string; buyerPhone: string }) {
  const [offer, setOffer] = useState<IntlCountry[] | null>(null);
  const [mode, setModeState] = useState<ReceptionMode>('dakar');
  const [countryCode, setCountryCode] = useState('');
  const [cityId, setCityId] = useState('');
  const [pickupPointId, setPickupPointId] = useState('');
  const [residenceCity, setResidenceState] = useState(loadResidence);
  const [unserved, setUnserved] = useState(false);
  const [recipientName, setRecipientName] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [quote, setQuote] = useState<InternationalQuote | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const preselected = useRef(false);
  // Envoi par la Poste depuis la ville de départ (« Autre ville de France ») : frais de la Poste payés à part.
  const [postInfo, setPostInfo] = useState<PostForwardingInfo[]>([]);
  const [postChosen, setPostChosen] = useState(false);
  const [postAddress, setPostAddressState] = useState<PostAddress>(EMPTY_POST_ADDRESS);

  useEffect(() => {
    let alive = true;
    if (!enabled) { setOffer(null); setPostInfo([]); return; }
    void fetchInternationalOffer().then((countries) => { if (alive) setOffer(countries); });
    void fetchPostForwardingInfo().then((info) => { if (alive) setPostInfo(info); });
    return () => { alive = false; };
  }, [enabled]);

  // Offre retirée entre-temps : retour au parcours de Dakar.
  useEffect(() => { if (!offer && mode === 'gp') setModeState('dakar'); }, [offer, mode]);

  const country = offer?.find((c) => c.code === countryCode) ?? null;
  const city = country?.cities.find((c) => c.id === cityId) ?? null;
  const point = city?.pickupPoints.find((p) => p.id === pickupPointId) ?? null;
  // Proposé seulement si la ville de départ fait partie des villes ouvertes au paiement pour ce pays.
  const postOption = country ? postInfo.find((p) => p.countryCode === country.code && country.cities.some((c) => c.id === p.cityId)) ?? null : null;
  const postForwarding = postChosen && !!postOption && cityId === postOption.cityId;

  const setMode = (next: ReceptionMode) => {
    if (next === 'gp' && offer && !preselected.current) {
      preselected.current = true;
      const sel = initialSelection(offer, residenceCity, buyerPhone);
      setCountryCode(sel.countryCode);
      setCityId(sel.cityId);
      setPickupPointId(sel.pickupPointId);
      setUnserved(sel.unserved);
      // Personne qui récupère : l'acheteur par défaut, modifiable.
      if (!recipientName.trim()) setRecipientName(buyerName.trim());
      if (!recipientPhone.trim()) setRecipientPhone(buyerPhone.trim());
    }
    setModeState(next);
  };

  const chooseCountry = (code: string) => {
    setPostChosen(false);
    setCountryCode(code);
    const c = offer?.find((x) => x.code === code);
    const only = c && c.cities.length === 1 ? c.cities[0] : null;
    setCityId(only?.id ?? '');
    setPickupPointId(defaultPickupPointId(only));
  };

  const chooseCity = (id: string) => {
    if (id === POST_FORWARDING_OPTION) {
      if (!postOption) return;
      setPostChosen(true);
      setCityId(postOption.cityId);
      setPickupPointId('');
      // Ville saisie non desservie : reprise comme ville de livraison si le champ est encore vide.
      if (unserved && residenceCity.trim() && !postAddress.city.trim()) setPostAddressState((a) => ({ ...a, city: residenceCity.trim() }));
      return;
    }
    setPostChosen(false);
    setCityId(id);
    setPickupPointId(defaultPickupPointId(country?.cities.find((c) => c.id === id)));
  };

  const setResidenceCity = (value: string) => {
    setResidenceState(value);
    saveResidence(value);
    if (!offer) return;
    if (!value.trim()) { setUnserved(false); return; }
    for (const c of offer) {
      const match = matchServedCity(value, c.cities);
      if (match) {
        setPostChosen(false);
        setCountryCode(c.code);
        setCityId(match.id);
        setPickupPointId(defaultPickupPointId(match));
        setUnserved(false);
        return;
      }
    }
    setUnserved(true);
  };

  // Prix d'expédition recalculé par le serveur à chaque changement de ville ou de panier.
  const cartKey = cart.map((i) => `${i.productId}:${i.variantId ?? ''}:${i.quantity}`).join('|');
  const active = mode === 'gp' && !!offer;
  useEffect(() => {
    if (!active || !cityId) { setQuote(null); setQuoteLoading(false); return; }
    let cancelled = false;
    setQuote(null);
    setQuoteLoading(true);
    const t = window.setTimeout(() => {
      const items = cart.map((i) => ({ productId: i.productId, variantId: i.variantId ?? null, quantity: i.quantity }));
      void fetchInternationalQuote(cityId, items).then((q) => {
        if (cancelled) return;
        setQuote(q);
        setQuoteLoading(false);
      });
    }, 250);
    return () => { cancelled = true; window.clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, cityId, cartKey]);

  // Articles exclus pour le pays choisi (ex. sacs et sneakers vers la France), signalés dès le choix du pays,
  // sans attendre la ville. Le serveur refait la même vérification avant de valider la commande.
  const [countryIneligible, setCountryIneligible] = useState<string[]>([]);
  useEffect(() => {
    if (!active || !countryCode) { setCountryIneligible([]); return; }
    let cancelled = false;
    void fetchCountryIneligibleIds(countryCode, [...new Set(cart.map((i) => i.productId))]).then((ids) => { if (!cancelled) setCountryIneligible(ids); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, countryCode, cartKey]);
  const ineligibleIds = [...new Set([...countryIneligible, ...(quote?.ineligibleProductIds ?? [])])];

  const setPostAddress = (field: keyof PostAddress, value: string) => setPostAddressState((a) => ({ ...a, [field]: value }));
  const postErrors = postForwarding ? postAddressErrors(postAddress, countryCode) : {};
  /** Estimation indicative des frais de la Poste (grille enregistrée, poids estimé du devis) ; null si inconnue. */
  const postEstimateAmount = postForwarding && postOption ? postEstimate(postOption.rates, quote?.weightG) : null;

  /** Raison qui empêche de valider la commande (null si tout est prêt), y compris l'adresse postale. */
  const blockReason = (() => {
    const base = intlBlockReason({
      cityId,
      // Envoi par la Poste : aucun point de retrait n'est demandé.
      pickupPointId: postForwarding ? POST_FORWARDING_OPTION : point ? pickupPointId : '',
      recipientName, recipientPhone, quoteLoading,
      quotePriceXof: quote?.priceXof ?? null,
      ineligibleCount: ineligibleIds.length,
    });
    if (cityId && postForwarding) {
      const first = postErrors.address ?? postErrors.postalCode ?? postErrors.city;
      if (first) return first;
    }
    return base;
  })();

  /** Données propres au Retrait GP pour create_international_order (point de retrait OU envoi par la Poste). */
  const orderInput = (): InternationalOrderInput => ({
    cityId,
    recipientName: recipientName.trim(),
    recipientPhone: recipientPhone.trim(),
    ...(residenceCity.trim() ? { buyerResidence: { city: residenceCity.trim() } } : {}),
    ...(postForwarding
      ? { postForwarding: true, postAddress: { address: postAddress.address.trim(), postalCode: postAddress.postalCode.replace(/\s+/g, ''), city: postAddress.city.trim() } }
      : { pickupPointId }),
  });

  return {
    offer, mode, setMode, active,
    country, city, point, countryCode, cityId, pickupPointId,
    chooseCountry, chooseCity, setPickupPointId,
    residenceCity, setResidenceCity, unserved,
    recipientName, setRecipientName, recipientPhone, setRecipientPhone,
    quote, quoteLoading,
    /** Articles non expédiables vers le pays choisi (vérification du pays et devis de la ville). */
    ineligibleIds,
    /** Envoi par la Poste depuis la ville de départ : option proposée (ou null), choix, adresse, estimation. */
    postOption, postForwarding, postAddress, setPostAddress, postErrors, postEstimateAmount,
    blockReason, orderInput,
  };
}

export type IntlCheckoutState = ReturnType<typeof useIntlCheckout>;
