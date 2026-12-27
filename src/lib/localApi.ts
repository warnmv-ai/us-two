import { getDailyChallengeForDate, getDailyQuestionForDate, getGameById } from '../shared/games.ts';
import { CURATED_DAILY_TASKS, getCuratedTasksForDate, RELATIONSHIP_MILESTONES } from '../shared/dailyTasks.ts';
import type {
  ActivityEvent,
  AnswerPayload,
  AvatarId,
  BucketListItem,
  CustomDailyTask,
  CustomQuestion,
  DailyConnectionOverview,
  DailyHistoryEntry,
  DailyState,
  DailyTaskCategory,
  DailyTaskCompletionView,
  DailyTaskMode,
  DailyTaskView,
  DrawStroke,
  MemoryItem,
  PrivateNote,
  Profile,
  QuickActionKind,
  RelationshipDashboard,
  RelationshipSummary,
  RoomView,
  SavedDrawing,
  ThemeMode,
} from '../shared/types.ts';

import fallbackFirebaseConfig from '../../firebase-applet-config.json';

const STORE_KEY = 'ustwo_local_store_v1';
const SESSION_KEY = 'ustwo_local_session_v1';

interface LocalProfile extends Profile {
  tokenHash: string;
  recoveryCodeHash?: string;
  passwordHash?: string;
  passwordSalt?: string;
  googleUid?: string;
}

interface LocalMember {
  userId: string;
  confirmed: boolean;
  joinedAt: string;
  lastActiveAt: string;
  activity: 'idle' | 'drawing' | 'playing';
}

interface LocalInvite {
  codeHash: string;
  tokenHash: string;
  createdAt: string;
  expiresAt: string;
  usedAt?: string;
}

interface LocalRelationship {
  id: string;
  name: string;
  createdAt: string;
  members: LocalMember[];
  invitations: LocalInvite[];
}

interface LocalTaskCompletion {
  id: string;
  dateKey: string;
  taskId: string;
  taskTitle: string;
  category: DailyTaskCategory;
  mode: DailyTaskMode;
  userId: string;
  displayName: string;
  note?: string;
  skipped?: boolean;
  completedAt: string;
}

interface LocalDailyEntry {
  dateKey: string;
  answers: Record<string, { text: string; submittedAt: string }>;
  challengeCompletedBy: string[];
}

interface LocalCanvas {
  strokes: DrawStroke[];
  updatedAt: string;
  updatedByName: string;
  previewDataUrl?: string;
}

interface LocalSchema {
  profiles: Record<string, LocalProfile>;
  relationships: Record<string, LocalRelationship>;
  rooms: Record<string, RoomView>;
  canvases: Record<string, LocalCanvas>;
  drawings: Record<string, SavedDrawing[]>;
  memories: Record<string, MemoryItem[]>;
  bucketList: Record<string, BucketListItem[]>;
  notes: Record<string, PrivateNote[]>;
  customQuestions: Record<string, CustomQuestion[]>;
  favouriteGames: Record<string, string[]>;
  favouriteQuestions: Record<string, string[]>;
  dailyEntries: Record<string, Record<string, LocalDailyEntry>>;
  activityEvents: Record<string, ActivityEvent[]>;
  customDailyTasks: Record<string, CustomDailyTask[]>;
  taskCompletions: Record<string, LocalTaskCompletion[]>;
}

const cooldowns = new Map<string, number>();

function emptyStore(): LocalSchema {
  return {
    profiles: {},
    relationships: {},
    rooms: {},
    canvases: {},
    drawings: {},
    memories: {},
    bucketList: {},
    notes: {},
    customQuestions: {},
    favouriteGames: {},
    favouriteQuestions: {},
    dailyEntries: {},
    activityEvents: {},
    customDailyTasks: {},
    taskCompletions: {},
  };
}

function loadStore(): LocalSchema {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return emptyStore();
    return { ...emptyStore(), ...(JSON.parse(raw) as Partial<LocalSchema>) };
  } catch {
    return emptyStore();
  }
}

function saveStore(db: LocalSchema) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(db));
  } catch {
    // Quota exceeded or storage blocked
  }
}

function getLocalSessionToken(): string | null {
  try {
    return localStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}

function setLocalSessionToken(token: string | null) {
  try {
    if (token) localStorage.setItem(SESSION_KEY, token);
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    // Storage blocked
  }
}

function randomHex(bytes = 16): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

function randomCode(len: number, prefix = ''): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const arr = new Uint8Array(len);
  crypto.getRandomValues(arr);
  let out = '';
  for (let i = 0; i < len; i++) out += chars[arr[i] % chars.length];
  return prefix ? `${prefix}-${out.slice(0, 4)}-${out.slice(4)}` : out;
}

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function makeId(): string {
  return typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : randomHex(16);
}

async function sha256Hex(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function hashPassword(password: string, saltHex: string): Promise<string> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const saltBytes = new Uint8Array((saltHex.match(/.{2}/g) ?? []).map((h) => parseInt(h, 16)));
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: saltBytes, iterations: 100_000 },
    baseKey,
    256,
  );
  return Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, '0')).join('');
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function toPublicProfile(p: LocalProfile): Profile {
  return {
    id: p.id,
    displayName: p.displayName,
    email: p.email,
    avatarId: p.avatarId,
    createdAt: p.createdAt,
    soundEnabled: p.soundEnabled,
    notificationsEnabled: p.notificationsEnabled,
    drawingAlertsEnabled: p.drawingAlertsEnabled,
    loveYouAlertsEnabled: p.loveYouAlertsEnabled ?? true,
    missYouAlertsEnabled: p.missYouAlertsEnabled ?? true,
    hapticsEnabled: p.hapticsEnabled ?? true,
    widgetShowPreviewOnLock: p.widgetShowPreviewOnLock ?? false,
    widgetShowPartnerNameOnLock: p.widgetShowPartnerNameOnLock ?? false,
    dailyTaskRemindersEnabled: p.dailyTaskRemindersEnabled ?? true,
    dailyTaskReminderTime: p.dailyTaskReminderTime ?? '20:00',
    googleLinkedEmail: p.googleLinkedEmail,
    theme: p.theme,
  };
}

function findRelForUser(db: LocalSchema, userId: string): LocalRelationship | null {
  for (const r of Object.values(db.relationships)) {
    if (r.members.some((m) => m.userId === userId)) return r;
  }
  return null;
}

