import { optionTitle } from '@/lib/variantValues';
import { COLOR_PRINT_VARIANT_KEY, type VariantOption } from '@/data/products';
import { getColor } from '@/data/colors';
import { commonPrints } from '@/data/filters';
import PatternSwatch from './PatternSwatch';
import { AlertCircle } from 'lucide-react';
import { optionWord } from '@/lib/missingInfoCore';
import { isPatternOptionName, patternPreview } from '@/lib/patternPreview';

// Option épuisée : barrée (texte) ou traversée d'un trait (pastille), sans
// transparence ni gris ; elle reste cliquable pour que le client voie
// « Épuisé » à la place du bouton d'achat.
function ColorSwatch({ colorName, selected, soldOut = false, onClick }: { colorName: string; selected: boolean; soldOut?: boolean; onClick: () => void }) {
  const def = getColor(colorName);
  const hex = def?.hex ?? '#ccc';
  const isLight = def?.light ?? false;
  const isMulti = def?.multi ?? false;

  const background = isMulti
    ? 'conic-gradient(from 0deg, #e0507a, #f4d03f, #3bc4d0, #9c5ab8, #1c8a5b, #e0507a)'
    : hex;

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={soldOut ? `${colorName} (épuisé)` : colorName}
      title={soldOut ? `${colorName} — épuisé` : colorName}
      aria-pressed={selected}
      className={`relative flex h-9 w-9 items-center justify-center rounded-full transition-all ${
        selected
          ? 'ring-2 ring-offset-2 ring-burgundy'
          : 'ring-1 ring-transparent hover:ring-ink/20'
      }`}
    >
      <span
        className={`h-7 w-7 rounded-full ${isLight ? 'ring-1 ring-ink/15' : ''}`}
        style={{ background }}
      />
      {soldOut && <span aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 h-[2px] w-9 -translate-x-1/2 -translate-y-1/2 -rotate-45 rounded-full bg-ink ring-1 ring-white" />}
    </button>
  );
}

function OptionChip({ label, selected, soldOut = false, onClick }: { label: string; selected: boolean; soldOut?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      aria-label={soldOut ? `${label} (épuisé)` : undefined}
      title={soldOut ? `${label} — épuisé` : undefined}
      className={`min-h-[40px] min-w-[44px] rounded-lg border px-3.5 py-2 text-[13px] font-medium transition-colors ${
        selected
          ? 'border-burgundy bg-burgundy text-white'
          : 'border-ink/20 bg-white text-ink/75 hover:border-ink/50'
      }${soldOut ? ' line-through' : ''}`}
    >
      {label}
    </button>
  );
}

// In the combined "Couleur / Imprimé" dimension, a print (Léopard, Floral…)
// has no single colour: it is shown as a text chip, every colour as a
// swatch. A name that is also a real palette colour (e.g. "Multicolore")
// keeps its swatch.
function isPrintValue(value: string): boolean {
  return commonPrints.includes(value) && !getColor(value);
}

// Titre d'une option de motif : « Motif / Imprimé : Wax bleu » (nom choisi
// affiché à côté du titre, annoncé aux lecteurs d'écran quand il change).
function PatternHeading({ name, value }: { name: string; value?: string }) {
  return (
    <div className="mb-2.5 flex flex-wrap items-baseline gap-x-1 text-xs" aria-live="polite">
      <span className="font-semibold text-ink/70">{name} :</span>
      <span className={value ? 'font-semibold text-ink' : 'text-ink/45'}>{value ?? 'à choisir'}</span>
    </div>
  );
}

