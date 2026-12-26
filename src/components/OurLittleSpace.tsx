import { useEffect, useRef, useState, useCallback } from 'react';
import {
  Download,
  Eraser,
  Heart,
  Highlighter,
  History,
  Lock,
  PenLine,
  Redo2,
  RotateCcw,
  Save,
  Send,
  Trash2,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import { apiRequest, playSoftChime } from '../lib/api.ts';
import { encryptText, isWebCryptoAvailable } from '../lib/crypto.ts';
import { AvatarDisc } from './AvatarDisc.tsx';
import type { RealtimeEvent } from '../hooks/useRealtime.ts';
import type {
  DrawPoint,
  DrawStroke,
  DrawTool,
  PartnerSummary,
  PrivateNote,
  Profile,
  SavedDrawing,
} from '../shared/types.ts';

interface OurLittleSpaceProps {
  profile: Profile;
  partner: PartnerSummary | null;
  connected: boolean;
  sendRealtime: (event: RealtimeEvent) => void;
  incomingEvent: RealtimeEvent | null;
  e2eePassphrase: string;
  onNotify: (msg: string, tone?: 'default' | 'error') => void;
}

const INK_PALETTE = [
  '#f6eff1', // warm ivory
  '#e5a0b2', // blush rose
  '#c95c78', // deep rose
  '#7c2038', // burgundy
  '#e8c690', // soft champagne gold
  '#9ab5a8', // muted sage
  '#98adc9', // twilight blue
  '#231419', // espresso ink
];

const CANVAS_W = 1200;
const CANVAS_H = 750;

function renderStroke(ctx: CanvasRenderingContext2D, stroke: DrawStroke, isDark: boolean) {
  if (stroke.tool === 'text' && stroke.text) {
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = stroke.color;
    ctx.font = `500 ${Math.max(18, stroke.size * 3.2)}px "Fraunces", Georgia, serif`;
    ctx.textBaseline = 'middle';
    ctx.fillText(stroke.text, (stroke.x ?? 0.5) * CANVAS_W, (stroke.y ?? 0.5) * CANVAS_H);
    ctx.restore();
    return;
  }

  const pts = stroke.points;
  if (!pts || pts.length === 0) return;

  ctx.save();
  if (stroke.tool === 'eraser') {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = 'rgba(0,0,0,1)';
    ctx.fillStyle = 'rgba(0,0,0,1)';
    ctx.globalAlpha = 1;
  } else if (stroke.tool === 'marker') {
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.globalAlpha = 0.42;
  } else {
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.globalAlpha = isDark ? 0.96 : 0.94;
  }

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const baseWidth = stroke.tool === 'marker' ? stroke.size * 2.1 : stroke.tool === 'eraser' ? stroke.size * 2.6 : stroke.size;

  if (pts.length === 1) {
    const p = pts[0];
    ctx.beginPath();
    ctx.arc(p.x * CANVAS_W, p.y * CANVAS_H, Math.max(1, (baseWidth * (0.65 + p.p * 0.7)) / 2), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  ctx.beginPath();
  ctx.lineWidth = baseWidth * (0.7 + ((pts[0].p + pts[pts.length - 1].p) / 2) * 0.55);
  ctx.moveTo(pts[0].x * CANVAS_W, pts[0].y * CANVAS_H);
  for (let i = 1; i < pts.length - 1; i++) {
    const midX = ((pts[i].x + pts[i + 1].x) / 2) * CANVAS_W;
    const midY = ((pts[i].y + pts[i + 1].y) / 2) * CANVAS_H;
    ctx.quadraticCurveTo(pts[i].x * CANVAS_W, pts[i].y * CANVAS_H, midX, midY);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last.x * CANVAS_W, last.y * CANVAS_H);
  ctx.stroke();
  ctx.restore();
}

export function OurLittleSpace({
  profile,
  partner,
  connected,
  sendRealtime,
  incomingEvent,
  e2eePassphrase,
  onNotify,
}: OurLittleSpaceProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const strokesRef = useRef<DrawStroke[]>([]);
  const activeStrokeRef = useRef<DrawStroke | null>(null);
  const batchPointsRef = useRef<DrawPoint[]>([]);
  const batchTimerRef = useRef<number | null>(null);
  const lastCursorSentRef = useRef(0);

  const [tool, setTool] = useState<DrawTool>('pencil');
  const [color, setColor] = useState<string>(INK_PALETTE[1]);
  const [size, setSize] = useState<number>(5);
  const [strokeCount, setStrokeCount] = useState(0);
  const [drawings, setDrawings] = useState<SavedDrawing[]>([]);
  const [notes, setNotes] = useState<PrivateNote[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [saveTitle, setSaveTitle] = useState('');
  const [alsoMemory, setAlsoMemory] = useState(true);
  const [noteText, setNoteText] = useState('');
  const [encryptNote, setEncryptNote] = useState(false);
  const [textDraft, setTextDraft] = useState('');
  const [pendingTextPos, setPendingTextPos] = useState<{ x: number; y: number } | null>(null);
  const [partnerCursor, setPartnerCursor] = useState<{ x: number; y: number; name: string; drawing: boolean; ts: number } | null>(null);

  const redrawAll = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const isDark = document.documentElement.classList.contains('dark');
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
    for (const s of strokesRef.current) {
      renderStroke(ctx, s, isDark);
    }
    setStrokeCount(strokesRef.current.length);
  }, []);

  // Load initial canvas state, history, and shared notes
  const loadData = useCallback(async () => {
    try {
      const [cRes, mRes] = await Promise.all([
        apiRequest<{ canvas: { strokes: DrawStroke[] }; drawings: SavedDrawing[] }>('/api/canvas'),
        apiRequest<{ notes: PrivateNote[] }>('/api/memories'),
      ]);
      strokesRef.current = cRes.canvas.strokes ?? [];
      setDrawings(cRes.drawings ?? []);
      setNotes(mRes.notes ?? []);
      redrawAll();
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  }, [redrawAll, onNotify]);

  useEffect(() => {
    loadData();
    sendRealtime({ type: 'presence:activity', activity: 'drawing' });
    return () => {
      sendRealtime({ type: 'presence:activity', activity: 'idle' });
    };
  }, [loadData, sendRealtime]);

  // Handle real-time incoming events idempotently
  useEffect(() => {
    if (!incomingEvent) return;
    if (incomingEvent.type === 'stroke:created') {
      const s = incomingEvent.stroke as DrawStroke;
      if (!s?.id) return;
      if (strokesRef.current.some((x) => x.id === s.id)) return;
      strokesRef.current.push(s);
      redrawAll();
    } else if (incomingEvent.type === 'stroke:points') {
      const strokeId = incomingEvent.strokeId as string;
      const pts = incomingEvent.points as DrawPoint[];
      const target = strokesRef.current.find((x) => x.id === strokeId);
      if (target && Array.isArray(pts)) {
        target.points.push(...pts);
        redrawAll();
      }
    } else if (incomingEvent.type === 'stroke:removed') {
      const id = incomingEvent.strokeId as string;
      strokesRef.current = strokesRef.current.filter((x) => x.id !== id);
      redrawAll();
    } else if (incomingEvent.type === 'canvas:cleared') {
      strokesRef.current = [];
      redrawAll();
    } else if (incomingEvent.type === 'canvas:full') {
      const c = incomingEvent.canvas as { strokes: DrawStroke[] };
      strokesRef.current = c?.strokes ?? [];
      redrawAll();
    } else if (incomingEvent.type === 'cursor:move') {
      setPartnerCursor({
        x: Number(incomingEvent.x),
        y: Number(incomingEvent.y),
        name: String(incomingEvent.displayName || partner?.displayName || 'Partner'),
        drawing: !!incomingEvent.drawing,
        ts: Date.now(),
      });
    } else if (incomingEvent.type === 'drawing:saved' || incomingEvent.type === 'notes:updated') {
      loadData();
    }
  }, [incomingEvent, redrawAll, loadData, partner?.displayName]);

  // Fade partner cursor after inactivity
  useEffect(() => {
    const id = window.setInterval(() => {
      setPartnerCursor((cur) => (cur && Date.now() - cur.ts < 3500 ? cur : null));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const getNormalizedPoint = (e: React.PointerEvent<HTMLCanvasElement>): DrawPoint => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const p = e.pressure && e.pressure > 0 ? e.pressure : 0.5;
    return { x, y, p };
  };

  const flushBatchedPoints = useCallback((strokeId: string) => {
    if (batchPointsRef.current.length === 0) return;
    const pts = batchPointsRef.current;
    batchPointsRef.current = [];
    sendRealtime({ type: 'stroke:points', strokeId, points: pts });
  }, [sendRealtime]);

  const generateThumbnailDataUrl = (): string => {
    const canvas = canvasRef.current;
    if (!canvas) return '';
    const isDark = document.documentElement.classList.contains('dark');
    const out = document.createElement('canvas');
    out.width = 800;
    out.height = 500;
    const ctx = out.getContext('2d');
    if (!ctx) return '';
    ctx.fillStyle = isDark ? '#14090d' : '#faf5f3';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(canvas, 0, 0, out.width, out.height);
    return out.toDataURL('image/png', 0.9);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = getNormalizedPoint(e);
    if (tool === 'text') {
      setPendingTextPos({ x: pt.x, y: pt.y });
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    const stroke: DrawStroke = {
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      authorId: profile.id,
      authorName: profile.displayName,
      tool,
      color,
      size,
      points: [pt],
      createdAt: new Date().toISOString(),
    };
    activeStrokeRef.current = stroke;
    strokesRef.current.push(stroke);
    redrawAll();
    sendRealtime({ type: 'stroke:start', stroke });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = getNormalizedPoint(e);
    const now = Date.now();
    if (now - lastCursorSentRef.current > 45) {
      lastCursorSentRef.current = now;
      sendRealtime({ type: 'cursor:move', x: pt.x, y: pt.y, drawing: !!activeStrokeRef.current });
    }

    const active = activeStrokeRef.current;
    if (!active) return;
    active.points.push(pt);
    batchPointsRef.current.push(pt);
    redrawAll();

    if (!batchTimerRef.current) {
      batchTimerRef.current = window.setTimeout(() => {
        batchTimerRef.current = null;
        if (activeStrokeRef.current) {
          flushBatchedPoints(activeStrokeRef.current.id);
        }
      }, 28);
    }
  };

  const handlePointerUp = () => {
    if (!activeStrokeRef.current) return;
    const strokeId = activeStrokeRef.current.id;
    if (batchTimerRef.current) {
      window.clearTimeout(batchTimerRef.current);
      batchTimerRef.current = null;
    }
    flushBatchedPoints(strokeId);
    activeStrokeRef.current = null;

    // Push lightweight preview update for Home & Android widget companion sync
    const preview = generateThumbnailDataUrl();
    if (preview) {
      apiRequest('/api/canvas/preview', {
        method: 'POST',
        body: JSON.stringify({ previewDataUrl: preview }),
      }).catch(() => {});
    }
  };

  const handleAddText = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingTextPos || !textDraft.trim()) return;
    const stroke: DrawStroke = {
      id: `txt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      authorId: profile.id,
      authorName: profile.displayName,
      tool: 'text',
      color,
      size,
      points: [],
      text: textDraft.trim().slice(0, 60),
      x: pendingTextPos.x,
      y: pendingTextPos.y,
      createdAt: new Date().toISOString(),
    };
    strokesRef.current.push(stroke);
    redrawAll();
    sendRealtime({ type: 'stroke:start', stroke });
    setTextDraft('');
    setPendingTextPos(null);
  };

  const handleUndo = () => sendRealtime({ type: 'stroke:undo' });
  const handleRedo = () => sendRealtime({ type: 'stroke:redo' });
  const handleClear = () => sendRealtime({ type: 'canvas:clear' });

  const handleSaveDrawing = async (e: React.FormEvent) => {
    e.preventDefault();
    const preview = generateThumbnailDataUrl();
    if (!preview) return;
    try {
      await apiRequest('/api/drawings', {
        method: 'POST',
        body: JSON.stringify({
          title: saveTitle.trim() || 'Shared Sketch',
          previewDataUrl: preview,
          alsoSaveMemory: alsoMemory,
        }),
      });
      playSoftChime(profile.soundEnabled, 'save');
      setShowSaveModal(false);
      setSaveTitle('');
      onNotify(alsoMemory ? 'Saved to History & Memories.' : 'Saved to Drawing History.');
      loadData();
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  const handleDownloadPng = () => {
    const url = generateThumbnailDataUrl();
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = `ustwo-little-space-${new Date().toISOString().slice(0, 10)}.png`;
    a.click();
    onNotify('PNG downloaded.');
  };

  const handleRestoreDrawing = async (id: string) => {
    try {
      const res = await apiRequest<{ canvas: { strokes: DrawStroke[] } }>(`/api/drawings/${id}/restore`, {
        method: 'POST',
      });
      strokesRef.current = res.canvas.strokes ?? [];
      redrawAll();
      setShowHistory(false);
      onNotify('Drawing restored onto live canvas.');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  const handleToggleDrawingFav = async (id: string) => {
    try {
      await apiRequest(`/api/drawings/${id}/favourite`, { method: 'PATCH' });
      loadData();
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  const handleDeleteDrawing = async (id: string) => {
    try {
      await apiRequest(`/api/drawings/${id}`, { method: 'DELETE' });
      loadData();
      onNotify('Drawing deleted.');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  const handleSendNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteText.trim()) return;
    try {
      if (encryptNote) {
        if (!e2eePassphrase || !isWebCryptoAvailable()) {
          onNotify('Set a shared encryption passphrase in Settings first.', 'error');
          return;
        }
        const enc = await encryptText(noteText.trim(), e2eePassphrase);
        await apiRequest('/api/notes', {
          method: 'POST',
          body: JSON.stringify({
            text: enc.ciphertext,
            encrypted: true,
            iv: enc.iv,
            salt: enc.salt,
          }),
        });
      } else {
        await apiRequest('/api/notes', {
          method: 'POST',
          body: JSON.stringify({ text: noteText.trim(), encrypted: false }),
        });
      }
      setNoteText('');
      playSoftChime(profile.soundEnabled, 'save');
      loadData();
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  const handleReactNote = async (id: string, reaction: string) => {
    try {
      await apiRequest(`/api/notes/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ reaction }),
      });
      loadData();
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Live Presence */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <div className="text-xs text-[var(--text-muted)]">
            {connected ? 'Live sync active' : 'Reconnecting'} · {strokeCount} strokes on canvas
          </div>
          <h1 className="font-display text-3xl sm:text-4xl text-[var(--text-primary)] tracking-tight">
            Our Little Space
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {partner && (
            <div className="glass-subtle inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs text-[var(--text-secondary)]">
              <AvatarDisc avatarId={partner.avatarId} size="xs" online={partner.online} />
              <span className="truncate max-w-[160px] sm:max-w-none">
                {partner.displayName} · {partnerCursor?.drawing ? 'Drawing now' : partner.online ? 'Here' : 'Away'}
              </span>
            </div>
          )}
          <button
            type="button"
            onClick={() => setShowHistory(true)}
            className="btn-glass inline-flex min-h-[42px] items-center gap-1.5 rounded-2xl px-3.5 text-xs font-medium whitespace-nowrap"
          >
            <History className="h-4 w-4 shrink-0" /> History ({drawings.length})
          </button>
          <button
            type="button"
            onClick={() => setShowSaveModal(true)}
            className="btn-primary inline-flex min-h-[42px] items-center gap-1.5 rounded-2xl px-4 text-xs font-semibold whitespace-nowrap"
          >
            <Save className="h-4 w-4 shrink-0" /> Save
          </button>
        </div>
      </div>

      {/* Main Split: Canvas + Shared Notes */}
      <div className="grid gap-5 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-8 flex flex-col gap-3 min-w-0">
          {/* Drawing Surface */}
          <div className="relative overflow-hidden rounded-3xl border border-[var(--border-hairline)] bg-[#faf5f3] dark:bg-[#12080c] shadow-2xl">
            <canvas
              ref={canvasRef}
              width={CANVAS_W}
              height={CANVAS_H}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              onPointerLeave={handlePointerUp}
              aria-label="Shared live drawing canvas for Our Little Space"
              className="block w-full aspect-[16/10] cursor-crosshair touch-none"
            />

            {strokeCount === 0 && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6 text-center">
                <p className="font-display text-xl sm:text-2xl text-[#221016]/35 dark:text-[#f6eff1]/35 max-w-xs">
                  Draw something small together — strokes appear live on both screens.
                </p>
              </div>
            )}

            {/* Live Partner Cursor (clamped inside canvas bounds) */}
            {partnerCursor && (
              <div
                className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-1/2 transition-transform duration-75"
                style={{
                  left: `${Math.min(92, Math.max(8, partnerCursor.x * 100))}%`,
                  top: `${Math.min(88, Math.max(8, partnerCursor.y * 100))}%`,
                }}
              >
                <div className="h-3 w-3 rounded-full bg-[var(--accent)] ring-2 ring-white/80 mx-auto" />
                <div className="mt-1 whitespace-nowrap rounded-md bg-black/75 px-1.5 py-0.5 text-[10px] text-white">
                  {partnerCursor.name}
                </div>
              </div>
            )}

            {/* Inline Text Annotation Popover */}
            {pendingTextPos && (
              <form
                onSubmit={handleAddText}
                className="absolute inset-x-4 bottom-4 z-30 glass-panel-strong flex items-center gap-2 rounded-2xl p-2.5"
              >
                <input
                  type="text"
                  autoFocus
                  value={textDraft}
                  onChange={(e) => setTextDraft(e.target.value)}
                  placeholder="Type a short note to stamp on the canvas..."
                  className="flex-1 bg-transparent px-2 text-sm text-[var(--text-primary)] focus:outline-none"
                />
                <button type="submit" className="btn-primary min-h-[36px] rounded-xl px-3 text-xs font-semibold">
                  Add
                </button>
                <button
                  type="button"
                  onClick={() => setPendingTextPos(null)}
                  className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--text-muted)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </form>
            )}
          </div>

          {/* Drawing Toolbar */}
          <div className="glass-panel rounded-2xl p-3 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 rounded-xl bg-[var(--bg-canvas)]/55 p-1 border border-[var(--border-hairline)]">
                {([
                  { id: 'pencil', label: 'Pencil', icon: PenLine },
                  { id: 'marker', label: 'Marker', icon: Highlighter },
                  { id: 'eraser', label: 'Eraser', icon: Eraser },
                  { id: 'text', label: 'Text', icon: Type },
                ] as const).map((item) => {
                  const Icon = item.icon;
                  const active = tool === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setTool(item.id)}
                      aria-label={item.label}
                      aria-pressed={active}
                      className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors ${
                        active ? 'bg-[var(--accent)] text-[var(--accent-contrast)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      <span className="hidden sm:inline">{item.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleUndo}
                  aria-label="Undo"
                  className="btn-glass flex h-10 w-10 items-center justify-center rounded-xl"
                >
                  <Undo2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={handleRedo}
                  aria-label="Redo"
                  className="btn-glass flex h-10 w-10 items-center justify-center rounded-xl"
                >
                  <Redo2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPng}
                  aria-label="Download PNG"
                  className="btn-glass flex h-10 w-10 items-center justify-center rounded-xl"
                >
                  <Download className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={handleClear}
                  aria-label="Clear canvas"
                  className="btn-glass inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3 text-xs text-[var(--text-secondary)] hover:text-rose-400"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Clear</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-hairline)]">
              <div className="flex items-center gap-1.5 flex-wrap">
                {INK_PALETTE.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    onClick={() => {
                      setColor(swatch);
                      if (tool === 'eraser') setTool('pencil');
                    }}
                    aria-label={`Select color ${swatch}`}
                    aria-pressed={color === swatch}
                    className={`flex h-9 w-9 items-center justify-center rounded-full transition-transform ${
                      color === swatch ? 'ring-2 ring-[var(--accent)] ring-offset-1 ring-offset-[var(--bg-canvas)]' : 'hover:scale-105'
                    }`}
                  >
                    <span
                      className="h-6 w-6 rounded-full border border-black/20 dark:border-white/25"
                      style={{ backgroundColor: swatch }}
                    />
                  </button>
                ))}
                <label
                  aria-label="Custom brush color"
                  className="relative flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-[var(--border-hairline)] overflow-hidden"
                  style={{ backgroundColor: color }}
                >
                  <input
                    type="color"
                    value={color}
                    onChange={(e) => {
                      setColor(e.target.value);
                      if (tool === 'eraser') setTool('pencil');
                    }}
                    aria-label="Custom brush color"
                    className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  />
                  <span className="pointer-events-none text-[9px] font-semibold mix-blend-difference text-white">+</span>
                </label>
              </div>

              <div className="flex items-center gap-2.5">
                <span className="text-xs text-[var(--text-muted)] tabular-nums">Size {size}px</span>
                <input
                  type="range"
                  min={2}
                  max={28}
                  value={size}
                  onChange={(e) => setSize(Number(e.target.value))}
                  aria-label="Brush size"
                  className="w-28 accent-[var(--accent)]"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Shared Notes Column */}
        <aside className="lg:col-span-4 glass-panel rounded-3xl p-5 flex flex-col justify-between gap-4 max-h-[540px] lg:max-h-[620px] min-h-0 min-w-0">
          <div className="space-y-1">
            <h2 className="font-display text-xl text-[var(--text-primary)]">Shared Notes</h2>
            <p className="text-xs text-[var(--text-muted)]">Quiet messages left alongside your drawings.</p>
          </div>

          <div className="flex-1 overflow-y-auto space-y-2.5 pr-1 min-h-[200px]">
            {notes.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-8 text-center">
                No notes yet. Leave a tiny thought for your partner.
              </p>
            ) : (
              notes.slice(0, 25).map((note) => (
                <div
                  key={note.id}
                  className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/45 p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                    <span className="font-medium text-[var(--text-secondary)]">{note.authorName}</span>
                    {note.encrypted && (
                      <span className="inline-flex items-center gap-1 text-[var(--accent)]">
                        <Lock className="h-3 w-3" /> Encrypted
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-[var(--text-primary)] break-words">
                    {note.encrypted ? 'Encrypted note (unlock in Memories)' : note.text}
                  </p>
                  <div className="flex items-center gap-1.5">
                    {['❤️', '🫶', '✨'].map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => handleReactNote(note.id, r)}
                        className={`rounded-lg px-1.5 py-0.5 text-xs transition-colors ${
                          note.reaction === r ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-elevated)]'
                        }`}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>

          <form onSubmit={handleSendNote} className="space-y-2 pt-2 border-t border-[var(--border-hairline)]">
            <div className="flex gap-2">
              <input
                type="text"
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                placeholder="Leave a note..."
                className="flex-1 min-h-[42px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/55 px-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              />
              <button
                type="submit"
                aria-label="Send note"
                className="btn-primary flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl"
              >
                <Send className="h-4 w-4" />
              </button>
            </div>
            <label className="flex items-center gap-2 text-[11px] text-[var(--text-muted)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={encryptNote}
                onChange={(e) => setEncryptNote(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              <span>Encrypt with our shared passphrase</span>
            </label>
          </form>
        </aside>
      </div>

      {/* Save Drawing Modal */}
      {showSaveModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => setShowSaveModal(false)}
        >
          <form
            onSubmit={handleSaveDrawing}
            onClick={(e) => e.stopPropagation()}
            className="glass-panel-strong w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-3xl p-6 space-y-5"
          >
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-2xl text-[var(--text-primary)]">Save this drawing</h2>
              <button
                type="button"
                aria-label="Close save drawing dialog"
                onClick={() => setShowSaveModal(false)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <input
              type="text"
              maxLength={60}
              value={saveTitle}
              onChange={(e) => setSaveTitle(e.target.value)}
              placeholder="Give it a title (e.g. Late night doodle)"
              className="w-full min-h-[46px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 px-4 text-sm text-[var(--text-primary)]"
            />
            <label className="flex items-center gap-2.5 text-sm text-[var(--text-secondary)] cursor-pointer">
              <input
                type="checkbox"
                checked={alsoMemory}
                onChange={(e) => setAlsoMemory(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              <span>Also save into our shared Memories</span>
            </label>
            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => setShowSaveModal(false)}
                className="btn-glass flex-1 min-h-[46px] rounded-2xl text-sm"
              >
                Cancel
              </button>
              <button type="submit" className="btn-primary flex-1 min-h-[46px] rounded-2xl text-sm font-semibold">
                Save drawing
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Drawing History Drawer */}
      {showHistory && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm"
          onClick={() => setShowHistory(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="glass-panel-strong h-full w-full max-w-md overflow-y-auto p-6 space-y-5"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl text-[var(--text-primary)]">Drawing History</h2>
              <button
                type="button"
                onClick={() => setShowHistory(false)}
                aria-label="Close history"
                className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border-hairline)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {drawings.length === 0 ? (
              <p className="py-12 text-center text-sm text-[var(--text-muted)]">
                No saved drawings yet. Save your first canvas sketch to see it here.
              </p>
            ) : (
              <div className="space-y-4">
                {drawings.map((d) => (
                  <div key={d.id} className="rounded-2xl border border-[var(--border-hairline)] overflow-hidden bg-[var(--bg-canvas)]/45">
                    {d.previewDataUrl ? (
                      <img
                        src={d.previewDataUrl}
                        alt={d.title}
                        className="w-full aspect-[16/10] object-cover bg-[var(--bg-surface)] dark:bg-[#14090d]"
                      />
                    ) : (
                      <div className="flex w-full aspect-[16/10] items-center justify-center bg-[var(--bg-surface)] text-xs text-[var(--text-muted)]">
                        No preview available
                      </div>
                    )}
                    <div className="p-3.5 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-[var(--text-primary)] truncate">{d.title}</div>
                          <div className="text-[11px] text-[var(--text-muted)]">
                            {new Date(d.createdAt).toLocaleDateString()} · {d.strokes.length} strokes
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleToggleDrawingFav(d.id)}
                          aria-label="Toggle favourite drawing"
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[var(--text-muted)] hover:text-[var(--accent)]"
                        >
                          <Heart className={`h-4 w-4 ${d.favourite ? 'fill-[var(--accent)] text-[var(--accent)]' : ''}`} />
                        </button>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleRestoreDrawing(d.id)}
                          className="btn-glass flex-1 min-h-[38px] rounded-xl text-xs font-medium"
                        >
                          Restore to canvas
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteDrawing(d.id)}
                          aria-label="Delete drawing"
                          className="btn-glass flex h-[38px] w-[38px] items-center justify-center rounded-xl text-[var(--text-muted)] hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