function buildRelSummary(db: LocalSchema, userId: string): RelationshipSummary | null {
  const rel = findRelForUser(db, userId);
  if (!rel) return null;
  const members = rel.members.map((m) => {
    const p = db.profiles[m.userId];
    return {
      id: m.userId,
      displayName: p?.displayName ?? 'Partner',
      avatarId: p?.avatarId ?? 'rose-pebble',
      online: m.userId === userId,
      lastActiveAt: m.lastActiveAt,
      activity: m.activity,
      confirmed: m.confirmed,
    };
  });
  const me = rel.members.find((m) => m.userId === userId);
  const pendingInv = rel.invitations.find((inv) => !inv.usedAt && Date.parse(inv.expiresAt) > Date.now());
  return {
    id: rel.id,
    name: rel.name,
    createdAt: rel.createdAt,
    members,
    paired: rel.members.length === 2 && rel.members.every((m) => m.confirmed),
    myConfirmed: Boolean(me?.confirmed),
    hasPendingInvite: Boolean(pendingInv),
    inviteExpiresAt: pendingInv?.expiresAt,
  };
}

function buildDailyState(db: LocalSchema, userId: string): DailyState | null {
  const rel = findRelForUser(db, userId);
  if (!rel) return null;
  const dateKey = todayKey();
  const entry = db.dailyEntries[rel.id]?.[dateKey];
  const partner = rel.members.find((m) => m.userId !== userId);
  const myAnswer = entry?.answers[userId]?.text;
  const partnerAnswer = partner ? entry?.answers[partner.userId]?.text : undefined;
  const revealed = Boolean(myAnswer && (partner ? partnerAnswer : true));
  const challenge = getDailyChallengeForDate(dateKey);
  return {
    dateKey,
    question: getDailyQuestionForDate(dateKey),
    myAnswer,
    partnerSubmitted: Boolean(partnerAnswer),
    partnerAnswer: revealed ? partnerAnswer : undefined,
    revealed,
    challenge: {
      ...challenge,
      completedByMe: Boolean(entry?.challengeCompletedBy.includes(userId)),
      completedByPartner: Boolean(partner && entry?.challengeCompletedBy.includes(partner.userId)),
    },
  };
}

function buildDailyConnection(db: LocalSchema, userId: string): DailyConnectionOverview | null {
  const rel = findRelForUser(db, userId);
  if (!rel) return null;
  const dateKey = todayKey();
  const customTasks = db.customDailyTasks[rel.id] ?? [];
  const allComps = db.taskCompletions[rel.id] ?? [];
  const curated = getCuratedTasksForDate(dateKey);

  const combined: Array<{
    id: string;
    title: string;
    prompt: string;
    category: DailyTaskCategory;
    mode: DailyTaskMode;
    estimatedMinutes: number;
    isCustom: boolean;
    createdBy?: string;
    optionalSensitive?: boolean;
    suggestedAction?: DailyTaskView['suggestedAction'];
  }> = [
    ...curated.map((c) => ({ ...c, isCustom: false })),
    ...customTasks.map((c) => ({
      id: c.id,
      title: c.title,
      prompt: c.prompt,
      category: c.category,
      mode: c.mode,
      estimatedMinutes: c.estimatedMinutes,
      isCustom: true,
      createdBy: c.createdBy,
      optionalSensitive: c.optionalSensitive,
    })),
  ];

  const tasks: DailyTaskView[] = combined.map((t) => {
    const taskComps = allComps.filter((c) => c.dateKey === dateKey && c.taskId === t.id);
    const mine = taskComps.find((c) => c.userId === userId);
    const partnerComp = taskComps.find((c) => c.userId !== userId && !c.skipped);
    const completions: DailyTaskCompletionView[] = taskComps.map((c) => ({
      userId: c.userId,
      displayName: c.displayName,
      completedAt: c.completedAt,
      note: c.note,
      skipped: c.skipped,
    }));
    const completedByMe = Boolean(mine && !mine.skipped);
    const completedByPartner = Boolean(partnerComp);
    const skippedByMe = Boolean(mine?.skipped);
    return {
      id: t.id,
      dateKey,
      title: t.title,
      prompt: t.prompt,
      category: t.category,
      mode: t.mode,
      estimatedMinutes: t.estimatedMinutes,
      isCustom: t.isCustom,
      createdBy: t.createdBy,
      optionalSensitive: t.optionalSensitive,
      suggestedAction: t.suggestedAction,
      completedByMe,
      completedByPartner,
      skippedByMe,
      isDone: completedByMe || skippedByMe,
      completions,
    };
  });

  const nonSkipped = allComps.filter((c) => !c.skipped);
  const activeDates = Array.from(new Set(nonSkipped.map((c) => c.dateKey))).sort();
  let currentStreak = 0;
  let longestStreak = 0;
  let run = 0;
  let prevMs: number | null = null;
  for (const d of activeDates) {
    const ms = Date.parse(`${d}T00:00:00Z`);
    if (prevMs !== null && ms - prevMs === 86_400_000) run += 1;
    else run = 1;
    if (run > longestStreak) longestStreak = run;
    prevMs = ms;
  }
  if (activeDates.length > 0) {
    const last = activeDates[activeDates.length - 1];
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    if (last === dateKey || last === yesterday) currentStreak = run;
  }

  const completedCount = tasks.filter((t) => t.completedByMe).length;
  const totalCount = Math.max(1, tasks.length);
  const history: DailyHistoryEntry[] = nonSkipped
    .slice()
    .sort((a, b) => Date.parse(b.completedAt) - Date.parse(a.completedAt))
    .slice(0, 30)
    .map((c) => ({
      dateKey: c.dateKey,
      taskId: c.taskId,
      title: c.taskTitle,
      category: c.category,
      mode: c.mode,
      completedByName: c.displayName,
      note: c.note,
      completedAt: c.completedAt,
    }));

  return {
    dateKey,
    tasks,
    customTasks,
    progress: {
      completedCount,
      totalCount: tasks.length,
      percent: Math.round((completedCount / totalCount) * 100),
    },
    streaks: {
      currentStreak,
      longestStreak,
      totalCompletedActivities: nonSkipped.length,
      activeDays: activeDates.length,
      lastCompletedDate: activeDates[activeDates.length - 1],
      milestones: RELATIONSHIP_MILESTONES.map((m) => {
        const current = m.kind === 'streak' ? longestStreak : nonSkipped.length;
        return {
          ...m,
          unlocked: current >= m.target,
          progress: Math.min(m.target, current),
        };
      }),
    },
    history,
  };
}