export default function VariantSelector({ variants, selected, onChange, isValueSoldOut, patternImages, missing = [] }: {
  variants: VariantOption[];
  selected: Record<string, string>;
  onChange: (name: string, value: string) => void;
  isValueSoldOut?: (name: string, value: string) => boolean;
  /** Image d'aperçu de chaque motif (nom du motif → adresse), quand le vendeur en a fourni une. */
  patternImages?: Record<string, string>;
  /** Options oubliées au moment d'ajouter au panier : entourées en rouge, avec la consigne. */
  missing?: string[];
}) {
  const soldOut = (name: string, value: string) => isValueSoldOut?.(name, value) ?? false;
  const patternSwatch = (optionName: string, val: string) => (
    <PatternSwatch
      key={val}
      name={val}
      imageUrl={patternImages?.[val]}
      selected={selected[optionName] === val}
      soldOut={soldOut(optionName, val)}
      onClick={() => onChange(optionName, val)}
    />
  );
  const groupProps = (name: string) => ({ 'data-option': name, className: missing.includes(name) ? 'to-fix' : undefined });
  const fixText = (name: string) => (missing.includes(name)
    ? <p className="to-fix-text mb-2"><AlertCircle size={16} className="mt-0.5 flex-shrink-0" aria-hidden="true" /> Choisissez {optionWord(name)}</p>
    : null);
  return (
    <div className="space-y-4">
      {variants.map((v) => {
        const isColor = v.name.toLowerCase() === 'couleur' || v.name.toLowerCase() === 'finition';
        const isColorPrint = v.name === COLOR_PRINT_VARIANT_KEY;

        if (isColor || isColorPrint) {
          // Pastille pour une couleur de la palette ; texte pour un imprimé ou une
          // combinaison saisie par le vendeur (montres : « Cadran blanc / Bracelet
          // noir »), qui n'a pas de couleur unique à montrer.
          const asText = (val: string) => isPrintValue(val) || !getColor(val);
          // Imprimé reconnu (liste du site, nom évoquant un motif, ou image fournie) :
          // pastille ronde avec aperçu ; autre texte libre : étiquette.
          const isPattern = (val: string) => isPrintValue(val) || (asText(val) && (Boolean(patternImages?.[val]) || patternPreview(val).known));
          const colorValues = v.values.filter((val) => !asText(val));
          const patternValues = v.values.filter(isPattern);
          const printValues = v.values.filter((val) => asText(val) && !isPattern(val));
          return (
            <div key={v.name} {...groupProps(v.name)}>
              {fixText(v.name)}
              {patternValues.length > 0 ? (
                <PatternHeading name={v.name} value={selected[v.name]} />
              ) : (
                <div className="mb-2.5 flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-ink/70">{v.name}</span>
                  <span className="text-ink/30">·</span>
                  <span className="text-xs font-medium text-ink">{selected[v.name] ?? '—'}</span>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2.5">
                {colorValues.map((val) => (
                  <ColorSwatch
                    key={val}
                    colorName={val}
                    selected={selected[v.name] === val}
                    soldOut={soldOut(v.name, val)}
                    onClick={() => onChange(v.name, val)}
                  />
                ))}
                {patternValues.map((val) => patternSwatch(v.name, val))}
                {printValues.map((val) => (
                  <OptionChip
                    key={val}
                    label={val}
                    selected={selected[v.name] === val}
                    soldOut={soldOut(v.name, val)}
                    onClick={() => onChange(v.name, val)}
                  />
                ))}
              </div>
            </div>
          );
        }

        if (isPatternOptionName(v.name)) {
          return (
            <div key={v.name} {...groupProps(v.name)}>
              {fixText(v.name)}
              <PatternHeading name={v.name} value={selected[v.name]} />
              <div className="flex flex-wrap items-center gap-2.5">
                {v.values.map((val) => patternSwatch(v.name, val))}
              </div>
            </div>
          );
        }

        return (
          <div key={v.name} {...groupProps(v.name)}>
            {fixText(v.name)}
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-ink/70">{optionTitle(v.name, v.values)}</span>
              {selected[v.name] && <span className="text-xs font-medium text-ink">{selected[v.name]}</span>}
            </div>
            <div className="flex flex-wrap gap-2">
              {v.values.map((val) => (
                <OptionChip
                  key={val}
                  label={val}
                  selected={selected[v.name] === val}
                  soldOut={soldOut(v.name, val)}
                  onClick={() => onChange(v.name, val)}
                />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
