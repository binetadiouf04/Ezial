import { useEffect, useState } from 'react';
import { Banknote } from 'lucide-react';
import { fetchMissionAmounts } from '@/lib/supabaseDriverMissions';
import { missionAmountsLabel, type MissionAmounts } from '@/lib/missionAmountsCore';

/** Prix de la livraison et gain du livreur ; rien du tout si l'administratrice ne l'a pas permis pour ce livreur. */
export default function MissionGain({ missionId, className = '' }: { missionId: string; className?: string }) {
  const [amounts, setAmounts] = useState<MissionAmounts | null>(null);
  useEffect(() => {
    let cancelled = false;
    void fetchMissionAmounts(missionId).then((a) => { if (!cancelled) setAmounts(a); });
    return () => { cancelled = true; };
  }, [missionId]);
  if (!amounts) return null;
  const label = missionAmountsLabel(amounts);
  return (
    <span className={`flex items-center gap-2 rounded-lg bg-green-50 px-3 py-2 text-left ${className}`}>
      <Banknote size={16} className="flex-shrink-0 text-green-700" aria-hidden="true" />
      <span className="min-w-0"><span className="block text-sm font-semibold text-green-800">{label.gain}</span><span className="block text-xs text-green-800/80">{label.price}</span></span>
    </span>
  );
}