function buildDashboard(db: LocalSchema, userId: string): RelationshipDashboard {
  const p = db.profiles[userId];
  if (!p) throw new Error('Account not found.');
  const rel = findRelForUser(db, userId);
  const relId = rel?.id;
  const rooms = relId
    ? Object.values(db.rooms)
        .filter((r) => r.relationshipId === relId)
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    : [];
  const activeRoom = rooms.find((r) => r.state !== 'completed') ?? null;
  const canvas = relId ? db.canvases[relId] : undefined;
  const drawings = relId ? db.drawings[relId] ?? [] : [];
  const memories = relId ? db.memories[relId] ?? [] : [];
  const bucket = relId ? db.bucketList[relId] ?? [] : [];
  const notes = relId ? db.notes[relId] ?? [] : [];

  return {
    profile: toPublicProfile(p),
    relationship: buildRelSummary(db, userId),
    activeRoom,
    recentRooms: rooms.slice(0, 8).map((r) => ({
      id: r.id,
      code: r.code,
      gameId: r.gameId,
      state: r.state,
      updatedAt: r.updatedAt,
      scores: r.scores,
    })),
    favouriteGameIds: relId ? db.favouriteGames[relId] ?? [] : [],
    favouriteQuestionIds: relId ? db.favouriteQuestions[relId] ?? [] : [],
    customQuestions: relId ? db.customQuestions[relId] ?? [] : [],
    daily: buildDailyState(db, userId),
    latestDrawing: canvas
      ? {
          title: 'Our Little Space',
          updatedAt: canvas.updatedAt,
          updatedByName: canvas.updatedByName,
          previewDataUrl: canvas.previewDataUrl,
          strokeCount: canvas.strokes.length,
        }
      : null,
    counts: {
      memories: memories.length,
      drawings: drawings.length,
      bucketItems: bucket.length,
      bucketDone: bucket.filter((b) => b.completed).length,
      notes: notes.length,
      gamesPlayed: rooms.filter((r) => r.state === 'completed').length,
    },
    recentActivity: relId ? (db.activityEvents[relId] ?? []).slice(0, 50) : [],
    dailyConnection: buildDailyConnection(db, userId),
  };
}

async function getAuthedProfile(db: LocalSchema, token: string | null): Promise<LocalProfile | null> {
  const effective = token || getLocalSessionToken();
  if (!effective || effective.length < 16) return null;
  const hash = await sha256Hex(effective);
  for (const p of Object.values(db.profiles)) {
    if (constantTimeEqual(p.tokenHash, hash)) return p;
  }
  return null;
}

