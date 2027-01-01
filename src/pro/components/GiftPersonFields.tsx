import { GIFT_KINDS, type GiftKind, type GiftPerson } from '@/lib/giftOrdersCore';

/** Qui reçoit le colis. Seul le prénom est obligatoire : le reste se complète après. */
export default function GiftPersonFields({ kind, person, onKind, onPerson }: { kind: GiftKind; person: GiftPerson; onKind: (k: GiftKind) => void; onPerson: (p: GiftPerson) => void }) {
  const set = (patch: Partial<GiftPerson>) => onPerson({ ...person, ...patch });
  return (
    <div className="space-y-3">
      <div className="flex gap-2" role="radiogroup" aria-label="Type de colis">
        {GIFT_KINDS.map((k) => (
          <button key={k.id} type="button" role="radio" aria-checked={kind === k.id} onClick={() => onKind(k.id)}
            className={`min-h-[44px] flex-1 rounded-full border px-4 text-sm font-medium ${kind === k.id ? 'border-burgundy bg-burgundy text-white' : 'border-line bg-white text-ink/70'}`}>{k.label}</button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="block text-sm text-ink/60">Prénom<input className="input-field mt-1" maxLength={60} value={person.firstName} onChange={(e) => set({ firstName: e.target.value })} /></label>
        <label className="block text-sm text-ink/60">Nom<input className="input-field mt-1" maxLength={60} value={person.lastName} onChange={(e) => set({ lastName: e.target.value })} /></label>
      </div>
      <label className="block text-sm text-ink/60">Téléphone<input className="input-field mt-1" inputMode="tel" maxLength={30} value={person.phone} onChange={(e) => set({ phone: e.target.value })} /></label>
      <label className="block text-sm text-ink/60">Adresse<textarea className="input-field mt-1" rows={2} maxLength={250} value={person.address} onChange={(e) => set({ address: e.target.value })} /></label>
      <label className="block text-sm text-ink/60">Repère<input className="input-field mt-1" maxLength={250} value={person.notes} onChange={(e) => set({ notes: e.target.value })} /></label>
    </div>
  );
}
