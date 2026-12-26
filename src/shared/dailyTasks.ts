import type { DailyTaskCategory, DailyTaskMode } from './types.ts';

export interface CuratedDailyTaskTemplate {
  id: string;
  title: string;
  prompt: string;
  category: DailyTaskCategory;
  mode: DailyTaskMode;
  estimatedMinutes: number;
  optionalSensitive?: boolean;
  /** Optional deep-link suggestion inside UsTwo */
  suggestedAction?: 'love_you' | 'miss_you' | 'canvas' | 'games' | 'memories';
}

export const DAILY_TASK_CATEGORIES: Array<{
  id: DailyTaskCategory;
  label: string;
  description: string;
}> = [
  { id: 'communication', label: 'Communication', description: 'Listen deeply and stay curious' },
  { id: 'trust', label: 'Trust', description: 'Build emotional safety at your own pace' },
  { id: 'appreciation', label: 'Appreciation', description: 'Notice the quiet things you value' },
  { id: 'romance', label: 'Romance', description: 'Keep warmth and tenderness alive' },
  { id: 'fun', label: 'Fun', description: 'Play, laugh, and stay light together' },
  { id: 'memories', label: 'Memories', description: 'Honor the story you are building' },
  { id: 'future', label: 'Future', description: 'Dream and plan what comes next' },
];

