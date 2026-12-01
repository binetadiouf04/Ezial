import { useCallback, useState } from 'react';
import { adminIntlSave, type AdminSaveKind } from '@/lib/supabaseInternational';

/** Enregistre un réglage (admin_intl_save) puis recharge les réglages ; le message d'erreur vient du serveur. */
export function useIntlSave(onSaved: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  const save = useCallback(async (kind: AdminSaveKind, data: Record<string, unknown>, success = 'Enregistré.'): Promise<boolean> => {
    setBusy(true); setError(''); setDone('');
    const res = await adminIntlSave(kind, data);
    if (res.error) { setError(res.error); setBusy(false); return false; }
    await onSaved();
    setDone(success);
    setBusy(false);
    return true;
  }, [onSaved]);

  const fail = useCallback((message: string) => { setError(message); setDone(''); }, []);

  return { busy, error, done, save, fail };
}
