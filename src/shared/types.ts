export type ThemeMode = 'dark' | 'light';

export type AvatarId = 'rose-pebble' | 'pearl-moon' | 'burgundy-glass' | 'ivory-arch' | 'blush-aura' | 'obsidian-halo';

export type NavSection = 'home' | 'daily' | 'games' | 'canvas' | 'memories' | 'settings';

export type GameCategory = 'romantic' | 'funny' | 'flirty' | 'deep';

export type GameMode =
  | 'guess-partner'
  | 'choice-sync'
  | 'free-text'
  | 'truth-dare'
  | 'emoji-guess'
  | 'audio-clue'
  | 'two-truths'
  | 'rating-10'
  | 'one-word'
  | 'khc'
  | 'timed-5s'
  | 'read-mind'
  | 'turn-qa'
  | 'appreciation-3'
  | 'bucket-list'
  | 'wyr';

export type RoomState =
  | 'waiting'
  | 'ready'
  | 'starting'
  | 'playing'
  | 'revealing'
  | 'completed'
  | 'paused'
  | 'reconnecting';

export interface Profile {
  id: string;
  displayName: string;
  email?: string;
  avatarId: AvatarId;
  createdAt: string;
  soundEnabled: boolean;
  notificationsEnabled: boolean;
  drawingAlertsEnabled: boolean;
  loveYouAlertsEnabled?: boolean;
  missYouAlertsEnabled?: boolean;
  hapticsEnabled?: boolean;
  widgetShowPreviewOnLock?: boolean;
  widgetShowPartnerNameOnLock?: boolean;
  dailyTaskRemindersEnabled?: boolean;
  dailyTaskReminderTime?: string;
  googleLinkedEmail?: string;
  theme: ThemeMode;
}

export type QuickActionKind = 'love_you' | 'miss_you';

export interface ActivityEvent {
  id: string;
  relationshipId: string;
  senderId: string;
  senderName: string;
  kind: QuickActionKind;
  title: string;
  message: string;
  createdAt: string;
}

export interface PartnerSummary {
  id: string;
  displayName: string;
  avatarId: AvatarId;
  online: boolean;
  lastActiveAt: string;
  activity: 'idle' | 'drawing' | 'playing';
  confirmed: boolean;
}

export interface RelationshipSummary {
  id: string;
  name: string;
  createdAt: string;
  members: PartnerSummary[];
  paired: boolean;
  myConfirmed: boolean;
  hasPendingInvite: boolean;
  inviteExpiresAt?: string;
}

export interface GameQuestion {
  id: string;
  prompt: string;
  category?: string;
  difficulty?: 'sweet' | 'deeper' | 'bold';
  options?: string[];
  optionA?: string;
  optionB?: string;
}

export interface GameDefinition {
  id: string;
  number: number;
  name: string;
  shortDesc: string;
  category: GameCategory;
  mode: GameMode;
  estimatedMinutes: number;
  roundsDefault: number;
  turnBased: boolean;
  timerSeconds?: number;
  instructions: string;
  questions: GameQuestion[];
}

export interface RoundSubmission {
  userId: string;
  displayName: string;
  submittedAt: string;
  payload?: AnswerPayload;
  redacted?: boolean;
}

export interface AnswerPayload {
  text?: string;
  choice?: string;
  choices?: string[];
  rating?: number;
  prediction?: string;
  statements?: [string, string, string];
  lieIndex?: number;
  emojis?: string;
  hint?: string;
  clueTitle?: string;
  audioDataUrl?: string;
  audioMimeType?: string;
  items?: string[];
  skipped?: boolean;
  truthOrDareType?: 'truth' | 'romantic' | 'funny' | 'flirty' | 'deep';
  completed?: boolean;
  vote?: string;
  bucketTitle?: string;
  bucketDescription?: string;
}

export interface GameRoundView {
  roundIndex: number;
  question: GameQuestion;
  activeUserId?: string;
  startedAt: string;
  deadlineAt?: string;
  submissions: RoundSubmission[];
  revealed: boolean;
  revealAt?: string;
}

export interface RoomView {
  id: string;
  code: string;
  relationshipId: string;
  hostId: string;
  gameId: string;
  state: RoomState;
  totalRounds: number;
  currentRoundIndex: number;
  rounds: GameRoundView[];
  readyUserIds: string[];
  scores: Record<string, number>;
  createdAt: string;
  updatedAt: string;
  lastActionNote?: string;
}

export interface DrawPoint {
  x: number;
  y: number;
  p: number;
}

export type DrawTool = 'pencil' | 'marker' | 'eraser' | 'text';

export interface DrawStroke {
  id: string;
  authorId: string;
  authorName: string;
  tool: DrawTool;
  color: string;
  size: number;
  points: DrawPoint[];
  text?: string;
  x?: number;
  y?: number;
  createdAt: string;
  undone?: boolean;
}

