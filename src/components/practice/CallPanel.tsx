import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUp, AudioLines, BookmarkCheck, Check, Ellipsis, Footprints, Lock, LockOpen, Mic, MicOff, MonitorSmartphone, PhoneOff, RotateCcw, Sparkles, Timer, Volume2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { canSpeak, getVoicePref, setVoicePref, speakText, voicesFor } from '@/components/vocab/kit';
import { recognitionCtor, type Recognition } from '@/hooks/useDictation';
import {
  PracticeError,
  SUGGEST_LEVELS,
  type PracticeErrorCode,
  type PracticeResponse,
  type PracticeTurn,
  type SuggestLevel,
} from '@/services/practice';
import type { BookLanguage } from '@/types/book';
import type { PracticePhrase } from '@/services/practice';
import { cn } from '@/utils/cn';
import { TranslateButton, TranslationText, useLineTranslation } from '@/components/coach/Translate';
import { MicBuffer } from '@/utils/micBuffer';
import { needsServerVoice, readVoiceSource, saveVoiceSource, speakViaServer, type VoiceSource } from '@/utils/serverVoice';

type Status = 'speaking' | 'listening' | 'thinking' | 'paused' | 'error';

/**
 * After the last heard word, wait this long before treating the turn as finished; while the last
 * words are still being recognised, wait at most `final` longer. The learner picks the pace.
 */
const PAUSES = {
  short: { silence: 1200, final: 1200 },
  normal: { silence: 1900, final: 1800 },
  long: { silence: 2800, final: 2500 },
} as const;
type Pause = keyof typeof PAUSES;
const PAUSE_KEY = 'bookeep_call_pause';

/** "screen": tips as cards on screen; "walk": the partner says the better version out loud. */
export type CallStyle = 'screen' | 'walk';
const STYLE_KEY = 'bookeep_call_mode';

function readStyle(): CallStyle {
  try {
    return localStorage.getItem(STYLE_KEY) === 'walk' ? 'walk' : 'screen';
  } catch {
    return 'screen';
  }
}

function readPause(): Pause {
  try {
    const value = localStorage.getItem(PAUSE_KEY);
    return value === 'normal' || value === 'long' ? value : 'short';
  } catch {
    return 'short';
  }
}
/** The mic can still hear the tail of our own voice for a moment after it stops. */
const ECHO_TAIL_MS = 900;
/** "Say it better" tips kept in the call's list (scrollable, newest first). */
const TIPS_KEPT = 40;

/** A voice call is possible when the browser can both hear (speech recognition) and speak. */
export function canCall() {
  return recognitionCtor() !== null && canSpeak();
}

function words(text: string) {
  return text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
}

/** True when what the mic heard is just our own voice coming back from the speakers. */
function isEcho(heard: string, spoken: string) {
  const said = words(heard);
  if (!said.length || !spoken) return false;
  const ours = new Set(words(spoken));
  const shared = said.filter((word) => ours.has(word)).length;
  return shared / said.length >= 0.6;
}

type Tip = { id: number; said: string; better: string; phrase?: string; used?: string[] };

/**
 * Phones can't play speech while the microphone is open (iOS mutes it or sends it to the earpiece,
 * Android's recogniser takes the audio focus). There the call takes turns: the mic closes while the
 * partner talks and opens again right after; a tap on the orb cuts the partner off.
 */
function takesTurns() {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches);
}

/**
 * Voice call. The browser turns speech into text, the partner answers with a short text plus a
 * one-line "say it better" for the learner's words (cheap: no full correction), and the browser
 * reads the answer aloud.
 * - The mic stays on the whole call, but what it hears while the partner talks is dropped (no cutting in by voice).
 * - A turn ends only after a pause; if the learner goes on talking while the answer is being
 *   written, that answer is dropped and everything is sent again as one turn.
 * Every turn is also added to the chat, so the transcript and tips stay after the call.
 */
