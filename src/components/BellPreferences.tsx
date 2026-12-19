import { useEffect, useState } from 'react';
import { Megaphone } from 'lucide-react';
import BellSwitchRow from './BellSwitchRow';
import { getMarketingPushConsent, setMarketingPushConsent } from '@/lib/supabaseMarketingPush';

// Réglages des autres notifications, au même endroit que l'activation des
// notifications du téléphone : directement dans la cloche. Chaque ligne est un
// interrupteur enregistré dès le clic. Plus aucune option WhatsApp (clients
// et vendeurs) : seules restent les promotions, pour les clients.
export type BellAudience = 'customer' | 'seller' | 'driver';

function PromoRow() {
  const [loaded, setLoaded] = useState(false);
  const [checked, setChecked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    void getMarketingPushConsent().then((v) => { if (!cancelled) { setChecked(v); setLoaded(true); } });
    return () => { cancelled = true; };
  }, []);

  if (!loaded) return null;

  const toggle = async () => {
    setSaving(true);
    setError('');
    const r = await setMarketingPushConsent(!checked);
    setSaving(false);
    if (r.error) { setError('Votre préférence n’a pas pu être enregistrée. Réessayez.'); return; }
    setChecked(!checked);
  };

  return (
    <BellSwitchRow
      icon={<Megaphone size={14} />}
      title="Promotions"
      description="Nouvelles collections et offres limitées, sur votre téléphone."
      checked={checked}
      saving={saving}
      onToggle={() => void toggle()}
      error={error}
    />
  );
}

export default function BellPreferences({ audience }: { audience: BellAudience }) {
  if (audience === 'driver') return null;
  return (
    <>
      {audience === 'customer' && <PromoRow />}
    </>
  );
}
