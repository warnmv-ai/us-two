import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowRight, Check, Copy, Eye, EyeOff, LogOut, RefreshCw } from 'lucide-react';
import { AVATAR_OPTIONS } from '../lib/avatars.ts';
import { apiRequest, setMemorySessionToken } from '../lib/api.ts';
import { signInWithGooglePopup, signOutFirebase } from '../lib/firebaseAuth.ts';
import { AvatarDisc } from './AvatarDisc.tsx';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import heroBackdrop from '../assets/images/ustwo_hero_backdrop_1798302473126.jpg';
import type { AvatarId, RelationshipDashboard } from '../shared/types.ts';

interface OnboardingFlowProps {
  dashboard: RelationshipDashboard | null;
  pendingInviteToken?: string | null;
  onAuthenticated: (dashboard: RelationshipDashboard) => void;
  onLoggedOut: () => void;
  onNotify: (msg: string, tone?: 'default' | 'error') => void;
}

export function OnboardingFlow({
  dashboard,
  pendingInviteToken,
  onAuthenticated,
  onLoggedOut,
  onNotify,
}: OnboardingFlowProps) {
  const [mode, setMode] = useState<'login' | 'signup' | 'recover'>(
    pendingInviteToken ? 'signup' : 'login',
  );
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [avatarId, setAvatarId] = useState<AvatarId>('rose-pebble');
  const [spaceName, setSpaceName] = useState('Our Little World');
  const [inviteInput, setInviteInput] = useState('');
  const [recoveryInput, setRecoveryInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [generatedInvite, setGeneratedInvite] = useState<{ code: string; token: string } | null>(null);

  const profile = dashboard?.profile ?? null;
  const rel = dashboard?.relationship ?? null;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      onNotify('Enter your email and password.', 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await apiRequest<{
        sessionToken: string;
        dashboard: RelationshipDashboard;
      }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim(), password }),
      });
      setMemorySessionToken(res.sessionToken);
      onAuthenticated(res.dashboard);
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) {
      onNotify('Enter your name.', 'error');
      return;
    }
    if (!email.trim()) {
      onNotify('Enter a valid email.', 'error');
      return;
    }
    if (password.length < 8) {
      onNotify('Password must be at least 8 characters.', 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await apiRequest<{
        sessionToken: string;
        dashboard: RelationshipDashboard;
      }>('/api/auth/signup', {
        method: 'POST',
        body: JSON.stringify({
          displayName: displayName.trim(),
          email: email.trim(),
          password,
          avatarId,
        }),
      });
      setMemorySessionToken(res.sessionToken);
      onAuthenticated(res.dashboard);
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleAuth = async () => {
    setBusy(true);
    try {
      const result = await signInWithGooglePopup();
      if (result.status === 'cancelled') return;
      if (result.status !== 'signed_in' || !result.idToken) {
        onNotify(result.message || 'Google sign-in failed.', 'error');
        return;
      }
      const res = await apiRequest<{
        sessionToken: string;
        dashboard: RelationshipDashboard;
      }>('/api/auth/google', {
        method: 'POST',
        body: JSON.stringify({
          idToken: result.idToken,
          avatarId,
        }),
      });
      setMemorySessionToken(res.sessionToken);
      onAuthenticated(res.dashboard);
    } catch (err) {
      await signOutFirebase();
      onNotify((err as Error).message || 'Could not sign in with Google.', 'error');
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
      onNotify('Welcome back.');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    setBusy(true);
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' }).catch(() => {});
      await signOutFirebase();
      setMemorySessionToken(null);
      setGeneratedInvite(null);
      onLoggedOut();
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
        dashboard: RelationshipDashboard;
      }>('/api/relationships', {
        method: 'POST',
        body: JSON.stringify({ name: spaceName.trim() || 'Our Private Space' }),
      });
      setGeneratedInvite({ code: res.inviteCode, token: res.inviteToken });
      onAuthenticated(res.dashboard);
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
      onNotify('Enter your partner’s invite code.', 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await apiRequest<{ dashboard: RelationshipDashboard }>('/api/relationships/join', {
        method: 'POST',
        body: JSON.stringify({ code, token }),
      });
      onAuthenticated(res.dashboard);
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
        dashboard: RelationshipDashboard;
      }>('/api/relationships/invite/regenerate', { method: 'POST' });
      setGeneratedInvite({ code: res.inviteCode, token: res.inviteToken });
      onAuthenticated(res.dashboard);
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

      <div className="relative z-10 mx-auto flex min-h-[100dvh] max-w-4xl flex-col justify-between px-4 sm:px-8 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <svg width="26" height="26" viewBox="0 0 48 48" aria-hidden="true">
              <circle cx="19" cy="24" r="11" fill="none" stroke="var(--accent)" strokeWidth="2.8" />
              <circle cx="29" cy="24" r="11" fill="none" stroke="var(--text-primary)" strokeWidth="2.8" opacity="0.82" />
            </svg>
            <span className="font-display text-xl font-medium tracking-tight text-[var(--text-primary)]">
              UsTwo
            </span>
          </div>

          {profile && (
            <button
              type="button"
              disabled={busy}
              onClick={handleLogout}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Log out</span>
            </button>
          )}
        </header>

        <main className="my-auto py-8">
          <AnimatePresence mode="wait">
            {!profile && (
              <motion.div
                key="auth-shell"
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
                className="mx-auto w-full max-w-md space-y-6"
              >
                <div className="space-y-2 text-center">
                  <h1 className="font-display text-[clamp(2rem,5vw,2.75rem)] leading-[1.08] tracking-tight text-[var(--text-primary)]">
                    Your private world, together.
                  </h1>
                  <p className="text-sm text-[var(--text-secondary)]">
                    {pendingInviteToken ? 'Sign in or create an account to join your partner.' : 'Log in or sign up to play.'}
                  </p>
                </div>

                <div className="glass-panel rounded-3xl p-6 sm:p-7 space-y-5">
                  {mode !== 'recover' && (
                    <div className="grid grid-cols-2 rounded-2xl bg-[var(--bg-canvas)]/60 p-1 border border-[var(--border-hairline)]">
                      <button
                        type="button"
                        onClick={() => setMode('login')}
                        className={`min-h-[40px] rounded-xl text-xs font-semibold transition-colors ${
                          mode === 'login'
                            ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        Log in
                      </button>
                      <button
                        type="button"
                        onClick={() => setMode('signup')}
                        className={`min-h-[40px] rounded-xl text-xs font-semibold transition-colors ${
                          mode === 'signup'
                            ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        Sign up
                      </button>
                    </div>
                  )}

                  {mode !== 'recover' && (
                    <div className="space-y-4">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleGoogleAuth}
                        className="btn-glass flex w-full min-h-[48px] items-center justify-center gap-3 rounded-2xl px-4 text-sm font-semibold text-[var(--text-primary)] disabled:opacity-60"
                      >
                        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                          <path
                            fill="#4285F4"
                            d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                          />
                          <path
                            fill="#34A853"
                            d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                          />
                          <path
                            fill="#FBBC05"
                            d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
                          />
                          <path
                            fill="#EA4335"
                            d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                          />
                        </svg>
                        <span>{busy ? 'Connecting...' : 'Continue with Google'}</span>
                      </button>

                      <div className="flex items-center gap-3">
                        <div className="h-px flex-1 bg-[var(--border-hairline)]" />
                        <span className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">or</span>
                        <div className="h-px flex-1 bg-[var(--border-hairline)]" />
                      </div>
                    </div>
                  )}

                  {mode === 'login' && (
                    <form onSubmit={handleLogin} className="space-y-4">
                      <div className="space-y-1.5">
                        <label htmlFor="loginEmail" className="text-xs font-medium text-[var(--text-secondary)]">
                          Email
                        </label>
                        <input
                          id="loginEmail"
                          type="email"
                          autoComplete="email"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="you@example.com"
                          className="w-full min-h-[46px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 px-4 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label htmlFor="loginPassword" className="text-xs font-medium text-[var(--text-secondary)]">
                          Password
                        </label>
                        <div className="relative">
                          <input
                            id="loginPassword"
                            type={showPassword ? 'text' : 'password'}
                            autoComplete="current-password"
                            required
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="Enter your password"
                            className="w-full min-h-[46px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 pl-4 pr-11 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                          />
                          <button
                            type="button"
                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                            onClick={() => setShowPassword((v) => !v)}
                            className="absolute right-2 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                          >
                            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={busy}
                        className="btn-primary flex w-full min-h-[48px] items-center justify-center gap-2 rounded-2xl text-sm font-semibold disabled:opacity-60"
                      >
                        <span>{busy ? 'Logging in...' : 'Log in'}</span>
                        <ArrowRight className="h-4 w-4" />
                      </button>

                      <div className="text-center pt-1">
                        <button
                          type="button"
                          onClick={() => setMode('recover')}
                          className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                        >
                          Have a recovery code?
                        </button>
                      </div>
                    </form>
                  )}

                  {mode === 'signup' && (
                    <form onSubmit={handleSignUp} className="space-y-4">
                      <div className="space-y-1.5">
                        <label htmlFor="signupName" className="text-xs font-medium text-[var(--text-secondary)]">
                          Name
                        </label>
                        <input
                          id="signupName"
                          type="text"
                          autoComplete="name"
                          required
                          maxLength={32}
                          value={displayName}
                          onChange={(e) => setDisplayName(e.target.value)}
                          placeholder="Your name"
                          className="w-full min-h-[46px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 px-4 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label htmlFor="signupEmail" className="text-xs font-medium text-[var(--text-secondary)]">
                          Email
                        </label>
                        <input
                          id="signupEmail"
                          type="email"
                          autoComplete="email"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="you@example.com"
                          className="w-full min-h-[46px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 px-4 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label htmlFor="signupPassword" className="text-xs font-medium text-[var(--text-secondary)]">
                          Password
                        </label>
                        <div className="relative">
                          <input
                            id="signupPassword"
                            type={showPassword ? 'text' : 'password'}
                            autoComplete="new-password"
                            required
                            minLength={8}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="At least 8 characters"
                            className="w-full min-h-[46px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 pl-4 pr-11 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                          />
                          <button
                            type="button"
                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                            onClick={() => setShowPassword((v) => !v)}
                            className="absolute right-2 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                          >
                            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <div className="text-xs font-medium text-[var(--text-secondary)]">Avatar</div>
                        <div className="grid grid-cols-6 gap-2">
                          {AVATAR_OPTIONS.map((av) => {
                            const active = avatarId === av.id;
                            return (
                              <button
                                key={av.id}
                                type="button"
                                onClick={() => setAvatarId(av.id)}
                                aria-label={av.label}
                                aria-pressed={active}
                                className={`flex items-center justify-center rounded-2xl p-1.5 transition-all ${
                                  active
                                    ? 'bg-[var(--accent-soft)] ring-1 ring-[var(--accent)]'
                                    : 'hover:bg-[var(--bg-elevated)]'
                                }`}
                              >
                                <AvatarDisc avatarId={av.id} size="sm" />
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
                        <span>{busy ? 'Creating account...' : 'Create account'}</span>
                        <ArrowRight className="h-4 w-4" />
                      </button>
                    </form>
                  )}

                  {mode === 'recover' && (
                    <form onSubmit={handleRecover} className="space-y-4">
                      <div className="space-y-1">
                        <h2 className="font-display text-xl text-[var(--text-primary)]">Recover account</h2>
                        <p className="text-xs text-[var(--text-secondary)]">Enter your saved recovery code.</p>
                      </div>
                      <input
                        type="text"
                        value={recoveryInput}
                        onChange={(e) => setRecoveryInput(e.target.value)}
                        placeholder="REC-XXXXXXXXXXXX"
                        className="font-mono-code w-full min-h-[46px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 px-4 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={busy}
                        className="btn-primary w-full min-h-[48px] rounded-2xl text-sm font-semibold disabled:opacity-60"
                      >
                        {busy ? 'Restoring...' : 'Restore'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setMode('login')}
                        className="w-full text-center text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      >
                        Back to log in
                      </button>
                    </form>
                  )}
                </div>
              </motion.div>
            )}

            {profile && !rel && (
              <motion.div
                key="pair"
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                className="mx-auto max-w-2xl space-y-5"
              >
                <div className="text-center space-y-1">
                  <h2 className="font-display text-2xl sm:text-3xl text-[var(--text-primary)]">
                    Welcome, {profile.displayName}
                  </h2>
                  <p className="text-sm text-[var(--text-secondary)]">Create a private space or join your partner.</p>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  <div className="glass-panel rounded-3xl p-6 space-y-4 flex flex-col justify-between">
                    <h3 className="font-display text-xl text-[var(--text-primary)]">Create a space</h3>
                    <div className="space-y-3">
                      <input
                        type="text"
                        maxLength={40}
                        value={spaceName}
                        onChange={(e) => setSpaceName(e.target.value)}
                        placeholder="Space name"
                        className="w-full min-h-[46px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 px-4 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleCreateSpace}
                        className="btn-primary w-full min-h-[48px] rounded-2xl text-sm font-semibold disabled:opacity-60"
                      >
                        {busy ? 'Creating...' : 'Create space'}
                      </button>
                    </div>
                  </div>

                  <form onSubmit={handleJoinSpace} className="glass-panel rounded-3xl p-6 space-y-4 flex flex-col justify-between">
                    <h3 className="font-display text-xl text-[var(--text-primary)]">Join with code</h3>
                    <div className="space-y-3">
                      <input
                        type="text"
                        maxLength={20}
                        value={inviteInput}
                        onChange={(e) => setInviteInput(e.target.value.toUpperCase())}
                        placeholder={pendingInviteToken ? 'Invite detected' : 'US2-XXXX-XXXX'}
                        className="font-mono-code w-full min-h-[46px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 px-4 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={busy}
                        className="btn-glass w-full min-h-[48px] rounded-2xl text-sm font-semibold disabled:opacity-60"
                      >
                        {busy ? 'Joining...' : pendingInviteToken ? 'Accept invite' : 'Join space'}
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
                className="mx-auto max-w-md glass-panel rounded-3xl p-6 sm:p-7 space-y-5"
              >
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-xs text-[var(--text-muted)]">{rel.name}</p>
                    <h2 className="font-display text-2xl text-[var(--text-primary)]">
                      {rel.members.length < 2 ? 'Invite your partner' : 'Confirm pairing'}
                    </h2>
                  </div>
                  <div className="flex -space-x-3">
                    {rel.members.map((m) => (
                      <AvatarDisc key={m.id} avatarId={m.avatarId} size="md" online={m.online} />
                    ))}
                  </div>
                </div>

                {rel.members.length < 2 ? (
                  <div className="space-y-3.5">
                    {generatedInvite ? (
                      <div className="space-y-3 rounded-2xl bg-[var(--bg-canvas)]/55 border border-[var(--border-hairline)] p-4">
                        <div className="flex items-center justify-between gap-3">
                          <span className="font-mono-code text-lg tracking-wider text-[var(--accent)]">
                            {generatedInvite.code}
                          </span>
                          <button
                            type="button"
                            onClick={() => copyText(generatedInvite.code, 'Code')}
                            className="btn-glass inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 text-xs"
                          >
                            <Copy className="h-3.5 w-3.5" /> Copy
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => copyText(inviteUrl, 'Link')}
                          className="btn-glass flex w-full min-h-[42px] items-center justify-center gap-2 rounded-xl text-xs font-medium"
                        >
                          <Copy className="h-3.5 w-3.5" /> Copy invite link
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={handleRegenerateInvite}
                        disabled={busy}
                        className="btn-glass flex w-full min-h-[46px] items-center justify-center gap-2 rounded-2xl text-sm font-medium"
                      >
                        <RefreshCw className="h-4 w-4" /> Generate invite code
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onAuthenticated({ ...dashboard!, relationship: { ...rel } })}
                      className="btn-primary w-full min-h-[48px] rounded-2xl text-sm font-semibold"
                    >
                      Enter space
                    </button>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="space-y-2">
                      {rel.members.map((m) => (
                        <div key={m.id} className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/45 px-4 py-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <AvatarDisc avatarId={m.avatarId} size="sm" online={m.online} />
                            <span className="text-sm font-medium text-[var(--text-primary)] truncate">{m.displayName}</span>
                          </div>
                          <span className="text-xs text-[var(--text-muted)] shrink-0">
                            {m.confirmed ? 'Ready' : 'Pending'}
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
                      <div className="text-center text-xs text-[var(--text-muted)] py-1">
                        Waiting for your partner...
                      </div>
                    )}
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </main>

        <footer className="flex flex-col items-center gap-3 text-center text-xs text-[var(--text-muted)] pt-4">
          <PWAInstallButton variant="footer" />
          <span>UsTwo · Private space for two</span>
        </footer>
      </div>
    </div>
  );
}