function parseBody(init: RequestInit): Record<string, unknown> {
  if (!init.body || typeof init.body !== 'string') return {};
  try {
    return JSON.parse(init.body) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function requireProfile(p: LocalProfile | null): LocalProfile {
  if (!p) throw new Error('Authentication required.');
  return p;
}

const VALID_AVATARS: readonly AvatarId[] = [
  'rose-pebble',
  'pearl-moon',
  'burgundy-glass',
  'ivory-arch',
  'blush-aura',
  'obsidian-halo',
];

function normalizeAvatarId(input: unknown): AvatarId {
  const s = String(input ?? '');
  return (VALID_AVATARS.includes(s as AvatarId) ? s : 'rose-pebble') as AvatarId;
}

function requireRel(db: LocalSchema, userId: string): LocalRelationship {
  const rel = findRelForUser(db, userId);
  if (!rel) throw new Error('Create or join a private space first.');
  return rel;
}

export async function handleLocalApiRequest<T>(
  rawPath: string,
  init: RequestInit = {},
  memoryToken: string | null = null,
): Promise<T> {
  const method = (init.method || 'GET').toUpperCase();
  const path = rawPath.split('?')[0];
  const body = parseBody(init);
  const db = loadStore();

  // ---- Health & Auth ----
  if (path === '/api/health' && method === 'GET') {
    return { ok: true, name: 'UsTwo' } as T;
  }

  if (path === '/api/me' && method === 'GET') {
    const profile = await getAuthedProfile(db, memoryToken);
    if (!profile) return { authenticated: false, dashboard: null } as T;
    return { authenticated: true, dashboard: buildDashboard(db, profile.id) } as T;
  }

  if (path === '/api/auth/signup' && method === 'POST') {
    const displayName = String(body.displayName ?? '').trim().slice(0, 32);
    const email = String(body.email ?? '').trim().toLowerCase();
    const password = String(body.password ?? '');
    const avatarId = normalizeAvatarId(body.avatarId);
    if (!displayName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8) {
      throw new Error('Enter your name, a valid email, and a password (8+ characters).');
    }
    const duplicate = Object.values(db.profiles).find((p) => p.email?.toLowerCase() === email);
    if (duplicate) {
      throw new Error('An account with this email already exists. Log in instead.');
    }
    const id = makeId();
    const sessionToken = randomHex(24);
    const passwordSalt = randomHex(16);
    const passwordHash = await hashPassword(password, passwordSalt);
    const tokenHash = await sha256Hex(sessionToken);
    const stored: LocalProfile = {
      id,
      displayName,
      email,
      avatarId,
      createdAt: new Date().toISOString(),
      soundEnabled: true,
      notificationsEnabled: true,
      drawingAlertsEnabled: true,
      loveYouAlertsEnabled: true,
      missYouAlertsEnabled: true,
      hapticsEnabled: true,
      widgetShowPreviewOnLock: false,
      widgetShowPartnerNameOnLock: false,
      dailyTaskRemindersEnabled: true,
      dailyTaskReminderTime: '20:00',
      theme: 'dark',
      tokenHash,
      passwordSalt,
      passwordHash,
    };
    db.profiles[id] = stored;
    saveStore(db);
    setLocalSessionToken(sessionToken);
    return { profile: toPublicProfile(stored), sessionToken, dashboard: buildDashboard(db, id) } as T;
  }

  if (path === '/api/auth/login' && method === 'POST') {
    const email = String(body.email ?? '').trim().toLowerCase();
    const password = String(body.password ?? '');
    const found = Object.values(db.profiles).find((p) => p.email?.toLowerCase() === email);
    if (!found || !found.passwordHash || !found.passwordSalt) {
      throw new Error('Invalid email or password.');
    }
    const candidate = await hashPassword(password, found.passwordSalt);
    if (!constantTimeEqual(found.passwordHash, candidate)) {
      throw new Error('Invalid email or password.');
    }
    const sessionToken = randomHex(24);
    found.tokenHash = await sha256Hex(sessionToken);
    saveStore(db);
    setLocalSessionToken(sessionToken);
    return { profile: toPublicProfile(found), sessionToken, dashboard: buildDashboard(db, found.id) } as T;
  }

  if (path === '/api/auth/google' && method === 'POST') {
    const idToken = String(body.idToken ?? '').trim();
    const avatarId = normalizeAvatarId(body.avatarId);
    if (idToken.length < 20) {
      throw new Error('Invalid Google sign-in token.');
    }
    const envObj =
      typeof import.meta !== 'undefined' && import.meta.env
        ? (import.meta.env as Record<string, string | undefined>)
        : {};
    const apiKey = (envObj.VITE_FIREBASE_API_KEY || fallbackFirebaseConfig.apiKey || '').trim();
    if (!apiKey) {
      throw new Error('Firebase configuration is missing.');
    }
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      },
    );
    if (!resp.ok) {
      throw new Error('Could not verify your Google account. Please try again.');
    }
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
    const isGoogle = (user?.providerUserInfo ?? []).some((p) => p.providerId === 'google.com');
    if (!user?.localId || !user.email || !isGoogle || user.emailVerified === false) {
      throw new Error('Could not verify your Google account. Please try again.');
    }
    const email = user.email.trim().toLowerCase();
    const uid = user.localId.trim();
    const existing = Object.values(db.profiles).find(
      (p) =>
        p.googleUid === uid ||
        (p.googleLinkedEmail && p.googleLinkedEmail.toLowerCase() === email) ||
        (p.email && p.email.toLowerCase() === email),
    );
    const sessionToken = randomHex(24);
    if (existing) {
      existing.googleUid = uid;
      existing.googleLinkedEmail = email;
      if (!existing.email) existing.email = email;
      existing.tokenHash = await sha256Hex(sessionToken);
      saveStore(db);
      setLocalSessionToken(sessionToken);
      return {
        profile: toPublicProfile(existing),
        sessionToken,
        isNewUser: false,
        dashboard: buildDashboard(db, existing.id),
      } as T;
    }
    const fallbackName = email.split('@')[0]?.replace(/[._-]+/g, ' ').trim() || 'Partner';
    const displayName = (user.displayName?.trim() || fallbackName).slice(0, 32);
    const id = makeId();
    const stored: LocalProfile = {
      id,
      displayName,
      email,
      googleLinkedEmail: email,
      googleUid: uid,
      avatarId,
      createdAt: new Date().toISOString(),
      soundEnabled: true,
      notificationsEnabled: true,
      drawingAlertsEnabled: true,
      loveYouAlertsEnabled: true,
      missYouAlertsEnabled: true,
      hapticsEnabled: true,
      widgetShowPreviewOnLock: false,
      widgetShowPartnerNameOnLock: false,
      dailyTaskRemindersEnabled: true,
      dailyTaskReminderTime: '20:00',
      theme: 'dark',
      tokenHash: await sha256Hex(sessionToken),
    };
    db.profiles[id] = stored;
    saveStore(db);
    setLocalSessionToken(sessionToken);
    return {
      profile: toPublicProfile(stored),
      sessionToken,
      isNewUser: true,
      dashboard: buildDashboard(db, id),
    } as T;
  }

  if (path === '/api/auth/anonymous' && method === 'POST') {
    const displayName = String(body.displayName ?? '').trim().slice(0, 32);
    const avatarId = normalizeAvatarId(body.avatarId);
    if (!displayName) {
      throw new Error('Please choose a display name (1–32 characters).');
    }
    const id = makeId();
    const sessionToken = randomHex(24);
    const recoveryCode = `USTWO-${randomHex(6).toUpperCase()}`;
    const stored: LocalProfile = {
      id,
      displayName,
      avatarId,
      createdAt: new Date().toISOString(),
      soundEnabled: true,
      notificationsEnabled: true,
      drawingAlertsEnabled: true,
      loveYouAlertsEnabled: true,
      missYouAlertsEnabled: true,
      hapticsEnabled: true,
      widgetShowPreviewOnLock: false,
      widgetShowPartnerNameOnLock: false,
      dailyTaskRemindersEnabled: true,
      dailyTaskReminderTime: '20:00',
      theme: 'dark',
      tokenHash: await sha256Hex(sessionToken),
      recoveryCodeHash: await sha256Hex(recoveryCode),
    };
    db.profiles[id] = stored;
    saveStore(db);
    setLocalSessionToken(sessionToken);
    return {
      profile: toPublicProfile(stored),
      sessionToken,
      recoveryCode,
      dashboard: buildDashboard(db, id),
    } as T;
  }

  if (path === '/api/auth/recover' && method === 'POST') {
    const code = String(body.recoveryCode ?? '').trim().toUpperCase();
    if (code.length < 8) throw new Error('Enter a valid recovery code.');
    const hash = await sha256Hex(code);
    const found = Object.values(db.profiles).find((p) => p.recoveryCodeHash && constantTimeEqual(p.recoveryCodeHash, hash));
    if (!found) throw new Error('Recovery code not recognized.');
    const sessionToken = randomHex(24);
    found.tokenHash = await sha256Hex(sessionToken);
    saveStore(db);
    setLocalSessionToken(sessionToken);
    return { profile: toPublicProfile(found), sessionToken, dashboard: buildDashboard(db, found.id) } as T;
  }

  // Protected routes
  const profile = requireProfile(await getAuthedProfile(db, memoryToken));

  if (path === '/api/auth/logout' && method === 'POST') {
    profile.tokenHash = await sha256Hex(randomHex(24));
    saveStore(db);
    setLocalSessionToken(null);
    return { ok: true } as T;
  }

  if (path === '/api/profile' && method === 'PATCH') {
    if (typeof body.displayName === 'string' && body.displayName.trim()) {
      profile.displayName = body.displayName.trim().slice(0, 32);
    }
    if (typeof body.avatarId === 'string') profile.avatarId = normalizeAvatarId(body.avatarId);
    if (typeof body.soundEnabled === 'boolean') profile.soundEnabled = body.soundEnabled;
    if (typeof body.notificationsEnabled === 'boolean') profile.notificationsEnabled = body.notificationsEnabled;
    if (typeof body.drawingAlertsEnabled === 'boolean') profile.drawingAlertsEnabled = body.drawingAlertsEnabled;
    if (typeof body.loveYouAlertsEnabled === 'boolean') profile.loveYouAlertsEnabled = body.loveYouAlertsEnabled;
    if (typeof body.missYouAlertsEnabled === 'boolean') profile.missYouAlertsEnabled = body.missYouAlertsEnabled;
    if (typeof body.hapticsEnabled === 'boolean') profile.hapticsEnabled = body.hapticsEnabled;
    if (typeof body.widgetShowPreviewOnLock === 'boolean') profile.widgetShowPreviewOnLock = body.widgetShowPreviewOnLock;
    if (typeof body.widgetShowPartnerNameOnLock === 'boolean') profile.widgetShowPartnerNameOnLock = body.widgetShowPartnerNameOnLock;
    if (typeof body.dailyTaskRemindersEnabled === 'boolean') profile.dailyTaskRemindersEnabled = body.dailyTaskRemindersEnabled;
    if (typeof body.dailyTaskReminderTime === 'string') profile.dailyTaskReminderTime = body.dailyTaskReminderTime;
    if (typeof body.googleLinkedEmail === 'string') {
      profile.googleLinkedEmail = body.googleLinkedEmail.trim() || undefined;
    }
    if (body.theme === 'dark' || body.theme === 'light') profile.theme = body.theme as ThemeMode;
    saveStore(db);
    return { profile: toPublicProfile(profile), dashboard: buildDashboard(db, profile.id) } as T;
  }

  if (path === '/api/profile' && method === 'DELETE') {
    const rel = findRelForUser(db, profile.id);
    if (rel) {
      rel.members = rel.members.filter((m) => m.userId !== profile.id);
      if (rel.members.length === 0) delete db.relationships[rel.id];
    }
    delete db.profiles[profile.id];
    saveStore(db);
    setLocalSessionToken(null);
    return { ok: true } as T;
  }

  // ---- Relationships ----
  if (path === '/api/relationships' && method === 'POST') {
    if (findRelForUser(db, profile.id)) throw new Error('You already belong to a space.');
    const inviteCode = randomCode(8, 'US2');
    const inviteToken = randomHex(20);
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const relId = makeId();
    db.relationships[relId] = {
      id: relId,
      name: String(body.name ?? 'Our Private Space').trim().slice(0, 40) || 'Our Private Space',
      createdAt: new Date().toISOString(),
      members: [{ userId: profile.id, confirmed: true, joinedAt: new Date().toISOString(), lastActiveAt: new Date().toISOString(), activity: 'idle' }],
      invitations: [{ codeHash: await sha256Hex(inviteCode), tokenHash: await sha256Hex(inviteToken), createdAt: new Date().toISOString(), expiresAt }],
    };
    saveStore(db);
    return { relationship: buildRelSummary(db, profile.id), inviteCode, inviteToken, expiresAt, dashboard: buildDashboard(db, profile.id) } as T;
  }

  if (path === '/api/relationships/invite/regenerate' && method === 'POST') {
    const rel = requireRel(db, profile.id);
    if (rel.members.length >= 2) throw new Error('This space already has two partners.');
    const inviteCode = randomCode(8, 'US2');
    const inviteToken = randomHex(20);
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    rel.invitations = [{ codeHash: await sha256Hex(inviteCode), tokenHash: await sha256Hex(inviteToken), createdAt: new Date().toISOString(), expiresAt }];
    saveStore(db);
    return { inviteCode, inviteToken, expiresAt, dashboard: buildDashboard(db, profile.id) } as T;
  }

  if (path === '/api/relationships/join' && method === 'POST') {
    if (findRelForUser(db, profile.id)) throw new Error('You already belong to a space.');
    const code = String(body.code ?? '').trim().toUpperCase();
    const token = String(body.token ?? '').trim();
    const codeHash = code ? await sha256Hex(code) : '';
    const tokenHash = token ? await sha256Hex(token) : '';
    let matched: LocalRelationship | null = null;
    for (const r of Object.values(db.relationships)) {
      const inv = r.invitations.find(
        (i) => !i.usedAt && Date.parse(i.expiresAt) > Date.now() && ((codeHash && constantTimeEqual(i.codeHash, codeHash)) || (tokenHash && constantTimeEqual(i.tokenHash, tokenHash))),
      );
      if (inv && r.members.length < 2) {
        inv.usedAt = new Date().toISOString();
        matched = r;
        break;
      }
    }
    if (!matched) throw new Error('Invite code not found on this device. Connect Firebase to pair across devices.');
    matched.members.push({ userId: profile.id, confirmed: false, joinedAt: new Date().toISOString(), lastActiveAt: new Date().toISOString(), activity: 'idle' });
    saveStore(db);
    return { relationship: buildRelSummary(db, profile.id), dashboard: buildDashboard(db, profile.id) } as T;
  }

  if (path === '/api/relationships/confirm' && method === 'POST') {
    const rel = requireRel(db, profile.id);
    const me = rel.members.find((m) => m.userId === profile.id);
    if (me) me.confirmed = true;
    saveStore(db);
    return { relationship: buildRelSummary(db, profile.id), dashboard: buildDashboard(db, profile.id) } as T;
  }

  if (path === '/api/relationships/leave' && method === 'POST') {
    const rel = findRelForUser(db, profile.id);
    if (rel) {
      rel.members = rel.members.filter((m) => m.userId !== profile.id);
      if (rel.members.length === 0) delete db.relationships[rel.id];
      saveStore(db);
    }
    return { dashboard: buildDashboard(db, profile.id) } as T;
  }

  if (path === '/api/relationships' && method === 'DELETE') {
    const rel = findRelForUser(db, profile.id);
    if (rel) {
      delete db.relationships[rel.id];
      delete db.canvases[rel.id];
      delete db.drawings[rel.id];
      delete db.memories[rel.id];
      delete db.bucketList[rel.id];
      delete db.notes[rel.id];
      delete db.activityEvents[rel.id];
      delete db.customDailyTasks[rel.id];
      delete db.taskCompletions[rel.id];
      delete db.dailyEntries[rel.id];
      for (const [rid, r] of Object.entries(db.rooms)) {
        if (r.relationshipId === rel.id) delete db.rooms[rid];
      }
      saveStore(db);
    }
    return { dashboard: buildDashboard(db, profile.id) } as T;
  }

  // ---- Rooms ----
  if (path === '/api/rooms' && method === 'POST') {
    const rel = requireRel(db, profile.id);
    const game = getGameById(String(body.gameId ?? ''));
    if (!game) throw new Error('Game not found.');
    const totalRounds = Math.min(10, Math.max(1, Number(body.totalRounds ?? game.roundsDefault)));
    const rounds = Array.from({ length: totalRounds }, (_, i) => ({
      roundIndex: i,
      question: game.questions[i % game.questions.length],
      activeUserId: profile.id,
      startedAt: new Date().toISOString(),
      submissions: [],
      revealed: false,
    }));
    const room: RoomView = {
      id: makeId(),
      code: randomCode(6),
      relationshipId: rel.id,
      hostId: profile.id,
      gameId: game.id,
      state: 'playing',
      totalRounds,
      currentRoundIndex: 0,
      rounds,
      readyUserIds: [profile.id],
      scores: { [profile.id]: 0 },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    db.rooms[room.id] = room;
    saveStore(db);
    return { room, dashboard: buildDashboard(db, profile.id) } as T;
  }

  if (path === '/api/rooms/join' && method === 'POST') {
    const rel = requireRel(db, profile.id);
    const code = String(body.code ?? '').trim().toUpperCase();
    const room = Object.values(db.rooms).find((r) => r.relationshipId === rel.id && r.code === code);
    if (!room) throw new Error('Room not found.');
    return { room, dashboard: buildDashboard(db, profile.id) } as T;
  }

  const roomMatch = path.match(/^\/api\/rooms\/([^/]+)(?:\/([^/]+))?$/);
  if (roomMatch) {
    const [, roomId, action] = roomMatch;
    const room = db.rooms[roomId];
    if (!room) throw new Error('Room not found.');
    if (!action && method === 'GET') return { room } as T;
    if (action === 'ready' && method === 'POST') {
      if (!room.readyUserIds.includes(profile.id)) room.readyUserIds.push(profile.id);
      room.updatedAt = new Date().toISOString();
      saveStore(db);
      return { room } as T;
    }
    if (action === 'start' && method === 'POST') {
      room.state = 'playing';
      room.updatedAt = new Date().toISOString();
      saveStore(db);
      return { room } as T;
    }
    if (action === 'submit' && method === 'POST') {
      const round = room.rounds[room.currentRoundIndex];
      if (!round) throw new Error('Round not found.');
      if (!round.submissions.some((s) => s.userId === profile.id)) {
        round.submissions.push({
          userId: profile.id,
          displayName: profile.displayName,
          submittedAt: new Date().toISOString(),
          payload: body as AnswerPayload,
        });
      }
      round.revealed = true;
      round.revealAt = new Date().toISOString();
      room.state = 'revealing';
      room.scores[profile.id] = (room.scores[profile.id] ?? 0) + 1;
      room.updatedAt = new Date().toISOString();
      saveStore(db);
      return { room } as T;
    }
    if (action === 'next' && method === 'POST') {
      if (room.currentRoundIndex + 1 < room.totalRounds) {
        room.currentRoundIndex += 1;
        room.state = 'playing';
      } else {
        room.state = 'completed';
      }
      room.updatedAt = new Date().toISOString();
      saveStore(db);
      return { room } as T;
    }
    if (action === 'custom-question' && method === 'POST') {
      const prompt = String(body.prompt ?? '').trim().slice(0, 220);
      const round = room.rounds[room.currentRoundIndex];
      if (round && prompt) {
        round.question = { id: makeId(), prompt, category: 'custom' };
      }
      room.updatedAt = new Date().toISOString();
      saveStore(db);
      return { room } as T;
    }
    if (action === 'rematch' && method === 'POST') {
      const game = getGameById(room.gameId);
      if (game) {
        room.currentRoundIndex = 0;
        room.state = 'playing';
        room.scores = { [profile.id]: 0 };
        room.rounds = Array.from({ length: room.totalRounds }, (_, i) => ({
          roundIndex: i,
          question: game.questions[i % game.questions.length],
          activeUserId: profile.id,
          startedAt: new Date().toISOString(),
          submissions: [],
          revealed: false,
        }));
        room.updatedAt = new Date().toISOString();
        saveStore(db);
      }
      return { room, dashboard: buildDashboard(db, profile.id) } as T;
    }
    if (action === 'close' && method === 'POST') {
      room.state = 'completed';
      room.updatedAt = new Date().toISOString();
      saveStore(db);
      return { room, dashboard: buildDashboard(db, profile.id) } as T;
    }
  }

  if (path === '/api/history/games' && method === 'DELETE') {
    const rel = requireRel(db, profile.id);
    for (const [rid, r] of Object.entries(db.rooms)) {
      if (r.relationshipId === rel.id) delete db.rooms[rid];
    }
    saveStore(db);
    return { dashboard: buildDashboard(db, profile.id) } as T;
  }

  // ---- Canvas & Drawings ----
  if (path === '/api/canvas' && method === 'GET') {
    const rel = requireRel(db, profile.id);
    const canvas = db.canvases[rel.id] ?? { strokes: [], updatedAt: new Date().toISOString(), updatedByName: profile.displayName };
    return { canvas, drawings: db.drawings[rel.id] ?? [] } as T;
  }

  if (path === '/api/canvas/preview' && method === 'POST') {
    const rel = requireRel(db, profile.id);
    const cur = db.canvases[rel.id] ?? { strokes: [], updatedAt: new Date().toISOString(), updatedByName: profile.displayName };
    cur.previewDataUrl = String(body.previewDataUrl ?? '');
    cur.updatedAt = new Date().toISOString();
    cur.updatedByName = profile.displayName;
    db.canvases[rel.id] = cur;
    saveStore(db);
    return { ok: true } as T;
  }

  if (path === '/api/drawings' && method === 'POST') {
    const rel = requireRel(db, profile.id);
    const cur = db.canvases[rel.id] ?? { strokes: [], updatedAt: new Date().toISOString(), updatedByName: profile.displayName };
    const drawing: SavedDrawing = {
      id: makeId(),
      relationshipId: rel.id,
      title: String(body.title ?? 'Shared Sketch').trim().slice(0, 60) || 'Shared Sketch',
      createdBy: profile.id,
      createdAt: new Date().toISOString(),
      previewDataUrl: String(body.previewDataUrl ?? ''),
      strokes: [...cur.strokes],
      favourite: false,
    };
    db.drawings[rel.id] = [drawing, ...(db.drawings[rel.id] ?? [])];
    if (body.alsoSaveMemory) {
      db.memories[rel.id] = [
        {
          id: makeId(),
          relationshipId: rel.id,
          type: 'drawing',
          title: drawing.title,
          content: 'Saved from Our Little Space',
          imageDataUrl: drawing.previewDataUrl,
          favourite: false,
          createdBy: profile.id,
          createdAt: drawing.createdAt,
        },
        ...(db.memories[rel.id] ?? []),
      ];
    }
    saveStore(db);
    return { drawing } as T;
  }

  const drawFav = path.match(/^\/api\/drawings\/([^/]+)\/favourite$/);
  if (drawFav && method === 'PATCH') {
    const rel = requireRel(db, profile.id);
    const d = (db.drawings[rel.id] ?? []).find((x) => x.id === drawFav[1]);
    if (!d) throw new Error('Drawing not found.');
    d.favourite = !d.favourite;
    saveStore(db);
    return { drawing: d } as T;
  }

  const drawRestore = path.match(/^\/api\/drawings\/([^/]+)\/restore$/);
  if (drawRestore && method === 'POST') {
    const rel = requireRel(db, profile.id);
    const d = (db.drawings[rel.id] ?? []).find((x) => x.id === drawRestore[1]);
    if (!d) throw new Error('Drawing not found.');
    const canvas: LocalCanvas = { strokes: [...d.strokes], updatedAt: new Date().toISOString(), updatedByName: profile.displayName, previewDataUrl: d.previewDataUrl };
    db.canvases[rel.id] = canvas;
    saveStore(db);
    return { canvas } as T;
  }

  const drawDel = path.match(/^\/api\/drawings\/([^/]+)$/);
  if (drawDel && method === 'DELETE') {
    const rel = requireRel(db, profile.id);
    db.drawings[rel.id] = (db.drawings[rel.id] ?? []).filter((x) => x.id !== drawDel[1]);
    saveStore(db);
    return { ok: true } as T;
  }

  // ---- Memories, Bucket List, Notes ----
  if (path === '/api/memories' && method === 'GET') {
    const rel = requireRel(db, profile.id);
    return {
      memories: db.memories[rel.id] ?? [],
      bucketList: db.bucketList[rel.id] ?? [],
      notes: db.notes[rel.id] ?? [],
    } as T;
  }

  if (path === '/api/memories' && method === 'POST') {
    const rel = requireRel(db, profile.id);
    const memory: MemoryItem = {
      id: makeId(),
      relationshipId: rel.id,
      type: (body.type as MemoryItem['type']) ?? 'note',
      title: String(body.title ?? 'Memory').trim().slice(0, 80),
      content: String(body.content ?? ''),
      meta: typeof body.meta === 'string' ? body.meta : undefined,
      imageDataUrl: typeof body.imageDataUrl === 'string' ? body.imageDataUrl : undefined,
      favourite: false,
      encrypted: Boolean(body.encrypted),
      iv: typeof body.iv === 'string' ? body.iv : undefined,
      salt: typeof body.salt === 'string' ? body.salt : undefined,
      createdBy: profile.id,
      createdAt: new Date().toISOString(),
    };
    db.memories[rel.id] = [memory, ...(db.memories[rel.id] ?? [])];
    saveStore(db);
    return { memory } as T;
  }

  const memFav = path.match(/^\/api\/memories\/([^/]+)\/favourite$/);
  if (memFav && method === 'PATCH') {
    const rel = requireRel(db, profile.id);
    const m = (db.memories[rel.id] ?? []).find((x) => x.id === memFav[1]);
    if (!m) throw new Error('Memory not found.');
    m.favourite = !m.favourite;
    saveStore(db);
    return { memory: m } as T;
  }

  const memDel = path.match(/^\/api\/memories\/([^/]+)$/);
  if (memDel && method === 'DELETE') {
    const rel = requireRel(db, profile.id);
    db.memories[rel.id] = (db.memories[rel.id] ?? []).filter((x) => x.id !== memDel[1]);
    saveStore(db);
    return { ok: true } as T;
  }

  if (path === '/api/bucket' && method === 'POST') {
    const rel = requireRel(db, profile.id);
    const item: BucketListItem = {
      id: makeId(),
      relationshipId: rel.id,
      title: String(body.title ?? '').trim().slice(0, 100),
      description: String(body.description ?? '').trim().slice(0, 320),
      completed: false,
      createdBy: profile.id,
      createdAt: new Date().toISOString(),
    };
    db.bucketList[rel.id] = [item, ...(db.bucketList[rel.id] ?? [])];
    saveStore(db);
    return { item } as T;
  }

  const bucketMatch = path.match(/^\/api\/bucket\/([^/]+)$/);
  if (bucketMatch && method === 'PATCH') {
    const rel = requireRel(db, profile.id);
    const item = (db.bucketList[rel.id] ?? []).find((x) => x.id === bucketMatch[1]);
    if (!item) throw new Error('Item not found.');
    if (typeof body.completed === 'boolean') {
      item.completed = body.completed;
      item.completedAt = body.completed ? new Date().toISOString() : undefined;
    }
    if (typeof body.title === 'string') item.title = body.title.trim().slice(0, 100);
    if (typeof body.description === 'string') item.description = body.description.trim().slice(0, 320);
    saveStore(db);
    return { item } as T;
  }

  if (bucketMatch && method === 'DELETE') {
    const rel = requireRel(db, profile.id);
    db.bucketList[rel.id] = (db.bucketList[rel.id] ?? []).filter((x) => x.id !== bucketMatch[1]);
    saveStore(db);
    return { ok: true } as T;
  }

  if (path === '/api/notes' && method === 'POST') {
    const rel = requireRel(db, profile.id);
    const note: PrivateNote = {
      id: makeId(),
      relationshipId: rel.id,
      authorId: profile.id,
      authorName: profile.displayName,
      text: String(body.text ?? '').trim().slice(0, 2000),
      favourite: false,
      encrypted: Boolean(body.encrypted),
      iv: typeof body.iv === 'string' ? body.iv : undefined,
      salt: typeof body.salt === 'string' ? body.salt : undefined,
      createdAt: new Date().toISOString(),
    };
    db.notes[rel.id] = [note, ...(db.notes[rel.id] ?? [])];
    saveStore(db);
    return { note } as T;
  }

  const noteMatch = path.match(/^\/api\/notes\/([^/]+)$/);
  if (noteMatch && method === 'PATCH') {
    const rel = requireRel(db, profile.id);
    const note = (db.notes[rel.id] ?? []).find((x) => x.id === noteMatch[1]);
    if (!note) throw new Error('Note not found.');
    if (typeof body.reaction === 'string') note.reaction = body.reaction;
    if (typeof body.favourite === 'boolean') note.favourite = body.favourite;
    saveStore(db);
    return { note } as T;
  }

  if (noteMatch && method === 'DELETE') {
    const rel = requireRel(db, profile.id);
    db.notes[rel.id] = (db.notes[rel.id] ?? []).filter((x) => x.id !== noteMatch[1]);
    saveStore(db);
    return { ok: true } as T;
  }

  // ---- Quick Actions, Favourites, Daily ----
  if (path === '/api/quick-action' && method === 'POST') {
    const rel = requireRel(db, profile.id);
    const kind = body.kind === 'miss_you' ? 'miss_you' : 'love_you' as QuickActionKind;
    const key = `${profile.id}:${kind}`;
    const last = cooldowns.get(key) ?? 0;
    const cooldownMs = 20_000;
    if (Date.now() - last < cooldownMs) {
      throw new Error(`Please wait ${Math.ceil((cooldownMs - (Date.now() - last)) / 1000)}s before sending again.`);
    }
    cooldowns.set(key, Date.now());
    const event: ActivityEvent = {
      id: makeId(),
      relationshipId: rel.id,
      senderId: profile.id,
      senderName: profile.displayName,
      kind,
      title: kind === 'love_you' ? `A little reminder from ${profile.displayName}` : 'Someone is missing you',
      message: kind === 'love_you' ? 'Your partner says they love you ❤️' : `${profile.displayName} misses you 🥺`,
      createdAt: new Date().toISOString(),
    };
    const next = [event, ...(db.activityEvents[rel.id] ?? [])].slice(0, 50);
    db.activityEvents[rel.id] = next;
    saveStore(db);
    return { event, recentActivity: next, cooldownMs } as T;
  }

  if (path === '/api/activity' && method === 'GET') {
    const rel = findRelForUser(db, profile.id);
    return { activity: rel ? (db.activityEvents[rel.id] ?? []) : [] } as T;
  }

  if (path === '/api/favourites/game' && method === 'POST') {
    const rel = requireRel(db, profile.id);
    const gameId = String(body.gameId ?? '').trim().slice(0, 60);
    if (!gameId) throw new Error('Invalid game ID.');
    const cur = db.favouriteGames[rel.id] ?? [];
    const next = cur.includes(gameId) ? cur.filter((x) => x !== gameId) : [...cur, gameId];
    db.favouriteGames[rel.id] = next;
    saveStore(db);
    return { favouriteGameIds: next } as T;
  }

  if (path === '/api/favourites/question' && method === 'POST') {
    const rel = requireRel(db, profile.id);
    const questionId = String(body.questionId ?? '').trim().slice(0, 80);
    if (!questionId) throw new Error('Invalid question ID.');
    const cur = db.favouriteQuestions[rel.id] ?? [];
    const next = cur.includes(questionId) ? cur.filter((x) => x !== questionId) : [...cur, questionId];
    db.favouriteQuestions[rel.id] = next;
    saveStore(db);
    return { favouriteQuestionIds: next } as T;
  }

  if (path === '/api/questions/custom' && method === 'POST') {
    const rel = requireRel(db, profile.id);
    const gameId = String(body.gameId ?? '').trim().slice(0, 60);
    const prompt = String(body.prompt ?? '').trim().slice(0, 220);
    if (!gameId || prompt.length < 3) {
      throw new Error('Write a question between 3 and 220 characters.');
    }
    const customQuestion: CustomQuestion = {
      id: makeId(),
      relationshipId: rel.id,
      gameId,
      prompt,
      createdBy: profile.id,
      createdAt: new Date().toISOString(),
    };
    db.customQuestions[rel.id] = [customQuestion, ...(db.customQuestions[rel.id] ?? [])];
    saveStore(db);
    return { customQuestion } as T;
  }

  if (path === '/api/daily/connection' && method === 'GET') {
    return { dailyConnection: buildDailyConnection(db, profile.id) } as T;
  }

  if (path === '/api/daily/answer' && method === 'POST') {
    const rel = requireRel(db, profile.id);
    const dateKey = todayKey();
    const map = db.dailyEntries[rel.id] ?? {};
    const entry = map[dateKey] ?? { dateKey, answers: {}, challengeCompletedBy: [] };
    entry.answers[profile.id] = { text: String(body.text ?? '').trim().slice(0, 600), submittedAt: new Date().toISOString() };
    map[dateKey] = entry;
    db.dailyEntries[rel.id] = map;
    saveStore(db);
    return { daily: buildDailyState(db, profile.id) } as T;
  }

  if (path === '/api/daily/challenge/complete' && method === 'POST') {
    const rel = requireRel(db, profile.id);
    const dateKey = todayKey();
    const map = db.dailyEntries[rel.id] ?? {};
    const entry = map[dateKey] ?? { dateKey, answers: {}, challengeCompletedBy: [] };
    if (!entry.challengeCompletedBy.includes(profile.id)) entry.challengeCompletedBy.push(profile.id);
    map[dateKey] = entry;
    db.dailyEntries[rel.id] = map;
    saveStore(db);
    return { daily: buildDailyState(db, profile.id) } as T;
  }

  if (path === '/api/daily/tasks/complete' && method === 'POST') {
    const rel = requireRel(db, profile.id);
    const taskId = String(body.taskId ?? '');
    const dateKey = todayKey();
    const skipped = Boolean(body.skipped);
    const note = skipped ? undefined : String(body.note ?? '').trim().slice(0, 800) || undefined;
    const curated = CURATED_DAILY_TASKS.find((t) => t.id === taskId);
    const custom = (db.customDailyTasks[rel.id] ?? []).find((t) => t.id === taskId);
    const title = curated?.title ?? custom?.title ?? 'Daily activity';
    const category = curated?.category ?? custom?.category ?? 'communication';
    const mode = curated?.mode ?? custom?.mode ?? 'shared';

    const list = (db.taskCompletions[rel.id] ?? []).filter(
      (c) => !(c.dateKey === dateKey && c.taskId === taskId && c.userId === profile.id),
    );
    list.push({
      id: makeId(),
      dateKey,
      taskId,
      taskTitle: title,
      category,
      mode,
      userId: profile.id,
      displayName: profile.displayName,
      note,
      skipped,
      completedAt: new Date().toISOString(),
    });
    db.taskCompletions[rel.id] = list;
    if (!skipped && body.saveAsMemory && note) {
      db.memories[rel.id] = [
        {
          id: makeId(),
          relationshipId: rel.id,
          type: 'appreciation',
          title,
          content: note,
          favourite: false,
          createdBy: profile.id,
          createdAt: new Date().toISOString(),
        },
        ...(db.memories[rel.id] ?? []),
      ];
    }
    saveStore(db);
    return { dailyConnection: buildDailyConnection(db, profile.id) } as T;
  }

  if (path === '/api/daily/tasks/custom' && method === 'POST') {
    const rel = requireRel(db, profile.id);
    const task: CustomDailyTask = {
      id: `custom-${makeId()}`,
      relationshipId: rel.id,
      title: String(body.title ?? '').trim().slice(0, 72),
      prompt: String(body.prompt ?? '').trim().slice(0, 260),
      category: (body.category as DailyTaskCategory) ?? 'appreciation',
      mode: (body.mode as DailyTaskMode) ?? 'shared',
      estimatedMinutes: Number(body.estimatedMinutes ?? 5),
      optionalSensitive: Boolean(body.optionalSensitive),
      createdBy: profile.id,
      createdByName: profile.displayName,
      createdAt: new Date().toISOString(),
    };
    db.customDailyTasks[rel.id] = [task, ...(db.customDailyTasks[rel.id] ?? [])];
    saveStore(db);
    return { task, dailyConnection: buildDailyConnection(db, profile.id) } as T;
  }

  const customDel = path.match(/^\/api\/daily\/tasks\/custom\/([^/]+)$/);
  if (customDel && method === 'DELETE') {
    const rel = requireRel(db, profile.id);
    const id = decodeURIComponent(customDel[1]);
    db.customDailyTasks[rel.id] = (db.customDailyTasks[rel.id] ?? []).filter((t) => t.id !== id);
    saveStore(db);
    return { dailyConnection: buildDailyConnection(db, profile.id) } as T;
  }

  if (path === '/api/export' && method === 'GET') {
    const rel = requireRel(db, profile.id);
    return {
      exportedAt: new Date().toISOString(),
      profile: toPublicProfile(profile),
      relationship: buildRelSummary(db, profile.id),
      memories: db.memories[rel.id] ?? [],
      bucketList: db.bucketList[rel.id] ?? [],
      notes: db.notes[rel.id] ?? [],
      drawings: db.drawings[rel.id] ?? [],
    } as T;
  }

  throw new Error('Action not supported.');
}
