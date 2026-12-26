import { useEffect, useState } from 'react';
import { usePro } from '../../ProContext';
import { supabase } from '@/lib/supabaseClient';
import { TEAM_SECTIONS } from '@/lib/shopTeamCore';
import NotificationGateModal from '@/components/NotificationGateModal';
import { ChevronRight } from 'lucide-react';

// Accueil d'une personne de l'équipe d'Ezial Boutique : seulement les pages choisies par la propriétaire.
export default function TeamHome() {
  const { navigate, sellerMemberSections } = usePro();
  const [userId, setUserId] = useState<string | null>(null);
  useEffect(() => { void supabase.auth.getSession().then(({ data }) => setUserId(data.session?.user.id ?? null)); }, []);
  const pages = TEAM_SECTIONS.filter((s) => sellerMemberSections?.includes(s.key));
  return (
    <div className="space-y-4">
      <h1 className="font-display text-2xl font-semibold text-ink">Accueil</h1>
      {userId && sellerMemberSections?.includes('commandes') && <NotificationGateModal userId={userId} label="Alertes de commandes" />}
      <div className="card divide-y divide-line">
        {pages.map((p) => (
          <button key={p.key} onClick={() => navigate(`/seller/${p.key}`)} className="flex min-h-[56px] w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-cream/40">
            <span className="text-base font-medium text-ink">{p.label}</span>
            <ChevronRight size={18} className="text-ink/30" aria-hidden="true" />
          </button>
        ))}
      </div>
    </div>
  );
}
