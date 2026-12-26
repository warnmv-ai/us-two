import { useState } from 'react';
import {
  Award,
  Check,
  Clock,
  Flame,
  Heart,
  History,
  Plus,
  SkipForward,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { DAILY_TASK_CATEGORIES } from '../shared/dailyTasks.ts';
import { apiRequest, playSoftChime } from '../lib/api.ts';
import { triggerHaptic } from '../lib/firebaseAuth.ts';
import type {
  DailyConnectionOverview,
  DailyTaskCategory,
  DailyTaskMode,
  DailyTaskView,
  NavSection,
  Profile,
} from '../shared/types.ts';

interface DailyConnectionViewProps {
  profile: Profile;
  partnerName?: string;
  dailyConnection: DailyConnectionOverview;
  onUpdated: (overview: DailyConnectionOverview) => void;
  onNavigate: (section: NavSection) => void;
  onNotify: (msg: string, tone?: 'default' | 'error') => void;
}

const CATEGORY_LABEL: Record<DailyTaskCategory, string> = {
  communication: 'Communication',
  trust: 'Trust',
  appreciation: 'Appreciation',
  romance: 'Romance',
  fun: 'Fun',
  memories: 'Memories',
  future: 'Future',
};

export function DailyConnectionView({
  profile,
  partnerName,
  dailyConnection,
  onUpdated,
  onNavigate,
  onNotify,
}: DailyConnectionViewProps) {
  const [tab, setTab] = useState<'today' | 'milestones' | 'history'>('today');
  const [categoryFilter, setCategoryFilter] = useState<'all' | DailyTaskCategory>('all');
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [saveAsMemory, setSaveAsMemory] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newPrompt, setNewPrompt] = useState('');
  const [newCategory, setNewCategory] = useState<DailyTaskCategory>('appreciation');
  const [newMode, setNewMode] = useState<DailyTaskMode>('shared');
  const [newMinutes, setNewMinutes] = useState(5);
  const [newSensitive, setNewSensitive] = useState(false);
  const [creating, setCreating] = useState(false);

  const { tasks, progress, streaks, history } = dailyConnection;
  const visibleTasks =
    categoryFilter === 'all' ? tasks : tasks.filter((t) => t.category === categoryFilter);

  const handleComplete = async (task: DailyTaskView, skipped = false) => {
    setBusyId(task.id);
    try {
      const res = await apiRequest<{ dailyConnection: DailyConnectionOverview }>(
        '/api/daily/tasks/complete',
        {
          method: 'POST',
          body: JSON.stringify({
            taskId: task.id,
            note: skipped ? undefined : noteDraft.trim() || undefined,
            skipped,
            saveAsMemory: skipped ? false : saveAsMemory && Boolean(noteDraft.trim()),
          }),
        },
      );
      onUpdated(res.dailyConnection);
      setActiveTaskId(null);
      setNoteDraft('');
      if (!skipped) {
        triggerHaptic(profile.hapticsEnabled !== false, [18, 35, 22]);
        playSoftChime(profile.soundEnabled, 'save');
        onNotify(
          saveAsMemory && noteDraft.trim()
            ? 'Completed and saved to your Memories.'
            : 'Daily activity completed together.',
        );
      } else {
        onNotify('Skipped gently — you never have to share anything uncomfortable.');
      }
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newPrompt.trim()) {
      onNotify('Add both a title and a thoughtful prompt.', 'error');
      return;
    }
    setCreating(true);
    try {
      const res = await apiRequest<{ dailyConnection: DailyConnectionOverview }>(
        '/api/daily/tasks/custom',
        {
          method: 'POST',
          body: JSON.stringify({
            title: newTitle.trim(),
            prompt: newPrompt.trim(),
            category: newCategory,
            mode: newMode,
            estimatedMinutes: newMinutes,
            optionalSensitive: newSensitive,
          }),
        },
      );
      onUpdated(res.dailyConnection);
      setShowCreateModal(false);
      setNewTitle('');
      setNewPrompt('');
      setNewSensitive(false);
      playSoftChime(profile.soundEnabled, 'save');
      onNotify('Custom daily task added for both of you.');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteCustom = async (taskId: string) => {
    try {
      const res = await apiRequest<{ dailyConnection: DailyConnectionOverview }>(
        `/api/daily/tasks/custom/${encodeURIComponent(taskId)}`,
        { method: 'DELETE' },
      );
      onUpdated(res.dailyConnection);
      onNotify('Custom task removed.');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  const handleSuggestedAction = (action: DailyTaskView['suggestedAction']) => {
    if (action === 'canvas') onNavigate('canvas');
    else if (action === 'games') onNavigate('games');
    else if (action === 'memories') onNavigate('memories');
    else if (action === 'love_you' || action === 'miss_you') onNavigate('home');
  };

  return (
    <div className="space-y-7">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1.5">
          <p className="text-xs text-[var(--text-muted)]">
            Shared relationship journey · {dailyConnection.dateKey}
          </p>
          <h1 className="font-display text-3xl sm:text-4xl tracking-tight text-[var(--text-primary)]">
            Daily Connection
          </h1>
          <p className="text-sm text-[var(--text-secondary)] max-w-xl">
            Small, meaningful habits that keep you two close. Every sensitive prompt is always optional — move at a pace that feels safe for both of you.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowCreateModal(true)}
          className="btn-primary inline-flex min-h-[46px] items-center justify-center gap-2 rounded-2xl px-5 text-sm font-semibold whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" /> Create custom task
        </button>
      </div>

      {/* Progress & Streaks Overview */}
      <section className="glass-panel rounded-3xl p-5 sm:p-6 space-y-5">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div className="space-y-1">
            <div className="text-xs text-[var(--text-muted)]">Today’s progress</div>
            <div className="font-display text-2xl sm:text-3xl text-[var(--text-primary)] tabular-nums">
              {progress.percent}%
            </div>
            <div className="text-xs text-[var(--text-secondary)] tabular-nums">
              {progress.completedCount} of {progress.totalCount} done
            </div>
          </div>

          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
              <Flame className="h-3.5 w-3.5 text-[var(--accent)]" /> Current streak
            </div>
            <div className="font-display text-2xl sm:text-3xl text-[var(--text-primary)] tabular-nums">
              {streaks.currentStreak}d
            </div>
            <div className="text-xs text-[var(--text-secondary)]">Consecutive days</div>
          </div>

          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
              <Award className="h-3.5 w-3.5 text-[var(--accent)]" /> Best streak
            </div>
            <div className="font-display text-2xl sm:text-3xl text-[var(--text-primary)] tabular-nums">
              {streaks.longestStreak}d
            </div>
            <div className="text-xs text-[var(--text-secondary)]">Personal best</div>
          </div>

          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
              <Heart className="h-3.5 w-3.5 text-[var(--accent)]" /> Moments built
            </div>
            <div className="font-display text-2xl sm:text-3xl text-[var(--text-primary)] tabular-nums">
              {streaks.totalCompletedActivities}
            </div>
            <div className="text-xs text-[var(--text-secondary)] tabular-nums">
              Across {streaks.activeDays} days
            </div>
          </div>
        </div>

        <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-canvas)]/70">
          <div
            className="h-full rounded-full bg-[var(--accent)] transition-all duration-500"
            style={{ width: `${progress.percent}%` }}
          />
        </div>
      </section>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] pb-3">
        <div className="flex max-w-full items-center gap-5 overflow-x-auto">
          {[
            { id: 'today', label: 'Today’s Tasks', icon: Sparkles },
            { id: 'milestones', label: 'Milestones', icon: Award },
            { id: 'history', label: 'History', icon: History },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id as 'today' | 'milestones' | 'history')}
                className={`inline-flex min-h-[40px] shrink-0 items-center gap-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'text-[var(--accent)] underline underline-offset-8 decoration-[var(--accent)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {tab === 'today' && (
          <select
            aria-label="Filter tasks by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'all' | DailyTaskCategory)}
            className="min-h-[38px] max-w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)]"
          >
            <option value="all">All categories</option>
            {DAILY_TASK_CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* TODAY TAB */}
      {tab === 'today' && (
        <div className="space-y-4">
          {visibleTasks.length === 0 ? (
            <div className="glass-panel rounded-3xl p-8 text-center text-sm text-[var(--text-secondary)]">
              No tasks in this category today. Switch categories or create a custom task for you two.
            </div>
          ) : (
            visibleTasks.map((task) => {
              const isOpen = activeTaskId === task.id;
              const partnerComp = task.completions.find((c) => c.userId !== profile.id && !c.skipped);
              const myComp = task.completions.find((c) => c.userId === profile.id && !c.skipped);

              return (
                <article
                  key={task.id}
                  className="glass-panel rounded-3xl p-5 sm:p-6 space-y-4 transition-colors hover:border-[var(--accent)]/40"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--text-muted)]">
                        <span className="font-medium text-[var(--accent)]">
                          {CATEGORY_LABEL[task.category]}
                        </span>
                        <span>·</span>
                        <span>{task.mode === 'shared' ? 'Shared moment' : 'Both partners'}</span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Clock className="h-3 w-3" /> {task.estimatedMinutes} min
                        </span>
                        {task.isCustom && (
                          <>
                            <span>·</span>
                            <span>Added by {task.createdBy ?? 'partner'}</span>
                          </>
                        )}
                        {task.optionalSensitive && (
                          <>
                            <span>·</span>
                            <span>Optional / skip anytime</span>
                          </>
                        )}
                      </div>
                      <h2 className="font-display text-xl sm:text-2xl text-[var(--text-primary)]">
                        {task.title}
                      </h2>
                      <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
                        {task.prompt}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {task.completedByMe ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)]">
                          <Check className="h-4 w-4" /> Completed
                        </span>
                      ) : task.skippedByMe ? (
                        <span className="text-xs text-[var(--text-muted)]">Skipped today</span>
                      ) : null}

                      {task.isCustom && (
                        <button
                          type="button"
                          onClick={() => handleDeleteCustom(task.id)}
                          aria-label={`Remove custom task ${task.title}`}
                          className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-hairline)] text-[var(--text-muted)] hover:text-rose-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Partner & My Status / Notes */}
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[var(--text-secondary)]">
                    <span>
                      You:{' '}
                      <strong className="font-medium text-[var(--text-primary)]">
                        {task.completedByMe ? 'Done' : task.skippedByMe ? 'Skipped' : 'Not yet'}
                      </strong>
                    </span>
                    <span>
                      {partnerName ?? 'Partner'}:{' '}
                      <strong className="font-medium text-[var(--text-primary)]">
                        {task.completedByPartner ? 'Done' : 'Waiting'}
                      </strong>
                    </span>
                  </div>

                  {(myComp?.note || partnerComp?.note) && (
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      {myComp?.note && (
                        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/45 p-3.5 text-xs">
                          <span className="block text-[11px] text-[var(--text-muted)] mb-1">Your reflection</span>
                          <p className="text-[var(--text-primary)] leading-relaxed">{myComp.note}</p>
                        </div>
                      )}
                      {partnerComp?.note && (
                        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--accent-soft)] p-3.5 text-xs">
                          <span className="block text-[11px] text-[var(--accent)] mb-1">
                            {partnerName ?? partnerComp.displayName}’s reflection
                          </span>
                          <p className="text-[var(--text-primary)] leading-relaxed">{partnerComp.note}</p>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Inline Reflection Composer */}
                  {isOpen && (
                    <div className="space-y-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/45 p-4">
                      <textarea
                        rows={3}
                        maxLength={800}
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value)}
                        placeholder="Optional note or reflection for your partner..."
                        className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 p-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                          <input
                            type="checkbox"
                            checked={saveAsMemory}
                            onChange={(e) => setSaveAsMemory(e.target.checked)}
                            className="accent-[var(--accent)]"
                          />
                          <span>Save note to our Memories vault</span>
                        </label>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setActiveTaskId(null);
                              setNoteDraft('');
                            }}
                            className="btn-glass min-h-[40px] rounded-xl px-4 text-xs"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={busyId === task.id}
                            onClick={() => handleComplete(task, false)}
                            className="btn-primary min-h-[40px] rounded-xl px-4 text-xs font-semibold"
                          >
                            {busyId === task.id ? 'Saving...' : 'Complete activity'}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Action Row */}
                  {!isOpen && (
                    <div className="flex flex-wrap items-center gap-2.5 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTaskId(task.id);
                          setNoteDraft(myComp?.note ?? '');
                        }}
                        className="btn-primary inline-flex min-h-[42px] items-center gap-1.5 rounded-2xl px-4 text-xs font-semibold whitespace-nowrap"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>{task.completedByMe ? 'Edit reflection' : 'Complete'}</span>
                      </button>

                      {task.suggestedAction && (
                        <button
                          type="button"
                          onClick={() => handleSuggestedAction(task.suggestedAction)}
                          className="btn-glass inline-flex min-h-[42px] items-center gap-1.5 rounded-2xl px-4 text-xs font-medium whitespace-nowrap"
                        >
                          {task.suggestedAction === 'love_you'
                            ? 'Go to Love You'
                            : task.suggestedAction === 'miss_you'
                              ? 'Go to Miss You'
                              : task.suggestedAction === 'canvas'
                                ? 'Open Our Little Space'
                                : task.suggestedAction === 'games'
                                  ? 'Play a game'
                                  : 'Open Memories'}
                        </button>
                      )}

                      {!task.completedByMe && !task.skippedByMe && (
                        <button
                          type="button"
                          disabled={busyId === task.id}
                          onClick={() => handleComplete(task, true)}
                          className="inline-flex min-h-[42px] items-center gap-1.5 rounded-2xl px-3 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors whitespace-nowrap"
                        >
                          <SkipForward className="h-3.5 w-3.5" /> Skip gently
                        </button>
                      )}
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      )}

      {/* MILESTONES TAB */}
      {tab === 'milestones' && (
        <div className="grid gap-4 sm:grid-cols-2">
          {streaks.milestones.map((m) => {
            const pct = Math.round((m.progress / m.target) * 100);
            return (
              <div
                key={m.id}
                className={`glass-panel rounded-3xl p-5 space-y-3 ${
                  m.unlocked ? 'border-[var(--accent)]/50' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-display text-lg text-[var(--text-primary)]">{m.label}</h3>
                    <p className="text-xs text-[var(--text-secondary)]">{m.description}</p>
                  </div>
                  <span
                    className={`text-xs font-medium shrink-0 ${
                      m.unlocked ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {m.unlocked ? 'Unlocked' : `${m.progress}/${m.target}`}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-canvas)]/70">
                  <div
                    className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* HISTORY TAB */}
      {tab === 'history' && (
        <div className="space-y-3">
          {history.length === 0 ? (
            <div className="glass-panel rounded-3xl p-8 text-center text-sm text-[var(--text-secondary)]">
              Completed activities and reflections will gather here as your relationship journal.
            </div>
          ) : (
            history.map((item, idx) => (
              <div
                key={`${item.taskId}-${item.completedAt}-${idx}`}
                className="glass-panel rounded-2xl p-4 sm:p-5 space-y-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                  <span>
                    <span className="text-[var(--accent)]">{CATEGORY_LABEL[item.category]}</span> ·{' '}
                    {item.completedByName}
                  </span>
                  <span className="tabular-nums">{item.dateKey}</span>
                </div>
                <div className="font-display text-lg text-[var(--text-primary)]">{item.title}</div>
                {item.note && (
                  <p className="text-sm leading-relaxed text-[var(--text-secondary)]">{item.note}</p>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* Custom Task Modal */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
          onClick={() => setShowCreateModal(false)}
        >
          <form
            onSubmit={handleCreateCustom}
            onClick={(e) => e.stopPropagation()}
            className="glass-panel-strong w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-3xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-2xl text-[var(--text-primary)]">Add custom task</h2>
              <button
                type="button"
                aria-label="Close custom task dialog"
                onClick={() => setShowCreateModal(false)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs text-[var(--text-secondary)]">Task title</label>
              <input
                type="text"
                required
                maxLength={72}
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="e.g. Cook the same meal on video call"
                className="w-full min-h-[44px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 px-4 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs text-[var(--text-secondary)]">Prompt / guidance</label>
              <textarea
                rows={3}
                required
                maxLength={260}
                value={newPrompt}
                onChange={(e) => setNewPrompt(e.target.value)}
                placeholder="Describe what you’d love to share or do together..."
                className="w-full rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 p-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs text-[var(--text-secondary)]">Category</label>
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as DailyTaskCategory)}
                  className="w-full min-h-[42px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)]"
                >
                  {DAILY_TASK_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs text-[var(--text-secondary)]">Completion style</label>
                <select
                  value={newMode}
                  onChange={(e) => setNewMode(e.target.value as DailyTaskMode)}
                  className="w-full min-h-[42px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)]"
                >
                  <option value="shared">Shared (either completes)</option>
                  <option value="individual">Both partners reflect</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={newSensitive}
                  onChange={(e) => setNewSensitive(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                <span>Mark as gentle / always optional</span>
              </label>
              <input
                type="number"
                min={1}
                max={120}
                value={newMinutes}
                onChange={(e) => setNewMinutes(Number(e.target.value) || 5)}
                aria-label="Estimated minutes"
                className="w-20 min-h-[38px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 px-2.5 text-xs text-center text-[var(--text-primary)]"
              />
            </div>

            <button
              type="submit"
              disabled={creating}
              className="btn-primary w-full min-h-[48px] rounded-2xl text-sm font-semibold disabled:opacity-60"
            >
              {creating ? 'Adding...' : 'Add to our Daily Connection'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