export interface SavedDrawing {
  id: string;
  relationshipId: string;
  title: string;
  createdBy: string;
  createdAt: string;
  previewDataUrl: string;
  strokes: DrawStroke[];
  favourite: boolean;
  encrypted?: boolean;
}

export interface MemoryItem {
  id: string;
  relationshipId: string;
  type: 'answer' | 'confession' | 'drawing' | 'question' | 'appreciation' | 'challenge' | 'bucket' | 'note';
  title: string;
  content: string;
  meta?: string;
  imageDataUrl?: string;
  favourite: boolean;
  encrypted?: boolean;
  iv?: string;
  salt?: string;
  createdBy: string;
  createdAt: string;
}

export interface BucketListItem {
  id: string;
  relationshipId: string;
  title: string;
  description: string;
  completed: boolean;
  completedAt?: string;
  photoDataUrl?: string;
  createdBy: string;
  createdAt: string;
}

export interface PrivateNote {
  id: string;
  relationshipId: string;
  authorId: string;
  authorName: string;
  text: string;
  reaction?: string;
  favourite: boolean;
  encrypted: boolean;
  iv?: string;
  salt?: string;
  createdAt: string;
  replyToId?: string;
}

export interface CustomQuestion {
  id: string;
  relationshipId: string;
  gameId: string;
  prompt: string;
  createdBy: string;
  createdAt: string;
}

export type DailyTaskCategory =
  | 'communication'
  | 'trust'
  | 'appreciation'
  | 'romance'
  | 'fun'
  | 'memories'
  | 'future';

export type DailyTaskMode = 'individual' | 'shared';

export interface DailyTaskCompletionView {
  userId: string;
  displayName: string;
  completedAt: string;
  note?: string;
  skipped?: boolean;
}

export interface DailyTaskView {
  id: string;
  dateKey: string;
  title: string;
  prompt: string;
  category: DailyTaskCategory;
  mode: DailyTaskMode;
  estimatedMinutes: number;
  isCustom: boolean;
  createdBy?: string;
  optionalSensitive?: boolean;
  suggestedAction?: 'love_you' | 'miss_you' | 'canvas' | 'games' | 'memories';
  completedByMe: boolean;
  completedByPartner: boolean;
  skippedByMe: boolean;
  isDone: boolean;
  completions: DailyTaskCompletionView[];
}

export interface CustomDailyTask {
  id: string;
  relationshipId: string;
  title: string;
  prompt: string;
  category: DailyTaskCategory;
  mode: DailyTaskMode;
  estimatedMinutes: number;
  optionalSensitive?: boolean;
  createdBy: string;
  createdByName: string;
  createdAt: string;
}

export interface StreakMilestoneView {
  id: string;
  label: string;
  description: string;
  kind: 'streak' | 'total';
  target: number;
  unlocked: boolean;
  progress: number;
}

export interface DailyStreakSummary {
  currentStreak: number;
  longestStreak: number;
  totalCompletedActivities: number;
  activeDays: number;
  lastCompletedDate?: string;
  milestones: StreakMilestoneView[];
}

export interface DailyHistoryEntry {
  dateKey: string;
  taskId: string;
  title: string;
  category: DailyTaskCategory;
  mode: DailyTaskMode;
  completedByName: string;
  note?: string;
  completedAt: string;
}

export interface DailyConnectionOverview {
  dateKey: string;
  tasks: DailyTaskView[];
  customTasks: CustomDailyTask[];
  progress: {
    completedCount: number;
    totalCount: number;
    percent: number;
  };
  streaks: DailyStreakSummary;
  history: DailyHistoryEntry[];
}

export interface DailyState {
  dateKey: string;
  question: GameQuestion;
  myAnswer?: string;
  partnerSubmitted: boolean;
  partnerAnswer?: string;
  revealed: boolean;
  challenge: {
    id: string;
    title: string;
    prompt: string;
    completedByMe: boolean;
    completedByPartner: boolean;
  };
}

export interface RelationshipDashboard {
  profile: Profile;
  relationship: RelationshipSummary | null;
  activeRoom: RoomView | null;
  recentRooms: Array<{
    id: string;
    code: string;
    gameId: string;
    state: RoomState;
    updatedAt: string;
    scores: Record<string, number>;
  }>;
  favouriteGameIds: string[];
  favouriteQuestionIds: string[];
  customQuestions: CustomQuestion[];
  daily: DailyState | null;
  latestDrawing: {
    id?: string;
    title: string;
    updatedAt: string;
    updatedByName: string;
    previewDataUrl?: string;
    strokeCount: number;
  } | null;
  counts: {
    memories: number;
    drawings: number;
    bucketItems: number;
    bucketDone: number;
    notes: number;
    gamesPlayed: number;
  };
  recentActivity?: ActivityEvent[];
  dailyConnection?: DailyConnectionOverview | null;
}
