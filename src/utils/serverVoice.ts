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

/** Call in the tap that opens the call. */
export function unlockServerVoice() {
  if (!needsServerVoice()) return;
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
 * Splits a reply into sentences so the first one can play while the rest is still being made
 * (a voice takes longer the longer the text). Tiny pieces are joined to the one before.
 */
export function voiceChunks(text: string) {
  const parts = text.match(/[^.!?…]+[.!?…]+["')\]]*\s*|[^.!?…]+$/g)?.map((part) => part.trim()).filter(Boolean) ?? [text];
  const chunks: string[] = [];
  for (const part of parts) {
    const last = chunks.length - 1;
    if (last >= 0 && (part.length < 18 || chunks[last].length < 18)) chunks[last] = `${chunks[last]} ${part}`;
    else chunks.push(part);
  }
  return chunks.length ? chunks : [text];
}

/**
 * Speaks through the server voice, sentence by sentence: all pieces are asked for at once and
 * played in order. `onFail(rest)` runs when it can't go on (the caller speaks `rest` with the
 * browser voice); `onEnd` when the line is over. Returns a stop function.
 */
export function speakViaServer(text: string, language: BookLanguage, onEnd: () => void, onFail: (rest: string) => void) {
  const controller = new AbortController();
  const audio = getPlayer();
  const chunks = voiceChunks(text);
  const files = chunks.map((chunk) => fetchVoice(chunk, language, controller.signal));
  files.forEach((file) => file.catch(() => undefined));
  let done = false;
  let index = 0;
  const finish = (failed = false) => {
    if (done) return;
    done = true;
    audio.onended = null;
    audio.onerror = null;
    if (failed) onFail(chunks.slice(index).join(' '));
    else onEnd();
  };
  const playNext = () => {
    if (done) return;
    if (index >= chunks.length) return finish();
    files[index]
      .then((url) => {
        if (done) return;
        audio.onended = () => {
          index += 1;
          playNext();
        };
        audio.onerror = () => finish(true);
        audio.src = url;
        return audio.play();
      })
      .catch(() => {
        if (!controller.signal.aborted) finish(true);
      });
  };
  playNext();
  return () => {
    done = true;
    controller.abort();
    audio.onended = null;
    audio.onerror = null;
    audio.pause();
  };
}
