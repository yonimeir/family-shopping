import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { AppState, CatalogItem, ChatMessage, SyncState } from '../types';
import type { Actions } from '../lib/useStore';
import { getDeviceId, haptic, playAlertChime } from '../lib/util';
import {
  CHAT_MUTE_EVENT,
  CHAT_REACTIONS,
  CHAT_UNREAD_EVENT,
  CHAT_UNREAD_STORAGE_KEY,
  ITEM_QUICK_REPLIES,
  QUICK_PINGS,
  countUnreadMessages,
  formatChatTime,
  getChatLastRead,
  isChatMuted,
  isMyShopperActive,
  isShopperActive,
  itemQuestionPresets,
  sanitizeDeviceKey,
  setChatLastRead,
  summarizeReactions,
} from '../lib/chatHelpers';
import {
  MAX_VOICE_NOTE_MS,
  compressShelfPhoto,
  downsampleWaveform,
  encodeAudioBlobToDataUrl,
  formatAudioDuration,
  pickChatAudioMimeType,
} from '../lib/chatMedia';
import {
  clearNativeUnreadBadge,
  syncWidgetShopperState,
  syncWidgetUnreadCount,
} from '../lib/nativeBridge';
import { RollingNumber, Sheet } from './ui';
import {
  IconBellOff,
  IconCamera,
  IconCheck,
  IconCheckDouble,
  IconClose,
  IconMessage,
  IconMic,
  IconPause,
  IconPlay,
  IconSend,
  IconThumbsUp,
  IconTrash,
} from './Icons';

interface Props {
  state: AppState;
  familyId: string;
  mode: 'home' | 'super';
  actions: Actions;
  onToast: (text: string) => void;
  sync?: SyncState;
  backendReady?: boolean;
  autoOpenTrigger?: number;
  askItemRequest?: { id: number; item: CatalogItem } | null;
  otherSheetOpen?: boolean;
  onSheetOpenChange?: (open: boolean) => void;
}

const DEFAULT_WAVE_BARS = [26, 44, 34, 62, 78, 48, 38, 70, 86, 54, 40, 68, 52, 36, 60, 46, 32, 24];
const PLAYBACK_RATES: Array<1 | 1.5 | 2> = [1, 1.5, 2];

function sameReactionMaps(
  a: Record<string, string> | undefined,
  b: Record<string, string> | undefined
): boolean {
  const ea = a ? Object.entries(a) : [];
  const eb = b ? Object.entries(b) : [];
  if (ea.length !== eb.length) return false;
  for (const [k, v] of ea) {
    if (!b || b[k] !== v) return false;
  }
  return true;
}

function ChatAudioPlayer({
  id,
  src,
  durationSec,
  bars,
  activeAudioId,
  onActivate,
}: {
  id: string;
  src: string;
  durationSec?: number;
  bars?: number[];
  activeAudioId: string | null;
  onActivate: (id: string | null) => void;
}) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(() =>
    durationSec && Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0
  );
  const [rateIdx, setRateIdx] = useState(0);
  const rate = PLAYBACK_RATES[rateIdx];
  const waveBars = bars && bars.length > 0 ? bars : DEFAULT_WAVE_BARS;

  useEffect(() => {
    if (activeAudioId !== id && playing) {
      audioRef.current?.pause();
      setPlaying(false);
    }
  }, [activeAudioId, id, playing]);

  useEffect(() => {
    const el = audioRef.current;
    if (el) el.playbackRate = rate;
  }, [rate]);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
    };
  }, []);

  const togglePlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    const el = audioRef.current;
    if (!el) return;
    haptic(8);
    if (playing) {
      el.pause();
      setPlaying(false);
      if (activeAudioId === id) onActivate(null);
      return;
    }
    onActivate(id);
    el.playbackRate = rate;
    el.play()
      .then(() => setPlaying(true))
      .catch(() => {
        setPlaying(false);
        onActivate(null);
      });
  };

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const el = audioRef.current;
    const total = duration || durationSec || 0;
    if (!el || total <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    el.currentTime = ratio * total;
    setCurrentTime(el.currentTime);
  };

  const cycleRate = (e: React.MouseEvent) => {
    e.stopPropagation();
    haptic(6);
    setRateIdx((prev) => (prev + 1) % PLAYBACK_RATES.length);
  };

  const totalDur = duration || durationSec || 0;
  const progress = totalDur > 0 ? Math.max(0, Math.min(1, currentTime / totalDur)) : 0;
  const playedCount = Math.round(progress * waveBars.length);

  return (
    <div className="chat-audio-player" data-no-drag>
      <audio
        ref={audioRef}
        preload="metadata"
        src={src}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onEnded={() => {
          setPlaying(false);
          setCurrentTime(0);
          if (activeAudioId === id) onActivate(null);
        }}
        onPause={() => setPlaying(false)}
      />
      <button
        type="button"
        className="chat-audio-play-btn"
        onClick={togglePlay}
        aria-label={playing ? 'השהה הקלטה' : 'נגן הקלטה'}
      >
        {playing ? <IconPause className="w-3.5 h-3.5" /> : <IconPlay className="w-3.5 h-3.5" />}
      </button>
      <div
        className="chat-audio-wave"
        dir="ltr"
        role="slider"
        aria-label="מיקום בהקלטה"
        aria-valuemin={0}
        aria-valuemax={Math.round(totalDur)}
        aria-valuenow={Math.round(currentTime)}
        onClick={handleSeek}
      >
        {waveBars.map((h, i) => (
          <span
            key={i}
            className={`chat-audio-bar${i < playedCount ? ' is-played' : ''}`}
            style={{ height: `${Math.max(16, Math.min(100, h))}%` }}
          />
        ))}
      </div>
      <span className="chat-audio-time tabular-nums">
        {formatAudioDuration(playing || currentTime > 0 ? currentTime : totalDur)}
      </span>
      {playing && (
        <button type="button" className="chat-audio-speed tabular-nums" onClick={cycleRate}>
          {rate}×
        </button>
      )}
    </div>
  );
}

