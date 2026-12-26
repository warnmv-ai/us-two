import { useState } from 'react';
import { ArrowRight, Check, Flame, KeyRound, Palette, Play, Shuffle, X } from 'lucide-react';
import { getGameById } from '../shared/games.ts';
import { apiRequest } from '../lib/api.ts';
import { AvatarDisc } from './AvatarDisc.tsx';
import { QuickActionsBar } from './QuickActionsBar.tsx';
import heroBackdrop from '../assets/images/ustwo_hero_backdrop_1798302473126.jpg';
import type { ActivityEvent, NavSection, RelationshipDashboard } from '../shared/types.ts';

interface HomeViewProps {
  dashboard: RelationshipDashboard;
  onNavigate: (section: NavSection) => void;
  onStartGame: (gameId: string) => void;
  onJoinRoom: (code: string) => Promise<void>;
  onContinueRoom: () => void;
  onSurpriseMe: () => void;
  onDailyUpdated: (daily: RelationshipDashboard['daily']) => void;
  onActivityUpdated: (events: ActivityEvent[]) => void;
  onNotify: (msg: string, tone?: 'default' | 'error') => void;
}

export function HomeView({
  dashboard,
  onNavigate,
  onStartGame,
  onJoinRoom,
  onContinueRoom,
  onSurpriseMe,
  onDailyUpdated,
  onActivityUpdated,
  onNotify,
}: HomeViewProps) {
  const { profile, relationship, activeRoom, daily, dailyConnection, latestDrawing, recentRooms, counts, recentActivity } = dashboard;
  const partner = relationship?.members.find((m) => m.id !== profile.id) ?? null;

  const [showJoinModal, setShowJoinModal] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [dailyAnswer, setDailyAnswer] = useState('');
  const [busy, setBusy] = useState(false);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  const handleDailySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dailyAnswer.trim()) return;
    setBusy(true);
    try {
      const res = await apiRequest<{ daily: RelationshipDashboard['daily'] }>('/api/daily/answer', {
        method: 'POST',
        body: JSON.stringify({ text: dailyAnswer.trim() }),
      });
      onDailyUpdated(res.daily);
      setDailyAnswer('');
      onNotify('Your daily answer is locked in.');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteChallenge = async () => {
    try {
      const res = await apiRequest<{ daily: RelationshipDashboard['daily'] }>('/api/daily/challenge/complete', {
        method: 'POST',
      });
      onDailyUpdated(res.daily);
      onNotify('Daily challenge saved to Memories.');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    setBusy(true);
    try {
      await onJoinRoom(joinCode.trim());
      setShowJoinModal(false);
      setJoinCode('');
    } finally {
      setBusy(false);
    }
  };

  const activeGame = activeRoom ? getGameById(activeRoom.gameId) : null;

  return (
    <div className="space-y-8">
      {/* Hero Section */}
      <section className="relative overflow-hidden rounded-3xl border border-[var(--border-hairline)] min-h-[260px] flex flex-col justify-between p-6 sm:p-9">
        <img
          src={heroBackdrop}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover opacity-50 dark:opacity-55"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[var(--bg-canvas)]/95 via-[var(--bg-canvas)]/70 to-[var(--bg-canvas)]/40" />

        <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex -space-x-2.5">
              <AvatarDisc avatarId={profile.avatarId} size="md" online={true} />
              {partner && <AvatarDisc avatarId={partner.avatarId} size="md" online={partner.online} />}
            </div>
            <div className="text-xs text-[var(--text-secondary)]">
              <div className="font-medium text-[var(--text-primary)]">{relationship?.name ?? 'Your Space'}</div>
              <div>
                {partner
                  ? partner.online
                    ? `${partner.displayName} is here now${partner.activity === 'drawing' ? ' · Drawing' : partner.activity === 'playing' ? ' · Playing' : ''}`
                    : `${partner.displayName} is away`
                  : 'Waiting for your partner to join'}
              </div>
            </div>
          </div>

          <div className="text-xs text-[var(--text-muted)] tabular-nums">
            {counts.gamesPlayed} played · {counts.memories} memories · {counts.drawings} sketches
          </div>
        </div>

        <div className="relative z-10 mt-8 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-2 max-w-xl">
            <h1 className="font-display text-[clamp(2rem,4.5vw,3.4rem)] leading-[1.08] tracking-tight text-balance text-[var(--text-primary)]">
              {greeting}, {profile.displayName}.
            </h1>
            <p className="text-sm sm:text-[15px] text-[var(--text-secondary)]">
              Your private world, together. Strengthen your bond with daily connection tasks, heartfelt conversations, games, and live sketches.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('games')}
              className="btn-primary inline-flex min-h-[46px] items-center gap-2 rounded-2xl px-5 text-sm font-semibold whitespace-nowrap"
            >
              <Play className="h-4 w-4 fill-current" /> Create Room
            </button>
            <button
              type="button"
              onClick={() => setShowJoinModal(true)}
              className="btn-glass inline-flex min-h-[46px] items-center gap-2 rounded-2xl px-4 text-sm font-medium whitespace-nowrap"
            >
              <KeyRound className="h-4 w-4" /> Join Room
            </button>
            <button
              type="button"
              onClick={onSurpriseMe}
              className="btn-glass inline-flex min-h-[46px] items-center gap-2 rounded-2xl px-4 text-sm font-medium whitespace-nowrap"
            >
              <Shuffle className="h-4 w-4 text-[var(--accent)]" /> Surprise Me
            </button>
          </div>
        </div>
      </section>

      {/* Love You & Miss You Quick Actions + Private Activity Log */}
      <QuickActionsBar
        profile={profile}
        partnerName={partner?.displayName}
        recentActivity={recentActivity ?? []}
        onActivityUpdated={onActivityUpdated}
        onNotify={onNotify}
      />

      {/* Daily Connection Central Hub Card */}
      {dailyConnection && (
        <section className="glass-panel rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                <span>Daily Connection</span>
                <span>·</span>
                <span className="inline-flex items-center gap-1 text-[var(--accent)] tabular-nums">
                  <Flame className="h-3.5 w-3.5" /> {dailyConnection.streaks.currentStreak} day streak
                </span>
                <span>·</span>
                <span className="tabular-nums">
                  {dailyConnection.progress.completedCount}/{dailyConnection.progress.totalCount} done
                </span>
              </div>
              <h2 className="font-display text-xl sm:text-2xl text-[var(--text-primary)]">
                Today’s small ways to stay close
              </h2>
            </div>

            <button
              type="button"
              onClick={() => onNavigate('daily')}
              className="btn-primary inline-flex min-h-[42px] items-center gap-2 rounded-2xl px-4 text-xs font-semibold whitespace-nowrap"
            >
              <span>Open Daily Connection</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-canvas)]/70">
            <div
              className="h-full rounded-full bg-[var(--accent)] transition-all duration-500"
              style={{ width: `${dailyConnection.progress.percent}%` }}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-3 items-stretch">
            {dailyConnection.tasks.slice(0, 3).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onNavigate('daily')}
                className="flex h-full flex-col justify-start rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/40 p-4 text-left space-y-1.5 hover:border-[var(--accent)]/50 transition-colors"
              >
                <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                  <span className="capitalize text-[var(--accent)] truncate">{t.category}</span>
                  <span className="shrink-0">{t.completedByMe ? 'Done' : t.completedByPartner ? 'Partner done' : `${t.estimatedMinutes}m`}</span>
                </div>
                <div className="font-display text-base text-[var(--text-primary)] line-clamp-1">{t.title}</div>
                <p className="text-xs text-[var(--text-secondary)] line-clamp-2">{t.prompt}</p>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Continue Playing Banner */}
      {activeRoom && activeGame && (
        <section className="glass-panel rounded-3xl p-5 sm:p-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="text-xs text-[var(--accent)] capitalize">
              Continue playing · Room {activeRoom.code} · Round {activeRoom.currentRoundIndex + 1}/{activeRoom.totalRounds}
            </div>
            <h2 className="font-display text-2xl text-[var(--text-primary)]">{activeGame.name}</h2>
          </div>
          <button
            type="button"
            onClick={onContinueRoom}
            className="btn-primary inline-flex min-h-[44px] items-center justify-center gap-2 rounded-2xl px-5 text-sm font-semibold whitespace-nowrap shrink-0"
          >
            <span>Resume room</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </section>
      )}

      {/* Primary Two-Column Grid: Our Little Space Preview + Question of the Day */}
      <div className="grid gap-5 lg:grid-cols-12 items-stretch">
        {/* Our Little Space Preview */}
        <button
          type="button"
          onClick={() => onNavigate('canvas')}
          className="lg:col-span-6 glass-panel rounded-3xl p-6 text-left flex flex-col justify-between gap-5 group transition-colors hover:border-[var(--accent)]/50"
        >
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="text-xs text-[var(--text-muted)]">
                Our Little Space · {latestDrawing?.strokeCount ?? 0} strokes
              </div>
              <h2 className="font-display text-2xl text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
                Draw together live
              </h2>
            </div>
            <Palette className="h-5 w-5 text-[var(--accent)] shrink-0" />
          </div>

          <div className="overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] dark:bg-[#14090d] aspect-[16/9] flex items-center justify-center">
            {latestDrawing?.previewDataUrl ? (
              <img
                src={latestDrawing.previewDataUrl}
                alt="Latest shared drawing preview"
                className="h-full w-full object-cover"
              />
            ) : (
              <p className="font-display text-lg text-[var(--text-muted)] px-6 text-center">
                Tap to leave the first brush stroke on your shared canvas.
              </p>
            )}
          </div>

          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>
              {latestDrawing?.updatedByName ? `Last updated by ${latestDrawing.updatedByName}` : 'Ready for both of you'}
            </span>
            <span className="inline-flex items-center gap-1 text-[var(--accent)] font-medium">
              Open canvas <ArrowRight className="h-3.5 w-3.5" />
            </span>
          </div>
        </button>

        {/* Question of the Day & Daily Challenge */}
        <div className="lg:col-span-6 flex flex-col gap-5">
          {daily && (
            <section className="glass-panel rounded-3xl p-6 space-y-4 flex-1 flex flex-col justify-between">
              <div className="space-y-2">
                <div className="text-xs text-[var(--text-muted)]">Question of the day · {daily.dateKey}</div>
                <h2 className="font-display text-xl sm:text-2xl leading-snug text-[var(--text-primary)]">
                  {daily.question.prompt}
                </h2>
              </div>

              {daily.revealed ? (
                <div className="space-y-2.5 pt-2">
                  <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/45 p-3.5 text-sm">
                    <span className="text-[11px] text-[var(--text-muted)] block mb-0.5">You</span>
                    <span className="text-[var(--text-primary)]">{daily.myAnswer}</span>
                  </div>
                  {daily.partnerAnswer && (
                    <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--accent-soft)] p-3.5 text-sm">
                      <span className="text-[11px] text-[var(--accent)] block mb-0.5">{partner?.displayName ?? 'Partner'}</span>
                      <span className="text-[var(--text-primary)]">{daily.partnerAnswer}</span>
                    </div>
                  )}
                </div>
              ) : daily.myAnswer ? (
                <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/45 p-4 text-xs text-[var(--text-secondary)]">
                  Your answer is sealed: “{daily.myAnswer}”. Waiting for {partner?.displayName ?? 'your partner'} so both reveal together.
                </div>
              ) : (
                <form onSubmit={handleDailySubmit} className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={dailyAnswer}
                    onChange={(e) => setDailyAnswer(e.target.value)}
                    placeholder="Write privately — reveals together..."
                    className="flex-1 min-w-0 min-h-[44px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/55 px-4 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                  />
                  <button type="submit" disabled={busy} className="btn-primary min-h-[44px] rounded-2xl px-5 text-xs font-semibold whitespace-nowrap shrink-0">
                    Seal
                  </button>
                </form>
              )}
            </section>
          )}

          {daily && (
            <section className="glass-panel rounded-3xl p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div className="space-y-1 min-w-0">
                <div className="text-xs text-[var(--text-muted)]">Daily couple challenge</div>
                <div className="font-display text-lg text-[var(--text-primary)]">{daily.challenge.title}</div>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{daily.challenge.prompt}</p>
              </div>
              <button
                type="button"
                disabled={daily.challenge.completedByMe}
                onClick={handleCompleteChallenge}
                className={`shrink-0 self-start sm:self-center min-h-[42px] rounded-2xl px-4 text-xs font-semibold inline-flex items-center gap-1.5 ${
                  daily.challenge.completedByMe
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'btn-glass'
                }`}
              >
                {daily.challenge.completedByMe ? (
                  <>
                    <Check className="h-3.5 w-3.5" /> Done
                  </>
                ) : (
                  'Complete'
                )}
              </button>
            </section>
          )}
        </div>
      </div>

      {/* Recently Played */}
      {recentRooms.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl text-[var(--text-primary)]">Recently played</h2>
            <button
              type="button"
              onClick={() => onNavigate('games')}
              className="text-xs text-[var(--accent)] hover:underline"
            >
              Browse all 20
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {recentRooms.slice(0, 3).map((r) => {
              const g = getGameById(r.gameId);
              if (!g) return null;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => onStartGame(g.id)}
                  className="glass-panel rounded-2xl p-4 text-left hover:border-[var(--accent)]/50 transition-colors"
                >
                  <div className="text-xs text-[var(--text-muted)] capitalize">
                    {g.category} · {r.state}
                  </div>
                  <div className="mt-1 font-display text-lg text-[var(--text-primary)] truncate">{g.name}</div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Join Room Modal */}
      {showJoinModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => setShowJoinModal(false)}
        >
          <form
            onSubmit={handleJoinSubmit}
            onClick={(e) => e.stopPropagation()}
            className="glass-panel-strong w-full max-w-sm max-h-[90dvh] overflow-y-auto rounded-3xl p-6 space-y-5"
          >
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-2xl text-[var(--text-primary)]">Join room</h2>
              <button
                type="button"
                aria-label="Close join room dialog"
                onClick={() => setShowJoinModal(false)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <input
              type="text"
              autoFocus
              maxLength={8}
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="6-character code"
              className="font-mono-code w-full min-h-[50px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 px-4 text-center text-lg tracking-widest text-[var(--text-primary)]"
            />
            <button type="submit" disabled={busy} className="btn-primary w-full min-h-[48px] rounded-2xl text-sm font-semibold">
              {busy ? 'Joining...' : 'Enter room'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
