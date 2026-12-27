import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { WebSocketServer, WebSocket } from 'ws';
import { z } from 'zod';
import { UsTwoStore } from './server/store.ts';
import type { AvatarId, Profile, ThemeMode } from './src/shared/types.ts';

const PORT = Number(process.env.PORT || 3000);
const COOKIE_NAME = 'ustwo_session';
const store = new UsTwoStore();

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));

// Security headers (kept compatible with AI Studio iframe embedding)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Simple cookie parser (no extra dependency)
function parseCookies(header?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(rawVal);
    } catch {
      out[key] = rawVal;
    }
  }
  return out;
}

function extractToken(req: Request): string | undefined {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const t = authHeader.slice(7).trim();
    if (t.length >= 16) return t;
  }
  const cookies = parseCookies(req.headers.cookie);
  return cookies[COOKIE_NAME];
}

function isHttpsRequest(req: Request): boolean {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  return req.secure || proto === 'https';
}

function setSessionCookie(req: Request, res: Response, token: string) {
  const secure = isHttpsRequest(req);
  const flags = secure
    ? 'HttpOnly; Secure; SameSite=None; Partitioned'
    : 'HttpOnly; SameSite=Lax';
  res.setHeader(
    'Set-Cookie',
    `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${60 * 60 * 24 * 180}; ${flags}`,
  );
}

