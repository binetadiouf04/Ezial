import { useState, useEffect, useRef, useCallback } from 'react';
import { Bell, Check } from 'lucide-react';
import { restoreDeviceForCurrentSession } from '@/lib/supabasePush';
import BellPushStatus from './BellPushStatus';
import BellPreferences, { type BellAudience } from './BellPreferences';
import {
  fetchNotifications, fetchUnreadNotificationCount, markNotificationRead, markAllNotificationsRead,
  type AppNotification,
} from '@/lib/supabaseNotifications';

// Espaces boutique et livreur : heure de Dakar ; cliente : heure de son appareil.
function formatDateTime(iso: string, audience: BellAudience): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('fr-FR', { timeZone: audience === 'customer' ? undefined : 'Africa/Dakar', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

// Private per-user notification history — same shape/behavior as
// AdminNotificationBell, reused for customer/seller/driver instead of
// duplicating the dropdown/mark-read logic three times. `onNavigate`
// receives the notification's stored `url` (set server-side by the DB
// trigger that created it) and decides how to actually get there — each
// caller's navigate() works slightly differently (AppContext's top-level
// routes for the customer vs ProContext's /pro-relative routes for
// seller/driver, which strip the /pro prefix first).
export default function NotificationBell({ onNavigate, audience = 'customer' }: { onNavigate: (url: string) => void; audience?: BellAudience }) {
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const panelRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  // Hauteur (px) sous la cloche, mesurée à l'ouverture : sur téléphone le
  // panneau est fixe et pleine largeur, quel que soit l'emplacement de la cloche.
  const [panelTop, setPanelTop] = useState(56);
  // Cloche trop près du bord gauche (barre latérale ordinateur) : le panneau
  // s'ouvre vers la droite au lieu de déborder de l'écran.
  const [opensRight, setOpensRight] = useState(false);

  const refreshCount = useCallback(() => {
    void fetchUnreadNotificationCount().then(setUnreadCount);
  }, []);

  useEffect(() => { refreshCount(); }, [refreshCount]);
  // Compte revenu sur un appareil où il avait activé les notifications.
  useEffect(() => { void restoreDeviceForCurrentSession(); }, []);

  useEffect(() => {
    if (!open) return;
    void fetchNotifications().then(setNotifications);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onClickOutside = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, [open]);

  const handleClickNotification = async (n: AppNotification) => {
    if (!n.isRead) {
      await markNotificationRead(n.id);
      setNotifications((prev) => prev.map((x) => x.id === n.id ? { ...x, isRead: true } : x));
      refreshCount();
    }
    if (n.url) { onNavigate(n.url); setOpen(false); }
  };

  const handleMarkAllRead = async () => {
    await markAllNotificationsRead();
    setNotifications((prev) => prev.map((x) => ({ ...x, isRead: true })));
    setUnreadCount(0);
  };

  return (
    <div className="relative" ref={panelRef}>
      <button
        ref={buttonRef}
        onClick={() => {
          if (buttonRef.current) {
            const rect = buttonRef.current.getBoundingClientRect();
            setPanelTop(Math.round(rect.bottom) + 8);
            setOpensRight(rect.right < 340);
          }
          setOpen((o) => !o);
        }}
        className="relative flex h-9 w-9 items-center justify-center rounded-full text-ink/50 hover:bg-cream hover:text-ink transition-colors"
        aria-label="Notifications"
      >
        <Bell size={18} />
        {unreadCount > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-burgundy px-1 text-[10px] font-semibold text-white">{unreadCount}</span>
        )}
      </button>

      {open && (
        // Téléphone : panneau fixe, pleine largeur, sous l'en-tête (un panneau
        // ancré sur la cloche débordait à gauche de l'écran). Tablette et
        // ordinateur : ancré sous la cloche.
        <div
          style={{ '--bell-top': `${panelTop}px` } as React.CSSProperties}
          className={`fixed left-2 right-2 top-[var(--bell-top)] z-30 max-h-[70vh] overflow-y-auto rounded-xl border border-line bg-white shadow-lg sm:absolute sm:top-11 sm:w-80 ${opensRight ? 'sm:left-0 sm:right-auto' : 'sm:left-auto sm:right-0'}`}
        >
          <div className="flex items-center justify-between border-b border-line p-3">
            <p className="text-sm font-semibold text-ink">Notifications</p>
            {unreadCount > 0 && (
              <button onClick={() => void handleMarkAllRead()} className="flex items-center gap-1 text-xs font-medium text-burgundy hover:underline">
                <Check size={12} /> Tout marquer lu
              </button>
            )}
          </div>
          <BellPushStatus audience={audience} />
          <BellPreferences audience={audience} />
          {notifications.length === 0 ? (
            <p className="p-6 text-center text-sm text-ink/45">Aucune notification.</p>
          ) : (
            <div className="divide-y divide-line">
              {notifications.map((n) => (
                <button
                  key={n.id}
                  onClick={() => void handleClickNotification(n)}
                  className={`flex w-full flex-col items-start gap-0.5 p-3 text-left transition-colors hover:bg-cream/60 ${n.isRead ? '' : 'bg-burgundy/[0.03]'}`}
                >
                  <div className="flex w-full items-center gap-1.5">
                    {!n.isRead && <span className="h-1.5 w-1.5 flex-shrink-0 rounded-full bg-burgundy" />}
                    <p className="text-sm font-medium text-ink">{n.title}</p>
                  </div>
                  {n.body && <p className={`text-xs text-ink/55 ${n.type === 'claim_update' ? 'whitespace-pre-line' : 'line-clamp-3'}`}>{n.body}</p>}
                  <p className="text-[11px] text-ink/35">{formatDateTime(n.createdAt, audience)}</p>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
