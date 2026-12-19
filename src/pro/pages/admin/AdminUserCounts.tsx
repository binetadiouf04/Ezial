import { useEffect, useState } from 'react';
import { Users } from 'lucide-react';
import { fetchUserCounts, type UserCounts } from '@/lib/supabaseAdminUserCounts';

// Encadré « Utilisateurs » du tableau de bord : combien de comptes, qui s'est inscrit récemment.
// Masqué tant que le compteur n'est pas disponible (aucune erreur affichée).
function Cell({ label, value, hint }: { label: string; value: number; hint?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-ink/55">{label}</dt>
      <dd className="mt-0.5 text-lg font-semibold tabular-nums text-ink">{value.toLocaleString('fr-FR')}</dd>
      {hint && <p className="text-[11px] text-ink/45">{hint}</p>}
    </div>
  );
}

export default function AdminUserCounts() {
  const [c, setC] = useState<UserCounts | null>(null);
  useEffect(() => {
    let cancelled = false;
    void fetchUserCounts().then((res) => { if (!cancelled) setC(res); });
    return () => { cancelled = true; };
  }, []);
  if (!c) return null;
  return (
    <section className="rounded-xl border border-line bg-white p-4 sm:p-5" aria-labelledby="users-title">
      <h2 id="users-title" className="flex items-center gap-2 font-display text-lg font-semibold text-ink"><Users size={17} className="text-burgundy" aria-hidden="true" /> Utilisateurs</h2>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4 lg:grid-cols-6">
        <Cell label="Comptes au total" value={c.total} />
        <Cell label="Clients" value={c.customers} hint={`+${c.newCustomers7} en 7 jours`} />
        <Cell label="Vendeurs" value={c.sellers} hint={`+${c.newSellers7} en 7 jours`} />
        <Cell label="Livreurs" value={c.drivers} />
        <Cell label="Inscrits aujourd’hui" value={c.today} hint={`${c.days7} en 7 jours · ${c.days30} en 30 jours`} />
        <Cell label="E-mail non confirmé" value={c.unconfirmed} />
      </dl>
    </section>
  );
}
