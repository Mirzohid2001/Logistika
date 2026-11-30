import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Browser voice recording for chat (MediaRecorder).
 * AAC/MP4 is preferred because the mobile app (expo-av, iOS AVPlayer) plays it everywhere;
 * Chromium/Firefox without MP4 recording fall back to WebM/Ogg Opus.
 * The backend stores any audio file as-is (/chats/messages/upload-voice/ has no format whitelist).
 */
const CANDIDATES: { mime: string; ext: string }[] = [
  { mime: 'audio/mp4;codecs=mp4a.40.2', ext: 'm4a' },
  { mime: 'audio/mp4', ext: 'm4a' },
  { mime: 'audio/aac', ext: 'aac' },
  { mime: 'audio/webm;codecs=opus', ext: 'webm' },
  { mime: 'audio/webm', ext: 'webm' },
  { mime: 'audio/ogg;codecs=opus', ext: 'ogg' },
];

export const MAX_VOICE_SECONDS = 300;
const MIN_VOICE_MS = 800;

export const voiceSupported =
  typeof window !== 'undefined' &&
  typeof window.MediaRecorder !== 'undefined' &&
  Boolean(navigator.mediaDevices?.getUserMedia);

function pickFormat(): { mime: string; ext: string } | null {
  if (!voiceSupported) return null;
  return CANDIDATES.find((c) => MediaRecorder.isTypeSupported?.(c.mime)) ?? null;
}

function extFor(mime: string): string {
  if (mime.includes('mp4') || mime.includes('aac')) return 'm4a';
  if (mime.includes('ogg')) return 'ogg';
  return 'webm';
}

export interface VoiceClip {
  blob: Blob;
  fileName: string;
  durationMs: number;
}

export type VoiceError = 'denied' | 'unsupported' | 'too_short' | 'failed';

/**
 * start() asks for the microphone and begins recording; finish() resolves with the clip,
 * cancel() discards it. Hitting MAX_VOICE_SECONDS calls onAutoStop with the finished clip.
 */
export function useVoiceRecorder(onAutoStop: (clip: VoiceClip) => void) {
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const chunks = useRef<Blob[]>([]);
  const startedAt = useRef(0);
  const resolver = useRef<((clip: VoiceClip | null) => void) | null>(null);
  const autoStopRef = useRef(onAutoStop);
  autoStopRef.current = onAutoStop;

  const release = useCallback(() => {
    stream.current?.getTracks().forEach((tr) => tr.stop());
    stream.current = null;
    recorder.current = null;
    setRecording(false);
    setElapsed(0);
  }, []);

  const stop = useCallback(
    (keep: boolean): Promise<VoiceClip | null> =>
      new Promise((resolve) => {
        const rec = recorder.current;
        if (!rec || rec.state === 'inactive') {
          release();
          return resolve(null);
        }
        resolver.current = keep ? resolve : null;
        if (!keep) {
          chunks.current = [];
          resolve(null);
        }
        rec.stop();
      }),
    [release],
  );

  const start = useCallback(async (): Promise<VoiceError | null> => {
    if (!voiceSupported) return 'unsupported';
    let media: MediaStream;
    try {
      media = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return 'denied';
    }
    const format = pickFormat();
    let rec: MediaRecorder;
    try {
      rec = format ? new MediaRecorder(media, { mimeType: format.mime }) : new MediaRecorder(media);
    } catch {
      media.getTracks().forEach((tr) => tr.stop());
      return 'unsupported';
    }
    stream.current = media;
    recorder.current = rec;
    chunks.current = [];
    rec.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.current.push(e.data);
    };
    rec.onstop = () => {
      const durationMs = Date.now() - startedAt.current;
      const rawType = rec.mimeType || format?.mime || 'audio/webm';
      const baseType = rawType.split(';')[0];
      const blob = new Blob(chunks.current, { type: baseType });
      chunks.current = [];
      const done = resolver.current;
      resolver.current = null;
      release();
      if (!done) return;
      done(blob.size > 0 ? { blob, durationMs, fileName: `voice-${Date.now()}.${extFor(baseType)}` } : null);
    };
    startedAt.current = Date.now();
    rec.start(1000);
    setRecording(true);
    setElapsed(0);
    return null;
  }, [release]);

  // Timer + hard limit.
  useEffect(() => {
    if (!recording) return;
    const id = setInterval(() => {
      const sec = Math.floor((Date.now() - startedAt.current) / 1000);
      setElapsed(sec);
      if (sec >= MAX_VOICE_SECONDS) {
        stop(true).then((clip) => clip && autoStopRef.current(clip));
      }
    }, 250);
    return () => clearInterval(id);
  }, [recording, stop]);

  // Never leave the microphone on after leaving the screen.
  useEffect(
    () => () => {
      resolver.current = null;
      if (recorder.current && recorder.current.state !== 'inactive') recorder.current.stop();
      stream.current?.getTracks().forEach((tr) => tr.stop());
    },
    [],
  );

  const finish = useCallback(async (): Promise<VoiceClip | VoiceError> => {
    const clip = await stop(true);
    if (!clip) return 'failed';
    if (clip.durationMs < MIN_VOICE_MS) return 'too_short';
    return clip;
  }, [stop]);

  const cancel = useCallback(() => void stop(false), [stop]);

  return { recording, elapsed, start, finish, cancel };
}

export function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
