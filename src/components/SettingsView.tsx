import { useState } from 'react';
import {
  Bell,
  Copy,
  Download,
  EyeOff,
  Heart,
  KeyRound,
  Link2,
  Lock,
  LogOut,
  Moon,
  RefreshCw,
  Shield,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  Vibrate,
  Volume2,
  X,
} from 'lucide-react';
import { AVATAR_OPTIONS } from '../lib/avatars.ts';
import { apiRequest, setMemorySessionToken } from '../lib/api.ts';
import { generateRecoveryKey } from '../lib/crypto.ts';
import { registerWebPushToken } from '../lib/firebase.ts';
import { linkAnonymousWithGoogle, signOutFirebase, triggerHaptic } from '../lib/firebaseAuth.ts';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';
import { AvatarDisc } from './AvatarDisc.tsx';
import type { AvatarId, RelationshipDashboard, ThemeMode } from '../shared/types.ts';

interface SettingsViewProps {
  dashboard: RelationshipDashboard;
  theme: ThemeMode;
  onThemeChange: (mode: ThemeMode) => void;
  e2eePassphrase: string;
  onE2eePassphraseChange: (val: string) => void;
  onDashboardChange: (d: RelationshipDashboard | null) => void;
  onNotify: (msg: string, tone?: 'default' | 'error') => void;
}

