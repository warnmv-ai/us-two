import { useState, useEffect, useMemo } from 'react';
import { motion } from 'framer-motion';
import { Clock, Heart, Play, Search, Shuffle, X } from 'lucide-react';
import { GAME_CATEGORIES, GAMES } from '../shared/games.ts';
import type { GameCategory, GameDefinition, RelationshipDashboard } from '../shared/types.ts';

interface GamesLibraryProps {
  dashboard: RelationshipDashboard;
  onStartGame: (gameId: string, rounds?: number) => void;
  onToggleFavourite: (gameId: string) => void;
  onSurpriseMe: () => void;
}

export function GamesLibrary({ dashboard, onStartGame, onToggleFavourite, onSurpriseMe }: GamesLibraryProps) {
  const [category, setCategory] = useState<GameCategory | 'all' | 'favourites'>('all');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<GameDefinition | null>(null);
  const [roundCount, setRoundCount] = useState<number>(5);

  useEffect(() => {
    if (selected) setRoundCount(selected.roundsDefault);
  }, [selected]);

  const favSet = useMemo(() => new Set(dashboard.favouriteGameIds), [dashboard.favouriteGameIds]);
  const recentIds = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const r of dashboard.recentRooms) {
      if (!seen.has(r.gameId)) {
        seen.add(r.gameId);
        out.push(r.gameId);
      }
    }
    return out;
  }, [dashboard.recentRooms]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return GAMES.filter((g) => {
      if (category === 'favourites' && !favSet.has(g.id)) return false;
      if (category !== 'all' && category !== 'favourites' && g.category !== category) return false;
      if (!q) return true;
      return (
        g.name.toLowerCase().includes(q) ||
        g.shortDesc.toLowerCase().includes(q) ||
        g.category.toLowerCase().includes(q)
      );
    });
  }, [category, query, favSet]);

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1.5">
          <p className="text-xs text-[var(--text-muted)]">20 handcrafted games · No AI required</p>
          <h1 className="font-display text-3xl sm:text-4xl text-[var(--text-primary)] tracking-tight">
            Game Library
          </h1>
        </div>
        <button
          type="button"
          onClick={onSurpriseMe}
          className="btn-glass inline-flex min-h-[44px] items-center justify-center gap-2 rounded-2xl px-4 text-sm font-medium whitespace-nowrap shrink-0"
        >
          <Shuffle className="h-4 w-4 text-[var(--accent)]" />
          <span>Surprise Me</span>
        </button>
      </div>

      {/* Search + Category Segmented Controls */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="relative w-full min-w-0 flex-1 md:max-w-md">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search games or moods..."
            aria-label="Search games"
            className="w-full min-h-[44px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-glass)] pl-10 pr-4 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none backdrop-blur-md"
          />
        </div>

        <div className="flex max-w-full min-w-0 items-center gap-1 overflow-x-auto rounded-2xl bg-[var(--bg-glass)] p-1 border border-[var(--border-hairline)]">
          {GAME_CATEGORIES.map((cat) => {
            const active = category === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategory(cat.id)}
                className={`min-h-[38px] rounded-xl px-3.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Recently Played */}
      {category === 'all' && !query && recentIds.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-medium text-[var(--text-secondary)]">Recently played</h2>
          <div className="flex gap-3 overflow-x-auto pb-1">
            {recentIds.map((gid) => {
              const g = GAMES.find((x) => x.id === gid);
              if (!g) return null;
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setSelected(g)}
                  className="glass-panel min-w-[210px] rounded-2xl p-4 text-left transition-transform active:scale-[0.98] shrink-0"
                >
                  <div className="text-[11px] text-[var(--text-muted)] capitalize">
                    {g.category} · {g.estimatedMinutes} min
                  </div>
                  <div className="mt-1 font-display text-base text-[var(--text-primary)] truncate">
                    {g.name}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Grid of all 20 games */}
      {filtered.length === 0 ? (
        <div className="glass-panel rounded-3xl p-10 text-center space-y-2">
          <p className="font-display text-xl text-[var(--text-primary)]">No games match that filter</p>
          <p className="text-sm text-[var(--text-secondary)]">Try clearing your search or choosing All Games.</p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((game) => {
            const isFav = favSet.has(game.id);
            return (
              <div
                key={game.id}
                className="glass-panel group flex h-full flex-col justify-between rounded-3xl p-5 transition-colors hover:border-[var(--accent)]/50"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs text-[var(--text-muted)] capitalize tabular-nums">
                      {String(game.number).padStart(2, '0')} · {game.category} · {game.estimatedMinutes} min
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFavourite(game.id);
                      }}
                      aria-label={isFav ? `Remove ${game.name} from favourites` : `Favourite ${game.name}`}
                      className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--accent)] transition-colors"
                    >
                      <Heart className={`h-4 w-4 ${isFav ? 'fill-[var(--accent)] text-[var(--accent)]' : ''}`} />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSelected(game)}
                    className="w-full text-left space-y-1.5"
                  >
                    <h3 className="font-display text-xl text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
                      {game.name}
                    </h3>
                    <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
                      {game.shortDesc}
                    </p>
                  </button>
                </div>

                <div className="mt-auto flex items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-3.5 text-xs">
                  <span className="text-[var(--text-muted)]">
                    {game.turnBased ? 'Turn-based' : 'Simultaneous'} · {game.roundsDefault} rounds
                  </span>
                  <button
                    type="button"
                    onClick={() => onStartGame(game.id, game.roundsDefault)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-3 font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)] transition-colors whitespace-nowrap"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    <span>Play</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Game Instructions Drawer / Modal */}
      {selected && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
          onClick={() => setSelected(null)}
        >
          <motion.div
            initial={{ opacity: 0, y: 28 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="glass-panel-strong w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-6 sm:p-7 pb-safe space-y-5"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="text-xs text-[var(--text-muted)] capitalize">
                  Game {selected.number} · {selected.category} · {selected.turnBased ? 'Turn-based' : 'Simultaneous'}
                </div>
                <h2 className="font-display text-2xl sm:text-3xl text-[var(--text-primary)]">
                  {selected.name}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                aria-label="Close game details"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
              {selected.instructions}
            </p>

            <div className="flex items-center justify-between gap-4 border-y border-[var(--border-hairline)] py-3.5 text-sm">
              <div className="flex items-center gap-2 text-[var(--text-secondary)]">
                <Clock className="h-4 w-4 text-[var(--accent)]" />
                <span>About {selected.estimatedMinutes} minutes</span>
              </div>
              <div className="flex items-center gap-2">
                <label htmlFor="roundsSelect" className="text-xs text-[var(--text-muted)]">
                  Rounds
                </label>
                <select
                  id="roundsSelect"
                  value={roundCount}
                  onChange={(e) => setRoundCount(Number(e.target.value))}
                  className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                >
                  {[2, 3, 4, 5, 6, 8].map((n) => (
                    <option key={n} value={n}>{n}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-col gap-2.5 sm:flex-row">
              <button
                type="button"
                onClick={() => {
                  const id = selected.id;
                  const count = roundCount;
                  setSelected(null);
                  onStartGame(id, count);
                }}
                className="btn-primary flex flex-1 min-h-[48px] items-center justify-center gap-2 rounded-2xl text-sm font-semibold"
              >
                <Play className="h-4 w-4 fill-current" />
                <span>Create room & play</span>
              </button>
              <button
                type="button"
                onClick={() => onToggleFavourite(selected.id)}
                className="btn-glass flex min-h-[48px] items-center justify-center gap-2 rounded-2xl px-5 text-sm font-medium"
              >
                <Heart className={`h-4 w-4 ${favSet.has(selected.id) ? 'fill-[var(--accent)] text-[var(--accent)]' : ''}`} />
                <span>{favSet.has(selected.id) ? 'Saved' : 'Favourite'}</span>
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}
