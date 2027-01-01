import { Check } from 'lucide-react';
import { colorsWithoutPhoto } from '@/lib/colorPhotoCore';

interface Photo { key: string; kind: 'image' | 'video'; previewUrl: string; color?: string | null }

// « Quelle photo pour chaque couleur ? » : une ligne par couleur, la vendeuse touche la photo qui correspond.
export default function ColorPhotoLinker({ colors, photos, onToggle, word = 'couleur' }: { colors: string[]; word?: 'couleur' | 'senteur'; photos: Photo[]; onToggle: (key: string, color: string) => void }) {
  if (colors.length < 2) return null;
  const pictures = photos.filter((p) => p.kind === 'image');
  const missing = colorsWithoutPhoto(colors, pictures);
  return (
    <div className="space-y-3 rounded-xl bg-cream p-3" data-testid="color-photo-linker">
      <div>
        <p className="text-sm font-semibold text-ink">Quelle photo pour chaque {word} ?</p>
        <p className="mt-0.5 text-xs text-ink/60">{pictures.length === 0 ? 'Ajoutez vos photos plus haut, puis touchez la bonne pour chacune.' : 'Touchez la photo qui correspond.'}</p>
      </div>
      {pictures.length > 0 && colors.map((color) => (
        <div key={color} role="group" aria-label={`Photo pour ${color}`} className="rounded-lg bg-white p-2.5">
          <p className="mb-2 flex items-center gap-1.5 text-sm font-medium text-ink">
            {color}
            {!missing.includes(color) && <Check size={14} className="text-green-700" aria-hidden="true" />}
          </p>
          <div className="flex gap-2 overflow-x-auto p-0.5">
            {pictures.map((p, i) => {
              const chosen = p.color === color;
              const elsewhere = !chosen && Boolean(p.color);
              return (
                <button
                  key={p.key}
                  type="button"
                  aria-pressed={chosen}
                  aria-label={`Photo ${i + 1}${chosen ? `, choisie pour ${color}` : ''}`}
                  onClick={() => onToggle(p.key, color)}
                  className={`relative h-20 w-16 flex-shrink-0 overflow-hidden rounded-lg ring-2 transition-opacity ${chosen ? 'ring-burgundy' : 'ring-transparent'} ${elsewhere ? 'opacity-35' : ''}`}
                >
                  <img src={p.previewUrl} alt="" className="h-full w-full object-cover" />
                  {chosen && <span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-burgundy text-white"><Check size={13} strokeWidth={3} /></span>}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      {pictures.length > 0 && missing.length > 0 && <p className="text-xs text-ink/70" role="status">Sans photo : {missing.join(', ')}. La cliente verra la photo principale.</p>}
    </div>
  );
}
