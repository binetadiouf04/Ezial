import { missionPickupPoints } from '@/lib/driverMissionsCore';
import { useState } from 'react';
import { useScrollMemory } from '@/lib/useScrollMemory';
import UrgentBadge from '@/components/UrgentBadge';
import MissionBag from './MissionBag';
import MissionGain from './MissionGain';
import { usePro } from '../../ProContext';
import { formatDate } from '../../data';
import { Truck, MapPin, Store, CheckCircle2, Navigation, Clock } from 'lucide-react';

type Tab = 'active' | 'available' | 'completed';

export default function DriverMissions() {
  const { navigate, activeMissions, availableMissions, completedMissions } = usePro();
  const rememberBeforeLeaving = useScrollMemory('driver-missions', true);
  const [tab, setTab] = useState<Tab>(activeMissions.length > 0 ? 'active' : 'available');

  const tabs: { id: Tab; label: string; count: number }[] = [
    { id: 'active', label: 'En cours', count: activeMissions.length },
    { id: 'available', label: 'Disponibles', count: availableMissions.length },
    { id: 'completed', label: 'Terminées', count: completedMissions.length },
  ];

  const renderMissionCard = (mission: typeof availableMissions[number], isActive = false, isCompleted = false) => (
    <button
      key={mission.id}
      onClick={() => { rememberBeforeLeaving(); navigate(`/driver/livraisons/${mission.id}`); }}
      className={`card w-full p-4 text-left transition-all hover:card-shadow ${isActive ? 'border-burgundy/30 bg-burgundy/5' : ''}`}
    >
      <div className="flex items-center justify-between mb-2">
        <span className="flex items-center gap-2 font-mono text-sm font-semibold text-ink">{mission.orderId}{mission.urgent && <UrgentBadge />}</span>
        {isActive && (
          <span className="text-xs font-medium text-burgundy flex items-center gap-1">
            {mission.step === 'to_collection' && <><Truck size={13} /> En collecte</>}
            {mission.step === 'all_collected' && <><CheckCircle2 size={13} /> Prêt à livrer</>}
            {mission.step === 'to_customer' && <><Navigation size={13} /> En livraison</>}
          </span>
        )}
        {isCompleted && <span className="text-xs font-medium text-green-600 flex items-center gap-1"><CheckCircle2 size={13} /> Livrée</span>}
      </div>

      {isActive && <MissionBag missionId={mission.id} customerName={mission.customerName} />}

      <div className="space-y-1 mb-2">
        {missionPickupPoints(mission).map((c, i) => (
          <div key={`${c.name}-${i}`} className="flex items-center gap-1.5 text-sm text-ink/65">
            <Store size={13} className="text-ink/35" /> {c.name}
            {isActive && c.done && <CheckCircle2 size={13} className="text-green-600 ml-1" />}
          </div>
        ))}
      </div>

      <MissionGain missionId={mission.id} className="mb-2" />

      <div className="flex items-center gap-2 border-t border-line pt-2.5 text-xs text-ink/45">
        <span className="flex items-center gap-1"><MapPin size={12} /> {mission.destination}</span>
        {isCompleted && mission.deliveredAt && <span className="flex items-center gap-1"><Clock size={12} /> {formatDate(mission.deliveredAt)}</span>}
      </div>
    </button>
  );

  return (
    <div className="space-y-4">
      <h1 className="font-display text-2xl font-semibold text-ink">Livraisons</h1>

      {/* Tabs */}
      <div className="flex gap-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`flex-1 rounded-lg py-2 text-sm font-medium transition-colors ${tab === t.id ? 'bg-burgundy text-white' : 'bg-white border border-line text-ink/60'}`}
          >
            {t.label} {t.count > 0 && `(${t.count})`}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="space-y-3">
        {tab === 'active' && (
          activeMissions.length > 0 ? activeMissions.map((m) => renderMissionCard(m, true)) : (
            <div className="card p-8 text-center">
              <Truck size={28} className="mx-auto text-ink/20" />
              <p className="mt-2 text-sm text-ink/45">Aucune livraison en cours</p>
            </div>
          )
        )}

        {tab === 'available' && (
          availableMissions.length === 0 ? (
            <div className="card p-8 text-center">
              <Truck size={28} className="mx-auto text-ink/20" />
              <p className="mt-2 text-sm text-ink/45">Aucune livraison disponible pour le moment.</p>
            </div>
          ) : (
            availableMissions.map((m) => renderMissionCard(m))
          )
        )}

        {tab === 'completed' && (
          completedMissions.length === 0 ? (
            <div className="card p-8 text-center">
              <CheckCircle2 size={28} className="mx-auto text-ink/20" />
              <p className="mt-2 text-sm text-ink/45">Aucune livraison terminée</p>
            </div>
          ) : (
            completedMissions.map((m) => renderMissionCard(m, false, true))
          )
        )}
      </div>
    </div>
  );
}
