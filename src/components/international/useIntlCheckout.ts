import { useEffect, useRef, useState } from 'react';
import { fetchCountryIneligibleIds, fetchInternationalOffer, fetchInternationalQuote, matchServedCity, type IntlCountry, type InternationalQuote } from '@/lib/supabaseInternational';
import { defaultPickupPointId, initialSelection } from '@/lib/intlCheckoutCore';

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

  useEffect(() => {
    let alive = true;
    if (!enabled) { setOffer(null); return; }
    void fetchInternationalOffer().then((countries) => { if (alive) setOffer(countries); });
    return () => { alive = false; };
  }, [enabled]);

  // Offre retirée entre-temps : retour au parcours de Dakar.
  useEffect(() => { if (!offer && mode === 'gp') setModeState('dakar'); }, [offer, mode]);

  const country = offer?.find((c) => c.code === countryCode) ?? null;
  const city = country?.cities.find((c) => c.id === cityId) ?? null;
  const point = city?.pickupPoints.find((p) => p.id === pickupPointId) ?? null;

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
    setCountryCode(code);
    const c = offer?.find((x) => x.code === code);
    const only = c && c.cities.length === 1 ? c.cities[0] : null;
    setCityId(only?.id ?? '');
    setPickupPointId(defaultPickupPointId(only));
  };

  const chooseCity = (id: string) => {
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

  return {
    offer, mode, setMode, active,
    country, city, point, countryCode, cityId, pickupPointId,
    chooseCountry, chooseCity, setPickupPointId,
    residenceCity, setResidenceCity, unserved,
    recipientName, setRecipientName, recipientPhone, setRecipientPhone,
    quote, quoteLoading,
    /** Articles non expédiables vers le pays choisi (vérification du pays et devis de la ville). */
    ineligibleIds,
  };
}

export type IntlCheckoutState = ReturnType<typeof useIntlCheckout>;
