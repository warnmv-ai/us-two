import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { BookHeart, CalendarHeart, Gamepad2, Home, Palette, Settings, WifiOff } from 'lucide-react';
import { GAMES } from './shared/games.ts';
import { apiRequest, playSoftChime } from './lib/api.ts';
import { triggerHaptic } from './lib/firebaseAuth.ts';
import { useRealtime, type RealtimeEvent } from './hooks/useRealtime.ts';
import { useOnlineStatus } from './hooks/usePWAInstall.ts';
import { OnboardingFlow } from './components/OnboardingFlow.tsx';
import { HomeView } from './components/HomeView.tsx';
import { DailyConnectionView } from './components/DailyConnectionView.tsx';
import { GamesLibrary } from './components/GamesLibrary.tsx';
import { GameRoomView } from './components/GameRoomView.tsx';
import { OurLittleSpace } from './components/OurLittleSpace.tsx';
import { MemoriesView } from './components/MemoriesView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import type {
  ActivityEvent,
  DailyConnectionOverview,
  NavSection,
  RelationshipDashboard,
  RoomView,
  ThemeMode,
} from './shared/types.ts';

interface ToastState {
  id: number;
  message: string;
  tone: 'default' | 'error';
}

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'daily', label: 'Daily', icon: CalendarHeart },
  { id: 'games', label: 'Games', icon: Gamepad2 },
  { id: 'canvas', label: 'Little Space', icon: Palette },
  { id: 'memories', label: 'Memories', icon: BookHeart },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const MOBILE_NAV_ITEMS = NAV_ITEMS.filter((i) => i.id !== 'settings');

