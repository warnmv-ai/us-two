import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowLeft,
  Bookmark,
  Check,
  Copy,
  Eye,
  Lock,
  Mic,
  Plus,
  RotateCcw,
  SkipForward,
  Square,
  Timer as TimerIcon,
} from 'lucide-react';
import { getGameById } from '../shared/games.ts';
import { apiRequest, playSoftChime } from '../lib/api.ts';
import { AvatarDisc } from './AvatarDisc.tsx';
import type { AnswerPayload, GameRoundView, PartnerSummary, Profile, RelationshipSummary, RoomView } from '../shared/types.ts';

interface GameRoomViewProps {
  room: RoomView;
  profile: Profile;
  relationship: RelationshipSummary | null;
  onRoomUpdated: (room: RoomView) => void;
  onExit: () => void;
  onNotify: (msg: string, tone?: 'default' | 'error') => void;
}

const QUICK_EMOJIS = ['🌙', '☕', '✈️', '🌹', '😂', '💭', '🎧', '💌', '🔥', '🫶', '🌧️', '🍷', '✨', '🏡', '🎶', '🥺'];
const TOD_TYPES: Array<{ id: 'truth' | 'romantic' | 'funny' | 'flirty' | 'deep'; label: string }> = [
  { id: 'truth', label: 'Truth' },
  { id: 'romantic', label: 'Romantic' },
  { id: 'funny', label: 'Funny' },
  { id: 'flirty', label: 'Flirty' },
  { id: 'deep', label: 'Deep' },
];

