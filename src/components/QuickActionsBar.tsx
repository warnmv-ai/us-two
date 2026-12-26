import { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Heart, Sparkles } from 'lucide-react';
import { apiRequest, playSoftChime } from '../lib/api.ts';
import { triggerHaptic } from '../lib/firebaseAuth.ts';
import type { ActivityEvent, Profile, QuickActionKind } from '../shared/types.ts';

interface QuickActionsBarProps {
  profile: Profile;
  partnerName?: string;
  recentActivity: ActivityEvent[];
  onActivityUpdated: (events: ActivityEvent[]) => void;
  onNotify: (msg: string, tone?: 'default' | 'error') => void;
}

function formatRelative(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(iso).toLocaleDateString();
}

export function QuickActionsBar({
  profile,
  partnerName,
  recentActivity,
  onActivityUpdated,
  onNotify,
}: QuickActionsBarProps) {
  const [sending, setSending] = useState<QuickActionKind | null>(null);
  const [cooldowns, setCooldowns] = useState<{ love_you: number; miss_you: number }>({
    love_you: 0,
    miss_you: 0,
  });
  const [now, setNow] = useState(() => Date.now());
  const [expanded, setExpanded] = useState(false);

  const hasActiveCooldown = cooldowns.love_you > now || cooldowns.miss_you > now;

  useEffect(() => {
    if (!hasActiveCooldown) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [hasActiveCooldown]);

  const sendAction = async (kind: QuickActionKind) => {
    if (cooldowns[kind] > Date.now() || sending) return;
    setSending(kind);
    triggerHaptic(profile.hapticsEnabled !== false, kind === 'love_you' ? [18, 40, 24] : 22);
    try {
      const res = await apiRequest<{
        event: ActivityEvent;
        recentActivity: ActivityEvent[];
        cooldownMs: number;
      }>('/api/quick-action', {
        method: 'POST',
        body: JSON.stringify({ kind }),
      });
      onActivityUpdated(res.recentActivity);
      setCooldowns((prev) => ({ ...prev, [kind]: Date.now() + res.cooldownMs }));
      setNow(Date.now());
      playSoftChime(profile.soundEnabled, 'save');
      onNotify(
        kind === 'love_you'
          ? `Sent Love You to ${partnerName ?? 'your partner'} ❤️`
          : `Sent Miss You to ${partnerName ?? 'your partner'} 🥺`,
      );
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setSending(null);
    }
  };

  const loveWait = Math.max(0, Math.ceil((cooldowns.love_you - now) / 1000));
  const missWait = Math.max(0, Math.ceil((cooldowns.miss_you - now) / 1000));

  return (
    <section className="glass-panel rounded-3xl p-5 sm:p-6 space-y-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1 min-w-0">
          <div className="text-xs text-[var(--text-muted)]">Quick reminders</div>
          <p className="text-sm text-[var(--text-secondary)]">
            Send a gentle tap straight to {partnerName ?? 'your partner'} — mirrored on widgets when installed.
          </p>
        </div>

        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={sending !== null || loveWait > 0}
            onClick={() => sendAction('love_you')}
            className="btn-primary inline-flex min-h-[48px] flex-1 sm:flex-none items-center justify-center gap-2 rounded-2xl px-5 text-sm font-semibold whitespace-nowrap disabled:opacity-60"
          >
            <Heart className="h-4 w-4 fill-current shrink-0" />
            <span>{loveWait > 0 ? `Sent (${loveWait}s)` : 'Love You'}</span>
          </button>

          <button
            type="button"
            disabled={sending !== null || missWait > 0}
            onClick={() => sendAction('miss_you')}
            className="btn-glass inline-flex min-h-[48px] flex-1 sm:flex-none items-center justify-center gap-2 rounded-2xl px-5 text-sm font-semibold whitespace-nowrap disabled:opacity-60"
          >
            <Sparkles className="h-4 w-4 text-[var(--accent)] shrink-0" />
            <span>{missWait > 0 ? `Sent (${missWait}s)` : 'Miss You'}</span>
          </button>
        </div>
      </div>

      {recentActivity.length > 0 && (
        <div className="border-t border-[var(--border-hairline)] pt-3">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="flex w-full min-h-[32px] items-center justify-between gap-2 text-left text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
          >
            <span className="min-w-0 truncate">
              Latest: {recentActivity[0].senderId === profile.id ? 'You' : recentActivity[0].senderName}{' '}
              sent {recentActivity[0].kind === 'love_you' ? 'Love You ❤️' : 'Miss You 🥺'} ·{' '}
              {formatRelative(recentActivity[0].createdAt)}
            </span>
            <span className="inline-flex items-center gap-1 shrink-0">
              {expanded ? 'Hide' : `History (${recentActivity.length})`}
              {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </span>
          </button>

          {expanded && (
            <ul className="mt-3 space-y-2 max-h-48 overflow-y-auto">
              {recentActivity.slice(0, 12).map((evt) => (
                <li
                  key={evt.id}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/40 px-3.5 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-[var(--text-primary)] truncate">
                      {evt.senderId === profile.id ? 'You' : evt.senderName} ·{' '}
                      {evt.kind === 'love_you' ? 'Love You ❤️' : 'Miss You 🥺'}
                    </div>
                    <div className="text-[var(--text-muted)] truncate">{evt.message}</div>
                  </div>
                  <span className="text-[11px] text-[var(--text-muted)] shrink-0 tabular-nums">
                    {formatRelative(evt.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
