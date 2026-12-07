import { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  AudioWaveform,
  ChevronDown,
  ChevronRight,
  Download,
  FolderPlus,
  GripVertical,
  ListMusic,
  Plus,
  RefreshCw,
  Repeat,
  Repeat1,
  Save,
  Shuffle,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  isMatchingMixTransition,
  type CrossfadeSettings,
} from '../../shared/crossfade.js';
import { countQueueMashups } from '../../shared/queueEngine.js';
import { formatDuration } from '../../shared/url.js';
import type { QueueItem, RepeatMode, SavedQueue } from '../../shared/types.js';
import type { PreloadStatus } from './DualDeckPlayer.js';
import type { PrebufferMap } from './QueuePrebufferWorker.js';
import { TrackThumbnail } from './TrackThumbnail.js';
import { exportQueueJson, parseImportedQueueJson } from '../utils/storage.js';

interface QueuePaneProps {
  items: QueueItem[];
  currentIndex: number;
  repeatMode: RepeatMode;
  savedQueues: SavedQueue[];
  activeQueueName: string;
  crossfadeEnabled?: boolean;
  crossfadeDurationSeconds?: number;
  crossfadeSettings?: CrossfadeSettings;
  crossfadeSessionControlEnabled?: boolean;
  crossfadeSessionPaused?: boolean;
  preloadFullSong?: boolean;
  preloadStatus?: PreloadStatus | null;
  prebufferMap?: PrebufferMap;
  onSelectTrack: (index: number) => void;
  onRemoveItem: (queueItemId: string) => void;
  onReorderItem: (fromIndex: number, toIndex: number) => void;
  onClearQueue: () => void;
  onShuffleOwnQueue: () => void;
  onToggleCrossfadeSessionPaused?: () => void;
  onOpenCrossfade?: () => void;
  onToggleFullSongBuffer?: () => void;
  onEditMixTransition?: (outgoingIndex: number) => void;
  onClearMixTransition?: (outgoingQueueItemId: string) => void;
  onCycleRepeat: () => void;
  onSaveQueueAs: (name: string) => void;
  onUpdateSavedQueue?: (id: string) => void;
  onLoadSavedQueue: (saved: SavedQueue, mode: 'replace' | 'append') => void;
  onDeleteSavedQueue: (id: string) => void;
  onStartEmptyQueue: () => void;
  onImportQueue: (
    name: string,
    items: QueueItem[],
    crossfade?: CrossfadeSettings
  ) => void;
}

