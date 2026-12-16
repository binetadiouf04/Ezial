import { useEffect, useState } from 'react';
import { Loader2, MapPin, Send, X } from 'lucide-react';
import { adminIntlSetArrival, arrivalInputError, dispatchQueuedEmails } from '@/lib/supabaseInternational';
import { arrivalPlaceholders } from '@/lib/intlEmailCore';
import { ErrorNote, Field, SuccessNote, btnSm, btnSmPrimary, inputSm } from './ui';

// « Colis arrivé : envoyer l'adresse » : l'équipe saisit l'adresse et le numéro de récupération pour des commandes d'une
// même ville (admin_intl_set_arrival, international-9-retrait-annonce.sql). La base vérifie les droits (administrateurs et
// opérations), la ville unique et les champs ; les colis passent « disponible », les clientes reçoivent une notification
// et un e-mail mis en file, envoyé ensuite par la fonction serveur email-dispatch.

export interface ArrivalSent { address: string; phone: string; note: string }

export default function ArrivalModal({
  orderIds, cityName, countryCode, onClose, onSent,
}: {
  orderIds: string[];
  cityName: string;
  /** Pays des commandes (exemples de saisie adaptés : jamais un exemple français pour le Canada). */
  countryCode?: string;
  onClose: () => void;
  /** Appelé après un enregistrement réussi (rechargement de la liste des commandes). */
  onSent: (arrival: ArrivalSent) => Promise<void>;
}) {
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [queuedOnly, setQueuedOnly] = useState('');
  const n = orderIds.length;
  const examples = arrivalPlaceholders(countryCode);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const submit = async () => {
    if (busy) return;
    const invalid = arrivalInputError(address, phone, note);
    if (invalid) { setError(invalid); return; }
    setBusy(true); setError(''); setDone(''); setQueuedOnly('');
    const res = await adminIntlSetArrival(orderIds, address, phone, note);
    if ('error' in res) { setError(res.error); setBusy(false); return; }
    const mails = res.emails;
    setDone(`${res.updated} colis de ${cityName} ${res.updated > 1 ? 'passés' : 'passé'} « disponible » · ${mails} e-mail${mails > 1 ? 's' : ''} préparé${mails > 1 ? 's' : ''}${mails < res.updated ? ` (${res.updated - mails} sans e-mail : notification seule${res.withoutEmail.length ? ` — ${res.withoutEmail.join(', ')}` : ''})` : ''}.`);
    // Envoi immédiat des e-mails en file ; un échec n'annule rien (ils restent en file).
    if (mails > 0) {
      const sent = await dispatchQueuedEmails();
      if (!sent.sent) setQueuedOnly(sent.reason ?? 'Envoi impossible pour le moment.');
    }
    await onSent({ address: address.trim(), phone: phone.trim(), note: note.trim() });
    setBusy(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/60 sm:items-center sm:p-4" onClick={() => { if (!busy) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="arrival-title" className="flex max-h-[92vh] w-full max-w-lg flex-col rounded-t-2xl bg-cream sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 border-b border-line p-4">
          <div className="min-w-0">
            <h2 id="arrival-title" className="flex items-center gap-2 font-display text-lg font-semibold text-ink"><MapPin size={18} className="text-burgundy" aria-hidden="true" /> Colis arrivé : envoyer l’adresse</h2>
            <p className="mt-0.5 text-xs text-ink/55">{n} colis · {cityName}</p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} className="rounded-full p-1.5 text-ink/50 hover:bg-ink/5 disabled:opacity-40" aria-label="Fermer"><X size={18} /></button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          <ErrorNote message={error} />
          <SuccessNote message={done} />
          {queuedOnly && <p className="rounded-lg bg-amber-50 p-2.5 text-xs text-amber-800">E-mails en attente d’envoi. {queuedOnly}</p>}

          {!done && (
            <>
              <Field label="Adresse de récupération (obligatoire)">
                <textarea
                  className={`${inputSm} min-h-[72px]`}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  maxLength={300}
                  autoComplete="off"
                  placeholder={examples.address}
                  aria-required="true"
                />
              </Field>
              <Field label="Téléphone (obligatoire)" hint="Avec l’indicatif">
                <input className={inputSm} type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={24} autoComplete="off" placeholder={examples.phone} aria-required="true" />
              </Field>
              <Field label="Informations (facultatif)" hint="Horaires, étage, contact">
                <textarea className={`${inputSm} min-h-[56px]`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Ex. : du lundi au samedi, 10 h – 19 h" />
              </Field>
            </>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-line p-4">
          <button type="button" onClick={onClose} disabled={busy} className={btnSm}>{done ? 'Fermer' : 'Annuler'}</button>
          {!done && (
            <button type="button" onClick={() => void submit()} disabled={busy} className={btnSmPrimary}>
              {busy ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />} Envoyer l’adresse
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