export function SuperChat({
  state,
  familyId,
  mode,
  actions,
  onToast,
  sync,
  backendReady = true,
  autoOpenTrigger = 0,
  askItemRequest = null,
  otherSheetOpen = false,
  onSheetOpenChange,
}: Props) {
  const me = useMemo(getDeviceId, []);
  const meKey = useMemo(() => sanitizeDeviceKey(me), [me]);
  const [open, setOpen] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [activeAskItem, setActiveAskItem] = useState<CatalogItem | null>(null);
  const [sendingPhoto, setSendingPhoto] = useState(false);
  const [sendingAudio, setSendingAudio] = useState(false);
  const [isRecordingAudio, setIsRecordingAudio] = useState(false);
  const [recElapsedMs, setRecElapsedMs] = useState(0);
  const [recLiveBars, setRecLiveBars] = useState<number[]>(() => Array(12).fill(0.22));
  const [activeAudioId, setActiveAudioId] = useState<string | null>(null);
  const [reactionPickerId, setReactionPickerId] = useState<string | null>(null);
  const [optimisticReactions, setOptimisticReactions] = useState<
    Record<string, Record<string, string>>
  >({});
  const [lightboxPhoto, setLightboxPhoto] = useState<string | null>(null);
  const [previewMsg, setPreviewMsg] = useState<ChatMessage | null>(null);
  const [lastReadAt, setLastReadAt] = useState(() => getChatLastRead(familyId));
  const [muted, setMuted] = useState(isChatMuted);

  const feedRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const seenIdsRef = useRef<Set<string> | null>(null);
  const previewTimerRef = useRef<number>();
  const focusScrollTimerRef = useRef<number>();
  const lastHandledAutoTriggerRef = useRef(0);
  const lastHandledAskIdRef = useRef(0);
  const lastDeliveredSentRef = useRef(0);
  const lastReadSentRef = useRef(0);
  const lastTapRef = useRef<{ id: string; at: number } | null>(null);
  const longPressTimerRef = useRef<number>();

  // Voice recording refs
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const recTimerRef = useRef<number>();
  const recSampleTimerRef = useRef<number>();
  const recStartedAtRef = useRef(0);
  const recChunksRef = useRef<Blob[]>([]);
  const rawSamplesRef = useRef<number[]>([]);
  const recActiveRef = useRef(false);
  const recCancelRequestedRef = useRef(false);

  const shopperActive = isShopperActive(state.shopper, me);
  const iAmShopper = isMyShopperActive(state.shopper, me);

  useEffect(() => {
    onSheetOpenChange?.(open);
  }, [open, onSheetOpenChange]);

  useEffect(() => {
    seenIdsRef.current = null;
    lastDeliveredSentRef.current = 0;
    lastReadSentRef.current = 0;
    setLastReadAt(getChatLastRead(familyId));
    setOptimisticReactions({});
    setReactionPickerId(null);
  }, [familyId]);

  useEffect(() => {
    const syncMuted = () => setMuted(isChatMuted());
    window.addEventListener(CHAT_MUTE_EVENT, syncMuted);
    return () => window.removeEventListener(CHAT_MUTE_EVENT, syncMuted);
  }, []);

  const cleanupAudioRecording = useCallback(() => {
    window.clearInterval(recTimerRef.current);
    window.clearInterval(recSampleTimerRef.current);
    recTimerRef.current = undefined;
    recSampleTimerRef.current = undefined;
    if (mediaRecRef.current && mediaRecRef.current.state !== 'inactive') {
      try {
        mediaRecRef.current.stop();
      } catch {
        /* ignore */
      }
    }
    mediaRecRef.current = null;
    mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    mediaStreamRef.current = null;
    analyserRef.current = null;
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    recActiveRef.current = false;
    setIsRecordingAudio(false);
    setRecElapsedMs(0);
    setRecLiveBars(Array(12).fill(0.22));
  }, []);

  const cancelAudioRecording = useCallback(() => {
    recCancelRequestedRef.current = true;
    recChunksRef.current = [];
    rawSamplesRef.current = [];
    cleanupAudioRecording();
  }, [cleanupAudioRecording]);

  useEffect(() => {
    return () => {
      window.clearTimeout(previewTimerRef.current);
      window.clearTimeout(focusScrollTimerRef.current);
      window.clearTimeout(longPressTimerRef.current);
      cancelAudioRecording();
    };
  }, [cancelAudioRecording]);

  useEffect(() => {
    if (autoOpenTrigger > 0 && autoOpenTrigger !== lastHandledAutoTriggerRef.current) {
      lastHandledAutoTriggerRef.current = autoOpenTrigger;
      setOpen(true);
    }
  }, [autoOpenTrigger]);

  useEffect(() => {
    if (askItemRequest && askItemRequest.id !== lastHandledAskIdRef.current) {
      lastHandledAskIdRef.current = askItemRequest.id;
      setActiveAskItem(askItemRequest.item);
      setOpen(true);
    }
  }, [askItemRequest]);

  // Seed existing IDs without chiming; alert only on genuinely new partner messages.
  useEffect(() => {
    if (!state.ready) return;
    if (seenIdsRef.current === null) {
      seenIdsRef.current = new Set(state.chat.map((m) => m.id));
      return;
    }

    const unseenPartnerMsgs: ChatMessage[] = [];
    for (const msg of state.chat) {
      if (!seenIdsRef.current.has(msg.id)) {
        seenIdsRef.current.add(msg.id);
        if (msg.senderDevice !== me) {
          unseenPartnerMsgs.push(msg);
        }
      }
    }

    if (unseenPartnerMsgs.length === 0) return;
    const newest = unseenPartnerMsgs[unseenPartnerMsgs.length - 1];

    if (!open) {
      setPreviewMsg(newest);
      window.clearTimeout(previewTimerRef.current);
      previewTimerRef.current = window.setTimeout(() => setPreviewMsg(null), 4500);
      if (!isChatMuted() && Date.now() - newest.createdAt < 5 * 60_000) {
        playAlertChime();
        haptic(14);
      }
    } else if (!isChatMuted()) {
      playAlertChime();
      haptic(10);
    }
  }, [state.ready, state.chat, me, open]);

  // Reconcile optimistic reactions once server snapshot matches.
  useEffect(() => {
    setOptimisticReactions((prev) => {
      const keys = Object.keys(prev);
      if (keys.length === 0) return prev;
      let changed = false;
      const next: Record<string, Record<string, string>> = { ...prev };
      for (const msgId of keys) {
        const msg = state.chat.find((m) => m.id === msgId);
        if (!msg || sameReactionMaps(msg.reactions, prev[msgId])) {
          delete next[msgId];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [state.chat]);

  // WhatsApp-style delivered/read receipts for partner messages.
  const latestPartnerTs = useMemo(
    () => state.chat.reduce((acc, m) => (m.senderDevice !== me ? Math.max(acc, m.createdAt) : acc), 0),
    [state.chat, me]
  );

  useEffect(() => {
    if (!state.ready || !backendReady || latestPartnerTs <= 0) return;
    if (open) {
      const knownRead = Math.max((state.chatReadBy ?? {})[meKey] || 0, lastReadSentRef.current);
      if (latestPartnerTs > knownRead) {
        lastReadSentRef.current = latestPartnerTs;
        lastDeliveredSentRef.current = Math.max(lastDeliveredSentRef.current, latestPartnerTs);
        void actions.markChatRead(latestPartnerTs);
      }
    } else {
      const knownDeliv = Math.max((state.chatDeliveredBy ?? {})[meKey] || 0, lastDeliveredSentRef.current);
      if (latestPartnerTs > knownDeliv) {
        lastDeliveredSentRef.current = latestPartnerTs;
        void actions.markChatDelivered(latestPartnerTs);
      }
    }
  }, [state.ready, backendReady, state.chatReadBy, state.chatDeliveredBy, latestPartnerTs, open, meKey, actions]);

  const maxPartnerRead = useMemo(() => {
    let max = 0;
    for (const [k, v] of Object.entries(state.chatReadBy ?? {})) {
      if (k !== meKey && typeof v === 'number' && v > max) max = v;
    }
    return max;
  }, [state.chatReadBy, meKey]);

  const maxPartnerDelivered = useMemo(() => {
    let max = maxPartnerRead;
    for (const [k, v] of Object.entries(state.chatDeliveredBy ?? {})) {
      if (k !== meKey && typeof v === 'number' && v > max) max = v;
    }
    return max;
  }, [state.chatDeliveredBy, maxPartnerRead, meKey]);

  // Mark messages read locally when the drawer is open.
  useEffect(() => {
    if (!open) return;
    setPreviewMsg(null);
    const latestTs = state.chat.reduce((acc, m) => Math.max(acc, m.createdAt), Date.now());
    setLastReadAt(latestTs);
    setChatLastRead(familyId, latestTs);
    clearNativeUnreadBadge();
  }, [open, state.chat, familyId]);

  // Close reaction picker on outside tap or Escape (without closing Vaul Sheet).
  useEffect(() => {
    if (!reactionPickerId) return;
    const onPointer = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('.chat-reaction-picker') || target?.closest('.chat-react-trigger')) return;
      setReactionPickerId(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        setReactionPickerId(null);
      }
    };
    document.addEventListener('pointerdown', onPointer);
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [reactionPickerId]);

  // Auto-scroll to bottom when opening or receiving new messages.
  useEffect(() => {
    if (!open) return;
    const raf = requestAnimationFrame(() => {
      const el = feedRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
    return () => cancelAnimationFrame(raf);
  }, [open, state.chat.length]);

  const unreadCount = open ? 0 : countUnreadMessages(state.chat, me, lastReadAt);

  useEffect(() => {
    try {
      localStorage.setItem(CHAT_UNREAD_STORAGE_KEY, String(unreadCount));
    } catch {
      /* ignore */
    }
    window.dispatchEvent(new CustomEvent(CHAT_UNREAD_EVENT, { detail: { unreadCount } }));
    syncWidgetUnreadCount(unreadCount);
  }, [unreadCount]);

  useEffect(() => {
    const syncWidget = () => {
      syncWidgetUnreadCount(unreadCount);
      syncWidgetShopperState(shopperActive);
    };
    const onVisibility = () => syncWidget();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', syncWidget);
    window.addEventListener('pageshow', syncWidget);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', syncWidget);
      window.removeEventListener('pageshow', syncWidget);
    };
  }, [unreadCount, shopperActive]);

  // Capturing-phase Escape closes the lightbox before Vaul Sheet captures Escape.
  useEffect(() => {
    if (!lightboxPhoto) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        setLightboxPhoto(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [lightboxPhoto]);

  const closeSheet = useCallback(() => {
    cancelAudioRecording();
    setActiveAudioId(null);
    setReactionPickerId(null);
    setOpen(false);
    setActiveAskItem(null);
  }, [cancelAudioRecording]);

  const openChat = useCallback(() => {
    haptic(10);
    setPreviewMsg(null);
    setOpen(true);
  }, []);

  const handleToggleReaction = useCallback(
    (msg: ChatMessage, emoji: string) => {
      const base = optimisticReactions[msg.id] ?? msg.reactions ?? {};
      const next: Record<string, string> = { ...base };
      if (next[meKey] === emoji) {
        delete next[meKey];
      } else {
        next[meKey] = emoji;
      }
      setOptimisticReactions((prev) => ({ ...prev, [msg.id]: next }));
      setReactionPickerId(null);
      haptic(8);
      void actions.toggleChatReaction(msg.id, emoji);
    },
    [optimisticReactions, meKey, actions]
  );

  const stopAndSendAudioRecording = useCallback(async () => {
    if (!recActiveRef.current) return;
    const rec = mediaRecRef.current;
    const elapsed = recStartedAtRef.current ? Date.now() - recStartedAtRef.current : 0;
    window.clearInterval(recTimerRef.current);
    window.clearInterval(recSampleTimerRef.current);
    recTimerRef.current = undefined;
    recSampleTimerRef.current = undefined;

    if (!rec) {
      cleanupAudioRecording();
      return;
    }

    const blob = await new Promise<Blob>((resolve) => {
      const mime = rec.mimeType || 'audio/webm';
      let done = false;
      const finalize = () => {
        if (done) return;
        done = true;
        resolve(new Blob(recChunksRef.current, { type: mime }));
      };
      rec.onstop = finalize;
      if (rec.state === 'inactive') {
        finalize();
        return;
      }
      try {
        if (rec.state === 'recording' && typeof rec.requestData === 'function') {
          rec.requestData();
        }
      } catch {
        /* ignore */
      }
      try {
        rec.stop();
      } catch {
        finalize();
      }
      window.setTimeout(finalize, 600);
    });

    const capturedSamples = rawSamplesRef.current.slice();
    const wasCancelled = recCancelRequestedRef.current;
    recChunksRef.current = [];
    rawSamplesRef.current = [];
    cleanupAudioRecording();

    if (wasCancelled) return;
    if (elapsed < 400 || blob.size === 0) {
      onToast('הקלטה קצרה מדי');
      return;
    }

    setSendingAudio(true);
    try {
      const audioDataUrl = await encodeAudioBlobToDataUrl(blob);
      const bars = downsampleWaveform(capturedSamples, 18);
      const durationSec = Math.max(1, Math.round(elapsed / 1000));
      actions.sendChatMessage({
        kind: 'audio',
        text: activeAskItem ? `הקלטה על ${activeAskItem.name}` : '',
        audioDataUrl,
        audioDurationSec: durationSec,
        audioBars: bars,
        itemId: activeAskItem?.id,
        itemName: activeAskItem?.name,
      });
      setActiveAskItem(null);
      haptic(12);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'שגיאה בשליחת ההקלטה');
    } finally {
      setSendingAudio(false);
    }
  }, [cleanupAudioRecording, onToast, actions, activeAskItem]);

  const startAudioRecording = useCallback(async () => {
    if (recActiveRef.current || sendingPhoto || sendingAudio) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      onToast('הקלטת קול אינה נתמכת במכשיר זה');
      return;
    }
    recCancelRequestedRef.current = false;
    recChunksRef.current = [];
    rawSamplesRef.current = [];
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          channelCount: 1,
        },
      });
      if (recCancelRequestedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      mediaStreamRef.current = stream;

      try {
        const Ctx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (Ctx) {
          const ctx = new Ctx();
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          analyser.smoothingTimeConstant = 0.65;
          source.connect(analyser);
          audioCtxRef.current = ctx;
          analyserRef.current = analyser;
        }
      } catch {
        /* fallback ambient bars */
      }

      const mime = pickChatAudioMimeType();
      let rec: MediaRecorder;
      try {
        rec = mime
          ? new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 16000 })
          : new MediaRecorder(stream, { audioBitsPerSecond: 16000 });
      } catch {
        rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      }
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) recChunksRef.current.push(ev.data);
      };
      rec.start(150);
      mediaRecRef.current = rec;
      recStartedAtRef.current = Date.now();
      recActiveRef.current = true;
      setIsRecordingAudio(true);
      setRecElapsedMs(0);
      haptic(12);

      const bins = new Uint8Array(analyserRef.current ? analyserRef.current.frequencyBinCount : 16);
      recSampleTimerRef.current = window.setInterval(() => {
        let level = 0.25 + Math.random() * 0.25;
        if (analyserRef.current) {
          analyserRef.current.getByteFrequencyData(bins);
          let sum = 0;
          for (let i = 0; i < bins.length; i++) sum += bins[i];
          const avg = bins.length > 0 ? sum / bins.length : 0;
          level = Math.max(0.16, Math.min(1, avg / 110));
        }
        rawSamplesRef.current.push(level);
        setRecLiveBars((prev) => [...prev.slice(1), level]);
      }, 80);

      recTimerRef.current = window.setInterval(() => {
        const elapsed = Date.now() - recStartedAtRef.current;
        setRecElapsedMs(elapsed);
        if (elapsed >= MAX_VOICE_NOTE_MS) {
          void stopAndSendAudioRecording();
        }
      }, 150);
    } catch (err) {
      cleanupAudioRecording();
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        onToast('יש לאשר גישה למיקרופון כדי להקליט');
      } else {
        onToast('לא הצלחתי לפתוח את המיקרופון');
      }
    }
  }, [sendingPhoto, sendingAudio, onToast, cleanupAudioRecording, stopAndSendAudioRecording]);

  const sendPing = (text: string) => {
    haptic(10);
    actions.sendChatMessage({ kind: 'ping', text });
  };

  const sendItemPreset = (item: CatalogItem, text: string) => {
    haptic(10);
    actions.sendChatMessage({
      kind: 'item_question',
      text,
      itemId: item.id,
      itemName: item.name,
    });
    setActiveAskItem(null);
  };

  const sendReply = (target: ChatMessage, replyText: string) => {
    haptic(10);
    const previewFallback = target.kind === 'audio' ? 'הקלטה קולית' : 'תמונה מהמדף';
    actions.sendChatMessage({
      kind: 'reply',
      text: replyText,
      replyToId: target.id,
      replyToPreview: target.itemName || target.text.slice(0, 36) || previewFallback,
      itemId: target.itemId,
      itemName: target.itemName,
    });
  };

  const handleSubmitDraft = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draftText.trim();
    if (!trimmed || sendingPhoto) return;
    haptic(10);
    if (activeAskItem) {
      actions.sendChatMessage({
        kind: 'item_question',
        text: trimmed,
        itemId: activeAskItem.id,
        itemName: activeAskItem.name,
      });
      setActiveAskItem(null);
    } else {
      actions.sendChatMessage({
        kind: 'text',
        text: trimmed,
      });
    }
    setDraftText('');
  };

  const handlePhotoPicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSendingPhoto(true);
    try {
      const dataUrl = await compressShelfPhoto(file);
      const caption =
        draftText.trim() ||
        (activeAskItem ? `איזה ${activeAskItem.name} לקחת?` : 'איזה מאלה לקחת?');
      actions.sendChatMessage({
        kind: 'photo',
        text: caption,
        photoDataUrl: dataUrl,
        itemId: activeAskItem?.id,
        itemName: activeAskItem?.name,
      });
      setDraftText('');
      setActiveAskItem(null);
      haptic(12);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'שגיאה בשליחת התמונה';
      onToast(msg);
    } finally {
      setSendingPhoto(false);
    }
  };

  const handleClearChat = () => {
    haptic(10);
    setActiveAudioId(null);
    setReactionPickerId(null);
    void actions.clearChat();
    setActiveAskItem(null);
    onToast('השיחה נוקתה');
  };

  return createPortal(
    <>
      {!open && !otherSheetOpen && (
        <div className={`chat-fab-dock ${mode === 'super' ? 'is-super' : ''}`}>
          {previewMsg && (
            <button type="button" className="chat-preview-pill" onClick={openChat}>
              <span className="chat-preview-sender">{previewMsg.senderName}:</span>
              <span className="chat-preview-text">
                {previewMsg.itemName ? `${previewMsg.itemName} · ` : ''}
                {previewMsg.text || (previewMsg.kind === 'audio' ? 'הקלטה קולית' : 'תמונה מהמדף')}
              </span>
            </button>
          )}
          <button
            type="button"
            className="chat-fab-btn"
            onClick={openChat}
            aria-label={unreadCount > 0 ? `צ'אט קניות (${unreadCount} הודעות חדשות)` : "פתיחת צ'אט קניות"}
            title="צ'אט קניות מהיר"
          >
            <IconMessage className="w-5 h-5" />
            {shopperActive && <span className="chat-fab-presence-dot" aria-hidden="true" />}
            {unreadCount > 0 && (
              <span className="chat-fab-badge">
                <RollingNumber value={unreadCount} />
              </span>
            )}
          </button>
        </div>
      )}

      {open && (
        <Sheet title="צ'אט קניות" onClose={closeSheet} className="sheet-chat">
          <div className="chat-sheet-wrap">
            {(shopperActive || iAmShopper || muted || state.chat.length > 0) && (
              <div className="chat-sheet-top">
                <div className="chat-sheet-status-group">
                  {shopperActive && state.shopper ? (
                    <div className="chat-presence-pill" role="status">
                      <span className="chat-live-dot" aria-hidden="true" />
                      <span>{state.shopper.name} נמצא בסופר</span>
                    </div>
                  ) : iAmShopper ? (
                    <div className="chat-presence-pill is-self" role="status">
                      <span className="chat-live-dot" aria-hidden="true" />
                      <span>מסומן בסופר</span>
                      <button
                        type="button"
                        className="chat-presence-exit-btn"
                        onClick={() => {
                          haptic(10);
                          void actions.setShopperActive(false);
                          onToast('סטטוס "בסופר" הוסר');
                        }}
                      >
                        יצאתי
                      </button>
                    </div>
                  ) : null}
                  {muted && (
                    <span className="chat-muted-pill" title="התראות קוליות מושתקות במכשיר הזה">
                      <IconBellOff className="w-3.5 h-3.5 shrink-0" />
                      <span>מושתק</span>
                    </span>
                  )}
                </div>
                {state.chat.length > 0 && (
                  <button type="button" className="chat-clear-btn" onClick={handleClearChat}>
                    <IconTrash className="w-3.5 h-3.5 shrink-0" />
                    <span>נקה שיחה</span>
                  </button>
                )}
              </div>
            )}

            <div className="chat-quick-pings" data-no-drag>
              {QUICK_PINGS.map((ping) => (
                <button key={ping} type="button" className="chat-ping-btn" onClick={() => sendPing(ping)}>
                  {ping}
                </button>
              ))}
            </div>

            {activeAskItem && (
              <div className="chat-ask-card" data-no-drag>
                <div className="chat-ask-head">
                  <span className="chat-ask-title">
                    שאלה על: <strong>{activeAskItem.name}</strong>
                  </span>
                  <button
                    type="button"
                    className="chat-ask-dismiss"
                    onClick={() => setActiveAskItem(null)}
                    aria-label="ביטול הצמדת מוצר"
                  >
                    <IconClose className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="chat-ask-presets">
                  {itemQuestionPresets(activeAskItem.name).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      className="chat-ask-preset-btn"
                      onClick={() => sendItemPreset(activeAskItem, preset)}
                    >
                      {preset}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="chat-ask-preset-btn is-camera"
                    disabled={sendingPhoto}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <IconCamera className="w-3.5 h-3.5 shrink-0" />
                    <span>צלם מדף</span>
                  </button>
                </div>
              </div>
            )}

            <div className="chat-messages-list" ref={feedRef} data-no-drag>
              {state.chat.length === 0 ? (
                <div className="chat-empty-state">
                  <div className="chat-empty-icon" aria-hidden="true">
                    <IconMessage className="w-6 h-6" />
                  </div>
                  <div className="chat-empty-title">צ'אט קניות מהיר</div>
                  <p className="chat-empty-sub">
                    עדכונים קצרים, שאלות על תחליפים ותמונות מהמדף. השיחה מתאפסת אוטומטית בסיום הקנייה.
                  </p>
                </div>
              ) : (
                state.chat.map((msg, idx) => {
                  const isMine = msg.senderDevice === me;
                  const hasLaterReply = state.chat.slice(idx + 1).some((later) => later.replyToId === msg.id);
                  const showQuickReplies =
                    !isMine && (msg.kind === 'item_question' || msg.kind === 'photo') && !hasLaterReply;
                  const effectiveReactions = optimisticReactions[msg.id] ?? msg.reactions;
                  const reactionSummary = summarizeReactions(effectiveReactions, meKey);
                  const myPickedEmoji = effectiveReactions?.[meKey];
                  const isRead = maxPartnerRead >= msg.createdAt;
                  const isDelivered = !isRead && maxPartnerDelivered >= msg.createdAt;

                  const cancelLongPress = () => {
                    window.clearTimeout(longPressTimerRef.current);
                    longPressTimerRef.current = undefined;
                  };

                  return (
                    <div key={msg.id} className={`chat-msg-group ${isMine ? 'is-mine' : 'is-partner'}`}>
                      {reactionPickerId === msg.id && (
                        <div className="chat-reaction-picker" role="toolbar" aria-label="בחירת תגובה">
                          {CHAT_REACTIONS.map((emoji) => (
                            <button
                              key={emoji}
                              type="button"
                              className={`chat-reaction-opt${myPickedEmoji === emoji ? ' is-picked' : ''}`}
                              onClick={() => handleToggleReaction(msg, emoji)}
                              aria-label={`הגב עם ${emoji}`}
                            >
                              {emoji}
                            </button>
                          ))}
                        </div>
                      )}

                      <div className={`chat-bubble-row ${isMine ? 'is-mine' : 'is-partner'}`}>
                        <div
                          className={`chat-bubble ${isMine ? 'is-mine' : 'is-partner'} kind-${msg.kind}`}
                          onClick={(e) => {
                            const target = e.target as HTMLElement | null;
                            if (target?.closest('button, input, a, .chat-audio-wave')) return;
                            const now = Date.now();
                            const prev = lastTapRef.current;
                            if (prev && prev.id === msg.id && now - prev.at < 320) {
                              lastTapRef.current = null;
                              handleToggleReaction(msg, '👍');
                            } else {
                              lastTapRef.current = { id: msg.id, at: now };
                            }
                          }}
                          onPointerDown={(e) => {
                            const target = e.target as HTMLElement | null;
                            if (target?.closest('button, input, a, .chat-audio-wave')) return;
                            cancelLongPress();
                            longPressTimerRef.current = window.setTimeout(() => {
                              haptic(10);
                              setReactionPickerId(msg.id);
                            }, 380);
                          }}
                          onPointerMove={cancelLongPress}
                          onPointerUp={cancelLongPress}
                          onPointerCancel={cancelLongPress}
                        >
                          {!isMine && <div className="chat-bubble-sender">{msg.senderName}</div>}

                          {msg.itemName && <div className="chat-bubble-item-tag">{msg.itemName}</div>}

                          {msg.replyToPreview && (
                            <div className="chat-bubble-reply-quote">{msg.replyToPreview}</div>
                          )}

                          {msg.photoDataUrl && (
                            <button
                              type="button"
                              className="chat-photo-thumb-btn"
                              onClick={() => setLightboxPhoto(msg.photoDataUrl!)}
                              aria-label="הגדלת תמונה מהמדף"
                            >
                              <img src={msg.photoDataUrl} alt={msg.itemName || 'תמונה מהמדף'} className="chat-photo-thumb" />
                            </button>
                          )}

                          {msg.kind === 'audio' &&
                            (msg.audioDataUrl ? (
                              <ChatAudioPlayer
                                id={msg.id}
                                src={msg.audioDataUrl}
                                durationSec={msg.audioDurationSec}
                                bars={msg.audioBars}
                                activeAudioId={activeAudioId}
                                onActivate={setActiveAudioId}
                              />
                            ) : (
                              <div className="chat-audio-expired">הקלטה קולית (אינה זמינה עוד)</div>
                            ))}

                          {msg.text && <p className="chat-bubble-text">{msg.text}</p>}

                          <div className="chat-bubble-meta">
                            <span className="chat-bubble-time tabular-nums">{formatChatTime(msg.createdAt)}</span>
                            {isMine &&
                              (isRead ? (
                                <span className="chat-tick is-read" aria-label="נקרא" title="נקרא">
                                  <IconCheckDouble className="w-3.5 h-3.5" />
                                </span>
                              ) : isDelivered ? (
                                <span className="chat-tick is-delivered" aria-label="נמסר" title="נמסר">
                                  <IconCheckDouble className="w-3.5 h-3.5" />
                                </span>
                              ) : (
                                <span
                                  className={`chat-tick is-sent${sync === 'offline' ? ' is-pending' : ''}`}
                                  aria-label="נשלח"
                                  title="נשלח"
                                >
                                  <IconCheck className="w-3.5 h-3.5" />
                                </span>
                              ))}
                          </div>
                        </div>

                        <button
                          type="button"
                          className={`chat-react-trigger${reactionPickerId === msg.id ? ' is-open' : ''}`}
                          onClick={() => {
                            haptic(6);
                            setReactionPickerId((cur) => (cur === msg.id ? null : msg.id));
                          }}
                          aria-label="הוספת תגובה להודעה"
                          title="הגב להודעה"
                        >
                          <IconThumbsUp className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {reactionSummary.length > 0 && (
                        <div className={`chat-reactions-bar ${isMine ? 'is-mine' : 'is-partner'}`}>
                          {reactionSummary.map((r) => (
                            <button
                              key={r.emoji}
                              type="button"
                              className={`chat-reaction-pill${r.mine ? ' is-mine' : ''}`}
                              onClick={() => handleToggleReaction(msg, r.emoji)}
                              aria-label={`${r.emoji} ${r.count}`}
                            >
                              <span>{r.emoji}</span>
                              {r.count > 1 && <span className="tabular-nums">{r.count}</span>}
                            </button>
                          ))}
                        </div>
                      )}

                      {showQuickReplies && (
                        <div className="chat-quick-replies">
                          {ITEM_QUICK_REPLIES.map((reply) => (
                            <button
                              key={reply}
                              type="button"
                              className="chat-quick-reply-btn"
                              onClick={() => sendReply(msg, reply)}
                            >
                              {reply}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <form className="chat-composer" onSubmit={handleSubmitDraft} data-no-drag>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="chat-file-input"
                onChange={handlePhotoPicked}
              />
              {isRecordingAudio ? (
                <div className="chat-recording-bar">
                  <button
                    type="button"
                    className="chat-rec-cancel"
                    onClick={cancelAudioRecording}
                    aria-label="ביטול הקלטה"
                    title="ביטול הקלטה"
                  >
                    <IconTrash className="w-4 h-4" />
                  </button>
                  <div className="chat-rec-status" role="status">
                    <span className="chat-rec-dot" aria-hidden="true" />
                    <span className="chat-rec-timer tabular-nums">
                      {formatAudioDuration(recElapsedMs / 1000)}
                    </span>
                    <div className="chat-rec-bars" aria-hidden="true">
                      {recLiveBars.map((lvl, i) => (
                        <span
                          key={i}
                          className="chat-rec-bar"
                          style={{ transform: `scaleY(${lvl.toFixed(2)})` }}
                        />
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="chat-composer-send"
                    onClick={() => void stopAndSendAudioRecording()}
                    aria-label="שליחת הקלטה קולית"
                    title="שליחת הקלטה"
                  >
                    <IconSend className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    className="chat-composer-camera"
                    disabled={sendingPhoto || sendingAudio}
                    onClick={() => fileInputRef.current?.click()}
                    aria-label="צילום מהמדף"
                    title="צילום מהמדף"
                  >
                    <IconCamera className="w-5 h-5" />
                  </button>
                  <input
                    type="text"
                    className="chat-composer-input"
                    value={draftText}
                    onChange={(e) => setDraftText(e.target.value)}
                    onFocus={() => {
                      window.clearTimeout(focusScrollTimerRef.current);
                      focusScrollTimerRef.current = window.setTimeout(() => {
                        const el = feedRef.current;
                        if (el) el.scrollTop = el.scrollHeight;
                      }, 150);
                    }}
                    placeholder={
                      sendingAudio
                        ? 'שולח הקלטה...'
                        : activeAskItem
                          ? `שאלה על ${activeAskItem.name}...`
                          : 'כתבו הודעה קצרה...'
                    }
                    disabled={sendingPhoto || sendingAudio}
                  />
                  {draftText.trim() ? (
                    <button
                      type="submit"
                      className="chat-composer-send"
                      disabled={sendingPhoto || sendingAudio}
                      aria-label="שליחת הודעה"
                    >
                      <IconSend className="w-4 h-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="chat-composer-mic"
                      disabled={sendingPhoto || sendingAudio}
                      onClick={() => void startAudioRecording()}
                      aria-label="הקלטת הודעה קולית"
                      title="הקלטת הודעה קולית"
                    >
                      <IconMic className="w-5 h-5" />
                    </button>
                  )}
                </>
              )}
            </form>
          </div>
        </Sheet>
      )}

      {lightboxPhoto && (
        <div
          className="chat-lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="תצוגת תמונה מוגדלת"
          onClick={() => setLightboxPhoto(null)}
        >
          <button
            type="button"
            className="chat-lightbox-close"
            onClick={() => setLightboxPhoto(null)}
            aria-label="סגירת תמונה"
          >
            <IconClose className="w-5 h-5" />
          </button>
          <img
            src={lightboxPhoto}
            alt="תמונה מהמדף"
            className="chat-lightbox-img"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </>,
    document.body
  );
}