export const CURATED_DAILY_TASKS: CuratedDailyTaskTemplate[] = [
  // Appreciation
  {
    id: 'app-three-things',
    title: 'Three things I appreciate',
    prompt: 'Tell your partner three specific things you appreciate about them today — even the small ones.',
    category: 'appreciation',
    mode: 'individual',
    estimatedMinutes: 3,
    suggestedAction: 'memories',
  },
  {
    id: 'app-short-note',
    title: 'Leave a quiet appreciation note',
    prompt: 'Write a short appreciation note your partner can re-read on a stressful day.',
    category: 'appreciation',
    mode: 'individual',
    estimatedMinutes: 3,
    suggestedAction: 'memories',
  },
  {
    id: 'app-unnoticed-effort',
    title: 'Notice an unseen effort',
    prompt: 'Name one effort your partner made recently that might have gone unnoticed, and thank them for it.',
    category: 'appreciation',
    mode: 'individual',
    estimatedMinutes: 2,
  },
  {
    id: 'app-calm-presence',
    title: 'What brings me peace about you',
    prompt: 'Share one way your partner helps you feel calmer, steadier, or more like yourself.',
    category: 'appreciation',
    mode: 'individual',
    estimatedMinutes: 3,
  },
  {
    id: 'app-proud-of-you',
    title: 'A moment I felt proud of you',
    prompt: 'Tell your partner one thing they handled well lately that made you quietly proud of them.',
    category: 'appreciation',
    mode: 'individual',
    estimatedMinutes: 2,
  },

  // Communication
  {
    id: 'com-10min-talk',
    title: 'Ten uninterrupted minutes',
    prompt: 'Spend 10 minutes talking without phones or multitasking — just listening to how the other really is.',
    category: 'communication',
    mode: 'shared',
    estimatedMinutes: 10,
  },
  {
    id: 'com-meaningful-q',
    title: 'Ask one meaningful question',
    prompt: 'Ask your partner a thoughtful question you have never asked before, and listen without rushing.',
    category: 'communication',
    mode: 'shared',
    estimatedMinutes: 6,
  },
  {
    id: 'com-love-need',
    title: 'How I need to be loved this week',
    prompt: 'Share one simple thing that would help you feel extra supported and loved over the next few days.',
    category: 'communication',
    mode: 'individual',
    estimatedMinutes: 4,
  },
  {
    id: 'com-happy-today',
    title: 'What made me happy today',
    prompt: 'Tell your partner the smallest moment from today that lifted your mood or made you smile.',
    category: 'communication',
    mode: 'individual',
    estimatedMinutes: 2,
  },
  {
    id: 'com-check-in',
    title: 'Energy & heart check-in',
    prompt: 'Rate your energy from 1–10 and share one word for how your heart feels right now.',
    category: 'communication',
    mode: 'individual',
    estimatedMinutes: 2,
  },

  // Romance
  {
    id: 'rom-unexpected-love',
    title: 'Send an unexpected Love You',
    prompt: 'Send a surprise Love You reminder right now — no occasion needed.',
    category: 'romance',
    mode: 'individual',
    estimatedMinutes: 1,
    suggestedAction: 'love_you',
  },
  {
    id: 'rom-miss-you',
    title: 'Let them know you miss them',
    prompt: 'Tap Miss You and share one tiny detail about them you are missing today.',
    category: 'romance',
    mode: 'individual',
    estimatedMinutes: 1,
    suggestedAction: 'miss_you',
  },
  {
    id: 'rom-first-crush',
    title: 'When you caught my eye',
    prompt: 'Describe one early moment when you realized you were genuinely falling for your partner.',
    category: 'romance',
    mode: 'individual',
    estimatedMinutes: 4,
  },
  {
    id: 'rom-draw-heart',
    title: 'Leave a tiny doodle for them',
    prompt: 'Open Our Little Space and leave a quick warm sketch, word, or heart for your partner to find.',
    category: 'romance',
    mode: 'individual',
    estimatedMinutes: 3,
    suggestedAction: 'canvas',
  },
  {
    id: 'rom-compliment-voice',
    title: 'A voice or text compliment',
    prompt: 'Send a sincere compliment about something you adore about your partner’s voice, laugh, or warmth.',
    category: 'romance',
    mode: 'individual',
    estimatedMinutes: 2,
  },

  // Trust
  {
    id: 'tru-never-told',
    title: 'Something I never told you',
    prompt: 'If you feel comfortable, share one gentle, honest thought or story you have not shared before. Always optional.',
    category: 'trust',
    mode: 'individual',
    estimatedMinutes: 5,
    optionalSensitive: true,
  },
  {
    id: 'tru-safe-moment',
    title: 'When I feel safest with you',
    prompt: 'Describe a moment or habit where you feel completely understood and safe around your partner.',
    category: 'trust',
    mode: 'individual',
    estimatedMinutes: 4,
  },
  {
    id: 'tru-gentle-worry',
    title: 'One small worry to lighten',
    prompt: 'Optionally share a small worry on your mind this week so you do not have to carry it completely alone.',
    category: 'trust',
    mode: 'individual',
    estimatedMinutes: 5,
    optionalSensitive: true,
  },
  {
    id: 'tru-promise-week',
    title: 'Keep one small promise',
    prompt: 'Pick one tiny promise you can both easily keep today — like texting goodnight or sharing a photo.',
    category: 'trust',
    mode: 'shared',
    estimatedMinutes: 2,
  },
  {
    id: 'tru-repair-style',
    title: 'How to reconnect after tension',
    prompt: 'Share what helps you soften and feel close again when you two have a busy or tense moment.',
    category: 'trust',
    mode: 'individual',
    estimatedMinutes: 4,
    optionalSensitive: true,
  },

  // Fun
  {
    id: 'fun-couple-challenge',
    title: 'Complete a fun couple challenge',
    prompt: 'Play one quick round of a lighthearted UsTwo game together and laugh at the reveal.',
    category: 'fun',
    mode: 'shared',
    estimatedMinutes: 5,
    suggestedAction: 'games',
  },
  {
    id: 'fun-two-person-doodle',
    title: 'Finish each other’s doodle',
    prompt: 'One partner starts a silly shape in Our Little Space; the other turns it into a masterpiece.',
    category: 'fun',
    mode: 'shared',
    estimatedMinutes: 4,
    suggestedAction: 'canvas',
  },
  {
    id: 'fun-song-mood',
    title: 'Share a song for today',
    prompt: 'Send each other one song title that matches your mood today — or reminds you of the other.',
    category: 'fun',
    mode: 'shared',
    estimatedMinutes: 2,
  },
  {
    id: 'fun-emoji-story',
    title: 'Summarize your day in 3 emojis',
    prompt: 'Describe how your day went using only three emojis, then let your partner guess the story.',
    category: 'fun',
    mode: 'shared',
    estimatedMinutes: 3,
  },
  {
    id: 'fun-mini-laugh',
    title: 'Make each other smile once',
    prompt: 'Share a wholesome joke, funny memory, or silly photo that you know will make your partner laugh.',
    category: 'fun',
    mode: 'individual',
    estimatedMinutes: 2,
  },

  // Memories
  {
    id: 'mem-special-memory',
    title: 'Share one special memory',
    prompt: 'Recall one memory together that still feels warm whenever it crosses your mind.',
    category: 'memories',
    mode: 'individual',
    estimatedMinutes: 4,
    suggestedAction: 'memories',
  },
  {
    id: 'mem-favorite-ordinary',
    title: 'An ordinary day I cherish',
    prompt: 'Tell your partner about a simple, everyday moment together that meant more than you said at the time.',
    category: 'memories',
    mode: 'individual',
    estimatedMinutes: 3,
  },
  {
    id: 'mem-first-inside-joke',
    title: 'Our best inside joke',
    prompt: 'Revisit a funny phrase or inside joke only the two of you truly understand.',
    category: 'memories',
    mode: 'shared',
    estimatedMinutes: 2,
  },
  {
    id: 'mem-milestone-save',
    title: 'Save a milestone from this month',
    prompt: 'Add one small win or milestone from your relationship lately to your shared Memories vault.',
    category: 'memories',
    mode: 'shared',
    estimatedMinutes: 3,
    suggestedAction: 'memories',
  },

  // Future
  {
    id: 'fut-plan-activity',
    title: 'Plan one future activity',
    prompt: 'Pick one date idea, video-call night, or weekend plan to look forward to together.',
    category: 'future',
    mode: 'shared',
    estimatedMinutes: 5,
    suggestedAction: 'memories',
  },
  {
    id: 'fut-next-reunion',
    title: 'First thing when we meet',
    prompt: 'Share the very first small thing you want to do the next time you are side by side.',
    category: 'future',
    mode: 'individual',
    estimatedMinutes: 2,
  },
  {
    id: 'fut-dream-season',
    title: 'One dream for next year',
    prompt: 'Share one experience or place you would love to explore together in the coming year.',
    category: 'future',
    mode: 'individual',
    estimatedMinutes: 4,
  },
  {
    id: 'fut-small-tradition',
    title: 'Invent a new ritual',
    prompt: 'Agree on one tiny weekly ritual you can both keep up — like Sunday voice notes or Friday games.',
    category: 'future',
    mode: 'shared',
    estimatedMinutes: 4,
  },
];

