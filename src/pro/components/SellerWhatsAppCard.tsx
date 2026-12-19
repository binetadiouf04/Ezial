import { useEffect, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import BellSwitchRow from '@/components/BellSwitchRow';
import { fetchSellerWhatsAppEnabled, setSellerWhatsAppEnabled } from '@/lib/supabaseAdminSellerWhatsApp';
import { fetchWhatsAppSettings } from '@/lib/supabaseWhatsApp';

// Interrupteur Admin : à activer quand la vendeuse a répondu qu'elle n'a pas l'application.
export default function SellerWhatsAppCard({ shopId }: { shopId: string }) {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [ready, setReady] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    void Promise.all([fetchSellerWhatsAppEnabled(shopId), fetchWhatsAppSettings()]).then(([flag, settings]) => {
      if (cancelled) return;
      setEnabled(flag);
      setReady(settings.supported && !('error' in settings) && settings.settings ? settings.settings.providerReady : false);
    });
    return () => { cancelled = true; };
  }, [shopId]);

  if (enabled === null) return null;

  const toggle = async () => {
    setSaving(true);
    setError('');
    const r = await setSellerWhatsAppEnabled(shopId, !enabled);
    setSaving(false);
    if (r.ok) setEnabled(!enabled); else setError(r.error);
  };

  return (
    <div className="card overflow-hidden">
      <BellSwitchRow
        icon={<MessageCircle size={14} />}
        title="Notifications sur WhatsApp"
        description="Nouvelle commande, rappel à 4 h et à 24 h : par WhatsApp, au numéro de la boutique, au lieu du téléphone. À activer si la vendeuse n’a pas l’application."
        checked={enabled}
        saving={saving}
        onToggle={() => void toggle()}
        error={error}
      />
      {ready === false && (
        <p className="px-3 pb-2.5 text-[11px] text-ink/55">Le service WhatsApp n’est pas encore prêt : tant qu’il ne l’est pas, la vendeuse continue de recevoir les notifications du téléphone.</p>
      )}
    </div>
  );
}
