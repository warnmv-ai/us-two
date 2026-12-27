import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { getDailyChallengeForDate, getDailyQuestionForDate, getGameById } from '../src/shared/games.ts';
import { CURATED_DAILY_TASKS, getCuratedTasksForDate, RELATIONSHIP_MILESTONES } from '../src/shared/dailyTasks.ts';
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
  DrawPoint,
  DrawStroke,
  DrawTool,
  GameQuestion,
  GameRoundView,
  MemoryItem,
  PrivateNote,
  Profile,
  QuickActionKind,
  RelationshipDashboard,
  RelationshipSummary,
  RoomState,
  RoomView,
  SavedDrawing,
  ThemeMode,
} from '../src/shared/types.ts';

interface StoredProfile extends Profile {
  tokenHash: string;
  recoveryCodeHash?: string;
  passwordHash?: string;
  passwordSalt?: string;
  googleUid?: string;
}

interface StoredRelationshipMember {
  userId: string;
  role: 'creator' | 'partner';
  confirmed: boolean;
  joinedAt: string;
  lastActiveAt: string;
  activity: 'idle' | 'drawing' | 'playing';
}

interface StoredInvitation {
  id: string;
  relationshipId: string;
  codeHash: string;
  tokenHash: string;
  createdBy: string;
  createdAt: string;
  expiresAt: string;
  usedAt?: string;
  usedBy?: string;
  revoked?: boolean;
}

interface StoredRelationship {
  id: string;
  name: string;
  createdAt: string;
  members: StoredRelationshipMember[];
  invitations: StoredInvitation[];
}

interface StoredSubmission {
  userId: string;
  displayName: string;
  submittedAt: string;
  payload: AnswerPayload;
}

interface StoredRound {
  roundIndex: number;
  question: GameQuestion;
  activeUserId?: string;
  startedAt: string;
  deadlineAt?: string;
  submissions: StoredSubmission[];
  revealed: boolean;
  revealAt?: string;
}

interface StoredRoom {
  id: string;
  code: string;
  relationshipId: string;
  hostId: string;
  gameId: string;
  state: RoomState;
  totalRounds: number;
  currentRoundIndex: number;
  rounds: StoredRound[];
  readyUserIds: string[];
  scores: Record<string, number>;
  createdAt: string;
  updatedAt: string;
  lastActionNote?: string;
}

interface StoredCanvas {
  relationshipId: string;
  strokes: DrawStroke[];
  redoStack: DrawStroke[];
  updatedAt: string;
  updatedByName: string;
  previewDataUrl?: string;
}

interface StoredDailyEntry {
  dateKey: string;
  answers: Record<string, { text: string; submittedAt: string }>;
  challengeCompletedBy: string[];
}

