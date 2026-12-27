import {
  GoogleAuthProvider,
  deleteUser,
  linkWithPopup,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { auth } from './firebase.ts';

export interface GoogleLinkResult {
  status: 'linked' | 'signed_in' | 'conflict' | 'error' | 'cancelled';
  email?: string;
  displayName?: string;
  uid?: string;
  idToken?: string;
  message: string;
}

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

/**
 * Trigger a short, gentle haptic pulse on supported mobile browsers.
 * Silently no-ops on unsupported platforms or when disabled by user/OS settings.
 */
export function triggerHaptic(enabled: boolean, pattern: number | number[] = 20) {
  if (!enabled || typeof navigator === 'undefined') return;
  try {
    if (typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // Respect OS/browser vibration policies
  }
}

function formatGoogleAuthError(err: unknown): GoogleLinkResult {
  const code = (err as { code?: string }).code ?? '';
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return {
      status: 'cancelled',
      message: 'Google sign-in was closed before finishing.',
    };
  }
  if (code === 'auth/credential-already-in-use') {
    return {
      status: 'conflict',
      message:
        'This Google account is already linked to another UsTwo profile. We never merge accounts automatically. Sign in to that existing account or use your recovery code to restore your current space safely.',
    };
  }
  if (code === 'auth/provider-already-linked') {
    return {
      status: 'linked',
      email: auth.currentUser?.email ?? undefined,
      message: 'A Google account is already linked to this profile.',
    };
  }
  if (code === 'auth/popup-blocked') {
    return {
      status: 'error',
      message: 'Popup blocked by your browser. Allow popups for this site and try again.',
    };
  }
  if (code === 'auth/unauthorized-domain') {
    const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
    return {
      status: 'error',
      message: `Add "${host}" to Firebase Console → Authentication → Settings → Authorized domains.`,
    };
  }
  if (code === 'auth/operation-not-allowed') {
    return {
      status: 'error',
      message: 'Google sign-in is not enabled yet in Firebase Console Authentication.',
    };
  }
  if (code === 'auth/network-request-failed') {
    return {
      status: 'error',
      message: 'Network error during Google sign-in. Check your connection and try again.',
    };
  }
  return {
    status: 'error',
    message: (err as Error).message || 'Could not complete Google sign-in right now.',
  };
}

/**
 * Link an existing anonymous Firebase session to a Google account using a popup
 * (required inside sandboxed iframe previews and recommended for seamless UX).
 * Preserves the exact Firebase UID and private relationship membership.
 */
export async function linkAnonymousWithGoogle(): Promise<GoogleLinkResult> {
  try {
    const current = auth.currentUser;
    if (current && current.isAnonymous) {
      const cred = await linkWithPopup(current, googleProvider);
      return {
        status: 'linked',
        email: cred.user.email ?? undefined,
        message: 'Google account linked. Your private space and partner connection remain intact.',
      };
    }
    const cred = await signInWithPopup(auth, googleProvider);
    return {
      status: 'signed_in',
      email: cred.user.email ?? undefined,
      message: 'Signed in with Google.',
    };
  } catch (err) {
    return formatGoogleAuthError(err);
  }
}

export async function signInWithGooglePopup(): Promise<GoogleLinkResult> {
  try {
    const cred = await signInWithPopup(auth, googleProvider);
    const idToken = await cred.user.getIdToken();
    return {
      status: 'signed_in',
      email: cred.user.email ?? undefined,
      displayName: cred.user.displayName ?? undefined,
      uid: cred.user.uid,
      idToken,
      message: 'Signed in with Google.',
    };
  } catch (err) {
    return formatGoogleAuthError(err);
  }
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth).catch(() => {});
}

export async function deleteFirebaseAccount(): Promise<void> {
  if (auth.currentUser) {
    await deleteUser(auth.currentUser);
  }
}
