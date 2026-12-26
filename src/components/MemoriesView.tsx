import { useEffect, useState, useCallback, useMemo } from 'react';
import { Check, Download, Heart, Lock, Plus, Search, Trash2, Unlock } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { decryptText, encryptText, isWebCryptoAvailable } from '../lib/crypto.ts';
import memoriesBanner from '../assets/images/ustwo_memories_banner_1798302475164.jpg';
import type { BucketListItem, MemoryItem, PrivateNote } from '../shared/types.ts';

interface MemoriesViewProps {
  e2eePassphrase: string;
  refreshSignal: number;
  onNotify: (msg: string, tone?: 'default' | 'error') => void;
}

export function MemoriesView({ e2eePassphrase, refreshSignal, onNotify }: MemoriesViewProps) {
  const [tab, setTab] = useState<'memories' | 'bucket' | 'notes'>('memories');
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [bucketList, setBucketList] = useState<BucketListItem[]>([]);
  const [notes, setNotes] = useState<PrivateNote[]>([]);
  const [search, setSearch] = useState('');
  const [onlyFavs, setOnlyFavs] = useState(false);

  // Forms
  const [memTitle, setMemTitle] = useState('');
  const [memContent, setMemContent] = useState('');
  const [memEncrypt, setMemEncrypt] = useState(false);
  const [bucketTitle, setBucketTitle] = useState('');
  const [bucketDesc, setBucketDesc] = useState('');
  const [decryptedMap, setDecryptedMap] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      const res = await apiRequest<{
        memories: MemoryItem[];
        bucketList: BucketListItem[];
        notes: PrivateNote[];
      }>('/api/memories');
      setMemories(res.memories ?? []);
      setBucketList(res.bucketList ?? []);
      setNotes(res.notes ?? []);
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  }, [onNotify]);

  useEffect(() => {
    load();
  }, [load, refreshSignal]);

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memTitle.trim() || !memContent.trim()) return;
    try {
      if (memEncrypt) {
        if (!e2eePassphrase || !isWebCryptoAvailable()) {
          onNotify('Set a shared passphrase in Settings to encrypt memories.', 'error');
          return;
        }
        const enc = await encryptText(memContent.trim(), e2eePassphrase);
        await apiRequest('/api/memories', {
          method: 'POST',
          body: JSON.stringify({
            type: 'note',
            title: memTitle.trim(),
            content: enc.ciphertext,
            encrypted: true,
            iv: enc.iv,
            salt: enc.salt,
          }),
        });
      } else {
        await apiRequest('/api/memories', {
          method: 'POST',
          body: JSON.stringify({ type: 'note', title: memTitle.trim(), content: memContent.trim() }),
        });
      }
      setMemTitle('');
      setMemContent('');
      onNotify('Memory saved.');
      load();
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  const handleDecryptItem = async (id: string, ciphertext: string, iv?: string, salt?: string) => {
    if (!e2eePassphrase) {
      onNotify('Enter your shared passphrase in Settings first.', 'error');
      return;
    }
    if (!iv || !salt) return;
    try {
      const plain = await decryptText(ciphertext, iv, salt, e2eePassphrase);
      setDecryptedMap((prev) => ({ ...prev, [id]: plain }));
    } catch {
      onNotify('Could not decrypt. Double-check your shared passphrase.', 'error');
    }
  };

  const handleAddBucket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bucketTitle.trim()) return;
    try {
      await apiRequest('/api/bucket', {
        method: 'POST',
        body: JSON.stringify({ title: bucketTitle.trim(), description: bucketDesc.trim() }),
      });
      setBucketTitle('');
      setBucketDesc('');
      onNotify('Added to your shared Bucket List.');
      load();
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  const handleToggleBucket = async (item: BucketListItem) => {
    try {
      await apiRequest(`/api/bucket/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ completed: !item.completed }),
      });
      load();
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  const handleExport = async () => {
    try {
      const data = await apiRequest('/api/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ustwo-memories-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      onNotify('Export downloaded.');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  const filteredMemories = useMemo(() => {
    const q = search.trim().toLowerCase();
    return memories.filter((m) => {
      if (onlyFavs && !m.favourite) return false;
      if (!q) return true;
      return m.title.toLowerCase().includes(q) || (!m.encrypted && m.content.toLowerCase().includes(q));
    });
  }, [memories, search, onlyFavs]);

  return (
    <div className="space-y-8">
      {/* Header Banner */}
      <div className="relative overflow-hidden rounded-3xl border border-[var(--border-hairline)] min-h-[180px] flex items-end p-6 sm:p-8">
        <img
          src={memoriesBanner}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover opacity-45 dark:opacity-50"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[var(--bg-canvas)] via-[var(--bg-canvas)]/78 to-[var(--bg-canvas)]/25" />
        <div className="relative z-10 flex w-full flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-1">
            <p className="text-xs text-[var(--text-muted)] tabular-nums">
              {memories.length} memories · {bucketList.filter((b) => b.completed).length}/{bucketList.length} bucket list done
            </p>
            <h1 className="font-display text-3xl sm:text-4xl text-[var(--text-primary)] tracking-tight">
              Memories
            </h1>
          </div>
          <button
            type="button"
            onClick={handleExport}
            className="btn-glass inline-flex min-h-[42px] items-center gap-2 rounded-2xl px-4 text-xs font-medium self-start sm:self-auto whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" /> Export JSON
          </button>
        </div>
      </div>

      {/* Tabs + Search */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex max-w-full min-w-0 items-center gap-1 overflow-x-auto rounded-2xl bg-[var(--bg-glass)] p-1 border border-[var(--border-hairline)] self-start">
          {([
            { id: 'memories', label: 'Saved Moments' },
            { id: 'bucket', label: 'Bucket List' },
            { id: 'notes', label: 'Private Notes' },
          ] as const).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`min-h-[38px] shrink-0 rounded-xl px-4 text-xs font-medium transition-colors whitespace-nowrap ${
                tab === t.id ? 'bg-[var(--accent)] text-[var(--accent-contrast)]' : 'text-[var(--text-secondary)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'memories' && (
          <div className="flex items-center gap-2 min-w-0">
            <div className="relative flex-1 min-w-0 sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search memories..."
                aria-label="Search memories"
                className="w-full min-h-[42px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-glass)] pl-9 pr-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
              />
            </div>
            <button
              type="button"
              onClick={() => setOnlyFavs((v) => !v)}
              aria-label="Filter favourites only"
              aria-pressed={onlyFavs}
              className={`btn-glass flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-2xl ${
                onlyFavs ? 'border-[var(--accent)] text-[var(--accent)]' : 'text-[var(--text-muted)]'
              }`}
            >
              <Heart className={`h-4 w-4 ${onlyFavs ? 'fill-current' : ''}`} />
            </button>
          </div>
        )}
      </div>

      {/* SAVED MOMENTS */}
      {tab === 'memories' && (
        <div className="space-y-6">
          <form onSubmit={handleAddMemory} className="glass-panel rounded-3xl p-5 space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <input
                type="text"
                value={memTitle}
                onChange={(e) => setMemTitle(e.target.value)}
                placeholder="Memory title..."
                className="min-h-[44px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/55 px-4 text-sm text-[var(--text-primary)]"
              />
              <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] px-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={memEncrypt}
                  onChange={(e) => setMemEncrypt(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                <span>Encrypt locally with AES-GCM passphrase</span>
              </label>
            </div>
            <textarea
              rows={2}
              value={memContent}
              onChange={(e) => setMemContent(e.target.value)}
              placeholder="Write down a moment, quote, or confession to keep..."
              className="w-full rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/55 p-3.5 text-sm text-[var(--text-primary)] resize-none"
            />
            <button type="submit" className="btn-primary inline-flex min-h-[44px] items-center gap-2 rounded-2xl px-5 text-sm font-semibold">
              <Plus className="h-4 w-4" /> Save memory
            </button>
          </form>

          {filteredMemories.length === 0 ? (
            <div className="glass-panel rounded-3xl p-10 text-center space-y-1.5">
              <p className="font-display text-xl text-[var(--text-primary)]">Your vault is quiet for now</p>
              <p className="text-sm text-[var(--text-secondary)]">
                Save game answers, confessions, drawings, or write your first memory above.
              </p>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {filteredMemories.map((m) => (
                <article key={m.id} className="glass-panel rounded-3xl overflow-hidden flex flex-col">
                  {m.imageDataUrl && (
                    <img src={m.imageDataUrl} alt={m.title} className="w-full aspect-[16/10] object-cover bg-[var(--bg-surface)] dark:bg-[#14090d]" />
                  )}
                  <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs text-[var(--text-muted)] capitalize">
                        <span>{m.type} · {new Date(m.createdAt).toLocaleDateString()}</span>
                        {m.encrypted && (
                          <span className="inline-flex items-center gap-1 text-[var(--accent)]">
                            <Lock className="h-3 w-3" /> E2EE
                          </span>
                        )}
                      </div>
                      <h3 className="font-display text-xl text-[var(--text-primary)]">{m.title}</h3>
                      {m.encrypted && !decryptedMap[m.id] ? (
                        <button
                          type="button"
                          onClick={() => handleDecryptItem(m.id, m.content, m.iv, m.salt)}
                          className="btn-glass inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 text-xs font-medium"
                        >
                          <Unlock className="h-3.5 w-3.5" /> Decrypt with passphrase
                        </button>
                      ) : (
                        <p className="text-sm leading-relaxed text-[var(--text-secondary)] whitespace-pre-wrap">
                          {m.encrypted ? decryptedMap[m.id] : m.content}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center justify-between border-t border-[var(--border-hairline)] pt-3">
                      <span className="text-[11px] text-[var(--text-muted)]">{m.meta || ''}</span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await apiRequest(`/api/memories/${m.id}/favourite`, { method: 'PATCH' });
                              load();
                            } catch (err) {
                              onNotify((err as Error).message, 'error');
                            }
                          }}
                          aria-label="Favourite memory"
                          className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--text-muted)] hover:text-[var(--accent)]"
                        >
                          <Heart className={`h-4 w-4 ${m.favourite ? 'fill-[var(--accent)] text-[var(--accent)]' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await apiRequest(`/api/memories/${m.id}`, { method: 'DELETE' });
                              load();
                              onNotify('Memory deleted.');
                            } catch (err) {
                              onNotify((err as Error).message, 'error');
                            }
                          }}
                          aria-label="Delete memory"
                          className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--text-muted)] hover:text-rose-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* BUCKET LIST */}
      {tab === 'bucket' && (
        <div className="space-y-5">
          <form onSubmit={handleAddBucket} className="glass-panel rounded-3xl p-5 grid gap-3 md:grid-cols-[1fr_1fr_auto]">
            <input
              type="text"
              value={bucketTitle}
              onChange={(e) => setBucketTitle(e.target.value)}
              placeholder="Dream adventure or milestone..."
              className="min-w-0 min-h-[46px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/55 px-4 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
            />
            <input
              type="text"
              value={bucketDesc}
              onChange={(e) => setBucketDesc(e.target.value)}
              placeholder="Short note (optional)"
              className="min-w-0 min-h-[46px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/55 px-4 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
            />
            <button type="submit" className="btn-primary min-h-[46px] rounded-2xl px-6 text-sm font-semibold whitespace-nowrap">
              Add item
            </button>
          </form>

          {bucketList.length === 0 ? (
            <div className="glass-panel rounded-3xl p-10 text-center text-sm text-[var(--text-secondary)]">
              Add your first shared adventure above, or play Game 19: Relationship Bucket List.
            </div>
          ) : (
            <div className="space-y-2.5">
              {bucketList.map((item) => (
                <div key={item.id} className="glass-panel rounded-2xl px-4 py-3.5 flex items-center gap-3.5">
                  <button
                    type="button"
                    onClick={() => handleToggleBucket(item)}
                    aria-label={item.completed ? 'Mark incomplete' : 'Mark complete'}
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border transition-colors ${
                      item.completed
                        ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-contrast)]'
                        : 'border-[var(--border-hairline)]'
                    }`}
                  >
                    {item.completed && <Check className="h-4 w-4" />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className={`text-sm font-medium break-words ${item.completed ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-primary)]'}`}>
                      {item.title}
                    </div>
                    {item.description && (
                      <div className="text-xs text-[var(--text-secondary)] break-words">{item.description}</div>
                    )}
                    {item.completedAt && (
                      <div className="sm:hidden text-[11px] text-[var(--text-muted)] tabular-nums mt-0.5">
                        Completed {new Date(item.completedAt).toLocaleDateString()}
                      </div>
                    )}
                  </div>
                  {item.completedAt && (
                    <span className="hidden sm:inline shrink-0 text-[11px] text-[var(--text-muted)] tabular-nums">
                      {new Date(item.completedAt).toLocaleDateString()}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await apiRequest(`/api/bucket/${item.id}`, { method: 'DELETE' });
                        load();
                      } catch (err) {
                        onNotify((err as Error).message, 'error');
                      }
                    }}
                    aria-label="Delete bucket item"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[var(--text-muted)] hover:text-rose-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* PRIVATE NOTES */}
      {tab === 'notes' && (
        <div className="space-y-3">
          {notes.length === 0 ? (
            <div className="glass-panel rounded-3xl p-10 text-center text-sm text-[var(--text-secondary)]">
              No private notes yet. Leave notes right beside your drawing in Our Little Space.
            </div>
          ) : (
            notes.map((n) => (
              <div key={n.id} className="glass-panel rounded-2xl p-4 flex items-start justify-between gap-4">
                <div className="space-y-1.5 min-w-0">
                  <div className="text-xs text-[var(--text-muted)]">
                    {n.authorName} · {new Date(n.createdAt).toLocaleString()}
                  </div>
                  {n.encrypted && !decryptedMap[n.id] ? (
                    <button
                      type="button"
                      onClick={() => handleDecryptItem(n.id, n.text, n.iv, n.salt)}
                      className="btn-glass inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-3 text-xs"
                    >
                      <Unlock className="h-3.5 w-3.5" /> Decrypt private note
                    </button>
                  ) : (
                    <p className="text-sm text-[var(--text-primary)] break-words">
                      {n.encrypted ? decryptedMap[n.id] : n.text}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await apiRequest(`/api/notes/${n.id}`, { method: 'DELETE' });
                      load();
                    } catch (err) {
                      onNotify((err as Error).message, 'error');
                    }
                  }}
                  aria-label="Delete note"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[var(--text-muted)] hover:text-rose-400"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
