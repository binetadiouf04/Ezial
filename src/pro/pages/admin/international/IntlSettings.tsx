import { useState } from 'react';
import { CheckCircle2, CircleOff, Loader2 } from 'lucide-react';
import type { AdminOverview } from '@/lib/supabaseInternational';
import { cityState, missingFxCurrencies } from '@/lib/adminInternationalCore';
import { Badge, Collapsible, ErrorNote, SuccessNote } from './ui';
import { useIntlSave } from './useIntlSave';
import SettingsDestinations from './SettingsDestinations';
import SettingsPartners from './SettingsPartners';
import SettingsRates from './SettingsRates';
import SettingsWeights from './SettingsWeights';
import SettingsEligibility from './SettingsEligibility';
import SettingsSeoPages from './SettingsSeoPages';

// Réglages Ezial International : interrupteur général + sections repliables.

export default function IntlSettings({ overview, reload }: { overview: AdminOverview; reload: () => Promise<void> }) {
  const s = useIntlSave(reload);
  const [pending, setPending] = useState(false);
  const cities = overview.countries.flatMap((c) => c.cities);
  const incomplete = cities.filter((c) => cityState(c) === 'incomplete').length;
  const activeCities = cities.filter((c) => cityState(c) === 'active' && c.points.some((p) => p.enabled)).length;
  const missingFx = missingFxCurrencies(overview.countries, overview.fx);
  const pointsToValidate = overview.countries.flatMap((c) => c.cities.flatMap((ci) => ci.points)).filter((p) => !p.enabled).length;

  const toggle = async (next: boolean) => {
    const msg = next
      ? 'Proposer Ezial International (Retrait GP) à tous les clients ? Seules les destinations complètes (ville active, tarif, taux de change, point validé) seront proposées.'
      : 'Désactiver Ezial International ? Les clients ne pourront plus commander en Retrait GP ; les commandes en cours ne changent pas.';
    if (!window.confirm(msg)) return;
    setPending(true);
    await s.save('settings', { enabled: next }, next ? 'Ezial International est activé.' : 'Ezial International est désactivé.');
    setPending(false);
  };

  return (
    <div className="space-y-3">
      <section className="card space-y-3 p-4 text-sm">
        <label className="flex items-start gap-3">
          <input type="checkbox" className="mt-1 h-4 w-4 accent-burgundy" checked={overview.enabled} disabled={s.busy} onChange={(e) => void toggle(e.target.checked)} />
          <span>
            <span className="flex items-center gap-2 font-medium text-ink">Proposer Ezial International aux clients {pending && <Loader2 size={14} className="animate-spin" />}</span>
            <span className="block text-xs text-ink/50">{overview.enabled ? 'Activé : les destinations complètes sont proposées au paiement.' : 'Désactivé : rien n’est proposé aux clients. L’activation exige la carte bancaire en production et au moins une destination complète.'}</span>
          </span>
        </label>
        <ErrorNote message={s.error} />
        <SuccessNote message={s.done} />
        <ul className="grid gap-1.5 text-xs text-ink/65 sm:grid-cols-2">
          <li className="flex items-center gap-1.5">{overview.cardLive ? <CheckCircle2 size={14} className="text-green-700" /> : <CircleOff size={14} className="text-ink/40" />} Carte bancaire {overview.cardLive ? 'active en production' : 'pas encore active en production (obligatoire)'}</li>
          <li className="flex items-center gap-1.5">{activeCities > 0 ? <CheckCircle2 size={14} className="text-green-700" /> : <CircleOff size={14} className="text-ink/40" />} {activeCities} ville{activeCities > 1 ? 's' : ''} active{activeCities > 1 ? 's' : ''} avec un point validé</li>
          <li className="flex items-center gap-1.5">{missingFx.length === 0 ? <CheckCircle2 size={14} className="text-green-700" /> : <CircleOff size={14} className="text-amber-600" />} {missingFx.length === 0 ? 'Taux de change valables' : `Taux manquant : ${missingFx.join(', ')}`}</li>
          <li className="flex items-center gap-1.5">{overview.cardFeePercent !== null ? `Frais de carte : ${overview.cardFeePercent.toLocaleString('fr-FR')} %` : 'Frais de carte non renseignés'}</li>
        </ul>
      </section>

      <Collapsible title="Destinations et points de retrait" subtitle="Pays, villes, tarifs, partenaire, délais, points GP"
        badge={<>{incomplete > 0 && <Badge tone="amber">{incomplete} incomplète{incomplete > 1 ? 's' : ''}</Badge>}{pointsToValidate > 0 && <Badge>{pointsToValidate} point{pointsToValidate > 1 ? 's' : ''} à valider</Badge>}</>}>
        <SettingsDestinations overview={overview} reload={reload} />
      </Collapsible>
      <Collapsible title="Partenaires GP" subtitle="Contacts, devise, conditions de facturation">
        <SettingsPartners overview={overview} reload={reload} />
      </Collapsible>
      <Collapsible title="Taux de change" subtitle="EUR fixe · CAD automatique (BCE) ou manuel" badge={missingFx.length > 0 ? <Badge tone="red">Taux manquant</Badge> : undefined}>
        <SettingsRates overview={overview} reload={reload} />
      </Collapsible>
      <Collapsible title="Poids" subtitle="Poids par défaut, emballages, règles, poids réels par produit">
        <SettingsWeights overview={overview} reload={reload} />
      </Collapsible>
      <Collapsible title="Éligibilité des produits" subtitle="Par pays, catégorie, sous-catégorie et exceptions par produit">
        <SettingsEligibility overview={overview} reload={reload} />
      </Collapsible>
      <Collapsible title="Pages SEO (livraison internationale)" subtitle="Titres, descriptions, introductions et questions des pages publiques par pays">
        <SettingsSeoPages />
      </Collapsible>
    </div>
  );
}