export function CallPanel({
  language,
  title,
  firstLine,
  firstTranslation,
  getHistory,
  ask,
  onTurn,
  onClose,
  target,
  onTarget,
}: {
  language: BookLanguage;
  /** Level of the live tips, changeable during the call. */
  target: SuggestLevel;
  onTarget: (level: SuggestLevel) => void;
  title: string;
  /** The partner's last message, read aloud when the call starts. */
  firstLine: string | null;
  /** A1–A2: the first line in the site language. */
  firstTranslation?: string;
  getHistory: () => PracticeTurn[];
  ask: (history: PracticeTurn[], message: string, signal: AbortSignal, audio?: string, style?: CallStyle) => Promise<PracticeResponse>;
  onTurn: (said: string, reply: string, better: string, translation?: string, extra?: { phrase?: PracticePhrase; used?: string[] }) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [status, setStatusState] = useState<Status>('thinking');
  const [heard, setHeard] = useState('');
  const [partner, setPartner] = useState(firstLine ?? '');
  const [partnerTranslation, setPartnerTranslation] = useState(firstTranslation ?? '');
  const [tips, setTips] = useState<Tip[]>([]);
  // Saved phrases used in the last turn: shown in every mode, also on a walk.
  const [lastUsed, setLastUsed] = useState<string[]>([]);
  const [error, setError] = useState<PracticeErrorCode | 'mic_denied' | null>(null);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() => voicesFor(language));
  const [voiceURI, setVoiceURI] = useState<string | null>(() => getVoicePref(language));

  const alive = useRef(true);
  // The recogniser lives for the whole call, so it must always reach the newest callbacks.
  const askRef = useRef(ask);
  askRef.current = ask;
  const onTurnRef = useRef(onTurn);
  onTurnRef.current = onTurn;
  const status$ = useRef<Status>('thinking');
  const setStatus = (next: Status) => {
    status$.current = next;
    setStatusState(next);
  };

  // Speech out.
  const stopSpeech = useRef<(() => void) | null>(null);
  const spoken = useRef('');
  const spokeUntil = useRef(0);

  // Speech in: one long-running recognition session, restarted whenever the browser ends it.
  const engine = useRef<Recognition | null>(null);
  const micOn = useRef(false);
  const engineResults = useRef(0);
  /** Results before this index belong to words already handled. */
  const baseIndex = useRef(0);
  /** Words of the current turn heard before (a restart, or a turn the learner went on with). */
  const carried = useRef('');
  const current = useRef('');
  const silenceTimer = useRef(0);
  const pending = useRef<AbortController | null>(null);
  const lastSent = useRef('');
  const tipId = useRef(0);
  /** Is the newest recognised piece final (the recogniser has finished those words)? */
  const lastFinal = useRef(true);
  // Sound of the turn, for word-for-word hearing on the server.
  const mic = useRef<MicBuffer | null>(null);
  const turnAudioStart = useRef<number | null>(null);
  const listenSince = useRef(performance.now());
  const lastAudio = useRef<string | undefined>(undefined);
  // Phones: mic closed while the partner speaks.
  const halfDuplex = useRef(takesTurns()).current;

  const [style, setStyleState] = useState<CallStyle>(readStyle);
  const style$ = useRef(style);
  const setStyle = (next: CallStyle) => {
    style$.current = next;
    setStyleState(next);
    try {
      localStorage.setItem(STYLE_KEY, next);
    } catch {
      /* ignore */
    }
  };

  const [pause, setPauseState] = useState<Pause>(readPause);
  const pause$ = useRef(pause);
  const setPause = (next: Pause) => {
    pause$.current = next;
    setPauseState(next);
    try {
      localStorage.setItem(PAUSE_KEY, next);
    } catch {
      /* ignore */
    }
  };
  // "ai": the partner's line as a Gemini voice file; "system": the device's own voice (free).
  const [voiceSource, setVoiceSourceState] = useState<VoiceSource>(readVoiceSource);
  const serverVoice = useRef(voiceSource === 'ai');
  const setVoiceSource = (next: VoiceSource) => {
    serverVoice.current = next === 'ai';
    setVoiceSourceState(next);
    saveVoiceSource(next);
  };
  const deaf = useRef(false);
  const startEngineRef = useRef<() => void>(() => undefined);

  // iPhone/iPad only let recognition start right after a tap, so there it keeps running for the
  // whole call and what it hears while the partner talks is simply skipped.
  const keepEngine = useRef(needsServerVoice()).current;
  const muted = useRef(false);
  const everStarted = useRef(false);
  const quickEnds = useRef<number[]>([]);

  const closeEars = () => {
    if (!halfDuplex) return;
    if (keepEngine) {
      muted.current = true;
      window.clearTimeout(silenceTimer.current);
      return;
    }
    deaf.current = true;
    window.clearTimeout(silenceTimer.current);
    const rec = engine.current;
    engine.current = null;
    if (rec) {
      rec.onresult = null;
      rec.onend = null;
      rec.onerror = null;
      rec.abort();
    }
    mic.current?.stop();
  };

  const openEars = () => {
    if (keepEngine) {
      if (!muted.current) return;
      muted.current = false;
      // Whatever was heard while the partner spoke is not the learner's turn.
      baseIndex.current = engineResults.current;
      current.current = '';
      listenSince.current = performance.now();
      if (alive.current && micOn.current && !engine.current) startEngineRef.current();
      return;
    }
    if (!halfDuplex || !deaf.current) return;
    deaf.current = false;
    if (!alive.current) return;
    listenSince.current = performance.now();
    if (micOn.current) startEngineRef.current();
    void mic.current?.start();
  };

  // Keep the voice list fresh: browsers load voices late.
  useEffect(() => {
    if (!canSpeak()) return;
    const refresh = () => {
      const list = voicesFor(language);
      setVoices(list);
      setVoiceURI((value) => value ?? getVoicePref(language) ?? list[0]?.voiceURI ?? null);
    };
    refresh();
    window.speechSynthesis.addEventListener('voiceschanged', refresh);
    return () => window.speechSynthesis.removeEventListener('voiceschanged', refresh);
  }, [language]);

  const quiet = useCallback((reopen = true) => {
    const wasSpeaking = Boolean(stopSpeech.current);
    if (wasSpeaking) listenSince.current = performance.now();
    stopSpeech.current?.();
    stopSpeech.current = null;
    if (spoken.current) spokeUntil.current = Date.now() + ECHO_TAIL_MS;
    if (reopen && wasSpeaking) openEars();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const say = useCallback(
    (text: string, asPartner = true) => {
      if (!alive.current) return;
      quiet(false);
      closeEars();
      spoken.current = text;
      if (asPartner) setPartner(text);
      setStatus('speaking');
      let watchdog: number | undefined;
      const done = () => {
        window.clearTimeout(watchdog);
        stopSpeech.current = null;
        spokeUntil.current = Date.now() + ECHO_TAIL_MS;
        listenSince.current = performance.now();
        openEars();
        if (alive.current && status$.current === 'speaking') setStatus(micOn.current ? 'listening' : 'paused');
      };
      // If the voice never starts or never reports its end (iPhone mutes the browser voice, a
      // sound file fails to load), stop waiting so the call goes on listening.
      const guard = (ms: number) => {
        window.clearTimeout(watchdog);
        watchdog = window.setTimeout(() => {
          if (stopSpeech.current !== stop) return;
          stop();
          done();
        }, ms + text.length * 70);
      };
      const stop = () => {
        window.clearTimeout(watchdog);
        stopInner();
      };
      let stopInner: () => void = () => undefined;
      if (!serverVoice.current) {
        stopInner = speakText(text, language, done);
        stopSpeech.current = stop;
        guard(3000);
        return;
      }
      // iPhone/iPad: the line comes as a sound file; the browser voice is only the fallback.
      // A failed line falls back to the browser voice for that line only: the next one tries the
      // server again (one hiccup must not leave the rest of the call silent on iPhone).
      stopInner = speakViaServer(text, language, done, () => {
        stopInner = speakText(text, language, done);
        guard(2000);
      });
      stopSpeech.current = stop;
      // The server needs a few seconds to make the sound file.
      guard(12000);
    },
    [language, quiet],
  );

  const sendTurn = useCallback(
    (text: string, audio?: string) => {
      if (!alive.current) return;
      pending.current?.abort();
      const controller = new AbortController();
      pending.current = controller;
      lastSent.current = text;
      lastAudio.current = audio;
      setStatus('thinking');
      setError(null);
      askRef.current(getHistory(), text, controller.signal, audio, style$.current)
        .then((result) => {
          if (!alive.current || pending.current !== controller) return;
          pending.current = null;
          carried.current = '';
          current.current = '';
          turnAudioStart.current = null;
          setHeard('');
          // What the server heard in the audio keeps the learner's own mistakes.
          const said = result.heard?.trim() || text;
          const better = result.better?.trim() ?? '';
          // Every turn gets its own card, so the top one always belongs to the last thing said
          // ("sounds natural" when there was nothing to improve).
          tipId.current += 1;
          const tip = { id: tipId.current, said, better, phrase: result.phrase?.phrase, used: result.used };
          setTips((list) => [tip, ...list].slice(0, TIPS_KEPT));
          setLastUsed(result.used ?? []);
          onTurnRef.current(said, result.reply, better, result.replyTranslation, { phrase: result.phrase, used: result.used });
          setPartnerTranslation(result.replyTranslation ?? '');
          say(result.reply);
        })
        .catch((reason: unknown) => {
          if (!alive.current || pending.current !== controller) return;
          pending.current = null;
          setError(reason instanceof PracticeError ? reason.code : 'failed');
          setStatus('error');
        });
    },
    [getHistory, say],
  );

  /** Sends everything heard in this turn (with its sound clip when there is one). */
  const commit = useCallback(() => {
    window.clearTimeout(silenceTimer.current);
    if (!alive.current || status$.current !== 'listening') return;
    const text = [carried.current, current.current].filter(Boolean).join(' ').trim();
    if (!text) return;
    // Everything heard so far now belongs to this turn; if the learner goes on, it is added to it.
    carried.current = text;
    current.current = '';
    baseIndex.current = engineResults.current;
    const audio = turnAudioStart.current !== null ? (mic.current?.clip(turnAudioStart.current) ?? undefined) : undefined;
    sendTurn(text, audio);
  }, [sendTurn]);

  const scheduleSend = useCallback(() => {
    window.clearTimeout(silenceTimer.current);
    const waitFrom = Date.now();
    const check = () => {
      // Don't cut a sentence while the recogniser is still working on its last words.
      const { silence, final } = PAUSES[pause$.current];
      if (!lastFinal.current && Date.now() - waitFrom < silence + final) {
        silenceTimer.current = window.setTimeout(check, 200);
        return;
      }
      commit();
    };
    silenceTimer.current = window.setTimeout(check, PAUSES[pause$.current].silence);
  }, [commit]);

  const startEngine = useCallback(() => {
    const Ctor = recognitionCtor();
    if (!Ctor || !alive.current || !micOn.current || engine.current || deaf.current) return;
    const rec = new Ctor();
    rec.lang = language === 'fi' ? 'fi-FI' : 'en-US';
    rec.continuous = true;
    rec.interimResults = true;
    baseIndex.current = 0;
    engineResults.current = 0;
    let started = 0;
    rec.onstart = () => {
      started = Date.now();
    };
    rec.onresult = (event) => {
      engineResults.current = event.results.length;
      quickEnds.current = [];
      if (muted.current) {
        baseIndex.current = event.results.length;
        return;
      }
      let text = '';
      for (let index = baseIndex.current; index < event.results.length; index += 1) text += ` ${event.results[index][0].transcript}`;
      text = text.trim();
      if (!text) return;

      // Our own voice from the speakers: ignore it, and forget it so it never reaches a turn.
      const echoWindow = status$.current === 'speaking' || Date.now() < spokeUntil.current;
      if (echoWindow && isEcho(text, spoken.current)) {
        baseIndex.current = event.results.length;
        return;
      }
      // No cutting in by voice: while the partner talks, whatever the mic hears is dropped
      // (a tap on the orb still stops the partner).
      if (status$.current === 'speaking') {
        baseIndex.current = event.results.length;
        return;
      }
      if (status$.current === 'thinking') {
        // The learner went on: drop the answer being written, the turn continues.
        pending.current?.abort();
        pending.current = null;
      }
      if (status$.current === 'error') setError(null);
      if (status$.current !== 'listening') setStatus('listening');
      if (turnAudioStart.current === null) {
        // Recognition lags behind the voice: the turn's sound starts a bit before the first words.
        turnAudioStart.current = Math.max(listenSince.current, performance.now() - 2000);
      }
      lastFinal.current = Boolean(event.results[event.results.length - 1]?.isFinal);
      current.current = text;
      setHeard([carried.current, text].filter(Boolean).join(' '));
      scheduleSend();
    };
    rec.onerror = (event) => {
      // Some phones can't give the mic to two listeners: drop the sound clip, keep recognition.
      if (event.error === 'audio-capture' && mic.current?.running) {
        mic.current.stop();
        return;
      }
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        micOn.current = false;
        if (everStarted.current) {
          // It worked before: the browser only wants a tap to listen again.
          if (status$.current !== 'speaking' && status$.current !== 'thinking') setStatus('paused');
          return;
        }
        setError('mic_denied');
        setStatus('error');
      }
    };
    rec.onend = () => {
      if (engine.current === rec) engine.current = null;
      if (started) everStarted.current = true;
      // Ends again and again at once without hearing anything: the browser won't listen without a
      // tap. Show "tap to talk" instead of looking like it listens.
      const now = Date.now();
      quickEnds.current = [...quickEnds.current.filter((at) => now - at < 8000), now];
      if (quickEnds.current.length >= 4 && alive.current && micOn.current) {
        micOn.current = false;
        quickEnds.current = [];
        if (status$.current === 'listening') setStatus('paused');
        return;
      }
      // Browsers stop listening after a while; carry on while the call is open.
      if (alive.current && micOn.current) {
        if (current.current) {
          carried.current = [carried.current, current.current].filter(Boolean).join(' ');
          current.current = '';
        }
        window.setTimeout(startEngine, 150);
      }
    };
    engine.current = rec;
    try {
      rec.start();
    } catch {
      engine.current = null;
    }
  }, [language, quiet, scheduleSend]);
  startEngineRef.current = startEngine;

  const stopEngine = useCallback(() => {
    micOn.current = false;
    window.clearTimeout(silenceTimer.current);
    const rec = engine.current;
    engine.current = null;
    if (rec) {
      rec.onresult = null;
      rec.onend = null;
      rec.onerror = null;
      rec.abort();
    }
  }, []);

  // Keep the screen on during the call: a locked phone stops the page, the mic and the voice.
  useEffect(() => {
    type Sentinel = { release: () => Promise<void> };
    const nav = navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<Sentinel> } };
    if (!nav.wakeLock) return;
    let lock: Sentinel | null = null;
    let gone = false;
    const take = () => {
      if (gone || document.visibilityState !== 'visible') return;
      nav.wakeLock
        ?.request('screen')
        .then((sentinel) => {
          if (gone) void sentinel.release().catch(() => undefined);
          else lock = sentinel;
        })
        .catch(() => undefined);
    };
    take();
    // The lock drops when the page is hidden; take it again on return.
    document.addEventListener('visibilitychange', take);
    return () => {
      gone = true;
      document.removeEventListener('visibilitychange', take);
      void lock?.release().catch(() => undefined);
    };
  }, []);

  // Start: mic on, then read the partner's last line (the tap that opened the call lets it speak).
  useEffect(() => {
    alive.current = true;
    micOn.current = true;
    // iPhone/iPad: a second mic stream (for the sound clip) moves the partner's voice to the quiet
    // earpiece and slows recognition down, so there the turn goes as recognised text only.
    const buffer = keepEngine ? null : new MicBuffer();
    mic.current = buffer;
    // Phones open the mic after the partner's first line.
    deaf.current = halfDuplex && !keepEngine && Boolean(firstLine);
    if (keepEngine && firstLine) muted.current = true;
    if (!deaf.current) {
      startEngine();
      void buffer?.start();
    }
    if (firstLine) say(firstLine);
    else setStatus('listening');
    return () => {
      alive.current = false;
      quiet();
      stopEngine();
      pending.current?.abort();
      buffer?.stop();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleMic = () => {
    if (status === 'speaking') {
      // Tap while the partner talks: cut in.
      quiet();
      setStatus(micOn.current ? 'listening' : 'paused');
      return;
    }
    if (micOn.current) {
      stopEngine();
      setStatus('paused');
    } else {
      micOn.current = true;
      startEngine();
      setStatus('listening');
    }
  };

  const retry = () => {
    setError(null);
    if (!micOn.current) {
      micOn.current = true;
      startEngine();
    }
    if (error !== 'mic_denied' && lastSent.current) sendTurn(lastSent.current, lastAudio.current);
    else setStatus('listening');
  };

  /** Pocket mode: one long press does whatever gets the call going again. */
  const resume = () => {
    if (status === 'error') retry();
    else if (status === 'paused' || status === 'speaking') toggleMic();
    else if (status === 'listening' && heard) commit();
  };

  const [pocket, setPocket] = useState(false);
  // Android buzzes when the call needs a hand (iPhones have no vibration API in the browser).
  useEffect(() => {
    if (pocket && (status === 'paused' || status === 'error')) navigator.vibrate?.([120, 80, 120]);
  }, [pocket, status]);

  const chooseVoice = (uri: string) => {
    setVoiceURI(uri);
    setVoicePref(language, uri);
    // Let the learner hear the new voice at once.
    if (status !== 'thinking' && spoken.current) say(spoken.current, false);
  };

  const end = () => {
    alive.current = false;
    quiet();
    stopEngine();
    pending.current?.abort();
    mic.current?.stop();
    onClose();
  };

  const panel = (
    <div className="practice-call" role="dialog" aria-modal="true" aria-label={t('practice.call.title')} data-lenis-prevent>
      <p className="practice-label">{t('practice.call.title')}</p>
      <p className="mt-1 max-w-full truncate text-sm font-semibold text-ink">{title}</p>

      <div className="practice-call-style" role="radiogroup" aria-label={t('practice.call.styleLabel')}>
        {(['screen', 'walk'] as CallStyle[]).map((key) => (
          <button
            key={key}
            type="button"
            role="radio"
            aria-checked={style === key}
            className={cn('practice-call-style-btn focus-ring', style === key && 'is-active')}
            onClick={() => setStyle(key)}
          >
            {key === 'walk' ? <Footprints className="h-3.5 w-3.5" aria-hidden /> : <MonitorSmartphone className="h-3.5 w-3.5" aria-hidden />}
            {t(`practice.call.styles.${key}`)}
          </button>
        ))}
      </div>

      <div className="mt-3 flex max-w-full flex-wrap items-center justify-center gap-2">
        <label className="practice-voice" title={t('practice.setup.target')}>
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden />
          <select value={target} onChange={(event) => onTarget(event.target.value as SuggestLevel)} aria-label={t('practice.setup.target')}>
            {SUGGEST_LEVELS.map((level) => (
              <option key={level} value={level}>
                {t('practice.call.tipsAt', { level })}
              </option>
            ))}
          </select>
        </label>
        <label className="practice-voice" title={t('practice.call.pauseLabel')}>
          <Timer className="h-3.5 w-3.5 shrink-0 text-faint" aria-hidden />
          <select value={pause} onChange={(event) => setPause(event.target.value as Pause)} aria-label={t('practice.call.pauseLabel')}>
            {(Object.keys(PAUSES) as Pause[]).map((key) => (
              <option key={key} value={key}>
                {t(`practice.call.pauses.${key}`)}
              </option>
            ))}
          </select>
        </label>
        {!needsServerVoice() ? (
          <label className="practice-voice" title={t('practice.call.voiceSource.label')}>
            <AudioLines className="h-3.5 w-3.5 shrink-0 text-faint" aria-hidden />
            <select
              value={voiceSource}
              onChange={(event) => setVoiceSource(event.target.value as VoiceSource)}
              aria-label={t('practice.call.voiceSource.label')}
            >
              <option value="ai">{t('practice.call.voiceSource.ai')}</option>
              <option value="system">{t('practice.call.voiceSource.system')}</option>
            </select>
          </label>
        ) : null}
      {voices.length > 1 && voiceSource === 'system' ? (
        <label className="practice-voice">
          <Volume2 className="h-3.5 w-3.5 shrink-0 text-faint" aria-hidden />
          <select value={voiceURI ?? ''} onChange={(event) => chooseVoice(event.target.value)} aria-label={t('practice.call.voice')}>
            {voices.map((voice) => (
              <option key={voice.voiceURI} value={voice.voiceURI}>
                {voice.name.replace(/^(Microsoft|Google)\s+/, '').replace(/\s*Online\s*\(Natural\)/i, ' ✦')
                  .replace(/\s+-\s+.*$/, '')} · {voice.lang}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      </div>

      <button
        type="button"
        className={cn('practice-orb focus-ring', `is-${status}`)}
        onClick={toggleMic}
        disabled={status === 'thinking' || status === 'error'}
        aria-label={t(status !== 'speaking' && micOn.current ? 'practice.call.pause' : 'practice.call.talk')}
      >
        <span className="practice-orb-core">
          {status === 'paused' || status === 'error' ? (
            <MicOff className="h-8 w-8" aria-hidden />
          ) : status === 'speaking' ? (
            <Volume2 className="h-8 w-8" aria-hidden />
          ) : status === 'thinking' ? (
            <Ellipsis className="h-8 w-8" aria-hidden />
          ) : (
            <Mic className="h-8 w-8" aria-hidden />
          )}
        </span>
      </button>

      <p className="practice-call-status" aria-live="polite">
        {status === 'error'
          ? t(error === 'mic_denied' ? 'practice.chat.micErrors.denied' : `practice.errors.${error ?? 'failed'}`)
          : t(`practice.call.status.${status}`)}
      </p>

      <div className="practice-call-captions">
        {partner ? <p className="practice-call-partner">{partner}</p> : null}
        {partner && partnerTranslation ? <p className="practice-call-translation">{partnerTranslation}</p> : null}
        {lastUsed.length ? (
          <p className="practice-used mx-auto">
            <Check className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <span>{t('practice.used', { phrases: lastUsed.map((item) => `«${item}»`).join(', ') })}</span>
          </p>
        ) : null}
        {heard && (status === 'listening' || status === 'thinking') ? <p className="practice-call-you">{heard}</p> : null}
        {heard && status === 'listening' ? (
          <button type="button" className="btn btn-sm btn-secondary mx-auto" onClick={commit}>
            <ArrowUp className="h-4 w-4" aria-hidden />
            {t('practice.call.sendNow')}
          </button>
        ) : null}
      </div>

      {style === 'walk' ? (
        <p className="practice-call-walk-note">{t('practice.call.walkNote')}</p>
      ) : tips.length ? (
        <ul className="practice-tips" aria-label={t('practice.call.tips')}>
          {tips.map((tip, index) => (
            <TipItem
              key={tip.id}
              tip={tip}
              first={index === 0 && status !== 'thinking'}
              language={language}
              onSpeak={() => say(tip.better || tip.said, false)}
            />
          ))}
        </ul>
      ) : null}

      <div className="mt-auto flex items-center gap-3 pt-6">
        <button type="button" className="practice-pocket-btn focus-ring" onClick={() => setPocket(true)}>
          <Lock className="h-4 w-4" aria-hidden />
          <span>{t('practice.call.pocket.button')}</span>
        </button>
        {status === 'error' ? (
          <button type="button" className="btn btn-secondary" onClick={retry}>
            <RotateCcw className="h-4 w-4" aria-hidden />
            {t('practice.errors.retry')}
          </button>
        ) : null}
        <button type="button" className="practice-hangup focus-ring" onClick={end} aria-label={t('practice.call.end')}>
          <PhoneOff className="h-5 w-5" aria-hidden />
          <span>{t('practice.call.end')}</span>
        </button>
      </div>
      <p className="mt-3 text-center text-[0.6875rem] text-faint max-sm:hidden">{t('practice.call.note')}</p>
      {pocket ? (
        <PocketScreen
          status={status}
          canSend={status === 'listening' && Boolean(heard)}
          onResume={resume}
          onExit={() => setPocket(false)}
        />
      ) : null}
    </div>
  );
  // The call covers the whole screen, above the site header: nothing behind it scrolls.
  return createPortal(panel, document.body);
}

/** A live tip: the better way to say it, with read-aloud and translate-on-tap. */
function TipItem({ tip, first, language, onSpeak }: { tip: Tip; first: boolean; language: BookLanguage; onSpeak: () => void }) {
  const { t } = useTranslation();
  const line = useLineTranslation(tip.better || tip.said, language);
  return (
    <li className={cn('practice-tip', !first && 'is-old', !tip.better && 'is-fine')}>
      <div className="flex items-start gap-2">
        {tip.better ? (
          <Sparkles className="mt-1 h-3.5 w-3.5 shrink-0 text-accent" aria-hidden />
        ) : (
          <Check className="mt-1 h-3.5 w-3.5 shrink-0 text-accent" aria-hidden />
        )}
        <div className="min-w-0 flex-1 text-left">
          {first ? (
            <p className="practice-label !text-accent">{tip.better ? t('practice.call.sayBetter') : t('practice.call.soundsNatural')}</p>
          ) : null}
          <p className="practice-tip-text">{tip.better || tip.said}</p>
          {tip.phrase ? (
            <p className="practice-tip-phrase">
              <BookmarkCheck className="h-3 w-3 shrink-0" aria-hidden />
              {t('practice.phraseSaved', { phrase: tip.phrase })}
            </p>
          ) : null}
          <TranslationText line={line} className="!mt-1 !border-0 !pt-0" />
          {tip.better ? (
            <p className={cn('mt-0.5 text-xs text-faint', first ? '' : 'truncate')}>
              {t('practice.call.youSaid')} {tip.said}
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0">
          <TranslateButton line={line} />
          <button type="button" className="icon-btn icon-btn-sm" onClick={onSpeak} aria-label={t('vocab.speak')} title={t('vocab.speak')}>
            <Volume2 className="h-4 w-4" aria-hidden />
          </button>
        </div>
      </div>
    </li>
  );
}

const HOLD_MS = 900;
const EXIT_HOLD_MS = 1500;

/**
 * A press that only counts when held. It fires on release (a real user gesture, so iPhones let
 * the mic start again) and buzzes on Android once it has been held long enough.
 */
function useHold(ms: number, action: () => void) {
  const started = useRef<number | null>(null);
  const buzz = useRef<number | undefined>(undefined);
  const [holding, setHolding] = useState(false);
  const cancel = () => {
    started.current = null;
    window.clearTimeout(buzz.current);
    setHolding(false);
  };
  return {
    holding,
    handlers: {
      onPointerDown: (event: React.PointerEvent) => {
        event.stopPropagation();
        started.current = performance.now();
        setHolding(true);
        buzz.current = window.setTimeout(() => navigator.vibrate?.(40), ms);
      },
      onPointerUp: (event: React.PointerEvent) => {
        event.stopPropagation();
        const held = started.current !== null && performance.now() - started.current >= ms;
        cancel();
        if (held) action();
      },
      onPointerCancel: cancel,
      onPointerLeave: cancel,
      onContextMenu: (event: React.MouseEvent) => event.preventDefault(),
    },
  };
}

/** Dark screen for the pocket: taps do nothing, a long press continues the call. */
function PocketScreen({
  status,
  canSend,
  onResume,
  onExit,
}: {
  status: Status;
  canSend: boolean;
  onResume: () => void;
  onExit: () => void;
}) {
  const { t } = useTranslation();
  const go = useHold(HOLD_MS, onResume);
  const leave = useHold(EXIT_HOLD_MS, onExit);
  const needsHand = status === 'paused' || status === 'error';
  const action =
    status === 'error' ? 'retry' : status === 'paused' ? 'talk' : status === 'speaking' ? 'cut' : canSend ? 'send' : null;
  return (
    <div
      className={cn('practice-pocket', needsHand && 'needs-hand', go.holding && 'is-holding')}
      style={{ '--hold': `${HOLD_MS}ms` } as React.CSSProperties}
      role="dialog"
      aria-label={t('practice.call.pocket.title')}
      {...go.handlers}
    >
      <p className="practice-pocket-status" aria-live="polite">
        {t(`practice.call.pocket.status.${status}`)}
      </p>
      <div className="practice-pocket-ring" aria-hidden>
        <span />
      </div>
      <p className="practice-pocket-hint">
        {action ? t(`practice.call.pocket.hold.${action}`) : t('practice.call.pocket.idle')}
      </p>
      <button
        type="button"
        className={cn('practice-pocket-exit', leave.holding && 'is-holding')}
        style={{ '--hold': `${EXIT_HOLD_MS}ms` } as React.CSSProperties}
        aria-label={t('practice.call.pocket.exit')}
        {...leave.handlers}
      >
        <LockOpen className="h-4 w-4" aria-hidden />
        <span>{t('practice.call.pocket.exit')}</span>
      </button>
    </div>
  );
}