interface StoredTaskCompletion {
  id: string;
  relationshipId: string;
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

interface DatabaseSchema {
  version: number;
  profiles: Record<string, StoredProfile>;
  relationships: Record<string, StoredRelationship>;
  rooms: Record<string, StoredRoom>;
  canvases: Record<string, StoredCanvas>;
  savedDrawings: Record<string, SavedDrawing[]>;
  memories: Record<string, MemoryItem[]>;
  bucketList: Record<string, BucketListItem[]>;
  privateNotes: Record<string, PrivateNote[]>;
  customQuestions: Record<string, CustomQuestion[]>;
  favouriteGames: Record<string, string[]>;
  favouriteQuestions: Record<string, string[]>;
  dailyEntries: Record<string, Record<string, StoredDailyEntry>>;
  activityEvents: Record<string, ActivityEvent[]>;
  customDailyTasks: Record<string, CustomDailyTask[]>;
  taskCompletions: Record<string, StoredTaskCompletion[]>;
}

function sha256(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function safeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function generateInviteCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let raw = '';
  for (let i = 0; i < 8; i++) {
    raw += alphabet[bytes[i] % alphabet.length];
  }
  return `US2-${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
}

function generateRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(6);
  let raw = '';
  for (let i = 0; i < 6; i++) {
    raw += alphabet[bytes[i] % alphabet.length];
  }
  return raw;
}

function generateToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

function normalizeInviteCode(input: string): string {
  return input.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
}

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function emptyDb(): DatabaseSchema {
  return {
    version: 1,
    profiles: {},
    relationships: {},
    rooms: {},
    canvases: {},
    savedDrawings: {},
    memories: {},
    bucketList: {},
    privateNotes: {},
    customQuestions: {},
    favouriteGames: {},
    favouriteQuestions: {},
    dailyEntries: {},
    activityEvents: {},
    customDailyTasks: {},
    taskCompletions: {},
  };
}

export class UsTwoStore {
  private filePath: string;
  private db: DatabaseSchema;
  private saveTimer: NodeJS.Timeout | null = null;
  private onlineUsers = new Set<string>();
  private inviteAttempts = new Map<string, { count: number; resetAt: number }>();
  private quickActionCooldowns = new Map<string, number>();

  constructor(customFilePath?: string) {
    this.filePath = customFilePath ?? path.resolve(process.cwd(), 'data', 'ustwo-store.json');
    this.db = this.load();
  }

  private load(): DatabaseSchema {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
        return {
          ...emptyDb(),
          ...parsed,
        };
      }
    } catch {
      // Fallback to fresh store if corrupted
    }
    return emptyDb();
  }

  private scheduleSave() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.flush();
    }, 120);
  }

  public flush() {
    try {
      const dir = path.dirname(this.filePath);
      fs.mkdirSync(dir, { recursive: true });
      const tmp = `${this.filePath}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.db), 'utf8');
      fs.renameSync(tmp, this.filePath);
    } catch (err) {
      console.error('Failed to persist UsTwo store:', err);
    }
  }

  public setUserOnline(userId: string, online: boolean) {
    if (online) {
      this.onlineUsers.add(userId);
    } else {
      this.onlineUsers.delete(userId);
    }
    const rel = this.findRelationshipForUser(userId);
    if (rel) {
      const m = rel.members.find((x) => x.userId === userId);
      if (m) {
        m.lastActiveAt = new Date().toISOString();
        if (!online) m.activity = 'idle';
        this.scheduleSave();
      }
    }
  }

  public isUserOnline(userId: string): boolean {
    return this.onlineUsers.has(userId);
  }

  public setUserActivity(userId: string, activity: 'idle' | 'drawing' | 'playing') {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) return;
    const m = rel.members.find((x) => x.userId === userId);
    if (m) {
      m.activity = activity;
      m.lastActiveAt = new Date().toISOString();
      this.scheduleSave();
    }
  }

  private toPublicProfile(p: StoredProfile): Profile {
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

  public createAnonymousProfile(input: { displayName: string; avatarId: AvatarId }): {
    profile: Profile;
    sessionToken: string;
    recoveryCode: string;
  } {
    const id = crypto.randomUUID();
    const sessionToken = generateToken();
    const recoveryCode = `REC-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const stored: StoredProfile = {
      id,
      displayName: input.displayName.trim().slice(0, 32),
      avatarId: input.avatarId,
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
      tokenHash: sha256(sessionToken),
      recoveryCodeHash: sha256(recoveryCode),
    };
    this.db.profiles[id] = stored;
    this.scheduleSave();
    return { profile: this.toPublicProfile(stored), sessionToken, recoveryCode };
  }

  public signUpWithEmail(input: {
    email: string;
    password: string;
    displayName: string;
    avatarId: AvatarId;
  }): { profile: Profile; sessionToken: string } {
    const email = normalizeEmail(input.email);
    const existing = Object.values(this.db.profiles).find((p) => p.email && normalizeEmail(p.email) === email);
    if (existing) {
      throw new Error('EMAIL_EXISTS');
    }
    const id = crypto.randomUUID();
    const sessionToken = generateToken();
    const passwordSalt = crypto.randomBytes(16).toString('hex');
    const passwordHash = hashPassword(input.password, passwordSalt);
    const stored: StoredProfile = {
      id,
      displayName: input.displayName.trim().slice(0, 32),
      email,
      avatarId: input.avatarId,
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
      tokenHash: sha256(sessionToken),
      passwordSalt,
      passwordHash,
    };
    this.db.profiles[id] = stored;
    this.scheduleSave();
    return { profile: this.toPublicProfile(stored), sessionToken };
  }

  public loginWithEmail(input: {
    email: string;
    password: string;
  }): { profile: Profile; sessionToken: string } | null {
    const email = normalizeEmail(input.email);
    const found = Object.values(this.db.profiles).find((p) => p.email && normalizeEmail(p.email) === email);
    if (!found || !found.passwordHash || !found.passwordSalt) {
      return null;
    }
    const candidateHash = hashPassword(input.password, found.passwordSalt);
    if (!safeEqualHex(found.passwordHash, candidateHash)) {
      return null;
    }
    const sessionToken = generateToken();
    found.tokenHash = sha256(sessionToken);
    this.scheduleSave();
    return { profile: this.toPublicProfile(found), sessionToken };
  }

  public signInWithGoogle(input: {
    googleUid: string;
    email: string;
    displayName?: string;
    avatarId?: AvatarId;
  }): { profile: Profile; sessionToken: string; isNewUser: boolean } {
    const email = normalizeEmail(input.email);
    const uid = input.googleUid.trim();
    if (!uid || !email) {
      throw new Error('INVALID_GOOGLE_PROFILE');
    }

    const existing = Object.values(this.db.profiles).find(
      (p) =>
        p.googleUid === uid ||
        (p.googleLinkedEmail && normalizeEmail(p.googleLinkedEmail) === email) ||
        (p.email && normalizeEmail(p.email) === email),
    );

    const sessionToken = generateToken();
    if (existing) {
      existing.googleUid = uid;
      existing.googleLinkedEmail = email;
      if (!existing.email) existing.email = email;
      existing.tokenHash = sha256(sessionToken);
      this.scheduleSave();
      return { profile: this.toPublicProfile(existing), sessionToken, isNewUser: false };
    }

    const fallbackName = email.split('@')[0]?.replace(/[._-]+/g, ' ').trim() || 'Partner';
    const displayName = (input.displayName?.trim() || fallbackName).slice(0, 32);
    const id = crypto.randomUUID();
    const stored: StoredProfile = {
      id,
      displayName,
      email,
      googleLinkedEmail: email,
      googleUid: uid,
      avatarId: input.avatarId ?? 'rose-pebble',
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
      tokenHash: sha256(sessionToken),
    };
    this.db.profiles[id] = stored;
    this.scheduleSave();
    return { profile: this.toPublicProfile(stored), sessionToken, isNewUser: true };
  }

  public getProfileByToken(token: string | undefined): Profile | null {
    if (!token || token.length < 16) return null;
    const hash = sha256(token);
    for (const p of Object.values(this.db.profiles)) {
      if (safeEqualHex(p.tokenHash, hash)) {
        return this.toPublicProfile(p);
      }
    }
    return null;
  }

  public recoverProfile(recoveryCode: string): { profile: Profile; sessionToken: string } | null {
    const normalized = recoveryCode.trim().toUpperCase();
    if (normalized.length < 8) return null;
    const hash = sha256(normalized);
    for (const p of Object.values(this.db.profiles)) {
      if (p.recoveryCodeHash && safeEqualHex(p.recoveryCodeHash, hash)) {
        const sessionToken = generateToken();
        p.tokenHash = sha256(sessionToken);
        this.scheduleSave();
        return { profile: this.toPublicProfile(p), sessionToken };
      }
    }
    return null;
  }

  public updateProfile(
    userId: string,
    patch: Partial<
      Pick<
        Profile,
        | 'displayName'
        | 'avatarId'
        | 'soundEnabled'
        | 'notificationsEnabled'
        | 'drawingAlertsEnabled'
        | 'loveYouAlertsEnabled'
        | 'missYouAlertsEnabled'
        | 'hapticsEnabled'
        | 'widgetShowPreviewOnLock'
        | 'widgetShowPartnerNameOnLock'
        | 'dailyTaskRemindersEnabled'
        | 'dailyTaskReminderTime'
        | 'googleLinkedEmail'
        | 'theme'
      >
    >,
  ): Profile | null {
    const p = this.db.profiles[userId];
    if (!p) return null;
    if (patch.displayName !== undefined) p.displayName = patch.displayName.trim().slice(0, 32) || p.displayName;
    if (patch.avatarId !== undefined) p.avatarId = patch.avatarId;
    if (patch.soundEnabled !== undefined) p.soundEnabled = patch.soundEnabled;
    if (patch.notificationsEnabled !== undefined) p.notificationsEnabled = patch.notificationsEnabled;
    if (patch.drawingAlertsEnabled !== undefined) p.drawingAlertsEnabled = patch.drawingAlertsEnabled;
    if (patch.loveYouAlertsEnabled !== undefined) p.loveYouAlertsEnabled = patch.loveYouAlertsEnabled;
    if (patch.missYouAlertsEnabled !== undefined) p.missYouAlertsEnabled = patch.missYouAlertsEnabled;
    if (patch.hapticsEnabled !== undefined) p.hapticsEnabled = patch.hapticsEnabled;
    if (patch.widgetShowPreviewOnLock !== undefined) p.widgetShowPreviewOnLock = patch.widgetShowPreviewOnLock;
    if (patch.widgetShowPartnerNameOnLock !== undefined) p.widgetShowPartnerNameOnLock = patch.widgetShowPartnerNameOnLock;
    if (patch.dailyTaskRemindersEnabled !== undefined) p.dailyTaskRemindersEnabled = patch.dailyTaskRemindersEnabled;
    if (patch.dailyTaskReminderTime !== undefined) p.dailyTaskReminderTime = patch.dailyTaskReminderTime;
    if (patch.googleLinkedEmail !== undefined) {
      p.googleLinkedEmail = patch.googleLinkedEmail ? patch.googleLinkedEmail.trim().slice(0, 128) : undefined;
    }
    if (patch.theme !== undefined) p.theme = patch.theme;
    this.scheduleSave();
    return this.toPublicProfile(p);
  }

  public revokeSession(userId: string) {
    const p = this.db.profiles[userId];
    if (!p) return;
    p.tokenHash = sha256(generateToken());
    this.scheduleSave();
  }

  public deleteIdentity(userId: string) {
    const rel = this.findRelationshipForUser(userId);
    if (rel) {
      if (rel.members.length <= 1) {
        this.deleteRelationshipData(rel.id);
      } else {
        rel.members = rel.members.filter((m) => m.userId !== userId);
      }
    }
    delete this.db.profiles[userId];
    this.onlineUsers.delete(userId);
    this.scheduleSave();
  }

  public findRelationshipForUser(userId: string): StoredRelationship | null {
    for (const rel of Object.values(this.db.relationships)) {
      if (rel.members.some((m) => m.userId === userId)) return rel;
    }
    return null;
  }

  public getRelationshipSummary(userId: string): RelationshipSummary | null {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) return null;
    const activeInvite = rel.invitations.find(
      (i) => !i.usedAt && !i.revoked && new Date(i.expiresAt).getTime() > Date.now(),
    );
    const myMember = rel.members.find((m) => m.userId === userId);
    return {
      id: rel.id,
      name: rel.name,
      createdAt: rel.createdAt,
      paired: rel.members.length === 2 && rel.members.every((m) => m.confirmed),
      myConfirmed: !!myMember?.confirmed,
      hasPendingInvite: !!activeInvite,
      inviteExpiresAt: activeInvite?.expiresAt,
      members: rel.members.map((m) => {
        const p = this.db.profiles[m.userId];
        return {
          id: m.userId,
          displayName: p?.displayName ?? 'Partner',
          avatarId: p?.avatarId ?? 'rose-pebble',
          online: this.onlineUsers.has(m.userId),
          lastActiveAt: m.lastActiveAt,
          activity: m.activity,
          confirmed: m.confirmed,
        };
      }),
    };
  }

  public createRelationship(
    userId: string,
    spaceName?: string,
  ): { relationship: RelationshipSummary; inviteCode: string; inviteToken: string; expiresAt: string } {
    const existing = this.findRelationshipForUser(userId);
    if (existing) {
      throw new Error('You already belong to a private space. Leave it first to create a new one.');
    }
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const { inviteCode, inviteToken, expiresAt, record } = this.buildInviteRecord(id, userId);

    const rel: StoredRelationship = {
      id,
      name: (spaceName?.trim() || 'Our Private Space').slice(0, 40),
      createdAt: now,
      members: [
        {
          userId,
          role: 'creator',
          confirmed: true,
          joinedAt: now,
          lastActiveAt: now,
          activity: 'idle',
        },
      ],
      invitations: [record],
    };
    this.db.relationships[id] = rel;
    this.db.canvases[id] = {
      relationshipId: id,
      strokes: [],
      redoStack: [],
      updatedAt: now,
      updatedByName: this.db.profiles[userId]?.displayName ?? 'Partner',
    };
    this.scheduleSave();
    return {
      relationship: this.getRelationshipSummary(userId)!,
      inviteCode,
      inviteToken,
      expiresAt,
    };
  }

  private buildInviteRecord(relationshipId: string, userId: string) {
    const inviteCode = generateInviteCode();
    const inviteToken = generateToken();
    const now = Date.now();
    const expiresAt = new Date(now + 24 * 60 * 60 * 1000).toISOString();
    const record: StoredInvitation = {
      id: crypto.randomUUID(),
      relationshipId,
      codeHash: sha256(normalizeInviteCode(inviteCode)),
      tokenHash: sha256(inviteToken),
      createdBy: userId,
      createdAt: new Date(now).toISOString(),
      expiresAt,
    };
    return { inviteCode, inviteToken, expiresAt, record };
  }

  public regenerateInvitation(userId: string): { inviteCode: string; inviteToken: string; expiresAt: string } {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) throw new Error('Create a private space first.');
    if (rel.members.length >= 2) {
      throw new Error('This space already has two partners.');
    }
    // Revoke previous unused invites
    for (const inv of rel.invitations) {
      if (!inv.usedAt) inv.revoked = true;
    }
    const { inviteCode, inviteToken, expiresAt, record } = this.buildInviteRecord(rel.id, userId);
    rel.invitations.push(record);
    this.scheduleSave();
    return { inviteCode, inviteToken, expiresAt };
  }

  private checkInviteRateLimit(rateKey: string) {
    const now = Date.now();
    const entry = this.inviteAttempts.get(rateKey);
    if (entry && entry.resetAt > now) {
      if (entry.count >= 8) {
        throw new Error('Too many failed invite attempts. Please wait a few minutes and try again.');
      }
      return entry;
    }
    const fresh = { count: 0, resetAt: now + 10 * 60 * 1000 };
    this.inviteAttempts.set(rateKey, fresh);
    return fresh;
  }

  public joinRelationshipByInvite(
    userId: string,
    rateKey: string,
    input: { code?: string; token?: string },
  ): RelationshipSummary {
    const rl = this.checkInviteRateLimit(rateKey);
    const already = this.findRelationshipForUser(userId);
    if (already) {
      throw new Error('You already belong to a private space. Leave it first before joining another.');
    }

    const codeNorm = input.code ? normalizeInviteCode(input.code) : '';
    const tokenRaw = input.token?.trim() ?? '';
    if (!codeNorm && !tokenRaw) {
      rl.count += 1;
      throw new Error('Enter a valid invitation code or link.');
    }
    const codeHash = codeNorm ? sha256(codeNorm) : '';
    const tokenHash = tokenRaw ? sha256(tokenRaw) : '';

    let matchedRel: StoredRelationship | null = null;
    let matchedInv: StoredInvitation | null = null;

    for (const rel of Object.values(this.db.relationships)) {
      for (const inv of rel.invitations) {
        const codeMatch = codeHash && safeEqualHex(inv.codeHash, codeHash);
        const tokenMatch = tokenHash && safeEqualHex(inv.tokenHash, tokenHash);
        if (codeMatch || tokenMatch) {
          matchedRel = rel;
          matchedInv = inv;
          break;
        }
      }
      if (matchedRel) break;
    }

    if (!matchedRel || !matchedInv) {
      rl.count += 1;
      throw new Error('Invitation code not found.');
    }
    if (matchedInv.revoked || matchedInv.usedAt) {
      rl.count += 1;
      throw new Error('This invitation has already been used or revoked.');
    }
    if (new Date(matchedInv.expiresAt).getTime() <= Date.now()) {
      rl.count += 1;
      throw new Error('This invitation has expired. Ask your partner for a fresh code.');
    }
    if (matchedRel.members.length >= 2) {
      rl.count += 1;
      throw new Error('This private space already has two partners.');
    }

    const now = new Date().toISOString();
    matchedInv.usedAt = now;
    matchedInv.usedBy = userId;
    matchedRel.members.push({
      userId,
      role: 'partner',
      confirmed: false,
      joinedAt: now,
      lastActiveAt: now,
      activity: 'idle',
    });
    // Invalidate all remaining invitations once two members join
    for (const inv of matchedRel.invitations) {
      if (!inv.usedAt) inv.revoked = true;
    }
    this.inviteAttempts.delete(rateKey);
    this.scheduleSave();
    return this.getRelationshipSummary(userId)!;
  }

  public confirmPairing(userId: string): RelationshipSummary {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) throw new Error('No relationship space found.');
    const member = rel.members.find((m) => m.userId === userId);
    if (!member) throw new Error('Not a member of this space.');
    member.confirmed = true;
    member.lastActiveAt = new Date().toISOString();
    this.scheduleSave();
    return this.getRelationshipSummary(userId)!;
  }

  public leaveRelationship(userId: string) {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) return;
    if (rel.members.length <= 1) {
      this.deleteRelationshipData(rel.id);
    } else {
      rel.members = rel.members.filter((m) => m.userId !== userId);
      // Close any active rooms owned by the departing user
      for (const room of Object.values(this.db.rooms)) {
        if (room.relationshipId === rel.id && room.state !== 'completed') {
          room.state = 'paused';
          room.updatedAt = new Date().toISOString();
        }
      }
      this.scheduleSave();
    }
  }

  public deleteRelationshipData(relationshipId: string) {
    delete this.db.relationships[relationshipId];
    delete this.db.canvases[relationshipId];
    delete this.db.savedDrawings[relationshipId];
    delete this.db.memories[relationshipId];
    delete this.db.bucketList[relationshipId];
    delete this.db.privateNotes[relationshipId];
    delete this.db.customQuestions[relationshipId];
    delete this.db.favouriteGames[relationshipId];
    delete this.db.favouriteQuestions[relationshipId];
    delete this.db.dailyEntries[relationshipId];
    if (this.db.activityEvents) {
      delete this.db.activityEvents[relationshipId];
    }
    if (this.db.customDailyTasks) {
      delete this.db.customDailyTasks[relationshipId];
    }
    if (this.db.taskCompletions) {
      delete this.db.taskCompletions[relationshipId];
    }
    for (const [roomId, room] of Object.entries(this.db.rooms)) {
      if (room.relationshipId === relationshipId) {
        delete this.db.rooms[roomId];
      }
    }
    this.scheduleSave();
  }

  // ---- QUICK ACTIONS (LOVE YOU / MISS YOU) ----

  public listActivity(userId: string): ActivityEvent[] {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) return [];
    return this.db.activityEvents?.[rel.id] ?? [];
  }

  public sendQuickAction(userId: string, kind: QuickActionKind): {
    event: ActivityEvent;
    recentActivity: ActivityEvent[];
    cooldownMs: number;
  } {
    const sender = this.db.profiles[userId];
    if (!sender) throw new Error('Profile not found.');
    const rel = this.findRelationshipForUser(userId);
    if (!rel) throw new Error('Create or join a private space first.');

    const cooldownKey = `${userId}:${kind}`;
    const cooldownMs = 20_000;
    const now = Date.now();
    const nextAllowed = this.quickActionCooldowns.get(cooldownKey) ?? 0;
    if (now < nextAllowed) {
      const waitSec = Math.ceil((nextAllowed - now) / 1000);
      throw new Error(`Please wait ${waitSec}s before sending this again.`);
    }
    this.quickActionCooldowns.set(cooldownKey, now + cooldownMs);

    const safeName = sender.displayName.trim().slice(0, 32) || 'Your partner';
    const event: ActivityEvent = {
      id: crypto.randomUUID(),
      relationshipId: rel.id,
      senderId: userId,
      senderName: safeName,
      kind,
      title: kind === 'love_you' ? `A little reminder from ${safeName}` : 'Someone is missing you',
      message: kind === 'love_you' ? 'Your partner says they love you ❤️' : `${safeName} misses you 🥺`,
      createdAt: new Date(now).toISOString(),
    };

    if (!this.db.activityEvents) {
      this.db.activityEvents = {};
    }
    const existing = this.db.activityEvents[rel.id] ?? [];
    const updated = [event, ...existing].slice(0, 50);
    this.db.activityEvents[rel.id] = updated;
    this.scheduleSave();

    return { event, recentActivity: updated, cooldownMs };
  }

  // ---- MULTIPLAYER ROOM ENGINE ----

  private buildQuestionsForGame(relationshipId: string, gameId: string, totalRounds: number): GameQuestion[] {
    const game = getGameById(gameId);
    if (!game) throw new Error('Game not found.');
    const custom = (this.db.customQuestions[relationshipId] ?? [])
      .filter((c) => c.gameId === gameId)
      .map((c) => ({ id: c.id, prompt: c.prompt, category: 'custom' }));
    const pool = [...custom, ...game.questions];
    // Shuffle deterministically-random for variety
    for (let i = pool.length - 1; i > 0; i--) {
      const j = crypto.randomInt(0, i + 1);
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const count = Math.max(1, Math.min(totalRounds, Math.max(pool.length, 1)));
    return pool.slice(0, count);
  }

  public createRoom(userId: string, gameId: string, totalRounds?: number): RoomView {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) throw new Error('Create or join a private space first.');
    const game = getGameById(gameId);
    if (!game) throw new Error('Game not found.');

    const roundsCount = Math.max(1, Math.min(totalRounds ?? game.roundsDefault, 10));
    const questions = this.buildQuestionsForGame(rel.id, gameId, roundsCount);
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const scores: Record<string, number> = {};
    for (const m of rel.members) scores[m.userId] = 0;

    const rounds: StoredRound[] = questions.map((q, idx) => ({
      roundIndex: idx,
      question: q,
      activeUserId: game.turnBased ? rel.members[idx % rel.members.length]?.userId : undefined,
      startedAt: now,
      submissions: [],
      revealed: false,
    }));

    const room: StoredRoom = {
      id,
      code: generateRoomCode(),
      relationshipId: rel.id,
      hostId: userId,
      gameId,
      state: rel.members.length === 2 ? 'waiting' : 'waiting',
      totalRounds: rounds.length,
      currentRoundIndex: 0,
      rounds,
      readyUserIds: [userId],
      scores,
      createdAt: now,
      updatedAt: now,
      lastActionNote: 'Room created',
    };
    this.db.rooms[id] = room;
    this.setUserActivity(userId, 'playing');
    this.scheduleSave();
    return this.toRoomView(room, userId);
  }

  public joinRoomByCode(userId: string, code: string): RoomView {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) throw new Error('Create or join a private space first.');
    const norm = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const room = Object.values(this.db.rooms).find(
      (r) => r.relationshipId === rel.id && r.code === norm,
    );
    if (!room) throw new Error('Room code not found in your private space.');
    if (!(userId in room.scores)) room.scores[userId] = 0;
    if (!room.readyUserIds.includes(userId)) room.readyUserIds.push(userId);
    room.updatedAt = new Date().toISOString();
    if (room.state === 'waiting' && room.readyUserIds.length >= 2) {
      room.state = 'ready';
    }
    room.lastActionNote = `${this.db.profiles[userId]?.displayName ?? 'Partner'} joined the room`;
    this.setUserActivity(userId, 'playing');
    this.scheduleSave();
    return this.toRoomView(room, userId);
  }

  public getRoomForUser(userId: string, roomId: string): { room: StoredRoom; view: RoomView } {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) throw new Error('No relationship space.');
    const room = this.db.rooms[roomId];
    if (!room || room.relationshipId !== rel.id) {
      throw new Error('Room not found or unauthorized.');
    }
    return { room, view: this.toRoomView(room, userId) };
  }

  public getRoomRelationshipMembers(roomId: string): string[] {
    const room = this.db.rooms[roomId];
    if (!room) return [];
    const rel = this.db.relationships[room.relationshipId];
    return rel ? rel.members.map((m) => m.userId) : [];
  }

  public toggleReady(userId: string, roomId: string): RoomView {
    const { room } = this.getRoomForUser(userId, roomId);
    if (room.readyUserIds.includes(userId)) {
      room.readyUserIds = room.readyUserIds.filter((id) => id !== userId);
    } else {
      room.readyUserIds.push(userId);
    }
    if (room.state === 'waiting' || room.state === 'ready') {
      room.state = room.readyUserIds.length >= 2 ? 'ready' : 'waiting';
    }
    room.updatedAt = new Date().toISOString();
    this.scheduleSave();
    return this.toRoomView(room, userId);
  }

  public startRoom(userId: string, roomId: string): RoomView {
    const { room } = this.getRoomForUser(userId, roomId);
    const game = getGameById(room.gameId);
    if (!game) throw new Error('Game not found.');
    const now = Date.now();
    room.state = 'playing';
    room.currentRoundIndex = 0;
    const round = room.rounds[0];
    if (round) {
      round.startedAt = new Date(now).toISOString();
      if (game.timerSeconds) {
        round.deadlineAt = new Date(now + (game.timerSeconds + 2) * 1000).toISOString();
      }
    }
    room.updatedAt = new Date(now).toISOString();
    room.lastActionNote = 'Game started';
    this.scheduleSave();
    return this.toRoomView(room, userId);
  }

  public submitAnswer(userId: string, roomId: string, payload: AnswerPayload): RoomView {
    const { room } = this.getRoomForUser(userId, roomId);
    const rel = this.db.relationships[room.relationshipId];
    const game = getGameById(room.gameId);
    if (!rel || !game) throw new Error('Game session invalid.');
    if (room.state !== 'playing') {
      throw new Error('This round is not currently accepting answers.');
    }
    const round = room.rounds[room.currentRoundIndex];
    if (!round) throw new Error('Round not found.');
    if (round.submissions.some((s) => s.userId === userId)) {
      throw new Error('You have already submitted for this round.');
    }

    // Server-validated timer check for Game 14 (with small 2.5s latency grace)
    if (game.mode === 'timed-5s' && round.deadlineAt) {
      const late = Date.now() > new Date(round.deadlineAt).getTime() + 2500;
      if (late) {
        payload = { ...payload, text: payload.text?.trim() || '(Time ran out)' };
      }
    }

    // Sanitize audio clue size (ephemeral only, max ~450KB base64)
    if (payload.audioDataUrl && payload.audioDataUrl.length > 600_000) {
      throw new Error('Audio clue is too large. Please keep recordings under 12 seconds.');
    }

    const displayName = this.db.profiles[userId]?.displayName ?? 'Partner';
    round.submissions.push({
      userId,
      displayName,
      submittedAt: new Date().toISOString(),
      payload,
    });

    // If Bucket List game, automatically add submitted item to shared bucket list
    if (game.mode === 'bucket-list' && payload.bucketTitle?.trim()) {
      this.addBucketItem(userId, {
        title: payload.bucketTitle.trim().slice(0, 100),
        description: payload.bucketDescription?.trim().slice(0, 280) || '',
      });
    }

    // Check reveal threshold: both members (or single partner when solo testing before partner joins)
    const requiredCount = Math.max(1, rel.members.length);
    if (round.submissions.length >= requiredCount) {
      round.revealed = true;
      round.revealAt = new Date().toISOString();
      room.state = 'revealing';
      this.computeRoundScore(room, round, game.mode);
      room.lastActionNote = 'Both answers revealed';
    } else {
      room.lastActionNote = `${displayName} submitted privately`;
    }

    room.updatedAt = new Date().toISOString();
    this.scheduleSave();
    return this.toRoomView(room, userId);
  }

  private computeRoundScore(room: StoredRoom, round: StoredRound, mode: string) {
    if (round.submissions.length < 2) return;
    const [a, b] = round.submissions;
    const score = (uid: string, pts: number) => {
      room.scores[uid] = (room.scores[uid] ?? 0) + pts;
    };

    if (mode === 'choice-sync' || mode === 'khc' || mode === 'wyr') {
      if (a.payload.choice && b.payload.choice && a.payload.choice.toLowerCase() === b.payload.choice.toLowerCase()) {
        score(a.userId, 1);
        score(b.userId, 1);
      }
    } else if (mode === 'rating-10') {
      const rA = a.payload.rating ?? 0;
      const rB = b.payload.rating ?? 0;
      if (Math.abs(rA - rB) <= 1) {
        score(a.userId, 1);
        score(b.userId, 1);
      }
    } else if (mode === 'guess-partner') {
      const hostSub = a.userId === room.hostId ? a : b;
      const guestSub = a.userId === room.hostId ? b : a;
      const target = (hostSub.payload.choice || hostSub.payload.text || '').trim().toLowerCase();
      const guess = (guestSub.payload.choice || guestSub.payload.text || '').trim().toLowerCase();
      if (target && guess && (target === guess || target.includes(guess) || guess.includes(target))) {
        score(guestSub.userId, 1);
      }
    } else if (mode === 'two-truths') {
      const teller = round.submissions.find((s) => typeof s.payload.lieIndex === 'number');
      const guesser = round.submissions.find((s) => s.userId !== teller?.userId);
      if (teller && guesser && guesser.payload.choice !== undefined) {
        if (Number(guesser.payload.choice) === teller.payload.lieIndex) {
          score(guesser.userId, 1);
        } else {
          score(teller.userId, 1);
        }
      }
    } else if (mode === 'emoji-guess' || mode === 'audio-clue') {
      const giver = round.submissions.find((s) => !!s.payload.clueTitle);
      const guesser = round.submissions.find((s) => s.userId !== giver?.userId);
      if (giver?.payload.clueTitle && guesser?.payload.text) {
        const target = giver.payload.clueTitle.trim().toLowerCase();
        const guess = guesser.payload.text.trim().toLowerCase();
        if (target && (guess === target || target.includes(guess) || guess.includes(target))) {
          score(guesser.userId, 1);
        }
      }
    } else if (mode === 'read-mind') {
      const aPred = (a.payload.prediction ?? '').trim().toLowerCase();
      const bText = (b.payload.text ?? '').trim().toLowerCase();
      const bPred = (b.payload.prediction ?? '').trim().toLowerCase();
      const aText = (a.payload.text ?? '').trim().toLowerCase();
      if (aPred && bText && (aPred === bText || bText.includes(aPred))) score(a.userId, 1);
      if (bPred && aText && (bPred === aText || aText.includes(bPred))) score(b.userId, 1);
    } else {
      // Collaborative participation point for shared reflections
      score(a.userId, 1);
      score(b.userId, 1);
    }
  }

  public advanceRound(userId: string, roomId: string): RoomView {
    const { room } = this.getRoomForUser(userId, roomId);
    const game = getGameById(room.gameId);
    if (!game) throw new Error('Game not found.');

    // Clear ephemeral voice audio from previous round so recordings are never stored permanently
    const prevRound = room.rounds[room.currentRoundIndex];
    if (prevRound) {
      for (const s of prevRound.submissions) {
        if (s.payload.audioDataUrl) {
          delete s.payload.audioDataUrl;
          delete s.payload.audioMimeType;
        }
      }
    }

    if (room.currentRoundIndex + 1 >= room.totalRounds) {
      room.state = 'completed';
      room.lastActionNote = 'Game completed';
    } else {
      room.currentRoundIndex += 1;
      room.state = 'playing';
      const next = room.rounds[room.currentRoundIndex];
      const now = Date.now();
      next.startedAt = new Date(now).toISOString();
      if (game.timerSeconds) {
        next.deadlineAt = new Date(now + (game.timerSeconds + 2) * 1000).toISOString();
      }
      room.lastActionNote = `Round ${room.currentRoundIndex + 1} started`;
    }
    room.updatedAt = new Date().toISOString();
    this.scheduleSave();
    return this.toRoomView(room, userId);
  }

  public addCustomRoundQuestion(userId: string, roomId: string, prompt: string): RoomView {
    const { room } = this.getRoomForUser(userId, roomId);
    const round = room.rounds[room.currentRoundIndex];
    if (!round) throw new Error('Round not found.');
    const cleaned = prompt.trim().slice(0, 220);
    if (!cleaned) throw new Error('Question cannot be empty.');
    round.question = {
      id: crypto.randomUUID(),
      prompt: cleaned,
      category: 'custom',
    };
    round.submissions = [];
    round.revealed = false;
    room.state = 'playing';
    room.updatedAt = new Date().toISOString();
    this.addCustomQuestion(userId, room.gameId, cleaned);
    this.scheduleSave();
    return this.toRoomView(room, userId);
  }

  public rematchRoom(userId: string, roomId: string): RoomView {
    const { room } = this.getRoomForUser(userId, roomId);
    return this.createRoom(userId, room.gameId, room.totalRounds);
  }

  public closeRoom(userId: string, roomId: string): RoomView {
    const { room } = this.getRoomForUser(userId, roomId);
    // Clear any ephemeral audio clips
    for (const r of room.rounds) {
      for (const s of r.submissions) {
        delete s.payload.audioDataUrl;
        delete s.payload.audioMimeType;
      }
    }
    room.state = 'completed';
    room.updatedAt = new Date().toISOString();
    room.lastActionNote = 'Room closed';
    this.setUserActivity(userId, 'idle');
    this.scheduleSave();
    return this.toRoomView(room, userId);
  }

  /**
   * CRITICAL SECURITY INVARIANT:
   * Never expose the partner's submitted answer payload until `round.revealed` is true.
   */
  public toRoomView(room: StoredRoom, viewerUserId: string): RoomView {
    const rounds: GameRoundView[] = room.rounds.map((r) => ({
      roundIndex: r.roundIndex,
      question: r.question,
      activeUserId: r.activeUserId,
      startedAt: r.startedAt,
      deadlineAt: r.deadlineAt,
      revealed: r.revealed,
      revealAt: r.revealAt,
      submissions: r.submissions.map((s) => {
        const canSee = r.revealed || s.userId === viewerUserId;
        return {
          userId: s.userId,
          displayName: s.displayName,
          submittedAt: s.submittedAt,
          redacted: !canSee,
          payload: canSee ? s.payload : undefined,
        };
      }),
    }));

    return {
      id: room.id,
      code: room.code,
      relationshipId: room.relationshipId,
      hostId: room.hostId,
      gameId: room.gameId,
      state: room.state,
      totalRounds: room.totalRounds,
      currentRoundIndex: room.currentRoundIndex,
      rounds,
      readyUserIds: [...room.readyUserIds],
      scores: { ...room.scores },
      createdAt: room.createdAt,
      updatedAt: room.updatedAt,
      lastActionNote: room.lastActionNote,
    };
  }

  // ---- OUR LITTLE SPACE (REAL-TIME CANVAS) ----

  public getCanvas(userId: string): StoredCanvas {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) throw new Error('No relationship space.');
    if (!this.db.canvases[rel.id]) {
      this.db.canvases[rel.id] = {
        relationshipId: rel.id,
        strokes: [],
        redoStack: [],
        updatedAt: new Date().toISOString(),
        updatedByName: this.db.profiles[userId]?.displayName ?? 'Partner',
      };
    }
    return this.db.canvases[rel.id];
  }

  public addOrUpdateStroke(userId: string, strokeInput: {
    id: string;
    tool: DrawTool;
    color: string;
    size: number;
    points: DrawPoint[];
    text?: string;
    x?: number;
    y?: number;
  }): { relationshipId: string; stroke: DrawStroke } {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) throw new Error('Unauthorized.');
    const canvas = this.getCanvas(userId);
    const authorName = this.db.profiles[userId]?.displayName ?? 'Partner';

    // Idempotent check by stroke ID
    const existing = canvas.strokes.find((s) => s.id === strokeInput.id);
    if (existing) {
      if (existing.authorId !== userId) return { relationshipId: rel.id, stroke: existing };
      existing.points = strokeInput.points.slice(0, 2000);
      if (strokeInput.text !== undefined) existing.text = strokeInput.text.slice(0, 120);
      canvas.updatedAt = new Date().toISOString();
      canvas.updatedByName = authorName;
      this.scheduleSave();
      return { relationshipId: rel.id, stroke: existing };
    }

    const stroke: DrawStroke = {
      id: strokeInput.id.slice(0, 64),
      authorId: userId,
      authorName,
      tool: strokeInput.tool,
      color: strokeInput.color.slice(0, 32),
      size: Math.max(1, Math.min(48, strokeInput.size)),
      points: strokeInput.points.slice(0, 2000),
      text: strokeInput.text?.slice(0, 120),
      x: strokeInput.x,
      y: strokeInput.y,
      createdAt: new Date().toISOString(),
    };
    canvas.strokes.push(stroke);
    if (canvas.strokes.length > 600) {
      canvas.strokes = canvas.strokes.slice(-600);
    }
    canvas.redoStack = [];
    canvas.updatedAt = new Date().toISOString();
    canvas.updatedByName = authorName;
    this.setUserActivity(userId, 'drawing');
    this.scheduleSave();
    return { relationshipId: rel.id, stroke };
  }

  public appendStrokePoints(userId: string, strokeId: string, points: DrawPoint[]): string | null {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) return null;
    const canvas = this.getCanvas(userId);
    const existing = canvas.strokes.find((s) => s.id === strokeId);
    if (existing && existing.authorId === userId) {
      existing.points.push(...points.slice(0, 120));
      if (existing.points.length > 2500) existing.points = existing.points.slice(-2500);
      canvas.updatedAt = new Date().toISOString();
      this.scheduleSave();
    }
    return rel.id;
  }

  public undoLastStroke(userId: string): { relationshipId: string; strokeId: string | null } {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) throw new Error('Unauthorized.');
    const canvas = this.getCanvas(userId);
    if (canvas.strokes.length === 0) return { relationshipId: rel.id, strokeId: null };
    const popped = canvas.strokes.pop()!;
    canvas.redoStack.push(popped);
    canvas.updatedAt = new Date().toISOString();
    canvas.updatedByName = this.db.profiles[userId]?.displayName ?? 'Partner';
    this.scheduleSave();
    return { relationshipId: rel.id, strokeId: popped.id };
  }

  public redoLastStroke(userId: string): { relationshipId: string; stroke: DrawStroke | null } {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) throw new Error('Unauthorized.');
    const canvas = this.getCanvas(userId);
    if (canvas.redoStack.length === 0) return { relationshipId: rel.id, stroke: null };
    const restored = canvas.redoStack.pop()!;
    canvas.strokes.push(restored);
    canvas.updatedAt = new Date().toISOString();
    canvas.updatedByName = this.db.profiles[userId]?.displayName ?? 'Partner';
    this.scheduleSave();
    return { relationshipId: rel.id, stroke: restored };
  }

  public clearCanvas(userId: string): string {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) throw new Error('Unauthorized.');
    const canvas = this.getCanvas(userId);
    canvas.strokes = [];
    canvas.redoStack = [];
    canvas.previewDataUrl = undefined;
    canvas.updatedAt = new Date().toISOString();
    canvas.updatedByName = this.db.profiles[userId]?.displayName ?? 'Partner';
    this.scheduleSave();
    return rel.id;
  }

  public updateCanvasPreview(userId: string, previewDataUrl: string) {
    if (!previewDataUrl.startsWith('data:image/')) return;
    if (previewDataUrl.length > 450_000) return;
    const canvas = this.getCanvas(userId);
    canvas.previewDataUrl = previewDataUrl;
    canvas.updatedAt = new Date().toISOString();
    canvas.updatedByName = this.db.profiles[userId]?.displayName ?? 'Partner';
    this.scheduleSave();
  }

  public saveDrawing(userId: string, input: { title: string; previewDataUrl: string; alsoSaveMemory?: boolean }): SavedDrawing {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) throw new Error('Unauthorized.');
    if (!input.previewDataUrl.startsWith('data:image/')) {
      throw new Error('Invalid image preview format.');
    }
    const canvas = this.getCanvas(userId);
    const drawing: SavedDrawing = {
      id: crypto.randomUUID(),
      relationshipId: rel.id,
      title: input.title.trim().slice(0, 60) || 'Untitled Sketch',
      createdBy: userId,
      createdAt: new Date().toISOString(),
      previewDataUrl: input.previewDataUrl.slice(0, 900_000),
      strokes: JSON.parse(JSON.stringify(canvas.strokes)),
      favourite: false,
    };
    const list = this.db.savedDrawings[rel.id] ?? [];
    list.unshift(drawing);
    this.db.savedDrawings[rel.id] = list.slice(0, 50);
    canvas.previewDataUrl = drawing.previewDataUrl;
    canvas.updatedAt = drawing.createdAt;
    canvas.updatedByName = this.db.profiles[userId]?.displayName ?? 'Partner';

    if (input.alsoSaveMemory) {
      this.addMemory(userId, {
        type: 'drawing',
        title: drawing.title,
        content: `Shared drawing created in Our Little Space with ${drawing.strokes.length} strokes.`,
        imageDataUrl: drawing.previewDataUrl,
      });
    }
    this.scheduleSave();
    return drawing;
  }

  public listDrawings(userId: string): SavedDrawing[] {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) return [];
    return this.db.savedDrawings[rel.id] ?? [];
  }

  public toggleDrawingFavourite(userId: string, drawingId: string): SavedDrawing | null {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) return null;
    const item = (this.db.savedDrawings[rel.id] ?? []).find((d) => d.id === drawingId);
    if (!item) return null;
    item.favourite = !item.favourite;
    this.scheduleSave();
    return item;
  }

  public restoreDrawing(userId: string, drawingId: string): StoredCanvas {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) throw new Error('Unauthorized.');
    const item = (this.db.savedDrawings[rel.id] ?? []).find((d) => d.id === drawingId);
    if (!item) throw new Error('Drawing not found.');
    const canvas = this.getCanvas(userId);
    canvas.strokes = JSON.parse(JSON.stringify(item.strokes));
    canvas.redoStack = [];
    canvas.previewDataUrl = item.previewDataUrl;
    canvas.updatedAt = new Date().toISOString();
    canvas.updatedByName = this.db.profiles[userId]?.displayName ?? 'Partner';
    this.scheduleSave();
    return canvas;
  }

  public deleteDrawing(userId: string, drawingId: string): boolean {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) return false;
    const list = this.db.savedDrawings[rel.id] ?? [];
    const next = list.filter((d) => d.id !== drawingId);
    if (next.length === list.length) return false;
    this.db.savedDrawings[rel.id] = next;
    this.scheduleSave();
    return true;
  }

  // ---- MEMORIES, BUCKET LIST, NOTES, FAVOURITES, DAILY ----

  public addMemory(userId: string, input: {
    type: MemoryItem['type'];
    title: string;
    content: string;
    meta?: string;
    imageDataUrl?: string;
    encrypted?: boolean;
    iv?: string;
    salt?: string;
  }): MemoryItem {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) throw new Error('No relationship space.');
    if (input.imageDataUrl && !input.imageDataUrl.startsWith('data:image/')) {
      throw new Error('Invalid image URL.');
    }
    const item: MemoryItem = {
      id: crypto.randomUUID(),
      relationshipId: rel.id,
      type: input.type,
      title: input.title.trim().slice(0, 80) || 'Saved Memory',
      content: input.content.slice(0, 4000),
      meta: input.meta?.slice(0, 120),
      imageDataUrl: input.imageDataUrl?.slice(0, 900_000),
      favourite: false,
      encrypted: !!input.encrypted,
      iv: input.iv,
      salt: input.salt,
      createdBy: userId,
      createdAt: new Date().toISOString(),
    };
    const list = this.db.memories[rel.id] ?? [];
    list.unshift(item);
    this.db.memories[rel.id] = list;
    this.scheduleSave();
    return item;
  }

  public listMemories(userId: string): MemoryItem[] {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) return [];
    return this.db.memories[rel.id] ?? [];
  }

  public toggleMemoryFavourite(userId: string, id: string): MemoryItem | null {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) return null;
    const item = (this.db.memories[rel.id] ?? []).find((m) => m.id === id);
    if (!item) return null;
    item.favourite = !item.favourite;
    this.scheduleSave();
    return item;
  }

  public deleteMemory(userId: string, id: string): boolean {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) return false;
    const list = this.db.memories[rel.id] ?? [];
    const next = list.filter((m) => m.id !== id);
    if (next.length === list.length) return false;
    this.db.memories[rel.id] = next;
    this.scheduleSave();
    return true;
  }

  public addBucketItem(userId: string, input: { title: string; description?: string; photoDataUrl?: string }): BucketListItem {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) throw new Error('No relationship space.');
    const item: BucketListItem = {
      id: crypto.randomUUID(),
      relationshipId: rel.id,
      title: input.title.trim().slice(0, 100),
      description: (input.description ?? '').trim().slice(0, 320),
      completed: false,
      photoDataUrl: input.photoDataUrl?.startsWith('data:image/') ? input.photoDataUrl.slice(0, 600_000) : undefined,
      createdBy: userId,
      createdAt: new Date().toISOString(),
    };
    const list = this.db.bucketList[rel.id] ?? [];
    list.unshift(item);
    this.db.bucketList[rel.id] = list;
    this.scheduleSave();
    return item;
  }

  public listBucketItems(userId: string): BucketListItem[] {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) return [];
    return this.db.bucketList[rel.id] ?? [];
  }

  public updateBucketItem(userId: string, id: string, patch: Partial<Pick<BucketListItem, 'title' | 'description' | 'completed' | 'completedAt'>>): BucketListItem | null {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) return null;
    const item = (this.db.bucketList[rel.id] ?? []).find((b) => b.id === id);
    if (!item) return null;
    if (patch.title !== undefined) item.title = patch.title.trim().slice(0, 100);
    if (patch.description !== undefined) item.description = patch.description.trim().slice(0, 320);
    if (patch.completed !== undefined) {
      item.completed = patch.completed;
      item.completedAt = patch.completed ? (patch.completedAt ?? new Date().toISOString()) : undefined;
      if (patch.completed) {
        this.addMemory(userId, {
          type: 'bucket',
          title: item.title,
          content: item.description || 'Completed a shared bucket-list adventure.',
        });
      }
    }
    this.scheduleSave();
    return item;
  }

  public deleteBucketItem(userId: string, id: string): boolean {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) return false;
    const list = this.db.bucketList[rel.id] ?? [];
    const next = list.filter((b) => b.id !== id);
    if (next.length === list.length) return false;
    this.db.bucketList[rel.id] = next;
    this.scheduleSave();
    return true;
  }

  public addNote(userId: string, input: {
    text: string;
    encrypted?: boolean;
    iv?: string;
    salt?: string;
    replyToId?: string;
  }): PrivateNote {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) throw new Error('No relationship space.');
    const note: PrivateNote = {
      id: crypto.randomUUID(),
      relationshipId: rel.id,
      authorId: userId,
      authorName: this.db.profiles[userId]?.displayName ?? 'Partner',
      text: input.text.slice(0, 2000),
      favourite: false,
      encrypted: !!input.encrypted,
      iv: input.iv,
      salt: input.salt,
      createdAt: new Date().toISOString(),
      replyToId: input.replyToId,
    };
    const list = this.db.privateNotes[rel.id] ?? [];
    list.unshift(note);
    this.db.privateNotes[rel.id] = list.slice(0, 200);
    this.scheduleSave();
    return note;
  }

  public listNotes(userId: string): PrivateNote[] {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) return [];
    return this.db.privateNotes[rel.id] ?? [];
  }

  public updateNote(userId: string, id: string, patch: { reaction?: string; favourite?: boolean }): PrivateNote | null {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) return null;
    const note = (this.db.privateNotes[rel.id] ?? []).find((n) => n.id === id);
    if (!note) return null;
    if (patch.reaction !== undefined) note.reaction = patch.reaction.slice(0, 16);
    if (patch.favourite !== undefined) note.favourite = patch.favourite;
    this.scheduleSave();
    return note;
  }

  public deleteNote(userId: string, id: string): boolean {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) return false;
    const list = this.db.privateNotes[rel.id] ?? [];
    const next = list.filter((n) => n.id !== id);
    if (next.length === list.length) return false;
    this.db.privateNotes[rel.id] = next;
    this.scheduleSave();
    return true;
  }

  public toggleFavouriteGame(userId: string, gameId: string): string[] {
    const rel = this.findRelationshipForUser(userId);
    const key = rel ? rel.id : `u:${userId}`;
    const list = this.db.favouriteGames[key] ?? [];
    const next = list.includes(gameId) ? list.filter((id) => id !== gameId) : [...list, gameId];
    this.db.favouriteGames[key] = next;
    this.scheduleSave();
    return next;
  }

  public toggleFavouriteQuestion(userId: string, questionId: string): string[] {
    const rel = this.findRelationshipForUser(userId);
    const key = rel ? rel.id : `u:${userId}`;
    const list = this.db.favouriteQuestions[key] ?? [];
    const next = list.includes(questionId) ? list.filter((id) => id !== questionId) : [...list, questionId];
    this.db.favouriteQuestions[key] = next;
    this.scheduleSave();
    return next;
  }

  public addCustomQuestion(userId: string, gameId: string, prompt: string): CustomQuestion {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) throw new Error('No relationship space.');
    const cq: CustomQuestion = {
      id: crypto.randomUUID(),
      relationshipId: rel.id,
      gameId,
      prompt: prompt.trim().slice(0, 220),
      createdBy: userId,
      createdAt: new Date().toISOString(),
    };
    const list = this.db.customQuestions[rel.id] ?? [];
    list.unshift(cq);
    this.db.customQuestions[rel.id] = list;
    this.scheduleSave();
    return cq;
  }

  public getDailyState(userId: string): DailyState | null {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) return null;
    const dateKey = todayKey();
    const map = this.db.dailyEntries[rel.id] ?? {};
    const entry = map[dateKey] ?? { dateKey, answers: {}, challengeCompletedBy: [] };
    const partner = rel.members.find((m) => m.userId !== userId);
    const myAnswer = entry.answers[userId]?.text;
    const partnerAns = partner ? entry.answers[partner.userId]?.text : undefined;
    const revealed = !!myAnswer && (rel.members.length === 1 || !!partnerAns);
    const challenge = getDailyChallengeForDate(dateKey);

    return {
      dateKey,
      question: getDailyQuestionForDate(dateKey),
      myAnswer,
      partnerSubmitted: !!partnerAns,
      partnerAnswer: revealed ? partnerAns : undefined,
      revealed,
      challenge: {
        ...challenge,
        completedByMe: entry.challengeCompletedBy.includes(userId),
        completedByPartner: partner ? entry.challengeCompletedBy.includes(partner.userId) : false,
      },
    };
  }

  public submitDailyAnswer(userId: string, text: string): DailyState {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) throw new Error('No relationship space.');
    const dateKey = todayKey();
    if (!this.db.dailyEntries[rel.id]) this.db.dailyEntries[rel.id] = {};
    if (!this.db.dailyEntries[rel.id][dateKey]) {
      this.db.dailyEntries[rel.id][dateKey] = { dateKey, answers: {}, challengeCompletedBy: [] };
    }
    this.db.dailyEntries[rel.id][dateKey].answers[userId] = {
      text: text.trim().slice(0, 600),
      submittedAt: new Date().toISOString(),
    };
    this.scheduleSave();
    return this.getDailyState(userId)!;
  }

  public completeDailyChallenge(userId: string): DailyState {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) throw new Error('No relationship space.');
    const dateKey = todayKey();
    if (!this.db.dailyEntries[rel.id]) this.db.dailyEntries[rel.id] = {};
    if (!this.db.dailyEntries[rel.id][dateKey]) {
      this.db.dailyEntries[rel.id][dateKey] = { dateKey, answers: {}, challengeCompletedBy: [] };
    }
    const entry = this.db.dailyEntries[rel.id][dateKey];
    if (!entry.challengeCompletedBy.includes(userId)) {
      entry.challengeCompletedBy.push(userId);
      const challenge = getDailyChallengeForDate(dateKey);
      this.addMemory(userId, {
        type: 'challenge',
        title: challenge.title,
        content: challenge.prompt,
        meta: dateKey,
      });
    }
    this.scheduleSave();
    return this.getDailyState(userId)!;
  }

  // ---- DAILY CONNECTION (RELATIONSHIP-BUILDING JOURNEY) ----

  private computeStreaksAndMilestones(completions: StoredTaskCompletion[]) {
    const valid = completions.filter((c) => !c.skipped);
    const activeDaySet = new Set(valid.map((c) => c.dateKey));
    const sortedDays = Array.from(activeDaySet).sort();

    let longestStreak = 0;
    let running = 0;
    let prevTime = 0;
    for (const day of sortedDays) {
      const t = new Date(`${day}T00:00:00Z`).getTime();
      if (prevTime && Math.round((t - prevTime) / 86_400_000) === 1) {
        running += 1;
      } else {
        running = 1;
      }
      if (running > longestStreak) longestStreak = running;
      prevTime = t;
    }

    const today = todayKey();
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    let currentStreak = 0;
    if (activeDaySet.has(today) || activeDaySet.has(yesterday)) {
      let cursor = activeDaySet.has(today) ? today : yesterday;
      while (activeDaySet.has(cursor)) {
        currentStreak += 1;
        const prevDate = new Date(new Date(`${cursor}T00:00:00Z`).getTime() - 86_400_000);
        cursor = prevDate.toISOString().slice(0, 10);
      }
    }

    const totalCompletedActivities = valid.length;
    const milestones = RELATIONSHIP_MILESTONES.map((m) => {
      const metric = m.kind === 'streak' ? longestStreak : totalCompletedActivities;
      return {
        ...m,
        unlocked: metric >= m.target,
        progress: Math.min(m.target, metric),
      };
    });

    return {
      currentStreak,
      longestStreak,
      totalCompletedActivities,
      activeDays: sortedDays.length,
      lastCompletedDate: sortedDays.length > 0 ? sortedDays[sortedDays.length - 1] : undefined,
      milestones,
    };
  }

  public getDailyConnection(userId: string): DailyConnectionOverview | null {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) return null;
    const dateKey = todayKey();
    const partner = rel.members.find((m) => m.userId !== userId);
    const curated = getCuratedTasksForDate(dateKey);
    const customTasks = (this.db.customDailyTasks?.[rel.id] ?? []).slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const allCompletions = this.db.taskCompletions?.[rel.id] ?? [];
    const todayCompletions = allCompletions.filter((c) => c.dateKey === dateKey);

    const curatedViews: DailyTaskView[] = curated.map((t) => {
      const taskComps = todayCompletions.filter((c) => c.taskId === t.id);
      const myComp = taskComps.find((c) => c.userId === userId);
      const partnerComp = partner ? taskComps.find((c) => c.userId === partner.userId && !c.skipped) : undefined;
      const completedByMe = !!myComp && !myComp.skipped;
      const skippedByMe = !!myComp && !!myComp.skipped;
      const completedByPartner = !!partnerComp;
      const isDone =
        t.mode === 'shared'
          ? completedByMe || completedByPartner
          : completedByMe && (rel.members.length === 1 || completedByPartner);
      return {
        id: t.id,
        dateKey,
        title: t.title,
        prompt: t.prompt,
        category: t.category,
        mode: t.mode,
        estimatedMinutes: t.estimatedMinutes,
        isCustom: false,
        optionalSensitive: t.optionalSensitive,
        suggestedAction: t.suggestedAction,
        completedByMe,
        completedByPartner,
        skippedByMe,
        isDone,
        completions: taskComps.map(
          (c): DailyTaskCompletionView => ({
            userId: c.userId,
            displayName: c.displayName,
            completedAt: c.completedAt,
            note: c.note,
            skipped: c.skipped,
          }),
        ),
      };
    });

    const customViews: DailyTaskView[] = customTasks.slice(0, 6).map((t) => {
      const taskComps = todayCompletions.filter((c) => c.taskId === t.id);
      const myComp = taskComps.find((c) => c.userId === userId);
      const partnerComp = partner ? taskComps.find((c) => c.userId === partner.userId && !c.skipped) : undefined;
      const completedByMe = !!myComp && !myComp.skipped;
      const skippedByMe = !!myComp && !!myComp.skipped;
      const completedByPartner = !!partnerComp;
      const isDone =
        t.mode === 'shared'
          ? completedByMe || completedByPartner
          : completedByMe && (rel.members.length === 1 || completedByPartner);
      return {
        id: t.id,
        dateKey,
        title: t.title,
        prompt: t.prompt,
        category: t.category,
        mode: t.mode,
        estimatedMinutes: t.estimatedMinutes,
        isCustom: true,
        createdBy: t.createdByName,
        optionalSensitive: t.optionalSensitive,
        completedByMe,
        completedByPartner,
        skippedByMe,
        isDone,
        completions: taskComps.map(
          (c): DailyTaskCompletionView => ({
            userId: c.userId,
            displayName: c.displayName,
            completedAt: c.completedAt,
            note: c.note,
            skipped: c.skipped,
          }),
        ),
      };
    });

    const tasks = [...curatedViews, ...customViews];
    const completedCount = tasks.filter((t) => t.completedByMe || (t.mode === 'shared' && t.completedByPartner)).length;
    const totalCount = tasks.length;
    const percent = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

    const history: DailyHistoryEntry[] = allCompletions
      .filter((c) => !c.skipped)
      .sort((a, b) => b.completedAt.localeCompare(a.completedAt))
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
      progress: { completedCount, totalCount, percent },
      streaks: this.computeStreaksAndMilestones(allCompletions),
      history,
    };
  }

  public completeDailyTask(
    userId: string,
    input: { taskId: string; note?: string; skipped?: boolean; saveAsMemory?: boolean },
  ): DailyConnectionOverview {
    const profile = this.db.profiles[userId];
    const rel = this.findRelationshipForUser(userId);
    if (!profile || !rel) throw new Error('No relationship space.');

    const dateKey = todayKey();
    const curated = CURATED_DAILY_TASKS.find((t) => t.id === input.taskId);
    const custom = (this.db.customDailyTasks?.[rel.id] ?? []).find((t) => t.id === input.taskId);
    const taskMeta = curated ?? custom;
    if (!taskMeta) throw new Error('Daily task not found.');

    if (!this.db.taskCompletions) this.db.taskCompletions = {};
    const list = this.db.taskCompletions[rel.id] ?? [];
    const existingIdx = list.findIndex(
      (c) => c.dateKey === dateKey && c.taskId === input.taskId && c.userId === userId,
    );

    const record: StoredTaskCompletion = {
      id: existingIdx >= 0 ? list[existingIdx].id : crypto.randomUUID(),
      relationshipId: rel.id,
      dateKey,
      taskId: taskMeta.id,
      taskTitle: taskMeta.title,
      category: taskMeta.category,
      mode: taskMeta.mode,
      userId,
      displayName: profile.displayName,
      note: input.skipped ? undefined : input.note?.trim().slice(0, 800) || undefined,
      skipped: !!input.skipped,
      completedAt: new Date().toISOString(),
    };

    if (existingIdx >= 0) {
      list[existingIdx] = record;
    } else {
      list.push(record);
    }
    this.db.taskCompletions[rel.id] = list;

    if (!input.skipped && input.saveAsMemory && record.note) {
      this.addMemory(userId, {
        type: taskMeta.category === 'appreciation' ? 'appreciation' : 'challenge',
        title: taskMeta.title,
        content: record.note,
        meta: `${dateKey} · ${taskMeta.category}`,
      });
    }

    this.scheduleSave();
    return this.getDailyConnection(userId)!;
  }

  public addCustomDailyTask(
    userId: string,
    input: {
      title: string;
      prompt: string;
      category: DailyTaskCategory;
      mode: DailyTaskMode;
      estimatedMinutes?: number;
      optionalSensitive?: boolean;
    },
  ): { task: CustomDailyTask; dailyConnection: DailyConnectionOverview } {
    const profile = this.db.profiles[userId];
    const rel = this.findRelationshipForUser(userId);
    if (!profile || !rel) throw new Error('No relationship space.');

    const task: CustomDailyTask = {
      id: `custom-${crypto.randomUUID().slice(0, 8)}`,
      relationshipId: rel.id,
      title: input.title.trim().slice(0, 72),
      prompt: input.prompt.trim().slice(0, 260),
      category: input.category,
      mode: input.mode,
      estimatedMinutes: Math.max(1, Math.min(120, Math.round(input.estimatedMinutes ?? 5))),
      optionalSensitive: !!input.optionalSensitive,
      createdBy: userId,
      createdByName: profile.displayName,
      createdAt: new Date().toISOString(),
    };

    if (!this.db.customDailyTasks) this.db.customDailyTasks = {};
    this.db.customDailyTasks[rel.id] = [task, ...(this.db.customDailyTasks[rel.id] ?? [])].slice(0, 30);
    this.scheduleSave();
    return { task, dailyConnection: this.getDailyConnection(userId)! };
  }

  public deleteCustomDailyTask(userId: string, taskId: string): DailyConnectionOverview {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) throw new Error('No relationship space.');
    if (this.db.customDailyTasks?.[rel.id]) {
      this.db.customDailyTasks[rel.id] = this.db.customDailyTasks[rel.id].filter((t) => t.id !== taskId);
      this.scheduleSave();
    }
    return this.getDailyConnection(userId)!;
  }

  public deleteGameHistory(userId: string) {
    const rel = this.findRelationshipForUser(userId);
    if (!rel) return;
    for (const [id, room] of Object.entries(this.db.rooms)) {
      if (room.relationshipId === rel.id) {
        delete this.db.rooms[id];
      }
    }
    this.scheduleSave();
  }

  public exportData(userId: string) {
    const profile = this.db.profiles[userId];
    const rel = this.findRelationshipForUser(userId);
    if (!profile) throw new Error('Profile not found.');
    if (!rel) {
      return {
        exportedAt: new Date().toISOString(),
        profile: this.toPublicProfile(profile),
        relationship: null,
      };
    }
    return {
      exportedAt: new Date().toISOString(),
      profile: this.toPublicProfile(profile),
      relationship: this.getRelationshipSummary(userId),
      memories: this.db.memories[rel.id] ?? [],
      bucketList: this.db.bucketList[rel.id] ?? [],
      privateNotes: this.db.privateNotes[rel.id] ?? [],
      savedDrawings: (this.db.savedDrawings[rel.id] ?? []).map((d) => ({
        id: d.id,
        title: d.title,
        createdAt: d.createdAt,
        favourite: d.favourite,
        strokeCount: d.strokes.length,
      })),
      customQuestions: this.db.customQuestions[rel.id] ?? [],
      gameHistory: Object.values(this.db.rooms)
        .filter((r) => r.relationshipId === rel.id)
        .map((r) => this.toRoomView(r, userId)),
    };
  }

  public getDashboard(userId: string): RelationshipDashboard {
    const storedProfile = this.db.profiles[userId];
    if (!storedProfile) throw new Error('Profile not found.');
    const rel = this.findRelationshipForUser(userId);
    const favKey = rel ? rel.id : `u:${userId}`;

    if (!rel) {
      return {
        profile: this.toPublicProfile(storedProfile),
        relationship: null,
        activeRoom: null,
        recentRooms: [],
        favouriteGameIds: this.db.favouriteGames[favKey] ?? [],
        favouriteQuestionIds: this.db.favouriteQuestions[favKey] ?? [],
        customQuestions: [],
        daily: null,
        latestDrawing: null,
        counts: { memories: 0, drawings: 0, bucketItems: 0, bucketDone: 0, notes: 0, gamesPlayed: 0 },
        recentActivity: [],
        dailyConnection: null,
      };
    }

    const relRooms = Object.values(this.db.rooms)
      .filter((r) => r.relationshipId === rel.id)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const active = relRooms.find((r) => r.state !== 'completed') ?? null;
    const canvas = this.db.canvases[rel.id];
    const drawings = this.db.savedDrawings[rel.id] ?? [];
    const bucket = this.db.bucketList[rel.id] ?? [];

    return {
      profile: this.toPublicProfile(storedProfile),
      relationship: this.getRelationshipSummary(userId),
      activeRoom: active ? this.toRoomView(active, userId) : null,
      recentRooms: relRooms.slice(0, 6).map((r) => ({
        id: r.id,
        code: r.code,
        gameId: r.gameId,
        state: r.state,
        updatedAt: r.updatedAt,
        scores: r.scores,
      })),
      favouriteGameIds: this.db.favouriteGames[favKey] ?? [],
      favouriteQuestionIds: this.db.favouriteQuestions[favKey] ?? [],
      customQuestions: this.db.customQuestions[rel.id] ?? [],
      daily: this.getDailyState(userId),
      latestDrawing: canvas
        ? {
            id: drawings[0]?.id,
            title: drawings[0]?.title ?? 'Live Shared Canvas',
            updatedAt: canvas.updatedAt,
            updatedByName: canvas.updatedByName,
            previewDataUrl: canvas.previewDataUrl ?? drawings[0]?.previewDataUrl,
            strokeCount: canvas.strokes.length,
          }
        : null,
      counts: {
        memories: (this.db.memories[rel.id] ?? []).length,
        drawings: drawings.length,
        bucketItems: bucket.length,
        bucketDone: bucket.filter((b) => b.completed).length,
        notes: (this.db.privateNotes[rel.id] ?? []).length,
        gamesPlayed: relRooms.filter((r) => r.state === 'completed').length,
      },
      recentActivity: this.db.activityEvents?.[rel.id] ?? [],
      dailyConnection: this.getDailyConnection(userId),
    };
  }
}
