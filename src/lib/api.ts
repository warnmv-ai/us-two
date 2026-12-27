import { handleLocalApiRequest } from './localApi.ts';

let memorySessionToken: string | null = null;
let staticHostMode = false;

const apiBaseUrl: string =
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL
    ? String(import.meta.env.VITE_API_BASE_URL).replace(/\/+$/, '')
    : '';

export function isStaticHostMode(): boolean {
  return staticHostMode;
}

export function setMemorySessionToken(token: string | null) {
  memorySessionToken = token;
}

export function getMemorySessionToken(): string | null {
  return memorySessionToken;
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (staticHostMode) {
    return handleLocalApiRequest<T>(path, init, memorySessionToken);
  }

  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (memorySessionToken) {
    headers.set('Authorization', `Bearer ${memorySessionToken}`);
  }

  let res: Response;
  try {
    res = await fetch(`${apiBaseUrl}${path}`, {
      ...init,
      headers,
      credentials: apiBaseUrl ? 'omit' : 'include',
    });
  } catch {
    staticHostMode = true;
    return handleLocalApiRequest<T>(path, init, memorySessionToken);
  }

  const contentType = res.headers.get('content-type') ?? '';
  const isNonJsonStaticResponse =
    res.status === 405 ||
    res.status === 501 ||
    (res.status !== 204 && !contentType.includes('application/json'));

  if (isNonJsonStaticResponse) {
    staticHostMode = true;
    return handleLocalApiRequest<T>(path, init, memorySessionToken);
  }

  const data = contentType.includes('application/json')
    ? await res.json().catch(() => ({}))
    : {};

  if (!res.ok) {
    const errMsg = (data as { error?: string }).error || `Request failed (${res.status})`;
    throw new Error(errMsg);
  }
  return data as T;
}

export function playSoftChime(enabled: boolean, kind: 'tap' | 'reveal' | 'save' = 'tap') {
  if (!enabled || typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    const now = ctx.currentTime;
    if (kind === 'reveal') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.exponentialRampToValueAtTime(659.25, now + 0.14);
      gain.gain.setValueAtTime(0.04, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);
      osc.start(now);
      osc.stop(now + 0.36);
    } else if (kind === 'save') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.exponentialRampToValueAtTime(587.33, now + 0.1);
      gain.gain.setValueAtTime(0.035, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);
      osc.start(now);
      osc.stop(now + 0.26);
    } else {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(480, now);
      gain.gain.setValueAtTime(0.02, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
      osc.start(now);
      osc.stop(now + 0.09);
    }
    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 500);
  } catch {
    // Ignore audio errors on locked contexts
  }
}