export function GameRoomView({
  room,
  profile,
  relationship,
  onRoomUpdated,
  onExit,
  onNotify,
}: GameRoomViewProps) {
  const game = getGameById(room.gameId);
  const members: PartnerSummary[] = relationship?.members ?? [];
  const partner = members.find((m) => m.id !== profile.id) ?? null;
  const currentRound: GameRoundView | undefined = room.rounds[room.currentRoundIndex];
  const mySubmission = currentRound?.submissions.find((s) => s.userId === profile.id);
  const partnerSubmission = currentRound?.submissions.find((s) => s.userId !== profile.id);

  // Reusable input states across all 20 modes
  const [textAnswer, setTextAnswer] = useState('');
  const [choice, setChoice] = useState('');
  const [prediction, setPrediction] = useState('');
  const [rating, setRating] = useState(7);
  const [truths, setTruths] = useState<[string, string, string]>(['', '', '']);
  const [lieIndex, setLieIndex] = useState(2);
  const [emojiInput, setEmojiInput] = useState('');
  const [clueTitle, setClueTitle] = useState('');
  const [hintText, setHintText] = useState('');
  const [items3, setItems3] = useState<[string, string, string]>(['', '', '']);
  const [bucketTitle, setBucketTitle] = useState('');
  const [bucketDesc, setBucketDesc] = useState('');
  const [todType, setTodType] = useState<'truth' | 'romantic' | 'funny' | 'flirty' | 'deep'>('truth');
  const [customPrompt, setCustomPrompt] = useState('');
  const [showCustomInput, setShowCustomInput] = useState(false);
  const [busy, setBusy] = useState(false);
  const [timeLeft, setTimeLeft] = useState<number | null>(null);

  // Ephemeral voice recording (Game 7: Guess the Song)
  const [recording, setRecording] = useState(false);
  const [audioDataUrl, setAudioDataUrl] = useState<string | null>(null);
  const [audioMimeType, setAudioMimeType] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordTimerRef = useRef<number | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    return () => {
      if (recordTimerRef.current) window.clearTimeout(recordTimerRef.current);
      if (recorderRef.current?.state === 'recording') {
        recorderRef.current.stop();
      }
    };
  }, []);

  // Reset per round
  useEffect(() => {
    setTextAnswer('');
    setChoice('');
    setPrediction('');
    setRating(7);
    setTruths(['', '', '']);
    setLieIndex(2);
    setEmojiInput('');
    setClueTitle('');
    setHintText('');
    setItems3(['', '', '']);
    setBucketTitle('');
    setBucketDesc('');
    setAudioDataUrl(null);
    setAudioMimeType(null);
  }, [room.id, room.currentRoundIndex]);

  // Soft chime on reveal
  const prevRevealedRef = useRef(false);
  useEffect(() => {
    if (currentRound?.revealed && !prevRevealedRef.current) {
      playSoftChime(profile.soundEnabled, 'reveal');
    }
    prevRevealedRef.current = !!currentRound?.revealed;
  }, [currentRound?.revealed, profile.soundEnabled]);

  // Server-validated countdown for Game 14 (5-Second Challenge)
  useEffect(() => {
    if (game?.mode !== 'timed-5s' || !currentRound?.deadlineAt || room.state !== 'playing') {
      setTimeLeft(null);
      return;
    }
    const deadlineMs = new Date(currentRound.deadlineAt).getTime();
    const tick = () => {
      const rem = Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000));
      setTimeLeft(rem);
    };
    tick();
    const id = window.setInterval(tick, 200);
    return () => window.clearInterval(id);
  }, [game?.mode, currentRound?.deadlineAt, room.state]);

  if (!game || !currentRound) {
    return (
      <div className="glass-panel rounded-3xl p-8 text-center">
        <p className="text-sm text-[var(--text-secondary)]">Loading game session...</p>
      </div>
    );
  }

  const isHost = room.hostId === profile.id;
  const isTurnOwner = !game.turnBased || !currentRound.activeUserId || currentRound.activeUserId === profile.id;

  const copyRoomCode = async () => {
    try {
      await navigator.clipboard.writeText(room.code);
      onNotify(`Room code ${room.code} copied.`);
    } catch {
      onNotify(`Room code: ${room.code}`);
    }
  };

  const handleToggleReady = async () => {
    setBusy(true);
    try {
      const res = await apiRequest<{ room: RoomView }>(`/api/rooms/${room.id}/ready`, { method: 'POST' });
      onRoomUpdated(res.room);
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleStart = async () => {
    setBusy(true);
    try {
      const res = await apiRequest<{ room: RoomView }>(`/api/rooms/${room.id}/start`, { method: 'POST' });
      onRoomUpdated(res.room);
      playSoftChime(profile.soundEnabled, 'tap');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const submitPayload = async (payload: AnswerPayload) => {
    setBusy(true);
    try {
      const res = await apiRequest<{ room: RoomView }>(`/api/rooms/${room.id}/submit`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      onRoomUpdated(res.room);
      playSoftChime(profile.soundEnabled, 'tap');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleNext = async () => {
    setBusy(true);
    try {
      const res = await apiRequest<{ room: RoomView }>(`/api/rooms/${room.id}/next`, { method: 'POST' });
      onRoomUpdated(res.room);
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCustomQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customPrompt.trim()) return;
    setBusy(true);
    try {
      const res = await apiRequest<{ room: RoomView }>(`/api/rooms/${room.id}/custom-question`, {
        method: 'POST',
        body: JSON.stringify({ prompt: customPrompt.trim() }),
      });
      onRoomUpdated(res.room);
      setCustomPrompt('');
      setShowCustomInput(false);
      onNotify('Custom question set for this round.');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRematch = async () => {
    setBusy(true);
    try {
      const res = await apiRequest<{ room: RoomView }>(`/api/rooms/${room.id}/rematch`, { method: 'POST' });
      onRoomUpdated(res.room);
      onNotify('Fresh rematch room ready.');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleClose = async () => {
    try {
      await apiRequest(`/api/rooms/${room.id}/close`, { method: 'POST' });
    } catch {
      // ignore
    }
    onExit();
  };

  const saveAnswerToMemory = async (title: string, content: string) => {
    try {
      await apiRequest('/api/memories', {
        method: 'POST',
        body: JSON.stringify({
          type: game.id === 'complete-the-confession' ? 'confession' : game.id === 'the-appreciation-game' ? 'appreciation' : 'answer',
          title,
          content,
          meta: game.name,
        }),
      });
      playSoftChime(profile.soundEnabled, 'save');
      onNotify('Saved to your shared Memories.');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  // Microphone recording for Game 7 (Guess the Song)
  const startRecording = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      onNotify('Voice recording is not supported in this browser. Use a lyric-free clue instead.', 'error');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const reader = new FileReader();
        reader.onloadend = () => {
          setAudioDataUrl(typeof reader.result === 'string' ? reader.result : null);
          setAudioMimeType(blob.type);
        };
        reader.readAsDataURL(blob);
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      // Auto stop after 10 seconds to keep clues lightweight and temporary
      if (recordTimerRef.current) window.clearTimeout(recordTimerRef.current);
      recordTimerRef.current = window.setTimeout(() => {
        if (recorderRef.current?.state === 'recording') {
          recorderRef.current.stop();
          setRecording(false);
        }
        recordTimerRef.current = null;
      }, 10000);
    } catch {
      onNotify('Microphone permission denied. You can still play with lyric-free text hints.', 'error');
    }
  };

  const stopRecording = () => {
    if (recordTimerRef.current) {
      window.clearTimeout(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (recorderRef.current?.state === 'recording') {
      recorderRef.current.stop();
    }
    setRecording(false);
  };

  const formatScoreLabel = (uid: string) => room.scores[uid] ?? 0;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {/* Shared Component: GameHeader */}
      <div className="grid grid-cols-[auto_1fr_auto] items-center gap-2 sm:gap-3">
        <button
          type="button"
          onClick={handleClose}
          className="inline-flex min-h-[44px] items-center gap-1.5 text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors whitespace-nowrap"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" />
          <span className="hidden sm:inline">Back</span>
        </button>

        <div className="min-w-0 text-center px-1">
          <div className="text-xs text-[var(--text-muted)] truncate">
            {game.name} · Round {room.currentRoundIndex + 1} of {room.totalRounds}
          </div>
        </div>

        <button
          type="button"
          onClick={copyRoomCode}
          className="btn-glass inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3 font-mono-code text-xs shrink-0"
        >
          <span>{room.code}</span>
          <Copy className="h-3.5 w-3.5 text-[var(--text-muted)] shrink-0" />
        </button>
      </div>

      {/* Shared Component: RoundProgress */}
      <div className="flex items-center gap-1.5" aria-label="Round progress">
        {room.rounds.map((r) => (
          <div
            key={r.roundIndex}
            className={`h-1 flex-1 rounded-full transition-colors ${
              r.roundIndex < room.currentRoundIndex || r.revealed
                ? 'bg-[var(--accent)]'
                : r.roundIndex === room.currentRoundIndex
                  ? 'bg-[var(--accent)]/55'
                  : 'bg-[var(--border-hairline)]'
            }`}
          />
        ))}
      </div>

      {/* Shared Component: PlayerStatus */}
      <div className="glass-panel rounded-2xl px-4 py-3 flex items-center justify-between gap-2 sm:gap-4">
        <div className="flex flex-1 items-center gap-2.5 sm:gap-3 min-w-0">
          <AvatarDisc avatarId={profile.avatarId} size="sm" online={true} />
          <div className="min-w-0">
            <div className="text-sm font-medium text-[var(--text-primary)] truncate">{profile.displayName}</div>
            <div className="text-[11px] text-[var(--text-muted)] tabular-nums truncate">
              {room.state === 'waiting' || room.state === 'ready'
                ? room.readyUserIds.includes(profile.id) ? 'Ready' : 'Not ready'
                : `Score ${formatScoreLabel(profile.id)}`}
            </div>
          </div>
        </div>

        <span className="shrink-0 whitespace-nowrap text-[11px] sm:text-xs text-[var(--text-muted)] capitalize px-1.5">
          {room.state}
        </span>

        {partner ? (
          <div className="flex flex-1 items-center justify-end gap-2.5 sm:gap-3 min-w-0">
            <div className="min-w-0 text-right">
              <div className="text-sm font-medium text-[var(--text-primary)] truncate">{partner.displayName}</div>
              <div className="text-[11px] text-[var(--text-muted)] tabular-nums truncate">
                {room.state === 'waiting' || room.state === 'ready'
                  ? room.readyUserIds.includes(partner.id) ? 'Ready' : 'Waiting'
                  : `Score ${formatScoreLabel(partner.id)}`}
              </div>
            </div>
            <AvatarDisc avatarId={partner.avatarId} size="sm" online={partner.online} />
          </div>
        ) : (
          <div className="flex-1 text-right text-xs text-[var(--text-muted)] whitespace-nowrap">Solo preview</div>
        )}
      </div>

      {/* WAITING / READY LOBBY */}
      {(room.state === 'waiting' || room.state === 'ready') && (
        <div className="glass-panel rounded-3xl p-6 sm:p-8 space-y-6 text-center">
          <div className="space-y-2 max-w-md mx-auto">
            <h2 className="font-display text-3xl text-[var(--text-primary)]">{game.name}</h2>
            <p className="text-sm leading-relaxed text-[var(--text-secondary)]">{game.instructions}</p>
          </div>
          <div className="text-xs text-[var(--text-muted)]">
            Room code: <span className="font-mono-code text-[var(--text-primary)]">{room.code}</span>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={handleToggleReady}
              className="btn-glass min-h-[46px] rounded-2xl px-6 text-sm font-medium"
            >
              {room.readyUserIds.includes(profile.id) ? 'Ready ✓' : 'Mark ready'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleStart}
              className="btn-primary min-h-[46px] rounded-2xl px-7 text-sm font-semibold"
            >
              Start game
            </button>
          </div>
        </div>
      )}

      {/* PLAYING PHASE */}
      {room.state === 'playing' && (
        <div className="space-y-5">
          {/* Shared Component: QuestionCard */}
          <div className="glass-panel rounded-3xl p-6 sm:p-8 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="text-xs text-[var(--text-muted)] capitalize">
                {currentRound.question.category || game.category}
                {game.turnBased && currentRound.activeUserId && (
                  <>
                    {' · '}
                    {isTurnOwner ? 'Your turn' : `${partner?.displayName ?? 'Partner'}'s turn`}
                  </>
                )}
              </div>

              {/* Shared Component: Timer */}
              {timeLeft !== null && (
                <div
                  className={`inline-flex items-center gap-1.5 font-mono-code text-sm tabular-nums ${
                    timeLeft <= 2 ? 'text-rose-400' : 'text-[var(--accent)]'
                  }`}
                >
                  <TimerIcon className="h-4 w-4" />
                  <span>{timeLeft}s</span>
                </div>
              )}
            </div>

            <h2 className="font-display text-2xl sm:text-3xl leading-snug text-balance text-[var(--text-primary)]">
              {currentRound.question.prompt}
            </h2>

            <div className="flex items-center justify-between pt-1">
              <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                <Lock className="h-3.5 w-3.5" /> Answers stay sealed until reveal
              </span>
              <button
                type="button"
                onClick={() => setShowCustomInput((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] hover:underline"
              >
                <Plus className="h-3.5 w-3.5" /> Custom question
              </button>
            </div>

            {showCustomInput && (
              <form onSubmit={handleCustomQuestion} className="flex flex-col sm:flex-row gap-2 pt-2">
                <input
                  type="text"
                  value={customPrompt}
                  onChange={(e) => setCustomPrompt(e.target.value)}
                  placeholder="Write your own prompt for this round..."
                  className="flex-1 min-w-0 min-h-[42px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 px-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                />
                <button type="submit" className="btn-primary min-h-[42px] rounded-xl px-4 text-xs font-semibold shrink-0">
                  Use
                </button>
              </form>
            )}
          </div>

          {/* Shared Component: SubmissionStatus */}
          {mySubmission ? (
            <div className="glass-panel rounded-3xl p-7 text-center space-y-3">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
                <Check className="h-5 w-5" />
              </div>
              <h3 className="font-display text-xl text-[var(--text-primary)]">Your answer is locked in</h3>
              <p className="text-sm text-[var(--text-secondary)]">
                {partnerSubmission
                  ? 'Revealing both answers...'
                  : partner
                    ? `Waiting quietly for ${partner.displayName} to submit.`
                    : 'Solo preview complete.'}
              </p>
            </div>
          ) : (
            <div className="glass-panel rounded-3xl p-6 space-y-4">
              {/* MODE: CHOICE SYNC (Who's More Likely To?) */}
              {game.mode === 'choice-sync' && (
                <div className="grid gap-3 sm:grid-cols-2">
                  {[profile.displayName, partner?.displayName ?? 'My partner'].map((name) => (
                    <button
                      key={name}
                      type="button"
                      disabled={busy}
                      onClick={() => submitPayload({ choice: name })}
                      className="btn-glass min-h-[60px] rounded-2xl px-5 text-base font-medium hover:border-[var(--accent)]"
                    >
                      {name}
                    </button>
                  ))}
                </div>
              )}

              {/* MODE: WOULD YOU RATHER */}
              {game.mode === 'wyr' && (
                <div className="grid gap-3 sm:grid-cols-2">
                  {[currentRound.question.optionA ?? 'Option A', currentRound.question.optionB ?? 'Option B'].map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      disabled={busy}
                      onClick={() => submitPayload({ choice: opt })}
                      className="btn-glass min-h-[76px] rounded-2xl p-4 text-sm font-medium leading-snug hover:border-[var(--accent)]"
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              )}

              {/* MODE: KISS, HUG, OR CUDDLE */}
              {game.mode === 'khc' && (
                <div className="grid grid-cols-3 gap-3">
                  {['Kiss', 'Hug', 'Cuddle'].map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      disabled={busy}
                      onClick={() => submitPayload({ choice: opt })}
                      className="btn-glass min-h-[64px] rounded-2xl text-sm font-semibold hover:border-[var(--accent)]"
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              )}

              {/* MODE: RATE MY LOVE (1-10) */}
              {game.mode === 'rating-10' && (
                <div className="space-y-5">
                  <div className="flex items-end justify-between">
                    <span className="text-xs text-[var(--text-muted)]">Your rating</span>
                    <span className="font-display text-4xl text-[var(--accent)] tabular-nums">{rating}/10</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={10}
                    value={rating}
                    onChange={(e) => setRating(Number(e.target.value))}
                    className="w-full accent-[var(--accent)]"
                  />
                  <div className="flex justify-between text-[11px] text-[var(--text-muted)] tabular-nums">
                    <span>1 · Sweet</span>
                    <span>5 · Lovely</span>
                    <span>10 · Melts me</span>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => submitPayload({ rating, choice: `${rating}/10` })}
                    className="btn-primary w-full min-h-[48px] rounded-2xl text-sm font-semibold"
                  >
                    Lock rating
                  </button>
                </div>
              )}

              {/* MODE: HOW WELL DO YOU KNOW ME */}
              {game.mode === 'guess-partner' && (
                <div className="space-y-4">
                  <div className="text-xs text-[var(--text-muted)]">
                    {isHost ? 'Answer honestly about yourself:' : `Guess ${partner?.displayName ?? 'your partner'}'s answer:`}
                  </div>
                  {currentRound.question.options && (
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      {currentRound.question.options.map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => setChoice(opt)}
                          className={`min-h-[48px] rounded-2xl border px-4 text-left text-sm transition-colors ${
                            choice === opt
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                              : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)]/40 text-[var(--text-secondary)]'
                          }`}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  )}
                  <input
                    type="text"
                    value={textAnswer}
                    onChange={(e) => setTextAnswer(e.target.value)}
                    placeholder={currentRound.question.options ? 'Or write a custom answer...' : 'Write your answer...'}
                    className="w-full min-h-[46px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/55 px-4 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={busy || (!choice && !textAnswer.trim())}
                    onClick={() => submitPayload({ choice: choice || textAnswer.trim(), text: textAnswer.trim() || choice })}
                    className="btn-primary w-full min-h-[48px] rounded-2xl text-sm font-semibold disabled:opacity-50"
                  >
                    Submit privately
                  </button>
                </div>
              )}

              {/* MODE: FREE TEXT, ONE WORD, TIMED 5S, TRUTH/DARE, TURN QA */}
              {(game.mode === 'free-text' || game.mode === 'one-word' || game.mode === 'timed-5s' || game.mode === 'truth-dare' || game.mode === 'turn-qa') && (
                <div className="space-y-4">
                  {game.mode === 'truth-dare' && (
                    <div className="flex flex-wrap gap-1.5">
                      {TOD_TYPES.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setTodType(t.id)}
                          className={`min-h-[36px] rounded-xl px-3 text-xs font-medium transition-colors ${
                            todType === t.id
                              ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                              : 'border border-[var(--border-hairline)] text-[var(--text-secondary)]'
                          }`}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>
                  )}
                  {game.mode === 'one-word' || game.mode === 'timed-5s' ? (
                    <input
                      type="text"
                      value={textAnswer}
                      onChange={(e) =>
                        setTextAnswer(game.mode === 'one-word' ? e.target.value.split(/\s+/)[0] : e.target.value)
                      }
                      placeholder={game.mode === 'one-word' ? 'Exactly one word...' : 'Quick answer before time runs out!'}
                      className="w-full min-h-[50px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/55 px-4 text-base text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                    />
                  ) : (
                    <textarea
                      rows={3}
                      value={textAnswer}
                      onChange={(e) => setTextAnswer(e.target.value)}
                      placeholder="Write honestly from the heart..."
                      className="w-full rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/55 p-4 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none resize-none"
                    />
                  )}
                  <div className="flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      disabled={busy || !textAnswer.trim()}
                      onClick={() => submitPayload({ text: textAnswer.trim(), truthOrDareType: game.mode === 'truth-dare' ? todType : undefined, completed: true })}
                      className="btn-primary flex-1 min-h-[48px] rounded-2xl text-sm font-semibold disabled:opacity-50"
                    >
                      Submit privately
                    </button>
                    {(game.mode === 'truth-dare' || game.mode === 'turn-qa') && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => submitPayload({ text: 'Skipped this round', skipped: true })}
                        className="btn-glass inline-flex min-h-[48px] items-center gap-1.5 rounded-2xl px-4 text-sm"
                      >
                        <SkipForward className="h-4 w-4" /> Skip
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* MODE: READ MY MIND */}
              {game.mode === 'read-mind' && (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-xs text-[var(--text-muted)]">Your honest answer</label>
                    <input
                      type="text"
                      value={textAnswer}
                      onChange={(e) => setTextAnswer(e.target.value)}
                      placeholder="What is true for you?"
                      className="w-full min-h-[46px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/55 px-4 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs text-[var(--text-muted)]">
                      Predict {partner?.displayName ?? "your partner"}'s answer
                    </label>
                    <input
                      type="text"
                      value={prediction}
                      onChange={(e) => setPrediction(e.target.value)}
                      placeholder="What do you think they will write?"
                      className="w-full min-h-[46px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/55 px-4 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={busy || !textAnswer.trim() || !prediction.trim()}
                    onClick={() => submitPayload({ text: textAnswer.trim(), prediction: prediction.trim() })}
                    className="btn-primary w-full min-h-[48px] rounded-2xl text-sm font-semibold disabled:opacity-50"
                  >
                    Lock answer & prediction
                  </button>
                </div>
              )}

              {/* MODE: THE APPRECIATION GAME (3 notes) */}
              {game.mode === 'appreciation-3' && (
                <div className="space-y-3">
                  {[0, 1, 2].map((idx) => (
                    <input
                      key={idx}
                      type="text"
                      value={items3[idx]}
                      onChange={(e) => {
                        const next: [string, string, string] = [...items3] as [string, string, string];
                        next[idx] = e.target.value;
                        setItems3(next);
                      }}
                      placeholder={`Appreciation ${idx + 1}...`}
                      className="w-full min-h-[46px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/55 px-4 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                    />
                  ))}
                  <button
                    type="button"
                    disabled={busy || items3.some((i) => !i.trim())}
                    onClick={() => submitPayload({ items: items3.map((i) => i.trim()) })}
                    className="btn-primary w-full min-h-[48px] rounded-2xl text-sm font-semibold disabled:opacity-50"
                  >
                    Seal all three notes
                  </button>
                </div>
              )}

              {/* MODE: TWO TRUTHS AND ONE LIE */}
              {game.mode === 'two-truths' && (
                isTurnOwner ? (
                  <div className="space-y-3">
                    <p className="text-xs text-[var(--text-muted)]">Enter three statements and select which one is the lie:</p>
                    {[0, 1, 2].map((idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <input
                          type="text"
                          value={truths[idx]}
                          onChange={(e) => {
                            const next: [string, string, string] = [...truths] as [string, string, string];
                            next[idx] = e.target.value;
                            setTruths(next);
                          }}
                          placeholder={`Statement ${idx + 1}`}
                          className="flex-1 min-w-0 min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/55 px-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setLieIndex(idx)}
                          className={`min-h-[44px] shrink-0 rounded-xl px-3 text-xs font-medium whitespace-nowrap ${
                            lieIndex === idx
                              ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                              : 'border border-[var(--border-hairline)] text-[var(--text-muted)]'
                          }`}
                        >
                          {lieIndex === idx ? 'Lie' : 'True'}
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      disabled={busy || truths.some((s) => !s.trim())}
                      onClick={() => submitPayload({ statements: truths.map((s) => s.trim()) as [string, string, string], lieIndex })}
                      className="btn-primary w-full min-h-[48px] rounded-2xl text-sm font-semibold disabled:opacity-50"
                    >
                      Send two truths & one lie
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {partnerSubmission ? (
                      <p className="text-xs text-[var(--text-muted)]">
                        Your partner locked in their statements. Guess which number (1, 2, or 3) is the lie:
                      </p>
                    ) : (
                      <p className="text-xs text-[var(--text-muted)]">Waiting for your partner to submit their statements, or pick your instinct guess:</p>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      {[0, 1, 2].map((idx) => (
                        <button
                          key={idx}
                          type="button"
                          disabled={busy}
                          onClick={() => submitPayload({ choice: String(idx) })}
                          className="btn-glass min-h-[52px] rounded-2xl text-sm font-medium"
                        >
                          Statement {idx + 1}
                        </button>
                      ))}
                    </div>
                  </div>
                )
              )}

              {/* MODE: EMOJI LOVE STORY */}
              {game.mode === 'emoji-guess' && (
                isTurnOwner ? (
                  <div className="space-y-4">
                    <input
                      type="text"
                      value={emojiInput}
                      onChange={(e) => setEmojiInput(e.target.value)}
                      placeholder="Tap emojis below or type your story..."
                      className="w-full min-h-[52px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/55 px-4 text-2xl text-center text-[var(--text-primary)] placeholder:text-sm placeholder:text-[var(--text-muted)]"
                    />
                    <div className="flex flex-wrap justify-center gap-1.5">
                      {QUICK_EMOJIS.map((em) => (
                        <button
                          key={em}
                          type="button"
                          onClick={() => setEmojiInput((v) => `${v}${em}`)}
                          className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-hairline)] text-lg hover:bg-[var(--accent-soft)]"
                        >
                          {em}
                        </button>
                      ))}
                    </div>
                    <input
                      type="text"
                      value={clueTitle}
                      onChange={(e) => setClueTitle(e.target.value)}
                      placeholder="Secret meaning (hidden until reveal)"
                      className="w-full min-h-[44px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/55 px-4 text-sm text-[var(--text-primary)]"
                    />
                    <button
                      type="button"
                      disabled={busy || !emojiInput.trim() || !clueTitle.trim()}
                      onClick={() => submitPayload({ emojis: emojiInput.trim(), clueTitle: clueTitle.trim() })}
                      className="btn-primary w-full min-h-[48px] rounded-2xl text-sm font-semibold disabled:opacity-50"
                    >
                      Send emoji story
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <input
                      type="text"
                      value={textAnswer}
                      onChange={(e) => setTextAnswer(e.target.value)}
                      placeholder="Guess the story or moment..."
                      className="w-full min-h-[48px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/55 px-4 text-sm text-[var(--text-primary)]"
                    />
                    <button
                      type="button"
                      disabled={busy || !textAnswer.trim()}
                      onClick={() => submitPayload({ text: textAnswer.trim() })}
                      className="btn-primary w-full min-h-[48px] rounded-2xl text-sm font-semibold disabled:opacity-50"
                    >
                      Submit guess
                    </button>
                  </div>
                )
              )}

              {/* MODE: GUESS THE SONG (Ephemeral Voice Recorder + Clue) */}
              {game.mode === 'audio-clue' && (
                isTurnOwner ? (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center gap-3">
                      {!recording ? (
                        <button
                          type="button"
                          onClick={startRecording}
                          className="btn-glass inline-flex min-h-[44px] items-center gap-2 rounded-2xl px-4 text-sm font-medium"
                        >
                          <Mic className="h-4 w-4 text-[var(--accent)]" />
                          <span>{audioDataUrl ? 'Re-record humming (max 10s)' : 'Hum a clue (optional)'}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={stopRecording}
                          className="inline-flex min-h-[44px] items-center gap-2 rounded-2xl bg-rose-600 px-4 text-sm font-medium text-white"
                        >
                          <Square className="h-3.5 w-3.5 fill-current" /> Stop recording
                        </button>
                      )}
                      <span className="text-[11px] text-[var(--text-muted)]">Audio stays temporary and clears next round.</span>
                    </div>
                    {audioDataUrl && (
                      <audio controls src={audioDataUrl} className="w-full h-10" />
                    )}
                    <input
                      type="text"
                      value={hintText}
                      onChange={(e) => setHintText(e.target.value)}
                      placeholder="Lyric-free hint (mood, memory, or rhythm)..."
                      className="w-full min-h-[44px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/55 px-4 text-sm text-[var(--text-primary)]"
                    />
                    <input
                      type="text"
                      value={clueTitle}
                      onChange={(e) => setClueTitle(e.target.value)}
                      placeholder="Actual song title (hidden until reveal)"
                      className="w-full min-h-[44px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/55 px-4 text-sm text-[var(--text-primary)]"
                    />
                    <button
                      type="button"
                      disabled={busy || !clueTitle.trim() || (!hintText.trim() && !audioDataUrl)}
                      onClick={() =>
                        submitPayload({
                          clueTitle: clueTitle.trim(),
                          hint: hintText.trim() || 'Listen to the hummed clue',
                          audioDataUrl: audioDataUrl ?? undefined,
                          audioMimeType: audioMimeType ?? undefined,
                        })
                      }
                      className="btn-primary w-full min-h-[48px] rounded-2xl text-sm font-semibold disabled:opacity-50"
                    >
                      Send song clue
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <input
                      type="text"
                      value={textAnswer}
                      onChange={(e) => setTextAnswer(e.target.value)}
                      placeholder="Guess the song title..."
                      className="w-full min-h-[48px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/55 px-4 text-sm text-[var(--text-primary)]"
                    />
                    <button
                      type="button"
                      disabled={busy || !textAnswer.trim()}
                      onClick={() => submitPayload({ text: textAnswer.trim() })}
                      className="btn-primary w-full min-h-[48px] rounded-2xl text-sm font-semibold disabled:opacity-50"
                    >
                      Submit guess
                    </button>
                  </div>
                )
              )}

              {/* MODE: RELATIONSHIP BUCKET LIST */}
              {game.mode === 'bucket-list' && (
                <div className="space-y-3">
                  <input
                    type="text"
                    value={bucketTitle}
                    onChange={(e) => setBucketTitle(e.target.value)}
                    placeholder="Shared adventure title..."
                    className="w-full min-h-[46px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/55 px-4 text-sm text-[var(--text-primary)]"
                  />
                  <textarea
                    rows={2}
                    value={bucketDesc}
                    onChange={(e) => setBucketDesc(e.target.value)}
                    placeholder="Why does this matter to us? (optional)"
                    className="w-full rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/55 p-3.5 text-sm text-[var(--text-primary)] resize-none"
                  />
                  <button
                    type="button"
                    disabled={busy || !bucketTitle.trim()}
                    onClick={() => submitPayload({ bucketTitle: bucketTitle.trim(), bucketDescription: bucketDesc.trim(), text: bucketTitle.trim() })}
                    className="btn-primary w-full min-h-[48px] rounded-2xl text-sm font-semibold disabled:opacity-50"
                  >
                    Add to our Bucket List
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Shared Component: RevealAnimation */}
      <AnimatePresence>
        {room.state === 'revealing' && (
          <motion.div
            key="reveal"
            initial={{ opacity: 0, y: 12, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            className="space-y-5"
          >
            <div className="glass-panel rounded-3xl p-6 sm:p-8 space-y-5">
              <div className="flex items-center gap-2 text-xs text-[var(--accent)]">
                <Eye className="h-4 w-4" />
                <span>Both answers revealed</span>
              </div>
              <h2 className="font-display text-2xl sm:text-3xl text-[var(--text-primary)]">
                {currentRound.question.prompt}
              </h2>

              <div className="grid gap-4 sm:grid-cols-2 items-stretch">
                {currentRound.submissions.map((sub) => {
                  const p = sub.payload ?? {};
                  const mainText =
                    p.choice ||
                    p.text ||
                    (p.items ? p.items.join(' · ') : '') ||
                    (p.emojis ? `${p.emojis} — ${p.clueTitle ?? ''}` : '') ||
                    p.clueTitle ||
                    p.bucketTitle ||
                    '';

                  return (
                    <div
                      key={sub.userId}
                      className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/50 p-5 space-y-3 flex h-full flex-col justify-between"
                    >
                      <div className="space-y-2">
                        <div className="text-xs font-medium text-[var(--text-muted)]">{sub.displayName}</div>

                        {p.audioDataUrl && (
                          <audio controls src={p.audioDataUrl} className="w-full h-9" />
                        )}

                        {p.statements && (
                          <ul className="space-y-1.5 text-sm text-[var(--text-primary)]">
                            {p.statements.map((st, idx) => (
                              <li key={idx} className="flex items-center justify-between gap-2">
                                <span>{idx + 1}. {st}</span>
                                {idx === p.lieIndex && (
                                  <span className="text-[11px] text-[var(--accent)]">Lie</span>
                                )}
                              </li>
                            ))}
                          </ul>
                        )}

                        {p.items && (
                          <ul className="space-y-1.5 text-sm text-[var(--text-primary)]">
                            {p.items.map((it, idx) => (
                              <li key={idx}>{idx + 1}. {it}</li>
                            ))}
                          </ul>
                        )}

                        {!p.statements && !p.items && (
                          <p className="font-display text-xl text-[var(--text-primary)] leading-snug">
                            {mainText || (p.skipped ? 'Skipped gracefully' : '—')}
                          </p>
                        )}

                        {p.prediction && (
                          <p className="text-xs text-[var(--text-secondary)]">
                            Predicted partner: “{p.prediction}”
                          </p>
                        )}
                        {p.hint && (
                          <p className="text-xs text-[var(--text-secondary)]">Hint: {p.hint}</p>
                        )}
                        {p.rating !== undefined && (
                          <div className="h-1.5 w-full rounded-full bg-[var(--border-hairline)] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[var(--accent)]"
                              style={{ width: `${p.rating * 10}%` }}
                            />
                          </div>
                        )}
                      </div>

                      {mainText && (
                        <button
                          type="button"
                          onClick={() => saveAnswerToMemory(currentRound.question.prompt.slice(0, 60), `${sub.displayName}: ${mainText}`)}
                          className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--accent)] transition-colors pt-2"
                        >
                          <Bookmark className="h-3.5 w-3.5" /> Save to Memories
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={handleNext}
                className="btn-primary w-full min-h-[48px] rounded-2xl text-sm font-semibold"
              >
                {room.currentRoundIndex + 1 >= room.totalRounds ? 'See final results' : 'Next round'}
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Shared Component: ResultsScreen + RematchControl */}
      {room.state === 'completed' && (
        <div className="glass-panel rounded-3xl p-7 sm:p-9 text-center space-y-6">
          <div className="space-y-2">
            <p className="text-xs text-[var(--text-muted)]">{game.name}</p>
            <h2 className="font-display text-3xl sm:text-4xl text-[var(--text-primary)]">
              Session complete
            </h2>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 max-w-md mx-auto">
            {members.map((m) => (
              <div key={m.id} className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/45 p-4 space-y-2">
                <div className="flex justify-center">
                  <AvatarDisc avatarId={m.avatarId} size="md" />
                </div>
                <div className="text-sm font-medium text-[var(--text-primary)]">{m.displayName}</div>
                <div className="font-display text-2xl text-[var(--accent)] tabular-nums">
                  {formatScoreLabel(m.id)} pts
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleRematch}
              className="btn-primary inline-flex min-h-[48px] items-center gap-2 rounded-2xl px-6 text-sm font-semibold"
            >
              <RotateCcw className="h-4 w-4" /> Rematch
            </button>
            <button
              type="button"
              onClick={onExit}
              className="btn-glass min-h-[48px] rounded-2xl px-6 text-sm font-medium"
            >
              Back to games
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