export function SettingsView({
  dashboard,
  theme,
  onThemeChange,
  e2eePassphrase,
  onE2eePassphraseChange,
  onDashboardChange,
  onNotify,
}: SettingsViewProps) {
  const { profile, relationship } = dashboard;
  const [name, setName] = useState(profile.displayName);
  const [passInput, setPassInput] = useState(e2eePassphrase);
  const [newInvite, setNewInvite] = useState<{ code: string; token: string } | null>(null);
  const [confirmAction, setConfirmAction] = useState<'leave' | 'delete-space' | 'delete-history' | 'delete-account' | null>(null);
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [googleNote, setGoogleNote] = useState<string | null>(null);

  const patchProfile = async (patch: Record<string, unknown>, message?: string) => {
    try {
      const res = await apiRequest<{ dashboard: RelationshipDashboard }>('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      onDashboardChange(res.dashboard);
      if (message) onNotify(message);
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  const handleExport = async () => {
    try {
      const data = await apiRequest('/api/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ustwo-export-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      onNotify('All space data exported.');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  const handleRegenerateInvite = async () => {
    try {
      const res = await apiRequest<{ inviteCode: string; inviteToken: string }>('/api/relationships/invite/regenerate', {
        method: 'POST',
      });
      setNewInvite({ code: res.inviteCode, token: res.inviteToken });
      onNotify('Generated a fresh single-use invitation code.');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  const runConfirmedAction = async () => {
    try {
      if (confirmAction === 'delete-history') {
        const res = await apiRequest<{ dashboard: RelationshipDashboard }>('/api/history/games', { method: 'DELETE' });
        onDashboardChange(res.dashboard);
        onNotify('Game history cleared.');
      } else if (confirmAction === 'leave') {
        const res = await apiRequest<{ dashboard: RelationshipDashboard }>('/api/relationships/leave', { method: 'POST' });
        onDashboardChange(res.dashboard);
        onNotify('You left the private space.');
      } else if (confirmAction === 'delete-space') {
        const res = await apiRequest<{ dashboard: RelationshipDashboard }>('/api/relationships', { method: 'DELETE' });
        onDashboardChange(res.dashboard);
        onNotify('Private space deleted.');
      } else if (confirmAction === 'delete-account') {
        await apiRequest('/api/profile', { method: 'DELETE' });
        setMemorySessionToken(null);
        onDashboardChange(null);
        onNotify('Identity and session removed.');
      }
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setConfirmAction(null);
    }
  };

  const requestNotifications = async () => {
    if (!('Notification' in window)) {
      onNotify('Browser notifications are not supported on this device.', 'error');
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      if (perm === 'granted') {
        const fcmToken = await registerWebPushToken();
        await patchProfile(
          { notificationsEnabled: true },
          fcmToken
            ? 'Notifications and Web Push enabled.'
            : 'Notifications enabled.',
        );
      } else {
        await patchProfile(
          { notificationsEnabled: false },
          'Notification permission declined.',
        );
      }
    } catch {
      onNotify('Notification permission could not be requested in this browser.', 'error');
    }
  };

  const handleLinkGoogle = async () => {
    setGoogleBusy(true);
    setGoogleNote(null);
    try {
      const result = await linkAnonymousWithGoogle();
      setGoogleNote(result.message);
      if ((result.status === 'linked' || result.status === 'signed_in') && result.email) {
        await patchProfile({ googleLinkedEmail: result.email }, 'Google account linked to your UsTwo profile.');
      } else if (result.status === 'error' || result.status === 'conflict') {
        onNotify(result.message, 'error');
      }
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleRevokeSessions = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
      await signOutFirebase();
      setMemorySessionToken(null);
      onDashboardChange(null);
      onNotify('All sessions and notification access revoked.');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div className="space-y-1">
        <p className="text-xs text-[var(--text-muted)]">Preferences, privacy & controls</p>
        <h1 className="font-display text-3xl sm:text-4xl text-[var(--text-primary)] tracking-tight">Settings</h1>
      </div>

      {/* Profile */}
      <section className="glass-panel rounded-3xl p-6 space-y-5">
        <h2 className="font-display text-xl text-[var(--text-primary)]">Profile</h2>
        <div className="flex flex-col gap-3 sm:flex-row">
          <input
            type="text"
            maxLength={32}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="flex-1 min-h-[46px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/55 px-4 text-sm text-[var(--text-primary)]"
          />
          <button
            type="button"
            onClick={() => patchProfile({ displayName: name.trim() }, 'Display name saved.')}
            className="btn-primary min-h-[46px] rounded-2xl px-6 text-sm font-semibold whitespace-nowrap"
          >
            Save name
          </button>
        </div>
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
          {AVATAR_OPTIONS.map((av) => (
            <button
              key={av.id}
              type="button"
              onClick={() => patchProfile({ avatarId: av.id as AvatarId }, 'Avatar updated.')}
              className={`flex flex-col items-center gap-1.5 rounded-2xl p-2 transition-all ${
                profile.avatarId === av.id ? 'bg-[var(--accent-soft)] ring-1 ring-[var(--accent)]' : 'hover:bg-[var(--bg-elevated)]'
              }`}
            >
              <AvatarDisc avatarId={av.id} size="md" />
              <span className="text-[10px] text-[var(--text-muted)]">{av.label.split(' ')[0]}</span>
            </button>
          ))}
        </div>
      </section>

      {/* Partner Invite (if waiting for partner) */}
      {relationship && relationship.members.length < 2 && (
        <section className="glass-panel rounded-3xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <h2 className="font-display text-xl text-[var(--text-primary)]">Invite your partner</h2>
              <p className="text-xs text-[var(--text-secondary)]">Single-use 24-hour code locked immediately upon joining.</p>
            </div>
            <button
              type="button"
              onClick={handleRegenerateInvite}
              className="btn-glass inline-flex min-h-[42px] shrink-0 items-center gap-2 rounded-2xl px-4 text-xs font-medium whitespace-nowrap"
            >
              <RefreshCw className="h-3.5 w-3.5" /> New code
            </button>
          </div>
          {newInvite && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/55 p-4">
              <span className="font-mono-code text-base text-[var(--accent)] break-all">{newInvite.code}</span>
              <div className="flex gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(newInvite.code).catch(() => {});
                    onNotify('Code copied.');
                  }}
                  className="btn-glass inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-3 text-xs"
                >
                  <Copy className="h-3.5 w-3.5" /> Code
                </button>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(`${window.location.origin}/?invite=${encodeURIComponent(newInvite.token)}`).catch(() => {});
                    onNotify('Invite link copied.');
                  }}
                  className="btn-glass inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-3 text-xs"
                >
                  <Copy className="h-3.5 w-3.5" /> Link
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Appearance, Sound, Notifications & Install */}
      <section className="glass-panel rounded-3xl divide-y divide-[var(--border-hairline)]">
        <div className="p-5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            {theme === 'dark' ? <Moon className="h-5 w-5 text-[var(--accent)] shrink-0" /> : <Sun className="h-5 w-5 text-[var(--accent)] shrink-0" />}
            <div className="min-w-0">
              <div className="text-sm font-medium text-[var(--text-primary)]">Appearance</div>
              <div className="text-xs text-[var(--text-muted)]">
                {theme === 'dark' ? 'Deep obsidian & burgundy glass' : 'Warm ivory & soft blush glass'}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              const next: ThemeMode = theme === 'dark' ? 'light' : 'dark';
              onThemeChange(next);
              patchProfile({ theme: next });
            }}
            className="btn-glass min-h-[40px] shrink-0 rounded-xl px-4 text-xs font-medium whitespace-nowrap"
          >
            Switch to {theme === 'dark' ? 'Light' : 'Dark'}
          </button>
        </div>

        <div className="p-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Volume2 className="h-5 w-5 text-[var(--accent)] shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-medium text-[var(--text-primary)]">Gentle sounds</div>
              <div className="text-xs text-[var(--text-muted)]">Soft chimes on reveal and saved memories</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => patchProfile({ soundEnabled: !profile.soundEnabled })}
            className="btn-glass min-h-[40px] min-w-[56px] shrink-0 rounded-xl px-4 text-xs font-medium"
          >
            {profile.soundEnabled ? 'On' : 'Off'}
          </button>
        </div>

        <div className="p-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Bell className="h-5 w-5 text-[var(--accent)] shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-medium text-[var(--text-primary)]">Notifications</div>
              <div className="text-xs text-[var(--text-muted)]">Meaningful drawing, game, and quick-action alerts only</div>
            </div>
          </div>
          <button
            type="button"
            onClick={requestNotifications}
            className="btn-glass min-h-[40px] shrink-0 rounded-xl px-4 text-xs font-medium whitespace-nowrap"
          >
            {profile.notificationsEnabled ? 'Enabled' : 'Allow'}
          </button>
        </div>

        <div className="p-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Heart className="h-5 w-5 text-[var(--accent)] shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-medium text-[var(--text-primary)]">Love You alerts</div>
              <div className="text-xs text-[var(--text-muted)]">Independent push & in-app alert toggle</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => patchProfile({ loveYouAlertsEnabled: profile.loveYouAlertsEnabled === false })}
            className="btn-glass min-h-[40px] min-w-[56px] shrink-0 rounded-xl px-4 text-xs font-medium"
          >
            {profile.loveYouAlertsEnabled === false ? 'Off' : 'On'}
          </button>
        </div>

        <div className="p-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Sparkles className="h-5 w-5 text-[var(--accent)] shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-medium text-[var(--text-primary)]">Miss You alerts</div>
              <div className="text-xs text-[var(--text-muted)]">Independent push & in-app alert toggle</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => patchProfile({ missYouAlertsEnabled: profile.missYouAlertsEnabled === false })}
            className="btn-glass min-h-[40px] min-w-[56px] shrink-0 rounded-xl px-4 text-xs font-medium"
          >
            {profile.missYouAlertsEnabled === false ? 'Off' : 'On'}
          </button>
        </div>

        <div className="p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Bell className="h-5 w-5 text-[var(--accent)] shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-medium text-[var(--text-primary)]">Daily Connection reminder</div>
              <div className="text-xs text-[var(--text-muted)]">Optional gentle nudge for your daily relationship task</div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <input
              type="time"
              aria-label="Daily reminder time"
              value={profile.dailyTaskReminderTime ?? '20:00'}
              onChange={(e) => patchProfile({ dailyTaskReminderTime: e.target.value }, 'Reminder time updated.')}
              className="min-h-[40px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] tabular-nums"
            />
            <button
              type="button"
              onClick={() => patchProfile({ dailyTaskRemindersEnabled: profile.dailyTaskRemindersEnabled === false })}
              className="btn-glass min-h-[40px] min-w-[56px] rounded-xl px-4 text-xs font-medium"
            >
              {profile.dailyTaskRemindersEnabled === false ? 'Off' : 'On'}
            </button>
          </div>
        </div>

        <div className="p-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Vibrate className="h-5 w-5 text-[var(--accent)] shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-medium text-[var(--text-primary)]">In-app haptic feedback</div>
              <div className="text-xs text-[var(--text-muted)]">Subtle pulses on Love You & Miss You (respects OS/DND settings)</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              const next = profile.hapticsEnabled === false;
              triggerHaptic(next, 20);
              patchProfile({ hapticsEnabled: next });
            }}
            className="btn-glass min-h-[40px] min-w-[56px] shrink-0 rounded-xl px-4 text-xs font-medium"
          >
            {profile.hapticsEnabled === false ? 'Off' : 'On'}
          </button>
        </div>

        <div className="p-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <EyeOff className="h-5 w-5 text-[var(--accent)] shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-medium text-[var(--text-primary)]">Drawing preview on lock screen</div>
              <div className="text-xs text-[var(--text-muted)]">Hidden by default on supported Android & iOS lock-screen widgets</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => patchProfile({ widgetShowPreviewOnLock: !(profile.widgetShowPreviewOnLock === true) })}
            className="btn-glass min-h-[40px] shrink-0 rounded-xl px-4 text-xs font-medium whitespace-nowrap"
          >
            {profile.widgetShowPreviewOnLock === true ? 'Shown' : 'Hidden'}
          </button>
        </div>

        <div className="p-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <EyeOff className="h-5 w-5 text-[var(--accent)] shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-medium text-[var(--text-primary)]">Partner name on lock screen</div>
              <div className="text-xs text-[var(--text-muted)]">Mask partner name & preview text in locked widgets and notifications</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => patchProfile({ widgetShowPartnerNameOnLock: !(profile.widgetShowPartnerNameOnLock === true) })}
            className="btn-glass min-h-[40px] shrink-0 rounded-xl px-4 text-xs font-medium whitespace-nowrap"
          >
            {profile.widgetShowPartnerNameOnLock === true ? 'Shown' : 'Hidden'}
          </button>
        </div>

        {!isInstalled && (isInstallable || isIOS) && (
          <div className="p-5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <Smartphone className="h-5 w-5 text-[var(--accent)] shrink-0" />
              <div className="min-w-0">
                <div className="text-sm font-medium text-[var(--text-primary)]">Install UsTwo app</div>
                <div className="text-xs text-[var(--text-muted)]">Add to your home screen for quick full-screen access</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => (isInstallable ? install() : setShowIOSGuide(true))}
              className="btn-primary min-h-[40px] shrink-0 rounded-xl px-4 text-xs font-semibold whitespace-nowrap"
            >
              Install
            </button>
          </div>
        )}
      </section>

      {/* Google Account Linking & Recovery */}
      <section className="glass-panel rounded-3xl p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <Link2 className="h-5 w-5 text-[var(--accent)] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h2 className="font-display text-xl text-[var(--text-primary)]">Google account linking & recovery</h2>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                Optionally link Google to recover your private space on a new device without losing your partner connection or creating a duplicate profile. Accounts are never merged automatically on conflict.
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">
                Note for iOS App Store builds: Apple requires offering Sign in with Apple alongside third-party sign-in providers.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-[var(--text-secondary)]">
            {profile.googleLinkedEmail
              ? `Linked to ${profile.googleLinkedEmail}`
              : 'Currently using anonymous private identity (optional recovery code still active)'}
          </div>
          <button
            type="button"
            disabled={googleBusy}
            onClick={handleLinkGoogle}
            className="btn-primary min-h-[42px] rounded-2xl px-4 text-xs font-semibold whitespace-nowrap disabled:opacity-60"
          >
            {googleBusy ? 'Connecting...' : profile.googleLinkedEmail ? 'Switch Google account' : 'Link Google account'}
          </button>
        </div>

        {googleNote && (
          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/50 p-3 text-xs leading-relaxed text-[var(--text-secondary)]">
            {googleNote}
          </div>
        )}
      </section>

      {/* End-to-End Encryption (Optional Shared Passphrase) */}
      <section className="glass-panel rounded-3xl p-6 space-y-4">
        <div className="flex items-start gap-3">
          <Lock className="h-5 w-5 text-[var(--accent)] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h2 className="font-display text-xl text-[var(--text-primary)]">Optional note & memory encryption</h2>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              Uses browser Web Crypto (AES-256-GCM + PBKDF2). Your passphrase never leaves your device. Losing it means encrypted entries cannot be recovered.
            </p>
          </div>
        </div>
        <div className="flex flex-col gap-2.5 sm:flex-row">
          <input
            type="password"
            value={passInput}
            onChange={(e) => setPassInput(e.target.value)}
            placeholder="Shared encryption passphrase (kept in memory only)"
            className="flex-1 min-h-[44px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/55 px-4 text-sm text-[var(--text-primary)]"
          />
          <button
            type="button"
            onClick={() => {
              onE2eePassphraseChange(passInput);
              onNotify(passInput ? 'Encryption passphrase active for this session.' : 'Passphrase cleared.');
            }}
            className="btn-glass min-h-[44px] rounded-2xl px-4 text-xs font-medium whitespace-nowrap"
          >
            Set for session
          </button>
          <button
            type="button"
            onClick={() => {
              const generated = generateRecoveryKey();
              setPassInput(generated);
              onE2eePassphraseChange(generated);
              navigator.clipboard?.writeText(generated).catch(() => {});
              onNotify('Generated & copied strong key.');
            }}
            className="btn-glass inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-2xl px-4 text-xs font-medium whitespace-nowrap"
          >
            <KeyRound className="h-3.5 w-3.5" /> Generate
          </button>
        </div>
      </section>

      {/* Privacy & Security Overview + Data Controls */}
      <section className="glass-panel rounded-3xl p-6 space-y-5">
        <div className="flex items-start gap-3">
          <Shield className="h-5 w-5 text-[var(--accent)] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h2 className="font-display text-xl text-[var(--text-primary)]">Data & deletion controls</h2>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              Game history, notes, drawings, and memories belong strictly to your two-partner space. Voice clues in Guess the Song are cleared automatically when moving to the next round.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <button type="button" onClick={handleExport} className="btn-glass inline-flex min-h-[42px] items-center gap-2 rounded-2xl px-4 text-xs font-medium">
            <Download className="h-3.5 w-3.5" /> Export data
          </button>
          <button type="button" onClick={handleRevokeSessions} className="btn-glass inline-flex min-h-[42px] items-center gap-2 rounded-2xl px-4 text-xs font-medium">
            <LogOut className="h-3.5 w-3.5" /> Revoke sessions & alerts
          </button>
          <button type="button" onClick={() => setConfirmAction('delete-history')} className="btn-glass inline-flex min-h-[42px] items-center gap-2 rounded-2xl px-4 text-xs font-medium">
            <Trash2 className="h-3.5 w-3.5" /> Delete game history
          </button>
          {relationship && (
            <button type="button" onClick={() => setConfirmAction('leave')} className="btn-glass inline-flex min-h-[42px] items-center gap-2 rounded-2xl px-4 text-xs font-medium">
              <LogOut className="h-3.5 w-3.5" /> Leave space
            </button>
          )}
          {relationship && (
            <button type="button" onClick={() => setConfirmAction('delete-space')} className="btn-glass inline-flex min-h-[42px] items-center gap-2 rounded-2xl px-4 text-xs font-medium text-rose-400">
              <Trash2 className="h-3.5 w-3.5" /> Delete space
            </button>
          )}
          <button type="button" onClick={() => setConfirmAction('delete-account')} className="btn-glass inline-flex min-h-[42px] items-center gap-2 rounded-2xl px-4 text-xs font-medium text-rose-400">
            Delete my identity
          </button>
        </div>
      </section>

      {confirmAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4" onClick={() => setConfirmAction(null)}>
          <div className="glass-panel-strong w-full max-w-sm max-h-[90dvh] overflow-y-auto rounded-3xl p-6 space-y-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-display text-2xl text-[var(--text-primary)]">Are you sure?</h3>
              <button
                type="button"
                aria-label="Close confirmation dialog"
                onClick={() => setConfirmAction(null)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-sm text-[var(--text-secondary)]">
              This action permanently updates your private UsTwo storage and cannot be undone.
            </p>
            <div className="flex gap-2.5">
              <button type="button" onClick={() => setConfirmAction(null)} className="btn-glass flex-1 min-h-[44px] rounded-2xl text-sm">
                Cancel
              </button>
              <button type="button" onClick={runConfirmedAction} className="flex-1 min-h-[44px] rounded-2xl bg-rose-600 text-sm font-semibold text-white">
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}

      {showIOSGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4" onClick={() => setShowIOSGuide(false)}>
          <div className="glass-panel-strong w-full max-w-sm max-h-[90dvh] overflow-y-auto rounded-3xl p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-display text-2xl text-[var(--text-primary)]">Install on iPhone or iPad</h3>
              <button
                type="button"
                aria-label="Close install instructions"
                onClick={() => setShowIOSGuide(false)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
              1. Tap the <strong>Share</strong> icon in Safari’s toolbar.<br />
              2. Choose <strong>Add to Home Screen</strong> to launch UsTwo full-screen.
            </p>
            <button type="button" onClick={() => setShowIOSGuide(false)} className="btn-primary w-full min-h-[44px] rounded-2xl text-sm font-semibold">
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
