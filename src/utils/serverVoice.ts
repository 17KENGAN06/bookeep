import { env, isSupabaseConfigured } from '@/config/env';
import { getSupabaseClient } from '@/services/supabase';
import type { BookLanguage } from '@/types/book';

/**
 * iPhone and iPad mute the browser's own speech (speechSynthesis) with the silent switch and while
 * the mic is open. A normal audio element still plays, so voice calls there get the partner's line
 * as a sound file spoken on the server.
 */
export function needsServerVoice() {
  if (typeof navigator === 'undefined') return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

let player: HTMLAudioElement | null = null;
// A tenth of a second of silence: played inside the tap so iOS lets this element play later.
const SILENT_WAV = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQQAAACAgICA';

function getPlayer() {
  player ??= new Audio();
  player.setAttribute('playsinline', '');
  return player;
}

export type VoiceSource = 'ai' | 'system';
const SOURCE_KEY = 'bookeep_call_voice_source';

/** The learner's choice; the device voice by default (free), the AI voice always on iPhone/iPad. */
export function readVoiceSource(): VoiceSource {
  // iPhone/iPad mute the device voice while the call's mic is open, so there it is always the AI.
  if (needsServerVoice()) return 'ai';
  try {
    const value = localStorage.getItem(SOURCE_KEY);
    if (value === 'ai' || value === 'system') return value;
  } catch {
    /* ignore */
  }
  return needsServerVoice() ? 'ai' : 'system';
}

export function saveVoiceSource(value: VoiceSource) {
  try {
    localStorage.setItem(SOURCE_KEY, value);
  } catch {
    /* ignore */
  }
}

/** Call in the tap that opens the call (iOS only lets an audio element play after a tap). */
export function unlockServerVoice() {
  const audio = getPlayer();
  audio.src = SILENT_WAV;
  void audio.play().catch(() => undefined);
}

const urls = new Map<string, string>();

async function fetchVoice(text: string, language: BookLanguage, signal: AbortSignal) {
  const key = `${language}:${text}`;
  const known = urls.get(key);
  if (known) return known;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const session = await getSupabaseClient()?.auth.getSession().catch(() => null);
  const token = session?.data.session?.access_token;
  if (!token && isSupabaseConfigured()) throw new Error('auth');
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${env.apiUrl}/api/coach/speak`, { method: 'POST', headers, body: JSON.stringify({ text, language }), signal });
  if (!response.ok) throw new Error(`speak ${response.status}`);
  const url = URL.createObjectURL(await response.blob());
  if (urls.size > 30) {
    const [oldKey, oldUrl] = urls.entries().next().value as [string, string];
    URL.revokeObjectURL(oldUrl);
    urls.delete(oldKey);
  }
  urls.set(key, url);
  return url;
}

/**
 * Speaks through the server voice. `onFail` runs when it can't (then the caller uses the browser
 * voice); `onEnd` when the line is over. Returns a stop function.
 */
export function speakViaServer(text: string, language: BookLanguage, onEnd: () => void, onFail: () => void) {
  const controller = new AbortController();
  const audio = getPlayer();
  let done = false;
  const finish = (failed = false) => {
    if (done) return;
    done = true;
    audio.onended = null;
    audio.onerror = null;
    if (failed) onFail();
    else onEnd();
  };
  fetchVoice(text, language, controller.signal)
    .then((url) => {
      if (done) return;
      audio.onended = () => finish();
      audio.onerror = () => finish(true);
      audio.src = url;
      return audio.play();
    })
    .catch(() => {
      if (!controller.signal.aborted) finish(true);
    });
  return () => {
    done = true;
    controller.abort();
    audio.onended = null;
    audio.onerror = null;
    audio.pause();
  };
}
