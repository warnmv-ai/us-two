import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowRight, Check, Copy, KeyRound, Lock, RefreshCw, ShieldCheck } from 'lucide-react';
import { AVATAR_OPTIONS } from '../lib/avatars.ts';
import { apiRequest, setMemorySessionToken } from '../lib/api.ts';
import { signInWithGooglePopup } from '../lib/firebaseAuth.ts';
import { AvatarDisc } from './AvatarDisc.tsx';
import heroBackdrop from '../assets/images/ustwo_hero_backdrop_1798302473126.jpg';
import type { AvatarId, RelationshipDashboard } from '../shared/types.ts';

interface OnboardingFlowProps {
  dashboard: RelationshipDashboard | null;
  pendingInviteToken?: string | null;
  onAuthenticated: (dashboard: RelationshipDashboard, recoveryCode?: string) => void;
  onNotify: (msg: string, tone?: 'default' | 'error') => void;
}

export function OnboardingFlow({
  dashboard,
  pendingInviteToken,
  onAuthenticated,
  onNotify,
}: OnboardingFlowProps) {
  const [step, setStep] = useState<'welcome' | 'identity' | 'recover'>(pendingInviteToken ? 'identity' : 'welcome');
  const [displayName, setDisplayName] = useState('');
  const [avatarId, setAvatarId] = useState<AvatarId>('rose-pebble');
  const [spaceName, setSpaceName] = useState('Our Little World');
  const [inviteInput, setInviteInput] = useState('');
  const [recoveryInput, setRecoveryInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [generatedInvite, setGeneratedInvite] = useState<{ code: string; token: string; expiresAt: string } | null>(null);
  const [savedRecoveryCode, setSavedRecoveryCode] = useState<string | null>(null);

  const profile = dashboard?.profile ?? null;
  const rel = dashboard?.relationship ?? null;

  const handleCreateIdentity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) {
      onNotify('Please choose a display name first.', 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await apiRequest<{
        sessionToken: string;
        recoveryCode: string;
        dashboard: RelationshipDashboard;
      }>('/api/auth/anonymous', {
        method: 'POST',
        body: JSON.stringify({ displayName: displayName.trim(), avatarId }),
      });
      setMemorySessionToken(res.sessionToken);
      setSavedRecoveryCode(res.recoveryCode);
      onAuthenticated(res.dashboard, res.recoveryCode);
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRecover = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recoveryInput.trim()) return;
    setBusy(true);
    try {
      const res = await apiRequest<{
        sessionToken: string;
        dashboard: RelationshipDashboard;
      }>('/api/auth/recover', {
        method: 'POST',
        body: JSON.stringify({ recoveryCode: recoveryInput.trim() }),
      });
      setMemorySessionToken(res.sessionToken);
      onAuthenticated(res.dashboard);
      onNotify('Welcome back to your private space.');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setBusy(true);
    try {
      const result = await signInWithGooglePopup();
      if (result.status === 'signed_in') {
        onNotify(
          result.email
            ? `Signed in with Google (${result.email}). Enter your recovery code if restoring an earlier local space.`
            : 'Signed in with Google.',
        );
      } else if (result.status === 'error') {
        onNotify(result.message, 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCreateSpace = async () => {
    setBusy(true);
    try {
      const res = await apiRequest<{
        inviteCode: string;
        inviteToken: string;
        expiresAt: string;
        dashboard: RelationshipDashboard;
      }>('/api/relationships', {
        method: 'POST',
        body: JSON.stringify({ name: spaceName.trim() || 'Our Private Space' }),
      });
      setGeneratedInvite({ code: res.inviteCode, token: res.inviteToken, expiresAt: res.expiresAt });
      onAuthenticated(res.dashboard);
      onNotify('Private space created. Share your one-time invite with your partner.');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleJoinSpace = async (e: React.FormEvent) => {
    e.preventDefault();
    const token = pendingInviteToken && !inviteInput.trim() ? pendingInviteToken : undefined;
    const code = inviteInput.trim() || undefined;
    if (!code && !token) {
      onNotify('Enter the invitation code your partner sent.', 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await apiRequest<{ dashboard: RelationshipDashboard }>('/api/relationships/join', {
        method: 'POST',
        body: JSON.stringify({ code, token }),
      });
      onAuthenticated(res.dashboard);
      onNotify('Joined space! Confirm pairing together to begin.');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRegenerateInvite = async () => {
    setBusy(true);
    try {
      const res = await apiRequest<{
        inviteCode: string;
        inviteToken: string;
        expiresAt: string;
        dashboard: RelationshipDashboard;
      }>('/api/relationships/invite/regenerate', { method: 'POST' });
      setGeneratedInvite({ code: res.inviteCode, token: res.inviteToken, expiresAt: res.expiresAt });
      onAuthenticated(res.dashboard);
      onNotify('New one-time invitation generated.');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmPairing = async () => {
    setBusy(true);
    try {
      const res = await apiRequest<{ dashboard: RelationshipDashboard }>('/api/relationships/confirm', {
        method: 'POST',
      });
      onAuthenticated(res.dashboard);
      onNotify('Pairing confirmed.');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const inviteUrl = generatedInvite
    ? `${window.location.origin}/?invite=${encodeURIComponent(generatedInvite.token)}`
    : '';

  const copyText = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      onNotify(`${label} copied.`);
    } catch {
      onNotify(`Copy manually: ${value}`);
    }
  };

  // Full-bleed atmospheric backdrop
  return (
    <div className="relative min-h-[100dvh] w-full overflow-hidden">
      <div className="pointer-events-none fixed inset-0 z-0">
        <img
          src={heroBackdrop}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover opacity-55 dark:opacity-50"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[var(--bg-canvas)] via-[var(--bg-canvas)]/78 to-[var(--bg-canvas)]/55" />
      </div>

      <div className="relative z-10 mx-auto flex min-h-[100dvh] max-w-5xl flex-col justify-between px-5 py-8 sm:px-8">
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <svg width="26" height="26" viewBox="0 0 48 48" aria-hidden="true">
              <circle cx="19" cy="24" r="11" fill="none" stroke="var(--accent)" strokeWidth="2.8" />
              <circle cx="29" cy="24" r="11" fill="none" stroke="var(--text-primary)" strokeWidth="2.8" opacity="0.82" />
            </svg>
            <span className="font-display text-xl font-medium tracking-tight text-[var(--text-primary)]">
              UsTwo
            </span>
          </div>
          {!profile && (
            <button
              type="button"
              onClick={() => setStep(step === 'recover' ? 'welcome' : 'recover')}
              className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors min-h-[44px] px-3 whitespace-nowrap"
            >
              {step === 'recover' ? 'Back' : 'Recover identity'}
            </button>
          )}
        </header>

        <main className="my-auto py-8">
          <AnimatePresence mode="wait">
            {!profile && step === 'welcome' && (
              <motion.div
                key="welcome"
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                className="grid gap-10 lg:grid-cols-12 lg:items-end"
              >
                <div className="lg:col-span-7 space-y-6">
                  <p className="text-xs tracking-[0.14em] uppercase text-[var(--text-muted)]">
                    Private space for two
                  </p>
                  <h1 className="font-display text-[clamp(2.5rem,6vw,4.5rem)] leading-[1.06] tracking-tight text-balance text-[var(--text-primary)]">
                    Your private world, together.
                  </h1>
                  <p className="max-w-lg text-[15px] leading-relaxed text-[var(--text-secondary)]">
                    Strengthen your bond through daily connection tasks, heartfelt conversations, twenty real-time games, and shared live sketches in Our Little Space.
                  </p>
                  <div className="flex flex-wrap items-center gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setStep('identity')}
                      className="btn-primary inline-flex min-h-[48px] items-center gap-2.5 rounded-2xl px-6 text-sm font-semibold whitespace-nowrap"
                    >
                      <span>{pendingInviteToken ? 'Accept partner invite' : 'Begin together'}</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setStep('recover')}
                      className="btn-glass inline-flex min-h-[48px] items-center gap-2 rounded-2xl px-5 text-sm font-medium whitespace-nowrap"
                    >
                      <KeyRound className="h-4 w-4" />
                      <span>Use recovery code</span>
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-5 glass-panel rounded-3xl p-6 space-y-5">
                  <div className="text-xs text-[var(--text-muted)]">Built strictly for two</div>
                  <div className="space-y-4 text-sm text-[var(--text-secondary)]">
                    <div className="flex items-start justify-between gap-4 border-b border-[var(--border-hairline)] pb-3.5">
                      <span className="font-medium text-[var(--text-primary)]">No account required</span>
                      <span className="text-xs text-[var(--text-muted)]">Anonymous ID</span>
                    </div>
                    <div className="flex items-start justify-between gap-4 border-b border-[var(--border-hairline)] pb-3.5">
                      <span className="font-medium text-[var(--text-primary)]">20 live games</span>
                      <span className="text-xs text-[var(--text-muted)]">Hidden until reveal</span>
                    </div>
                    <div className="flex items-start justify-between gap-4 border-b border-[var(--border-hairline)] pb-3.5">
                      <span className="font-medium text-[var(--text-primary)]">Our Little Space</span>
                      <span className="text-xs text-[var(--text-muted)]">Real-time canvas</span>
                    </div>
                    <div className="flex items-start justify-between gap-4">
                      <span className="font-medium text-[var(--text-primary)]">Optional E2EE notes</span>
                      <span className="text-xs text-[var(--text-muted)]">AES-GCM 256</span>
                    </div>
                  </div>
                </div>
              </motion.div>
            )}

            {!profile && step === 'identity' && (
              <motion.form
                key="identity"
                onSubmit={handleCreateIdentity}
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className="mx-auto max-w-lg glass-panel rounded-3xl p-6 sm:p-8 space-y-6"
              >
                <div className="space-y-1.5">
                  <h2 className="font-display text-2xl sm:text-3xl text-[var(--text-primary)]">
                    Create your private presence
                  </h2>
                  <p className="text-sm text-[var(--text-secondary)]">
                    No email or phone needed. Only your partner will see this name inside your space.
                  </p>
                </div>

                <div className="space-y-2">
                  <label htmlFor="displayName" className="text-xs font-medium text-[var(--text-secondary)]">
                    Display name
                  </label>
                  <input
                    id="displayName"
                    type="text"
                    required
                    maxLength={32}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="What should your partner call you?"
                    className="w-full min-h-[48px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 px-4 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>

                <div className="space-y-3">
                  <div className="text-xs font-medium text-[var(--text-secondary)]">Choose an avatar</div>
                  <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
                    {AVATAR_OPTIONS.map((av) => {
                      const active = avatarId === av.id;
                      return (
                        <button
                          key={av.id}
                          type="button"
                          onClick={() => setAvatarId(av.id)}
                          aria-pressed={active}
                          className={`flex flex-col items-center gap-1.5 rounded-2xl p-2 transition-all ${
                            active
                              ? 'bg-[var(--accent-soft)] ring-1 ring-[var(--accent)]'
                              : 'hover:bg-[var(--bg-elevated)]'
                          }`}
                        >
                          <AvatarDisc avatarId={av.id} size="md" />
                          <span className="text-[10px] text-[var(--text-muted)] truncate max-w-full">
                            {av.label.split(' ')[0]}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="btn-primary flex w-full min-h-[48px] items-center justify-center gap-2 rounded-2xl text-sm font-semibold disabled:opacity-60"
                >
                  <span>{busy ? 'Creating...' : 'Continue to pairing'}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </motion.form>
            )}

            {!profile && step === 'recover' && (
              <motion.form
                key="recover"
                onSubmit={handleRecover}
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className="mx-auto max-w-md glass-panel rounded-3xl p-6 sm:p-8 space-y-5"
              >
                <div className="space-y-1.5">
                  <h2 className="font-display text-2xl text-[var(--text-primary)]">Recover identity</h2>
                  <p className="text-sm text-[var(--text-secondary)]">
                    Enter the recovery code saved when you created your UsTwo profile.
                  </p>
                </div>
                <input
                  type="text"
                  value={recoveryInput}
                  onChange={(e) => setRecoveryInput(e.target.value)}
                  placeholder="REC-XXXXXXXXXXXX"
                  className="font-mono-code w-full min-h-[48px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 px-4 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="btn-primary w-full min-h-[48px] rounded-2xl text-sm font-semibold disabled:opacity-60"
                >
                  {busy ? 'Restoring...' : 'Restore my space'}
                </button>
                <div className="border-t border-[var(--border-hairline)] pt-4 space-y-2.5 text-center">
                  <p className="text-xs text-[var(--text-muted)]">
                    Previously linked your account with Google?
                  </p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleGoogleSignIn}
                    className="btn-glass w-full min-h-[44px] rounded-2xl text-xs font-semibold disabled:opacity-60"
                  >
                    Sign in with Google
                  </button>
                </div>
              </motion.form>
            )}

            {profile && !rel && (
              <motion.div
                key="pair"
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                className="mx-auto max-w-3xl space-y-6"
              >
                {savedRecoveryCode && (
                  <div className="glass-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <ShieldCheck className="h-5 w-5 text-[var(--accent)] shrink-0" />
                      <div className="text-xs text-[var(--text-secondary)] min-w-0">
                        Save your recovery code:{' '}
                        <span className="font-mono-code text-[var(--text-primary)] break-all">{savedRecoveryCode}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyText(savedRecoveryCode, 'Recovery code')}
                      className="btn-glass inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl px-3 text-xs font-medium"
                    >
                      <Copy className="h-3.5 w-3.5" /> Copy
                    </button>
                  </div>
                )}

                <div className="grid gap-5 md:grid-cols-2">
                  <div className="glass-panel rounded-3xl p-6 space-y-5 flex flex-col justify-between">
                    <div className="space-y-2">
                      <p className="text-xs text-[var(--text-muted)]">Start a new space</p>
                      <h2 className="font-display text-2xl text-[var(--text-primary)]">
                        Create your world
                      </h2>
                      <p className="text-sm text-[var(--text-secondary)]">
                        Generate a single-use encrypted invitation link and code valid for 24 hours.
                      </p>
                    </div>
                    <div className="space-y-3">
                      <input
                        type="text"
                        maxLength={40}
                        value={spaceName}
                        onChange={(e) => setSpaceName(e.target.value)}
                        placeholder="Space name (e.g. Just Us)"
                        className="w-full min-h-[46px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 px-4 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleCreateSpace}
                        className="btn-primary w-full min-h-[48px] rounded-2xl text-sm font-semibold disabled:opacity-60"
                      >
                        {busy ? 'Creating...' : 'Create private space'}
                      </button>
                    </div>
                  </div>

                  <form onSubmit={handleJoinSpace} className="glass-panel rounded-3xl p-6 space-y-5 flex flex-col justify-between">
                    <div className="space-y-2">
                      <p className="text-xs text-[var(--text-muted)]">Invited by your partner?</p>
                      <h2 className="font-display text-2xl text-[var(--text-primary)]">
                        Join with code
                      </h2>
                      <p className="text-sm text-[var(--text-secondary)]">
                        {pendingInviteToken
                          ? 'Your invitation link is ready to accept below.'
                          : 'Paste your partner’s one-time code to link your two profiles privately.'}
                      </p>
                    </div>
                    <div className="space-y-3">
                      <input
                        type="text"
                        maxLength={20}
                        value={inviteInput}
                        onChange={(e) => setInviteInput(e.target.value.toUpperCase())}
                        placeholder={pendingInviteToken ? 'Invite link detected (optional code)' : 'US2-XXXX-XXXX'}
                        className="font-mono-code w-full min-h-[46px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 px-4 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={busy}
                        className="btn-glass w-full min-h-[48px] rounded-2xl text-sm font-semibold disabled:opacity-60"
                      >
                        {busy ? 'Joining...' : pendingInviteToken ? 'Accept invite & join' : 'Join private space'}
                      </button>
                    </div>
                  </form>
                </div>
              </motion.div>
            )}

            {profile && rel && !rel.paired && (
              <motion.div
                key="confirm"
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                className="mx-auto max-w-xl glass-panel rounded-3xl p-6 sm:p-8 space-y-6"
              >
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-xs text-[var(--text-muted)]">{rel.name}</p>
                    <h2 className="font-display text-2xl text-[var(--text-primary)]">
                      {rel.members.length < 2 ? 'Waiting for your partner' : 'Confirm your pairing'}
                    </h2>
                  </div>
                  <div className="flex -space-x-3">
                    {rel.members.map((m) => (
                      <AvatarDisc key={m.id} avatarId={m.avatarId} size="md" online={m.online} />
                    ))}
                  </div>
                </div>

                {rel.members.length < 2 ? (
                  <div className="space-y-4">
                    <p className="text-sm text-[var(--text-secondary)]">
                      Share this single-use invite with your partner. It locks automatically once they join. You can also open the app anytime and explore solo while waiting.
                    </p>
                    {generatedInvite ? (
                      <div className="space-y-3 rounded-2xl bg-[var(--bg-canvas)]/55 border border-[var(--border-hairline)] p-4">
                        <div className="flex items-center justify-between gap-3">
                          <span className="font-mono-code text-lg tracking-wider text-[var(--accent)]">
                            {generatedInvite.code}
                          </span>
                          <button
                            type="button"
                            onClick={() => copyText(generatedInvite.code, 'Invite code')}
                            className="btn-glass inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 text-xs"
                          >
                            <Copy className="h-3.5 w-3.5" /> Code
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => copyText(inviteUrl, 'Invitation link')}
                          className="btn-glass flex w-full min-h-[42px] items-center justify-center gap-2 rounded-xl text-xs font-medium"
                        >
                          <Copy className="h-3.5 w-3.5" /> Copy private invite link
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={handleRegenerateInvite}
                        disabled={busy}
                        className="btn-glass flex w-full min-h-[46px] items-center justify-center gap-2 rounded-2xl text-sm font-medium"
                      >
                        <RefreshCw className="h-4 w-4" /> Generate fresh invite code
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onAuthenticated({ ...dashboard!, relationship: { ...rel } })}
                      className="btn-primary w-full min-h-[48px] rounded-2xl text-sm font-semibold"
                    >
                      Enter our space while waiting
                    </button>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <p className="text-sm text-[var(--text-secondary)]">
                      Both partners are in <span className="text-[var(--text-primary)]">{rel.name}</span>. Confirm below to seal the pairing — no one else can ever join.
                    </p>
                    <div className="space-y-2.5">
                      {rel.members.map((m) => (
                        <div key={m.id} className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/45 px-4 py-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <AvatarDisc avatarId={m.avatarId} size="sm" online={m.online} />
                            <span className="text-sm font-medium text-[var(--text-primary)] truncate">{m.displayName}</span>
                          </div>
                          <span className="text-xs text-[var(--text-muted)] shrink-0">
                            {m.confirmed ? 'Confirmed' : 'Pending'}
                          </span>
                        </div>
                      ))}
                    </div>
                    {!rel.myConfirmed ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleConfirmPairing}
                        className="btn-primary flex w-full min-h-[48px] items-center justify-center gap-2 rounded-2xl text-sm font-semibold"
                      >
                        <Check className="h-4 w-4" /> Confirm pairing
                      </button>
                    ) : (
                      <div className="text-center text-xs text-[var(--text-muted)] py-2">
                        Waiting for your partner to confirm...
                      </div>
                    )}
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </main>

        <footer className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)] pt-6">
          <span className="inline-flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5 shrink-0" /> Strictly two partners
          </span>
          <span>No ads · No mandatory sign-up</span>
        </footer>
      </div>
    </div>
  );
}