export function QueuePane({
  items,
  currentIndex,
  repeatMode,
  savedQueues,
  activeQueueName,
  crossfadeEnabled = false,
  crossfadeDurationSeconds = 5,
  crossfadeSettings,
  crossfadeSessionControlEnabled = false,
  crossfadeSessionPaused = false,
  preloadFullSong = false,
  preloadStatus = null,
  prebufferMap = {},
  onSelectTrack,
  onRemoveItem,
  onReorderItem,
  onClearQueue,
  onShuffleOwnQueue,
  onToggleCrossfadeSessionPaused,
  onOpenCrossfade,
  onToggleFullSongBuffer,
  onEditMixTransition,
  onClearMixTransition,
  onCycleRepeat,
  onSaveQueueAs,
  onUpdateSavedQueue,
  onLoadSavedQueue,
  onDeleteSavedQueue,
  onStartEmptyQueue,
  onImportQueue,
}: QueuePaneProps) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [showBuilderMenu, setShowBuilderMenu] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [showImportModal, setShowImportModal] = useState(false);
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [showPlayed, setShowPlayed] = useState(false);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);

  const clearShuffleLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const totalSeconds = items.reduce((sum, item) => sum + (item.durationSeconds || 0), 0);

  const handleExportDownload = () => {
    const json = exportQueueJson(activeQueueName, items, crossfadeSettings);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeQueueName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'musique-queue'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportSubmit = (rawJsonOverride?: string) => {
    const sourceText = rawJsonOverride ?? importText;
    const parsed = parseImportedQueueJson(sourceText);
    if (!parsed) {
      setImportError('Invalid queue JSON. Paste an exported Musique queue JSON.');
      return;
    }
    onImportQueue(parsed.name, parsed.items, parsed.crossfade);
    setImportText('');
    setImportError(null);
    setShowImportModal(false);
  };

  const handleImportFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        handleImportSubmit(reader.result);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <section className="flex flex-col h-full min-h-0 bg-[#0d0d14]/90 border-l border-white/[0.07]">
      {/* Header */}
      <div className="px-4 pt-3.5 pb-3 border-b border-white/[0.07] space-y-2.5 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-sm font-bold tracking-wide uppercase text-zinc-200 flex items-center gap-2">
            <ListMusic className="w-4 h-4 text-rose-400" />
            Music Queue
          </h2>

          <button
            type="button"
            onClick={() => setShowBuilderMenu((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium border transition cursor-pointer ${
              showBuilderMenu
                ? 'bg-rose-500/20 border-rose-400/40 text-rose-200'
                : 'bg-white/[0.05] hover:bg-white/[0.09] border-white/10 text-zinc-200'
            }`}
          >
            <FolderPlus className="w-3.5 h-3.5" />
            <span>Queues</span>
          </button>
        </div>

        {/* Queue Builder / Saved Queues Drawer */}
        {showBuilderMenu && (
          <div className="rounded-xl border border-white/10 bg-black/50 p-3 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-200">
                Create & Manage Personal Queues
              </span>
              <button
                type="button"
                onClick={onStartEmptyQueue}
                className="inline-flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/15 px-2 py-1 text-[11px] font-medium text-zinc-100 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>New Empty</span>
              </button>
            </div>

            {/* Save Current Queue */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!saveName.trim() || items.length === 0) return;
                onSaveQueueAs(saveName.trim());
                setSaveName('');
              }}
              className="flex items-center gap-1.5"
            >
              <input
                type="text"
                value={saveName}
                onChange={(e) => setSaveName(e.target.value)}
                placeholder="Save current queue as..."
                className="flex-1 rounded-lg bg-white/[0.06] border border-white/10 px-2.5 py-1.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-rose-400/50"
              />
              <button
                type="submit"
                disabled={!saveName.trim() || items.length === 0}
                className="inline-flex items-center gap-1 rounded-lg bg-rose-500 hover:bg-rose-400 disabled:opacity-40 px-2.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save</span>
              </button>
            </form>

            {/* Saved Queues List */}
            {savedQueues.length > 0 ? (
              <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                {savedQueues.map((sq) => {
                  const mashupCount = countQueueMashups(sq.items);
                  return (
                    <div
                      key={sq.id}
                      className="flex items-center justify-between gap-2 rounded-lg bg-white/[0.04] px-2.5 py-1.5 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-zinc-100 truncate">
                          {sq.name}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-zinc-400">
                          <span>{sq.items.length} tracks</span>
                          {mashupCount > 0 && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-sky-500/15 border border-sky-400/30 px-1 py-0.2 text-[9px] font-semibold text-sky-300">
                              <Sparkles className="w-2.5 h-2.5" />
                              <span>
                                {mashupCount} mashup{mashupCount === 1 ? '' : 's'}
                              </span>
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {onUpdateSavedQueue && items.length > 0 && (
                          <button
                            type="button"
                            onClick={() => onUpdateSavedQueue(sq.id)}
                            title={`Overwrite "${sq.name}" with current queue & mashups`}
                            className="rounded bg-white/10 hover:bg-emerald-500/25 p-1 text-zinc-300 hover:text-emerald-200 transition cursor-pointer"
                          >
                            <RefreshCw className="w-3 h-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onLoadSavedQueue(sq, 'replace')}
                          className="rounded bg-rose-500/20 hover:bg-rose-500 px-2 py-0.5 text-[11px] text-rose-200 hover:text-white transition cursor-pointer"
                        >
                          Load
                        </button>
                        <button
                          type="button"
                          onClick={() => onLoadSavedQueue(sq, 'append')}
                          title="Append to current queue"
                          className="rounded bg-white/10 hover:bg-white/20 px-2 py-0.5 text-[11px] text-zinc-200 transition cursor-pointer"
                        >
                          +Add
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteSavedQueue(sq.id)}
                          aria-label={`Delete ${sq.name}`}
                          className="p-1 text-zinc-500 hover:text-rose-400 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-[11px] text-zinc-500">
                No saved queues yet. Add songs &amp; mashups and save a named queue anytime.
              </p>
            )}

            {/* Export / Import */}
            <div className="flex items-center gap-2 pt-1 border-t border-white/[0.06]">
              <button
                type="button"
                disabled={items.length === 0}
                onClick={handleExportDownload}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] disabled:opacity-40 py-1.5 text-[11px] text-zinc-300 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export JSON</span>
              </button>
              <button
                type="button"
                onClick={() => setShowImportModal((v) => !v)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] py-1.5 text-[11px] text-zinc-300 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Import JSON</span>
              </button>
            </div>

            {showImportModal && (
              <div className="space-y-2 pt-1">
                <label className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] border border-white/15 py-1.5 text-[11px] font-medium text-zinc-200 cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-sky-400" />
                  <span>Choose Exported .json File</span>
                  <input
                    type="file"
                    accept=".json,application/json"
                    onChange={handleImportFileChange}
                    className="hidden"
                  />
                </label>
                <textarea
                  rows={3}
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder="Or paste exported Musique JSON here..."
                  className="w-full rounded-lg bg-black/60 border border-white/10 p-2 text-[11px] font-mono text-zinc-200 focus:outline-none"
                />
                {importError && (
                  <p className="text-[11px] text-rose-300">{importError}</p>
                )}
                <button
                  type="button"
                  onClick={() => handleImportSubmit()}
                  className="w-full rounded-lg bg-rose-500 hover:bg-rose-400 py-1.5 text-xs font-semibold text-white cursor-pointer"
                >
                  Load Imported Queue
                </button>
              </div>
            )}
          </div>
        )}

        {/* Queue Controls Bar */}
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-zinc-400 truncate">
            <span className="font-medium text-zinc-200">{activeQueueName}</span> •{' '}
            {items.length} {items.length === 1 ? 'song' : 'songs'}
            {totalSeconds > 0 ? ` • ${formatDuration(totalSeconds)}` : ''}
            {(() => {
              const nonCurrent = items.filter((_, i) => i !== currentIndex);
              if (nonCurrent.length === 0) return null;
              const readyCount = nonCurrent.filter((item) => {
                const entry = prebufferMap[item.videoId];
                const isReady =
                  entry?.state === 'ready' ||
                  (preloadStatus?.videoId === item.videoId &&
                    preloadStatus.state === 'ready');
                if (!isReady) return false;
                if (preloadFullSong) {
                  return (
                    entry?.mode === 'full-song' ||
                    (preloadStatus?.videoId === item.videoId &&
                      preloadStatus.state === 'ready')
                  );
                }
                return true;
              }).length;
              if (readyCount === 0) return null;
              return (
                <span className="text-emerald-300/90">
                  {' '}
                  • {readyCount}/{nonCurrent.length} ({preloadFullSong ? 'Full' : '10s'} buffered)
                </span>
              );
            })()}
          </span>

          <div className="flex items-center gap-1 shrink-0">
            {onToggleFullSongBuffer && (
              <button
                type="button"
                onClick={onToggleFullSongBuffer}
                title={
                  preloadFullSong
                    ? 'Full-song buffering ON (click for fast 10s intro buffering)'
                    : 'Click to buffer entire queued songs (~100%) for smooth mid-song mashups'
                }
                className={`px-2 py-1 rounded-lg border text-[10px] font-semibold uppercase tracking-wide transition cursor-pointer ${
                  preloadFullSong
                    ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                    : 'bg-white/[0.04] hover:bg-white/[0.1] border-white/10 text-zinc-400'
                }`}
              >
                {preloadFullSong ? 'Full' : '10s'}
              </button>
            )}
            {onOpenCrossfade && (
              <button
                type="button"
                onClick={onOpenCrossfade}
                title="Change global crossfade time, curve & settings"
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-medium transition cursor-pointer ${
                  crossfadeEnabled && !crossfadeSessionPaused
                    ? 'bg-sky-500/15 hover:bg-sky-500/25 border-sky-400/35 text-sky-200'
                    : 'bg-white/[0.04] hover:bg-white/[0.1] border-white/10 text-zinc-400'
                }`}
              >
                <AudioWaveform className="w-3 h-3 text-sky-400 shrink-0" />
                <span className="tabular-nums">
                  {crossfadeEnabled ? `${crossfadeDurationSeconds}s` : 'Off'}
                </span>
              </button>
            )}
            <button
              type="button"
              onPointerDown={() => {
                longPressTriggeredRef.current = false;
                if (crossfadeEnabled && crossfadeSessionControlEnabled) {
                  clearShuffleLongPress();
                  longPressTimerRef.current = window.setTimeout(() => {
                    longPressTriggeredRef.current = true;
                    onToggleCrossfadeSessionPaused?.();
                  }, 500);
                }
              }}
              onPointerUp={clearShuffleLongPress}
              onPointerLeave={clearShuffleLongPress}
              onPointerCancel={clearShuffleLongPress}
              onClick={() => {
                if (longPressTriggeredRef.current) {
                  longPressTriggeredRef.current = false;
                  return;
                }
                if (items.length > 1) {
                  onShuffleOwnQueue();
                }
              }}
              disabled={items.length <= 1 && !(crossfadeEnabled && crossfadeSessionControlEnabled)}
              title={
                crossfadeEnabled && crossfadeSessionControlEnabled
                  ? `Shuffle personal queue (long-press to ${
                      crossfadeSessionPaused ? 'resume' : 'pause'
                    } crossfade)`
                  : 'Shuffle ONLY your personal queue (no external tracks added)'
              }
              className={`p-1.5 rounded-lg border transition cursor-pointer disabled:opacity-35 ${
                crossfadeEnabled && crossfadeSessionControlEnabled && crossfadeSessionPaused
                  ? 'bg-amber-500/15 border-amber-400/35 text-amber-300'
                  : 'bg-white/[0.04] hover:bg-white/[0.1] border-transparent text-zinc-300'
              }`}
            >
              <Shuffle className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onCycleRepeat}
              title={`Repeat: ${repeatMode}`}
              className={`p-1.5 rounded-lg border transition cursor-pointer ${
                repeatMode !== 'off'
                  ? 'bg-rose-500/20 border-rose-400/40 text-rose-300'
                  : 'bg-white/[0.04] hover:bg-white/[0.1] border-transparent text-zinc-300'
              }`}
            >
              {repeatMode === 'one' ? (
                <Repeat1 className="w-3.5 h-3.5" />
              ) : (
                <Repeat className="w-3.5 h-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={onClearQueue}
              disabled={items.length === 0}
              title="Clear personal queue"
              className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-rose-500/20 hover:text-rose-300 disabled:opacity-35 text-zinc-400 transition cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Queue List */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3 py-2.5">
        {items.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-6 py-10">
            <div className="w-12 h-12 rounded-2xl bg-white/[0.04] border border-white/10 flex items-center justify-center mb-3">
              <ListMusic className="w-6 h-6 text-zinc-500" />
            </div>
            <p className="text-sm font-medium text-zinc-300">
              Your queue is empty
            </p>
            <p className="text-xs text-zinc-500 mt-1 max-w-[230px]">
              Add songs from Search or paste a link on the left. Only tracks you choose will ever play here.
            </p>
          </div>
        ) : (
          <div className="space-y-1">
            {(() => {
              const splitIdx = currentIndex > 0 ? Math.min(currentIndex, items.length) : 0;
              const playedEntries = items.slice(0, splitIdx);
              const activeAndUpNext = items.slice(splitIdx);

              const renderQueueRow = (
                item: QueueItem,
                idx: number,
                isPlayed: boolean
              ) => {
                const isCurrent = idx === currentIndex;
                const isDropTarget =
                  dropIndex === idx && dragIndex !== null && dragIndex !== idx;

                return (
                  <div
                    key={item.queueItemId}
                    draggable
                    onDragStart={() => setDragIndex(idx)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (dropIndex !== idx) setDropIndex(idx);
                    }}
                    onDragLeave={() => {
                      if (dropIndex === idx) setDropIndex(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (dragIndex !== null && dragIndex !== idx) {
                        onReorderItem(dragIndex, idx);
                      }
                      setDragIndex(null);
                      setDropIndex(null);
                    }}
                    onDragEnd={() => {
                      setDragIndex(null);
                      setDropIndex(null);
                    }}
                    className={`group flex items-center gap-2 rounded-xl p-2 border transition ${
                      isCurrent
                        ? 'bg-rose-500/15 border-rose-400/40 shadow-[0_0_24px_rgba(244,63,94,0.12)]'
                        : isPlayed
                          ? 'bg-white/[0.015] hover:bg-white/[0.05] border-transparent opacity-70 hover:opacity-100'
                          : 'bg-white/[0.02] hover:bg-white/[0.06] border-transparent'
                    } ${isDropTarget ? 'ring-2 ring-rose-400/70' : ''}`}
                  >
                    <span
                      className="text-zinc-600 group-hover:text-zinc-400 cursor-grab active:cursor-grabbing shrink-0"
                      title="Drag to reorder"
                    >
                      <GripVertical className="w-3.5 h-3.5" />
                    </span>

                    <button
                      type="button"
                      onClick={() => onSelectTrack(idx)}
                      className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <div className="relative w-10 h-10 rounded-lg overflow-hidden bg-zinc-900 shrink-0">
                        <TrackThumbnail
                          videoId={item.videoId}
                          src={item.thumbnailUrl}
                          alt={item.title}
                          className="w-full h-full object-cover"
                        />
                        {isCurrent && (
                          <div className="absolute inset-0 bg-black/50 flex items-end justify-center gap-0.5 pb-1.5">
                            <span className="w-0.5 h-2.5 bg-rose-400 rounded-full origin-bottom eq-bar-1" />
                            <span className="w-0.5 h-2.5 bg-rose-400 rounded-full origin-bottom eq-bar-2" />
                            <span className="w-0.5 h-2.5 bg-rose-400 rounded-full origin-bottom eq-bar-3" />
                          </div>
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <div
                            className={`text-xs font-medium truncate ${
                              isCurrent ? 'text-rose-200' : 'text-zinc-100'
                            }`}
                          >
                            {item.title}
                          </div>
                          {!isCurrent &&
                            (() => {
                              const workerEntry = prebufferMap[item.videoId];
                              const isNextMatch =
                                idx === currentIndex + 1 &&
                                preloadStatus &&
                                preloadStatus.videoId === item.videoId;
                              const workerReady = workerEntry?.state === 'ready';
                              const isFullReady =
                                (workerReady && workerEntry?.mode === 'full-song') ||
                                (preloadFullSong && isNextMatch && preloadStatus?.state === 'ready');
                              const isReady =
                                workerReady ||
                                (isNextMatch && preloadStatus?.state === 'ready');
                              const isBuffering =
                                workerEntry?.state === 'buffering' ||
                                (!isReady &&
                                  isNextMatch &&
                                  preloadStatus?.state === 'buffering');

                              if (!isReady && !isBuffering) return null;

                              const label =
                                workerEntry?.state === 'buffering' && preloadFullSong
                                  ? `${workerEntry.percent ?? 0}%`
                                  : isFullReady
                                    ? 'Full Buffered'
                                    : isReady
                                      ? '10s Buffered'
                                      : workerEntry && workerEntry.bufferedSeconds > 0
                                        ? `${workerEntry.bufferedSeconds}/10s`
                                        : 'Buffering';

                              return (
                                <span
                                  title={
                                    isFullReady
                                      ? 'Entire song pre-buffered for smooth mid-song mashup transitions'
                                      : isReady
                                        ? 'First 10 seconds pre-buffered for instant playback & smooth crossfade'
                                        : preloadFullSong
                                          ? 'Pre-buffering entire song for mashup...'
                                          : 'Pre-buffering first 10 seconds...'
                                  }
                                  className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide ${
                                    isReady && !isBuffering
                                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                                      : 'bg-sky-500/15 text-sky-300 border border-sky-400/25'
                                  }`}
                                >
                                  {label}
                                </span>
                              );
                            })()}
                        </div>
                        <div className="text-[11px] text-zinc-400 truncate">
                          {item.artist}
                          {item.durationText !== '0:00'
                            ? ` • ${item.durationText}`
                            : ''}
                        </div>
                      </div>
                    </button>

                    {/* Reorder / Remove controls */}
                    <div className="flex items-center gap-0.5 opacity-60 group-hover:opacity-100 transition shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => onReorderItem(idx, idx - 1)}
                        aria-label="Move up"
                        className="p-1 text-zinc-400 hover:text-white disabled:opacity-25 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === items.length - 1}
                        onClick={() => onReorderItem(idx, idx + 1)}
                        aria-label="Move down"
                        className="p-1 text-zinc-400 hover:text-white disabled:opacity-25 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveItem(item.queueItemId)}
                        aria-label={`Remove ${item.title}`}
                        className="p-1 text-zinc-400 hover:text-rose-400 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              };

              return (
                <>
                  {playedEntries.length > 0 && (
                    <div className="mb-2 rounded-xl border border-white/[0.06] bg-black/25 overflow-hidden">
                      <button
                        type="button"
                        onClick={() => setShowPlayed((v) => !v)}
                        aria-expanded={showPlayed}
                        className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-zinc-300 hover:text-white hover:bg-white/[0.04] transition cursor-pointer"
                      >
                        <span className="flex items-center gap-1.5">
                          {showPlayed ? (
                            <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5 text-zinc-400" />
                          )}
                          <span>Played ({playedEntries.length})</span>
                        </span>
                        <span className="text-[11px] text-zinc-500">
                          {showPlayed ? 'Hide' : 'Show'}
                        </span>
                      </button>
                      {showPlayed && (
                        <div className="px-1.5 pb-1.5 space-y-1 border-t border-white/[0.05] pt-1.5">
                          {playedEntries.map((item, idx) =>
                            renderQueueRow(item, idx, true)
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {activeAndUpNext.map((item, offset) => {
                    const idx = splitIdx + offset;
                    const nextItem = items[idx + 1];
                    const mix = item.mixTransition;
                    const hasCustomMix =
                      Boolean(nextItem) &&
                      isMatchingMixTransition(mix, nextItem?.queueItemId);

                    const parts: string[] = [];
                    if (mix && hasCustomMix) {
                      if (typeof mix.mixOutAtSeconds === 'number') {
                        parts.push(`out ${formatDuration(mix.mixOutAtSeconds)}`);
                      }
                      if (
                        typeof mix.nextStartAtSeconds === 'number' &&
                        mix.nextStartAtSeconds > 0
                      ) {
                        parts.push(`in ${formatDuration(mix.nextStartAtSeconds)}`);
                      }
                      if (typeof mix.fadeDurationSeconds === 'number') {
                        parts.push(`${mix.fadeDurationSeconds}s`);
                      }
                    }

                    return (
                      <div key={item.queueItemId} className="space-y-1">
                        {renderQueueRow(item, idx, false)}

                        {nextItem && onEditMixTransition && (
                          <div className="flex items-center justify-center px-3">
                            {hasCustomMix ? (
                              <div className="w-full flex items-center justify-between gap-1.5 rounded-lg bg-gradient-to-r from-rose-500/15 via-sky-500/15 to-emerald-500/15 border border-rose-400/35 px-2.5 py-1 text-[10px]">
                                <button
                                  type="button"
                                  onClick={() => onEditMixTransition(idx)}
                                  className="flex items-center gap-1.5 min-w-0 flex-1 text-left text-rose-100 hover:text-white cursor-pointer"
                                >
                                  <Sparkles className="w-3 h-3 text-rose-300 shrink-0" />
                                  <span className="font-semibold shrink-0">
                                    Mashup
                                  </span>
                                  <span className="truncate text-zinc-300">
                                    • {parts.join(' • ')}
                                  </span>
                                </button>
                                {onClearMixTransition && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onClearMixTransition(item.queueItemId)
                                    }
                                    title="Reset transition to default"
                                    aria-label="Reset mashup transition"
                                    className="p-0.5 text-zinc-400 hover:text-white cursor-pointer shrink-0"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onEditMixTransition(idx)}
                                title="Set mid-song crossfade / mashup transition between these 2 songs"
                                className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] text-zinc-500 hover:text-rose-200 hover:bg-white/[0.06] border border-transparent hover:border-white/10 transition cursor-pointer"
                              >
                                <Sparkles className="w-2.5 h-2.5" />
                                <span>
                                  Mashup / Mix ({crossfadeDurationSeconds}s)
                                </span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </>
              );
            })()}
          </div>
        )}
      </div>
    </section>
  );
}