export default function App() {
  const [loading, setLoading] = useState(true);
  const [dashboard, setDashboard] = useState<RelationshipDashboard | null>(null);
  const [nav, setNav] = useState<NavSection>(() => {
    const view = new URLSearchParams(window.location.search).get('view');
    if (view === 'daily' || view === 'games' || view === 'canvas' || view === 'memories' || view === 'settings') {
      return view;
    }
    return 'home';
  });
  const [activeRoom, setActiveRoom] = useState<RoomView | null>(null);
  const [theme, setTheme] = useState<ThemeMode>('dark');
  const [e2eePassphrase, setE2eePassphrase] = useState('');
  const [toast, setToast] = useState<ToastState | null>(null);
  const [lastEvent, setLastEvent] = useState<RealtimeEvent | null>(null);
  const [memoriesRefresh, setMemoriesRefresh] = useState(0);
  const [pendingInviteToken] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('invite');
  });

  const isOnline = useOnlineStatus();

  const notify = useCallback((message: string, tone: 'default' | 'error' = 'default') => {
    const id = Date.now();
    setToast({ id, message, tone });
    window.setTimeout(() => {
      setToast((cur) => (cur?.id === id ? null : cur));
    }, 3400);
  }, []);

  // Sync Tailwind v4 .dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', theme === 'dark' ? '#0b0608' : '#faf5f3');
  }, [theme]);

  const loadMe = useCallback(async () => {
    try {
      const res = await apiRequest<{ authenticated: boolean; dashboard: RelationshipDashboard | null }>('/api/me');
      if (res.authenticated && res.dashboard) {
        setDashboard(res.dashboard);
        setTheme(res.dashboard.profile.theme || 'dark');
        if (res.dashboard.activeRoom) {
          setActiveRoom((cur) => cur ?? res.dashboard!.activeRoom);
        }
      }
    } catch {
      // Unauthenticated or offline shell
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMe();
  }, [loadMe]);

  const handleRealtimeEvent = useCallback((evt: RealtimeEvent) => {
    setLastEvent(evt);
    if (evt.type === 'room:updated' && evt.room) {
      const room = evt.room as RoomView;
      setActiveRoom((cur) => {
        if (cur && cur.id === room.id) return room;
        return cur;
      });
      setDashboard((prev) => (prev ? { ...prev, activeRoom: room.state !== 'completed' ? room : prev.activeRoom } : prev));
    } else if (evt.type === 'relationship:updated') {
      setDashboard((prev) =>
        prev
          ? {
              ...prev,
              relationship: (evt.relationship as RelationshipDashboard['relationship']) ?? null,
            }
          : prev,
      );
    } else if (evt.type === 'daily:updated' && evt.daily) {
      setDashboard((prev) => (prev ? { ...prev, daily: evt.daily as RelationshipDashboard['daily'] } : prev));
    } else if (evt.type === 'daily-connection:updated' && evt.dailyConnection) {
      setDashboard((prev) =>
        prev
          ? { ...prev, dailyConnection: evt.dailyConnection as DailyConnectionOverview }
          : prev,
      );
    } else if (evt.type === 'memories:updated' || evt.type === 'bucket:updated' || evt.type === 'notes:updated') {
      setMemoriesRefresh((n) => n + 1);
      loadMe();
    } else if (evt.type === 'drawing:saved') {
      loadMe();
    } else if (evt.type === 'quick-action:received' && evt.event) {
      const qa = evt.event as ActivityEvent;
      setDashboard((prev) => {
        if (!prev) return prev;
        const existing = prev.recentActivity ?? [];
        const nextActivity = [qa, ...existing.filter((item) => item.id !== qa.id)].slice(0, 50);
        if (qa.senderId !== prev.profile.id) {
          const allowed =
            prev.profile.notificationsEnabled &&
            (qa.kind === 'love_you'
              ? prev.profile.loveYouAlertsEnabled !== false
              : prev.profile.missYouAlertsEnabled !== false);
          if (allowed) {
            triggerHaptic(prev.profile.hapticsEnabled !== false, qa.kind === 'love_you' ? [30, 50, 30] : [50, 60, 25]);
            playSoftChime(prev.profile.soundEnabled, 'reveal');
            notify(qa.message);
            if (
              typeof window !== 'undefined' &&
              'Notification' in window &&
              Notification.permission === 'granted' &&
              document.visibilityState === 'hidden'
            ) {
              const showName = prev.profile.widgetShowPartnerNameOnLock === true;
              new Notification(showName ? qa.title : 'UsTwo reminder', {
                body: showName
                  ? qa.message
                  : qa.kind === 'love_you'
                    ? 'Someone special sent you love ❤️'
                    : 'Someone special is thinking of you 🥺',
                icon: '/pwa-192x192.png',
              });
            }
          }
        }
        return { ...prev, recentActivity: nextActivity };
      });
    }
  }, [loadMe, notify]);

  const { connected, send: sendRealtime } = useRealtime(!!dashboard?.profile, handleRealtimeEvent);

  const handleStartGame = async (gameId: string, rounds?: number) => {
    try {
      const res = await apiRequest<{ room: RoomView; dashboard: RelationshipDashboard }>('/api/rooms', {
        method: 'POST',
        body: JSON.stringify({ gameId, totalRounds: rounds }),
      });
      setDashboard(res.dashboard);
      setActiveRoom(res.room);
      sendRealtime({ type: 'presence:activity', activity: 'playing' });
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };

  const handleJoinRoom = async (code: string) => {
    try {
      const res = await apiRequest<{ room: RoomView; dashboard: RelationshipDashboard }>('/api/rooms/join', {
        method: 'POST',
        body: JSON.stringify({ code }),
      });
      setDashboard(res.dashboard);
      setActiveRoom(res.room);
      sendRealtime({ type: 'presence:activity', activity: 'playing' });
    } catch (err) {
      notify((err as Error).message, 'error');
      throw err;
    }
  };

  const handleSurpriseMe = () => {
    const idx = Math.floor(Math.random() * GAMES.length);
    const chosen = GAMES[idx];
    handleStartGame(chosen.id, chosen.roundsDefault);
    notify(`Surprise game: ${chosen.name}`);
  };

  const handleToggleFavourite = async (gameId: string) => {
    try {
      const res = await apiRequest<{ favouriteGameIds: string[] }>('/api/favourites/game', {
        method: 'POST',
        body: JSON.stringify({ gameId }),
      });
      setDashboard((prev) => (prev ? { ...prev, favouriteGameIds: res.favouriteGameIds } : prev));
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-[var(--bg-canvas)]">
        <div className="space-y-3 text-center">
          <div className="mx-auto h-10 w-10 rounded-full border-2 border-[var(--border-hairline)] border-t-[var(--accent)] animate-spin" />
          <p className="font-display text-lg text-[var(--text-secondary)]">Opening UsTwo...</p>
        </div>
      </div>
    );
  }

  // Gate onboarding until user has a profile and a private space
  // (Allows solo entry into the space after creating it so users can explore while waiting for their partner!)
  const needsOnboarding =
    !dashboard ||
    !dashboard.relationship ||
    (dashboard.relationship.members.length === 2 && !dashboard.relationship.paired);

  if (needsOnboarding) {
    return (
      <>
        <OnboardingFlow
          dashboard={dashboard}
          pendingInviteToken={pendingInviteToken}
          onAuthenticated={(d) => {
            setDashboard(d);
            setTheme(d.profile.theme || 'dark');
            if (pendingInviteToken) {
              window.history.replaceState({}, '', '/');
            }
          }}
          onLoggedOut={() => {
            setDashboard(null);
            setActiveRoom(null);
            setNav('home');
            setE2eePassphrase('');
          }}
          onNotify={notify}
        />
        <ToastBanner toast={toast} />
      </>
    );
  }

  const partner = dashboard.relationship?.members.find((m) => m.id !== dashboard.profile.id) ?? null;

  return (
    <div className="min-h-[100dvh] flex flex-col">
      {/* Desktop Top Navigation Bar (Clean 3-Zone Contract, Safe-Area Aware) */}
      <header className="sticky top-0 z-30 glass-panel-strong border-x-0 border-t-0 px-3.5 sm:px-8 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2 min-h-[3.5rem] flex items-center justify-between gap-2 sm:gap-4">
        <button
          type="button"
          onClick={() => {
            setActiveRoom(null);
            setNav('home');
          }}
          className="font-display text-lg font-medium tracking-tight text-[var(--text-primary)] whitespace-nowrap shrink-0"
        >
          UsTwo
        </button>

        <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-6">
          {NAV_ITEMS.map((item) => {
            const active = nav === item.id && !activeRoom;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveRoom(null);
                  setNav(item.id);
                }}
                className={`text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'text-[var(--accent)] underline underline-offset-8 decoration-[var(--accent)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <PWAInstallButton variant="header" />
          <button
            type="button"
            aria-label="Open Settings"
            onClick={() => {
              setActiveRoom(null);
              setNav('settings');
            }}
            className="md:hidden flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-hairline)] text-[var(--text-secondary)]"
          >
            <Settings className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveRoom(null);
              setNav('canvas');
            }}
            className="btn-primary min-h-[36px] rounded-xl px-3 sm:px-4 text-xs font-semibold whitespace-nowrap shrink-0"
          >
            Draw Live
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full min-w-0 max-w-6xl flex-1 px-4 pt-6 pb-[calc(6.5rem+env(safe-area-inset-bottom))] sm:px-8 md:pb-12">
        <AnimatePresence mode="wait">
          {activeRoom ? (
            <motion.div
              key={`room-${activeRoom.id}`}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
            >
              <GameRoomView
                room={activeRoom}
                profile={dashboard.profile}
                relationship={dashboard.relationship}
                onRoomUpdated={(updated) => {
                  setActiveRoom(updated);
                  setDashboard((prev) => (prev ? { ...prev, activeRoom: updated.state !== 'completed' ? updated : null } : prev));
                }}
                onExit={() => {
                  setActiveRoom(null);
                  sendRealtime({ type: 'presence:activity', activity: 'idle' });
                  loadMe();
                }}
                onNotify={notify}
              />
            </motion.div>
          ) : (
            <motion.div
              key={nav}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
            >
              {nav === 'home' && (
                <HomeView
                  dashboard={dashboard}
                  onNavigate={setNav}
                  onStartGame={(id) => handleStartGame(id)}
                  onJoinRoom={handleJoinRoom}
                  onContinueRoom={() => {
                    if (dashboard.activeRoom) setActiveRoom(dashboard.activeRoom);
                  }}
                  onSurpriseMe={handleSurpriseMe}
                  onDailyUpdated={(daily) => setDashboard((prev) => (prev ? { ...prev, daily } : prev))}
                  onActivityUpdated={(recentActivity) =>
                    setDashboard((prev) => (prev ? { ...prev, recentActivity } : prev))
                  }
                  onNotify={notify}
                />
              )}

              {nav === 'daily' && dashboard.dailyConnection && (
                <DailyConnectionView
                  profile={dashboard.profile}
                  partnerName={partner?.displayName}
                  dailyConnection={dashboard.dailyConnection}
                  onUpdated={(dailyConnection) =>
                    setDashboard((prev) => (prev ? { ...prev, dailyConnection } : prev))
                  }
                  onNavigate={setNav}
                  onNotify={notify}
                />
              )}

              {nav === 'games' && (
                <GamesLibrary
                  dashboard={dashboard}
                  onStartGame={handleStartGame}
                  onToggleFavourite={handleToggleFavourite}
                  onSurpriseMe={handleSurpriseMe}
                />
              )}

              {nav === 'canvas' && (
                <OurLittleSpace
                  profile={dashboard.profile}
                  partner={partner}
                  connected={connected}
                  sendRealtime={sendRealtime}
                  incomingEvent={lastEvent}
                  e2eePassphrase={e2eePassphrase}
                  onNotify={notify}
                />
              )}

              {nav === 'memories' && (
                <MemoriesView
                  e2eePassphrase={e2eePassphrase}
                  refreshSignal={memoriesRefresh}
                  onNotify={notify}
                />
              )}

              {nav === 'settings' && (
                <SettingsView
                  dashboard={dashboard}
                  theme={theme}
                  onThemeChange={setTheme}
                  e2eePassphrase={e2eePassphrase}
                  onE2eePassphraseChange={setE2eePassphrase}
                  onDashboardChange={(d) => {
                    if (!d) {
                      setActiveRoom(null);
                      setNav('home');
                      setE2eePassphrase('');
                    }
                    setDashboard(d);
                  }}
                  onNotify={notify}
                />
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* Mobile Bottom Tab Bar (Thumb Zone, safe-area friendly height) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 glass-panel-strong border-x-0 border-b-0 grid grid-cols-5 min-h-[4rem] pt-1.5 pb-safe"
      >
        {MOBILE_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = nav === item.id && !activeRoom;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveRoom(null);
                setNav(item.id);
              }}
              aria-current={active ? 'page' : undefined}
              className={`flex flex-col items-center justify-center gap-0.5 min-h-[46px] px-1 transition-colors ${
                active ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
              }`}
            >
              <Icon className="h-5 w-5 shrink-0" />
              <span className="text-[10px] font-medium whitespace-nowrap leading-tight">
                {item.id === 'canvas' ? 'Space' : item.label}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Honest Offline Indicator */}
      {!isOnline && (
        <div className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:bottom-5 left-4 z-50 glass-panel-strong flex items-center gap-2 rounded-2xl px-3.5 py-2 text-xs text-[var(--text-primary)] max-w-[calc(100vw-2rem)]">
          <WifiOff className="h-3.5 w-3.5 text-amber-400 shrink-0" />
          <span className="truncate">Offline — live sync paused</span>
        </div>
      )}

      <ToastBanner toast={toast} />
    </div>
  );
}

function ToastBanner({ toast }: { toast: ToastState | null }) {
  return (
    <AnimatePresence>
      {toast && (
        <motion.div
          key={toast.id}
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12 }}
          role="status"
          aria-live="polite"
          className={`fixed top-[calc(4.25rem+env(safe-area-inset-top))] left-1/2 z-50 -translate-x-1/2 rounded-2xl px-4 py-2.5 text-xs font-medium leading-snug text-center shadow-xl max-w-[min(92vw,30rem)] break-words ${
            toast.tone === 'error'
              ? 'bg-rose-700 text-white'
              : 'glass-panel-strong text-[var(--text-primary)]'
          }`}
        >
          {toast.message}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