export const RELATIONSHIP_MILESTONES: Array<{
  id: string;
  label: string;
  description: string;
  kind: 'streak' | 'total';
  target: number;
}> = [
  { id: 'first-step', label: 'First Spark', description: 'Completed your first Daily Connection activity', kind: 'total', target: 1 },
  { id: 'streak-3', label: '3-Day Rhythm', description: 'Showed up together for 3 consecutive days', kind: 'streak', target: 3 },
  { id: 'streak-7', label: 'One Full Week', description: '7 straight days of choosing each other', kind: 'streak', target: 7 },
  { id: 'total-15', label: '15 Shared Moments', description: '15 meaningful daily activities completed', kind: 'total', target: 15 },
  { id: 'streak-14', label: 'Two-Week Habit', description: '14 consecutive days of intentional connection', kind: 'streak', target: 14 },
  { id: 'streak-30', label: '30-Day Bond', description: 'A whole month of daily relationship rituals', kind: 'streak', target: 30 },
  { id: 'total-50', label: '50 Moments Built', description: '50 completed connection activities together', kind: 'total', target: 50 },
  { id: 'total-100', label: '100 Little Promises', description: '100 meaningful tasks completed in UsTwo', kind: 'total', target: 100 },
];

/** Simple deterministic hash so every partner sees the same curated tasks on a given day without repetition across adjacent days. */
function hashDateKey(dateKey: string): number {
  let h = 2166136261;
  for (let i = 0; i < dateKey.length; i++) {
    h ^= dateKey.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * Selects 3 varied daily tasks across distinct categories for a dateKey,
 * ensuring the day mixes individual reflection, shared connection, and warmth/fun.
 */
export function getCuratedTasksForDate(dateKey: string): CuratedDailyTaskTemplate[] {
  const byCategory = new Map<DailyTaskCategory, CuratedDailyTaskTemplate[]>();
  for (const t of CURATED_DAILY_TASKS) {
    const arr = byCategory.get(t.category) ?? [];
    arr.push(t);
    byCategory.set(t.category, arr);
  }

  const orderedCategories: DailyTaskCategory[] = [
    'appreciation',
    'communication',
    'romance',
    'fun',
    'memories',
    'future',
    'trust',
  ];

  // Use day index so adjacent days always rotate categories cleanly
  const epochDays = Math.floor(new Date(`${dateKey}T00:00:00Z`).getTime() / 86_400_000);
  const seed = Number.isFinite(epochDays) ? Math.abs(epochDays) : hashDateKey(dateKey);

  const pickedCategories = [
    orderedCategories[seed % orderedCategories.length],
    orderedCategories[(seed + 2) % orderedCategories.length],
    orderedCategories[(seed + 5) % orderedCategories.length],
  ];

  return pickedCategories.map((cat, idx) => {
    const pool = byCategory.get(cat) ?? CURATED_DAILY_TASKS;
    const item = pool[Math.floor((seed + idx * 3) / orderedCategories.length + idx) % pool.length];
    return item;
  });
}