function clearSessionCookie(req: Request, res: Response) {
  const secure = isHttpsRequest(req);
  const flags = secure
    ? 'HttpOnly; Secure; SameSite=None; Partitioned'
    : 'HttpOnly; SameSite=Lax';
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=; Path=/; Max-Age=0; ${flags}`);
}

// Verify same-origin on cookie-only state-changing requests
function verifyOriginOnMutation(req: Request, res: Response, next: NextFunction) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  if (req.headers.authorization?.startsWith('Bearer ')) return next();
  const origin = req.headers.origin;
  if (!origin) return next();
  try {
    const originHost = new URL(origin).host;
    const expectedHost = (req.headers['x-forwarded-host'] as string) || req.headers.host || '';
    if (expectedHost && originHost === expectedHost.split(',')[0].trim()) {
      return next();
    }
    if (originHost.startsWith('localhost') || originHost.startsWith('127.0.0.1')) {
      return next();
    }
  } catch {
    // Reject invalid origin header
  }
  return res.status(403).json({ error: 'Cross-origin request rejected.' });
}

app.use('/api', verifyOriginOnMutation);

// Global light rate limiter per IP
const ipBuckets = new Map<string, { count: number; resetAt: number }>();
app.use('/api', (req, res, next) => {
  const key = req.ip || 'local';
  const now = Date.now();
  const bucket = ipBuckets.get(key);
  if (!bucket || bucket.resetAt < now) {
    ipBuckets.set(key, { count: 1, resetAt: now + 60_000 });
    return next();
  }
  bucket.count += 1;
  if (bucket.count > 240) {
    return res.status(429).json({ error: 'Too many requests. Please slow down.' });
  }
  next();
});

interface AuthedRequest extends Request {
  user?: Profile;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const token = extractToken(req);
  const profile = store.getProfileByToken(token);
  if (!profile) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  req.user = profile;
  next();
}

// Track live WebSocket connections per userId
const socketsByUser = new Map<string, Set<WebSocket>>();

function sendJson(ws: WebSocket, payload: unknown) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastToUsers(userIds: string[], payload: unknown, excludeUserId?: string) {
  for (const uid of userIds) {
    if (excludeUserId && uid === excludeUserId) continue;
    const set = socketsByUser.get(uid);
    if (!set) continue;
    for (const ws of set) {
      sendJson(ws, payload);
    }
  }
}

function broadcastRelationshipUpdate(relationshipId: string) {
  // Find members and send personalized dashboard/relationship summary
  for (const uid of socketsByUser.keys()) {
    const rel = store.findRelationshipForUser(uid);
    if (rel && rel.id === relationshipId) {
      broadcastToUsers([uid], {
        type: 'relationship:updated',
        relationship: store.getRelationshipSummary(uid),
      });
    }
  }
}

function broadcastRoomUpdate(roomId: string) {
  const members = store.getRoomRelationshipMembers(roomId);
  for (const uid of members) {
    try {
      const { view } = store.getRoomForUser(uid, roomId);
      broadcastToUsers([uid], { type: 'room:updated', room: view });
    } catch {
      // Skip non-member
    }
  }
}

function getMemberIdsForUser(userId: string): string[] {
  const rel = store.findRelationshipForUser(userId);
  return rel ? rel.members.map((m) => m.userId) : [userId];
}

// Zod schemas
const avatarEnum = z.enum(['rose-pebble', 'pearl-moon', 'burgundy-glass', 'ivory-arch', 'blush-aura', 'obsidian-halo']);
const themeEnum = z.enum(['dark', 'light']);

// ---- AUTH & PROFILE ROUTES ----

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, name: 'UsTwo' });
});

app.get('/api/me', (req: AuthedRequest, res) => {
  const profile = store.getProfileByToken(extractToken(req));
  if (!profile) return res.json({ authenticated: false, dashboard: null });
  return res.json({ authenticated: true, dashboard: store.getDashboard(profile.id) });
});

// Dedicated rate limiter for authentication routes
const authBuckets = new Map<string, { count: number; resetAt: number }>();
function checkAuthRateLimit(req: Request, res: Response): boolean {
  const key = req.ip || 'local';
  const now = Date.now();
  const bucket = authBuckets.get(key);
  if (!bucket || bucket.resetAt < now) {
    authBuckets.set(key, { count: 1, resetAt: now + 15 * 60_000 });
    return true;
  }
  bucket.count += 1;
  if (bucket.count > 20) {
    res.status(429).json({ error: 'Too many attempts. Try again in a few minutes.' });
    return false;
  }
  return true;
}

app.post('/api/auth/signup', (req, res) => {
  if (!checkAuthRateLimit(req, res)) return;
  const parsed = z.object({
    displayName: z.string().trim().min(1).max(32),
    email: z.string().trim().email().max(128),
    password: z.string().min(8).max(128),
    avatarId: avatarEnum.default('rose-pebble'),
  }).safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Enter your name, a valid email, and a password (8+ characters).' });
  }
  try {
    const { profile, sessionToken } = store.signUpWithEmail({
      displayName: parsed.data.displayName,
      email: parsed.data.email,
      password: parsed.data.password,
      avatarId: parsed.data.avatarId as AvatarId,
    });
    setSessionCookie(req, res, sessionToken);
    return res.status(201).json({
      profile,
      sessionToken,
      dashboard: store.getDashboard(profile.id),
    });
  } catch (err) {
    if ((err as Error).message === 'EMAIL_EXISTS') {
      return res.status(409).json({ error: 'An account with this email already exists. Log in instead.' });
    }
    return res.status(400).json({ error: 'Could not create account.' });
  }
});

app.post('/api/auth/login', (req, res) => {
  if (!checkAuthRateLimit(req, res)) return;
  const parsed = z.object({
    email: z.string().trim().email().max(128),
    password: z.string().min(1).max(128),
  }).safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Enter a valid email and password.' });
  }
  const result = store.loginWithEmail({
    email: parsed.data.email,
    password: parsed.data.password,
  });
  if (!result) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }
  setSessionCookie(req, res, result.sessionToken);
  return res.json({
    profile: result.profile,
    sessionToken: result.sessionToken,
    dashboard: store.getDashboard(result.profile.id),
  });
});

function getFirebaseApiKey(): string {
  const fromEnv = (process.env.VITE_FIREBASE_API_KEY || process.env.FIREBASE_API_KEY || '').trim();
  if (fromEnv) return fromEnv;
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { apiKey?: string };
    return (cfg.apiKey || '').trim();
  } catch {
    return '';
  }
}

interface VerifiedGoogleUser {
  uid: string;
  email: string;
  displayName?: string;
}

async function verifyFirebaseGoogleIdToken(idToken: string): Promise<VerifiedGoogleUser | null> {
  const apiKey = getFirebaseApiKey();
  if (!apiKey) return null;
  const resp = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    },
  );
  if (!resp.ok) return null;
  const data = (await resp.json()) as {
    users?: Array<{
      localId?: string;
      email?: string;
      emailVerified?: boolean;
      displayName?: string;
      providerUserInfo?: Array<{ providerId?: string }>;
    }>;
  };
  const user = data.users?.[0];
  if (!user?.localId || !user.email) return null;
  const isGoogle = (user.providerUserInfo ?? []).some((p) => p.providerId === 'google.com');
  if (!isGoogle || user.emailVerified === false) return null;
  return {
    uid: user.localId,
    email: user.email,
    displayName: user.displayName,
  };
}

app.post('/api/auth/google', async (req, res) => {
  if (!checkAuthRateLimit(req, res)) return;
  const parsed = z.object({
    idToken: z.string().min(20).max(4096),
    avatarId: avatarEnum.default('rose-pebble'),
  }).safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid Google sign-in token.' });
  }
  try {
    const verified = await verifyFirebaseGoogleIdToken(parsed.data.idToken);
    if (!verified) {
      return res.status(401).json({ error: 'Could not verify your Google account. Please try again.' });
    }
    const result = store.signInWithGoogle({
      googleUid: verified.uid,
      email: verified.email,
      displayName: verified.displayName,
      avatarId: parsed.data.avatarId as AvatarId,
    });
    setSessionCookie(req, res, result.sessionToken);
    return res.status(result.isNewUser ? 201 : 200).json({
      profile: result.profile,
      sessionToken: result.sessionToken,
      isNewUser: result.isNewUser,
      dashboard: store.getDashboard(result.profile.id),
    });
  } catch {
    return res.status(502).json({ error: 'Google verification service is unavailable right now.' });
  }
});

app.post('/api/auth/anonymous', (req, res) => {
  const parsed = z.object({
    displayName: z.string().trim().min(1).max(32),
    avatarId: avatarEnum.default('rose-pebble'),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Please choose a display name (1–32 characters).' });

  const { profile, sessionToken, recoveryCode } = store.createAnonymousProfile({
    displayName: parsed.data.displayName,
    avatarId: parsed.data.avatarId as AvatarId,
  });
  setSessionCookie(req, res, sessionToken);
  res.status(201).json({
    profile,
    sessionToken,
    recoveryCode,
    dashboard: store.getDashboard(profile.id),
  });
});

app.post('/api/auth/recover', (req, res) => {
  if (!checkAuthRateLimit(req, res)) return;
  const parsed = z.object({ recoveryCode: z.string().trim().min(8).max(40) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Enter a valid recovery code.' });
  const recovered = store.recoverProfile(parsed.data.recoveryCode);
  if (!recovered) return res.status(404).json({ error: 'Recovery code not recognized.' });
  setSessionCookie(req, res, recovered.sessionToken);
  res.json({
    profile: recovered.profile,
    sessionToken: recovered.sessionToken,
    dashboard: store.getDashboard(recovered.profile.id),
  });
});

app.patch('/api/profile', requireAuth, (req: AuthedRequest, res) => {
  const parsed = z.object({
    displayName: z.string().trim().min(1).max(32).optional(),
    avatarId: avatarEnum.optional(),
    soundEnabled: z.boolean().optional(),
    notificationsEnabled: z.boolean().optional(),
    drawingAlertsEnabled: z.boolean().optional(),
    loveYouAlertsEnabled: z.boolean().optional(),
    missYouAlertsEnabled: z.boolean().optional(),
    hapticsEnabled: z.boolean().optional(),
    widgetShowPreviewOnLock: z.boolean().optional(),
    widgetShowPartnerNameOnLock: z.boolean().optional(),
    dailyTaskRemindersEnabled: z.boolean().optional(),
    dailyTaskReminderTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
    googleLinkedEmail: z.string().email().max(128).optional().or(z.literal('')),
    theme: themeEnum.optional(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid profile update.' });
  const updated = store.updateProfile(req.user!.id, {
    ...parsed.data,
    googleLinkedEmail: parsed.data.googleLinkedEmail === '' ? undefined : parsed.data.googleLinkedEmail,
    avatarId: parsed.data.avatarId as AvatarId | undefined,
    theme: parsed.data.theme as ThemeMode | undefined,
  });
  const rel = store.findRelationshipForUser(req.user!.id);
  if (rel) broadcastRelationshipUpdate(rel.id);
  res.json({ profile: updated, dashboard: store.getDashboard(req.user!.id) });
});

app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
  store.revokeSession(req.user!.id);
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

app.delete('/api/profile', requireAuth, (req: AuthedRequest, res) => {
  const rel = store.findRelationshipForUser(req.user!.id);
  store.deleteIdentity(req.user!.id);
  clearSessionCookie(req, res);
  if (rel) broadcastRelationshipUpdate(rel.id);
  res.json({ ok: true });
});

// ---- RELATIONSHIP & INVITATION ROUTES ----

app.post('/api/relationships', requireAuth, (req: AuthedRequest, res) => {
  const parsed = z.object({ name: z.string().trim().max(40).optional() }).safeParse(req.body);
  try {
    const result = store.createRelationship(req.user!.id, parsed.success ? parsed.data.name : undefined);
    res.status(201).json({ ...result, dashboard: store.getDashboard(req.user!.id) });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.post('/api/relationships/invite/regenerate', requireAuth, (req: AuthedRequest, res) => {
  try {
    const invite = store.regenerateInvitation(req.user!.id);
    res.json({ ...invite, dashboard: store.getDashboard(req.user!.id) });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.post('/api/relationships/join', requireAuth, (req: AuthedRequest, res) => {
  const parsed = z.object({
    code: z.string().trim().max(32).optional(),
    token: z.string().trim().max(128).optional(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid invitation details.' });
  try {
    const rateKey = `${req.ip || 'local'}:${req.user!.id}`;
    const rel = store.joinRelationshipByInvite(req.user!.id, rateKey, parsed.data);
    broadcastRelationshipUpdate(rel.id);
    res.json({ relationship: rel, dashboard: store.getDashboard(req.user!.id) });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.post('/api/relationships/confirm', requireAuth, (req: AuthedRequest, res) => {
  try {
    const rel = store.confirmPairing(req.user!.id);
    broadcastRelationshipUpdate(rel.id);
    res.json({ relationship: rel, dashboard: store.getDashboard(req.user!.id) });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.post('/api/relationships/leave', requireAuth, (req: AuthedRequest, res) => {
  const rel = store.findRelationshipForUser(req.user!.id);
  store.leaveRelationship(req.user!.id);
  if (rel) broadcastRelationshipUpdate(rel.id);
  res.json({ dashboard: store.getDashboard(req.user!.id) });
});

app.delete('/api/relationships', requireAuth, (req: AuthedRequest, res) => {
  const rel = store.findRelationshipForUser(req.user!.id);
  if (rel) {
    const members = rel.members.map((m) => m.userId);
    store.deleteRelationshipData(rel.id);
    broadcastToUsers(members, { type: 'relationship:updated', relationship: null });
  }
  res.json({ dashboard: store.getDashboard(req.user!.id) });
});

// ---- MULTIPLAYER ROOM ROUTES ----

app.post('/api/rooms', requireAuth, (req: AuthedRequest, res) => {
  const parsed = z.object({
    gameId: z.string().min(1).max(60),
    totalRounds: z.number().int().min(1).max(10).optional(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid room configuration.' });
  try {
    const room = store.createRoom(req.user!.id, parsed.data.gameId, parsed.data.totalRounds);
    broadcastRoomUpdate(room.id);
    res.status(201).json({ room, dashboard: store.getDashboard(req.user!.id) });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.post('/api/rooms/join', requireAuth, (req: AuthedRequest, res) => {
  const parsed = z.object({ code: z.string().trim().min(4).max(12) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Enter a valid room code.' });
  try {
    const room = store.joinRoomByCode(req.user!.id, parsed.data.code);
    broadcastRoomUpdate(room.id);
    res.json({ room, dashboard: store.getDashboard(req.user!.id) });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.get('/api/rooms/:roomId', requireAuth, (req: AuthedRequest, res) => {
  try {
    const { view } = store.getRoomForUser(req.user!.id, req.params.roomId);
    res.json({ room: view });
  } catch (err) {
    res.status(404).json({ error: (err as Error).message });
  }
});

app.post('/api/rooms/:roomId/ready', requireAuth, (req: AuthedRequest, res) => {
  try {
    const room = store.toggleReady(req.user!.id, req.params.roomId);
    broadcastRoomUpdate(room.id);
    res.json({ room });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.post('/api/rooms/:roomId/start', requireAuth, (req: AuthedRequest, res) => {
  try {
    const room = store.startRoom(req.user!.id, req.params.roomId);
    broadcastRoomUpdate(room.id);
    res.json({ room });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.post('/api/rooms/:roomId/submit', requireAuth, (req: AuthedRequest, res) => {
  const parsed = z.object({
    text: z.string().max(1500).optional(),
    choice: z.string().max(200).optional(),
    choices: z.array(z.string().max(200)).max(5).optional(),
    rating: z.number().int().min(1).max(10).optional(),
    prediction: z.string().max(500).optional(),
    statements: z.tuple([z.string().max(240), z.string().max(240), z.string().max(240)]).optional(),
    lieIndex: z.number().int().min(0).max(2).optional(),
    emojis: z.string().max(120).optional(),
    hint: z.string().max(240).optional(),
    clueTitle: z.string().max(120).optional(),
    audioDataUrl: z.string().max(600_000).optional(),
    audioMimeType: z.string().max(64).optional(),
    items: z.array(z.string().max(300)).max(5).optional(),
    skipped: z.boolean().optional(),
    truthOrDareType: z.enum(['truth', 'romantic', 'funny', 'flirty', 'deep']).optional(),
    completed: z.boolean().optional(),
    vote: z.string().max(64).optional(),
    bucketTitle: z.string().max(100).optional(),
    bucketDescription: z.string().max(280).optional(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid submission format.' });
  try {
    const room = store.submitAnswer(req.user!.id, req.params.roomId, parsed.data);
    broadcastRoomUpdate(room.id);
    if (parsed.data.bucketTitle) {
      broadcastToUsers(getMemberIdsForUser(req.user!.id), { type: 'bucket:updated' });
    }
    res.json({ room });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.post('/api/rooms/:roomId/next', requireAuth, (req: AuthedRequest, res) => {
  try {
    const room = store.advanceRound(req.user!.id, req.params.roomId);
    broadcastRoomUpdate(room.id);
    res.json({ room });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.post('/api/rooms/:roomId/custom-question', requireAuth, (req: AuthedRequest, res) => {
  const parsed = z.object({ prompt: z.string().trim().min(2).max(220) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Enter a valid question.' });
  try {
    const room = store.addCustomRoundQuestion(req.user!.id, req.params.roomId, parsed.data.prompt);
    broadcastRoomUpdate(room.id);
    res.json({ room });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.post('/api/rooms/:roomId/rematch', requireAuth, (req: AuthedRequest, res) => {
  try {
    const room = store.rematchRoom(req.user!.id, req.params.roomId);
    broadcastRoomUpdate(room.id);
    res.json({ room, dashboard: store.getDashboard(req.user!.id) });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.post('/api/rooms/:roomId/close', requireAuth, (req: AuthedRequest, res) => {
  try {
    const room = store.closeRoom(req.user!.id, req.params.roomId);
    broadcastRoomUpdate(room.id);
    res.json({ room, dashboard: store.getDashboard(req.user!.id) });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.delete('/api/history/games', requireAuth, (req: AuthedRequest, res) => {
  store.deleteGameHistory(req.user!.id);
  res.json({ dashboard: store.getDashboard(req.user!.id) });
});

// ---- OUR LITTLE SPACE CANVAS ROUTES ----

app.get('/api/canvas', requireAuth, (req: AuthedRequest, res) => {
  try {
    const canvas = store.getCanvas(req.user!.id);
    const drawings = store.listDrawings(req.user!.id);
    res.json({ canvas, drawings });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.post('/api/canvas/preview', requireAuth, (req: AuthedRequest, res) => {
  const parsed = z.object({ previewDataUrl: z.string().max(450_000) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid preview.' });
  store.updateCanvasPreview(req.user!.id, parsed.data.previewDataUrl);
  res.json({ ok: true });
});

app.post('/api/drawings', requireAuth, (req: AuthedRequest, res) => {
  const parsed = z.object({
    title: z.string().trim().max(60).default('Shared Sketch'),
    previewDataUrl: z.string().max(900_000),
    alsoSaveMemory: z.boolean().optional(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid drawing payload.' });
  try {
    const drawing = store.saveDrawing(req.user!.id, parsed.data);
    broadcastToUsers(getMemberIdsForUser(req.user!.id), { type: 'drawing:saved', drawing });
    res.status(201).json({ drawing });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.patch('/api/drawings/:id/favourite', requireAuth, (req: AuthedRequest, res) => {
  const drawing = store.toggleDrawingFavourite(req.user!.id, req.params.id);
  if (!drawing) return res.status(404).json({ error: 'Drawing not found.' });
  res.json({ drawing });
});

app.post('/api/drawings/:id/restore', requireAuth, (req: AuthedRequest, res) => {
  try {
    const canvas = store.restoreDrawing(req.user!.id, req.params.id);
    broadcastToUsers(getMemberIdsForUser(req.user!.id), { type: 'canvas:full', canvas });
    res.json({ canvas });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.delete('/api/drawings/:id', requireAuth, (req: AuthedRequest, res) => {
  const ok = store.deleteDrawing(req.user!.id, req.params.id);
  if (!ok) return res.status(404).json({ error: 'Drawing not found.' });
  res.json({ ok: true });
});

// ---- MEMORIES, BUCKET LIST, NOTES, DAILY, FAVOURITES ----

app.get('/api/memories', requireAuth, (req: AuthedRequest, res) => {
  res.json({
    memories: store.listMemories(req.user!.id),
    bucketList: store.listBucketItems(req.user!.id),
    notes: store.listNotes(req.user!.id),
  });
});

app.post('/api/memories', requireAuth, (req: AuthedRequest, res) => {
  const parsed = z.object({
    type: z.enum(['answer', 'confession', 'drawing', 'question', 'appreciation', 'challenge', 'bucket', 'note']),
    title: z.string().trim().min(1).max(80),
    content: z.string().max(4000),
    meta: z.string().max(120).optional(),
    imageDataUrl: z.string().max(900_000).optional(),
    encrypted: z.boolean().optional(),
    iv: z.string().max(128).optional(),
    salt: z.string().max(128).optional(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid memory entry.' });
  try {
    const memory = store.addMemory(req.user!.id, parsed.data);
    broadcastToUsers(getMemberIdsForUser(req.user!.id), { type: 'memories:updated' });
    res.status(201).json({ memory });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.patch('/api/memories/:id/favourite', requireAuth, (req: AuthedRequest, res) => {
  const memory = store.toggleMemoryFavourite(req.user!.id, req.params.id);
  if (!memory) return res.status(404).json({ error: 'Memory not found.' });
  res.json({ memory });
});

app.delete('/api/memories/:id', requireAuth, (req: AuthedRequest, res) => {
  const ok = store.deleteMemory(req.user!.id, req.params.id);
  if (!ok) return res.status(404).json({ error: 'Memory not found.' });
  broadcastToUsers(getMemberIdsForUser(req.user!.id), { type: 'memories:updated' });
  res.json({ ok: true });
});

app.post('/api/bucket', requireAuth, (req: AuthedRequest, res) => {
  const parsed = z.object({
    title: z.string().trim().min(1).max(100),
    description: z.string().max(320).optional(),
    photoDataUrl: z.string().max(600_000).optional(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Enter a bucket-list title.' });
  try {
    const item = store.addBucketItem(req.user!.id, parsed.data);
    broadcastToUsers(getMemberIdsForUser(req.user!.id), { type: 'bucket:updated' });
    res.status(201).json({ item });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.patch('/api/bucket/:id', requireAuth, (req: AuthedRequest, res) => {
  const parsed = z.object({
    title: z.string().trim().min(1).max(100).optional(),
    description: z.string().max(320).optional(),
    completed: z.boolean().optional(),
    completedAt: z.string().max(64).optional(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid bucket-list update.' });
  const item = store.updateBucketItem(req.user!.id, req.params.id, parsed.data);
  if (!item) return res.status(404).json({ error: 'Item not found.' });
  broadcastToUsers(getMemberIdsForUser(req.user!.id), { type: 'bucket:updated' });
  res.json({ item });
});

app.delete('/api/bucket/:id', requireAuth, (req: AuthedRequest, res) => {
  const ok = store.deleteBucketItem(req.user!.id, req.params.id);
  if (!ok) return res.status(404).json({ error: 'Item not found.' });
  broadcastToUsers(getMemberIdsForUser(req.user!.id), { type: 'bucket:updated' });
  res.json({ ok: true });
});

app.post('/api/notes', requireAuth, (req: AuthedRequest, res) => {
  const parsed = z.object({
    text: z.string().trim().min(1).max(2000),
    encrypted: z.boolean().optional(),
    iv: z.string().max(128).optional(),
    salt: z.string().max(128).optional(),
    replyToId: z.string().max(64).optional(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Note cannot be empty.' });
  try {
    const note = store.addNote(req.user!.id, parsed.data);
    broadcastToUsers(getMemberIdsForUser(req.user!.id), { type: 'notes:updated', note });
    res.status(201).json({ note });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.patch('/api/notes/:id', requireAuth, (req: AuthedRequest, res) => {
  const parsed = z.object({
    reaction: z.string().max(16).optional(),
    favourite: z.boolean().optional(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid note update.' });
  const note = store.updateNote(req.user!.id, req.params.id, parsed.data);
  if (!note) return res.status(404).json({ error: 'Note not found.' });
  broadcastToUsers(getMemberIdsForUser(req.user!.id), { type: 'notes:updated', note });
  res.json({ note });
});

app.delete('/api/notes/:id', requireAuth, (req: AuthedRequest, res) => {
  const ok = store.deleteNote(req.user!.id, req.params.id);
  if (!ok) return res.status(404).json({ error: 'Note not found.' });
  broadcastToUsers(getMemberIdsForUser(req.user!.id), { type: 'notes:updated' });
  res.json({ ok: true });
});

// ---- QUICK ACTIONS (LOVE YOU / MISS YOU) & ACTIVITY ----

app.get('/api/activity', requireAuth, (req: AuthedRequest, res) => {
  res.json({ activity: store.listActivity(req.user!.id) });
});

app.post('/api/quick-action', requireAuth, (req: AuthedRequest, res) => {
  const parsed = z.object({
    kind: z.enum(['love_you', 'miss_you']),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid quick action.' });
  try {
    const result = store.sendQuickAction(req.user!.id, parsed.data.kind);
    broadcastToUsers(getMemberIdsForUser(req.user!.id), {
      type: 'quick-action:received',
      event: result.event,
    });
    res.status(201).json(result);
  } catch (err) {
    const msg = (err as Error).message;
    const status = msg.startsWith('Please wait') ? 429 : 400;
    res.status(status).json({ error: msg });
  }
});

app.post('/api/favourites/game', requireAuth, (req: AuthedRequest, res) => {
  const parsed = z.object({ gameId: z.string().min(1).max(60) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid game ID.' });
  const favouriteGameIds = store.toggleFavouriteGame(req.user!.id, parsed.data.gameId);
  res.json({ favouriteGameIds });
});

app.post('/api/favourites/question', requireAuth, (req: AuthedRequest, res) => {
  const parsed = z.object({ questionId: z.string().min(1).max(80) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid question ID.' });
  const favouriteQuestionIds = store.toggleFavouriteQuestion(req.user!.id, parsed.data.questionId);
  res.json({ favouriteQuestionIds });
});

app.post('/api/questions/custom', requireAuth, (req: AuthedRequest, res) => {
  const parsed = z.object({
    gameId: z.string().min(1).max(60),
    prompt: z.string().trim().min(3).max(220),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Write a question between 3 and 220 characters.' });
  try {
    const customQuestion = store.addCustomQuestion(req.user!.id, parsed.data.gameId, parsed.data.prompt);
    res.status(201).json({ customQuestion });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.post('/api/daily/answer', requireAuth, (req: AuthedRequest, res) => {
  const parsed = z.object({ text: z.string().trim().min(1).max(600) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Enter your answer first.' });
  try {
    store.submitDailyAnswer(req.user!.id, parsed.data.text);
    const members = getMemberIdsForUser(req.user!.id);
    for (const uid of members) {
      broadcastToUsers([uid], { type: 'daily:updated', daily: store.getDailyState(uid) });
    }
    res.json({ daily: store.getDailyState(req.user!.id) });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.post('/api/daily/challenge/complete', requireAuth, (req: AuthedRequest, res) => {
  try {
    store.completeDailyChallenge(req.user!.id);
    const members = getMemberIdsForUser(req.user!.id);
    for (const uid of members) {
      broadcastToUsers([uid], { type: 'daily:updated', daily: store.getDailyState(uid) });
    }
    res.json({ daily: store.getDailyState(req.user!.id) });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

// ---- DAILY CONNECTION (TASKS, COMPLETIONS, CUSTOM TASKS, STREAKS) ----

app.get('/api/daily/connection', requireAuth, (req: AuthedRequest, res) => {
  res.json({ dailyConnection: store.getDailyConnection(req.user!.id) });
});

app.post('/api/daily/tasks/complete', requireAuth, (req: AuthedRequest, res) => {
  const parsed = z.object({
    taskId: z.string().trim().min(1).max(80),
    note: z.string().max(800).optional(),
    skipped: z.boolean().optional(),
    saveAsMemory: z.boolean().optional(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid daily task submission.' });
  try {
    store.completeDailyTask(req.user!.id, parsed.data);
    const members = getMemberIdsForUser(req.user!.id);
    for (const uid of members) {
      broadcastToUsers([uid], {
        type: 'daily-connection:updated',
        dailyConnection: store.getDailyConnection(uid),
      });
    }
    res.json({ dailyConnection: store.getDailyConnection(req.user!.id) });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.post('/api/daily/tasks/custom', requireAuth, (req: AuthedRequest, res) => {
  const parsed = z.object({
    title: z.string().trim().min(2).max(72),
    prompt: z.string().trim().min(4).max(260),
    category: z.enum(['communication', 'trust', 'appreciation', 'romance', 'fun', 'memories', 'future']),
    mode: z.enum(['individual', 'shared']),
    estimatedMinutes: z.number().int().min(1).max(120).optional(),
    optionalSensitive: z.boolean().optional(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Please complete the task title and description.' });
  try {
    const result = store.addCustomDailyTask(req.user!.id, parsed.data);
    const members = getMemberIdsForUser(req.user!.id);
    for (const uid of members) {
      broadcastToUsers([uid], {
        type: 'daily-connection:updated',
        dailyConnection: store.getDailyConnection(uid),
      });
    }
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.delete('/api/daily/tasks/custom/:id', requireAuth, (req: AuthedRequest, res) => {
  try {
    store.deleteCustomDailyTask(req.user!.id, req.params.id);
    const members = getMemberIdsForUser(req.user!.id);
    for (const uid of members) {
      broadcastToUsers([uid], {
        type: 'daily-connection:updated',
        dailyConnection: store.getDailyConnection(uid),
      });
    }
    res.json({ dailyConnection: store.getDailyConnection(req.user!.id) });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.get('/api/export', requireAuth, (req: AuthedRequest, res) => {
  try {
    res.json(store.exportData(req.user!.id));
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

// HTTP + WebSocket Server
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

function registerSocket(userId: string, ws: WebSocket) {
  let set = socketsByUser.get(userId);
  if (!set) {
    set = new Set();
    socketsByUser.set(userId, set);
  }
  set.add(ws);
  store.setUserOnline(userId, true);
  const rel = store.findRelationshipForUser(userId);
  if (rel) broadcastRelationshipUpdate(rel.id);
}

function unregisterSocket(userId: string, ws: WebSocket) {
  const set = socketsByUser.get(userId);
  if (set) {
    set.delete(ws);
    if (set.size === 0) {
      socketsByUser.delete(userId);
      store.setUserOnline(userId, false);
      const rel = store.findRelationshipForUser(userId);
      if (rel) broadcastRelationshipUpdate(rel.id);
    }
  }
}

const strokePointSchema = z.object({ x: z.number(), y: z.number(), p: z.number().default(0.5) });

wss.on('connection', (ws, req) => {
  let userId: string | null = null;
  const cookies = parseCookies(req.headers.cookie);
  const initialProfile = store.getProfileByToken(cookies[COOKIE_NAME]);
  if (initialProfile) {
    userId = initialProfile.id;
    registerSocket(userId, ws);
    sendJson(ws, { type: 'connected', userId });
  }

  ws.on('message', (raw) => {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(String(raw)) as Record<string, unknown>;
    } catch {
      return;
    }

    if (msg.type === 'auth' && typeof msg.token === 'string') {
      const p = store.getProfileByToken(msg.token);
      if (!p) {
        sendJson(ws, { type: 'auth:error', error: 'Invalid session token.' });
        return;
      }
      if (userId && userId !== p.id) unregisterSocket(userId, ws);
      userId = p.id;
      registerSocket(userId, ws);
      sendJson(ws, { type: 'connected', userId });
      return;
    }

    if (!userId) return;

    if (msg.type === 'ping') {
      sendJson(ws, { type: 'pong', ts: Date.now() });
      return;
    }

    if (msg.type === 'presence:activity') {
      const act = msg.activity === 'drawing' || msg.activity === 'playing' ? msg.activity : 'idle';
      store.setUserActivity(userId, act);
      const rel = store.findRelationshipForUser(userId);
      if (rel) broadcastRelationshipUpdate(rel.id);
      return;
    }

    if (msg.type === 'cursor:move') {
      const x = Number(msg.x);
      const y = Number(msg.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      try {
        const members = getMemberIdsForUser(userId);
        const p = store.getDashboard(userId).profile;
        broadcastToUsers(
          members,
          { type: 'cursor:move', userId, displayName: p.displayName, x, y, drawing: !!msg.drawing },
          userId,
        );
      } catch {
        // Ignore if user session was removed mid-connection
      }
      return;
    }

    if (msg.type === 'stroke:start') {
      const parsed = z.object({
        id: z.string().min(1).max(64),
        tool: z.enum(['pencil', 'marker', 'eraser', 'text']),
        color: z.string().max(32),
        size: z.number().min(1).max(48),
        points: z.array(strokePointSchema).max(200),
        text: z.string().max(120).optional(),
        x: z.number().optional(),
        y: z.number().optional(),
      }).safeParse(msg.stroke);
      if (!parsed.success) return;
      try {
        const { stroke } = store.addOrUpdateStroke(userId, parsed.data);
        const members = getMemberIdsForUser(userId);
        broadcastToUsers(members, { type: 'stroke:created', stroke }, userId);
      } catch {
        // Ignore unauthorized
      }
      return;
    }

    if (msg.type === 'stroke:points') {
      const parsed = z.object({
        strokeId: z.string().min(1).max(64),
        points: z.array(strokePointSchema).min(1).max(120),
      }).safeParse(msg);
      if (!parsed.success) return;
      const relId = store.appendStrokePoints(userId, parsed.data.strokeId, parsed.data.points);
      if (relId) {
        broadcastToUsers(
          getMemberIdsForUser(userId),
          { type: 'stroke:points', strokeId: parsed.data.strokeId, points: parsed.data.points, authorId: userId },
          userId,
        );
      }
      return;
    }

    if (msg.type === 'stroke:undo') {
      try {
        const { strokeId } = store.undoLastStroke(userId);
        if (strokeId) {
          broadcastToUsers(getMemberIdsForUser(userId), { type: 'stroke:removed', strokeId });
        }
      } catch {
        // Ignore
      }
      return;
    }

    if (msg.type === 'stroke:redo') {
      try {
        const { stroke } = store.redoLastStroke(userId);
        if (stroke) {
          broadcastToUsers(getMemberIdsForUser(userId), { type: 'stroke:created', stroke });
        }
      } catch {
        // Ignore
      }
      return;
    }

    if (msg.type === 'canvas:clear') {
      try {
        store.clearCanvas(userId);
        broadcastToUsers(getMemberIdsForUser(userId), { type: 'canvas:cleared' });
      } catch {
        // Ignore
      }
      return;
    }
  });

  ws.on('close', () => {
    if (userId) unregisterSocket(userId, ws);
  });
});

async function start() {
  const isProd =
    process.env.NODE_ENV === 'production' ||
    (process.env.npm_lifecycle_event === 'start' && fs.existsSync(path.resolve(process.cwd(), 'dist', 'index.html')));

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const enableHmr = process.env.ENABLE_HMR === 'true' && process.env.DISABLE_HMR !== 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: enableHmr ? { server, path: '/__vite_hmr' } : false,
        hmr: enableHmr ? { server, path: '/__vite_hmr' } : false,
        watch: enableHmr ? {} : null,
      },
      appType: 'spa',
    });
    if (!enableHmr) {
      app.get('/@vite/client', async (_req, res, next) => {
        try {
          const result = await vite.transformRequest('/@vite/client');
          if (!result) return next();
          const code = result.code
            .replace(
              'transport.connect(createHMRHandler(handleMessage));',
              '/* Vite HMR WebSocket disabled in this environment */',
            )
            .replace(
              'else throw new SendBeforeConnectError("send was called before connect");',
              'else return;',
            );
          res.type('application/javascript').setHeader('Cache-Control', 'no-store');
          res.send(code);
        } catch (err) {
          next(err);
        }
      });
    }
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        return res.status(404).json({ error: 'Not found.' });
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`UsTwo server running on http://localhost:${PORT}`);
  });
}

process.on('SIGINT', () => {
  store.flush();
  process.exit(0);
});
process.on('SIGTERM', () => {
  store.flush();
  process.exit(0);
});

start().catch((err) => {
  console.error('Failed to start UsTwo server:', err);
  process.exit(1);
});
