import { useCallback, useEffect, useRef, useState } from 'react';
import { Ellipsis, Mic, MicOff, PhoneOff, RotateCcw, Volume2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { canSpeak, speakText } from '@/components/vocab/kit';
import { recognitionCtor, type Recognition } from '@/hooks/useDictation';
import { PracticeError, type PracticeErrorCode, type PracticeResponse, type PracticeTurn } from '@/services/practice';
import type { BookLanguage } from '@/types/book';
import { cn } from '@/utils/cn';

type Status = 'speaking' | 'listening' | 'thinking' | 'paused' | 'error';

/** A voice call is possible when the browser can both hear (speech recognition) and speak. */
export function canCall() {
  return recognitionCtor() !== null && canSpeak();
}

/**
 * Voice call: the browser turns speech into text, the partner answers with a short text (no
 * correction block, so it costs little) and the browser reads it aloud. Then it listens again.
 * Every turn is also added to the chat, so the transcript stays after the call.
 */
export function CallPanel({
  language,
  title,
  firstLine,
  getHistory,
  ask,
  onTurn,
  onClose,
}: {
  language: BookLanguage;
  title: string;
  /** The partner's last message, read aloud when the call starts. */
  firstLine: string | null;
  getHistory: () => PracticeTurn[];
  ask: (history: PracticeTurn[], message: string) => Promise<PracticeResponse>;
  onTurn: (said: string, reply: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [status, setStatus] = useState<Status>('thinking');
  const [heard, setHeard] = useState('');
  const [partner, setPartner] = useState(firstLine ?? '');
  const [error, setError] = useState<PracticeErrorCode | 'mic_denied' | null>(null);
  const alive = useRef(true);
  const stopSpeech = useRef<(() => void) | null>(null);
  const recognition = useRef<Recognition | null>(null);
  const silentTries = useRef(0);
  const lastSaid = useRef('');

  const stopAll = useCallback(() => {
    stopSpeech.current?.();
    stopSpeech.current = null;
    const engine = recognition.current;
    recognition.current = null;
    if (engine) {
      engine.onresult = null;
      engine.onend = null;
      engine.onerror = null;
      engine.abort();
    }
  }, []);

  // The three steps call each other, so they live in refs to avoid stale closures.
  const listenRef = useRef<() => void>(() => undefined);
  const thinkRef = useRef<(text: string) => void>(() => undefined);

  const say = useCallback((text: string) => {
    if (!alive.current) return;
    stopAll();
    setPartner(text);
    setStatus('speaking');
    stopSpeech.current = speakText(text, language, () => {
      stopSpeech.current = null;
      if (alive.current) listenRef.current();
    });
  }, [language, stopAll]);

  listenRef.current = () => {
    if (!alive.current) return;
    const Ctor = recognitionCtor();
    if (!Ctor) return;
    stopAll();
    setHeard('');
    setStatus('listening');
    const engine = new Ctor();
    engine.lang = language === 'fi' ? 'fi-FI' : 'en-US';
    engine.continuous = false;
    engine.interimResults = true;
    let text = '';
    let denied = false;
    engine.onresult = (event) => {
      let next = '';
      for (let index = 0; index < event.results.length; index += 1) next += event.results[index][0].transcript;
      text = next.trim();
      setHeard(text);
    };
    engine.onerror = (event) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') denied = true;
    };
    engine.onend = () => {
      if (recognition.current !== engine || !alive.current) return;
      recognition.current = null;
      if (denied) {
        setError('mic_denied');
        setStatus('error');
        return;
      }
      if (text) {
        silentTries.current = 0;
        thinkRef.current(text);
        return;
      }
      // Nobody spoke: listen a couple more times, then wait for a tap.
      silentTries.current += 1;
      if (silentTries.current < 3) listenRef.current();
      else setStatus('paused');
    };
    recognition.current = engine;
    try {
      engine.start();
    } catch {
      setStatus('paused');
    }
  };

  thinkRef.current = (text: string) => {
    if (!alive.current) return;
    lastSaid.current = text;
    setStatus('thinking');
    setError(null);
    const history = getHistory();
    ask(history, text)
      .then((result) => {
        if (!alive.current) return;
        onTurn(text, result.reply);
        say(result.reply);
      })
      .catch((reason: unknown) => {
        if (!alive.current || (reason instanceof DOMException && reason.name === 'AbortError')) return;
        setError(reason instanceof PracticeError ? reason.code : 'failed');
        setStatus('error');
      });
  };

  // Start: read the partner's last line (the tap that opened the call lets the browser speak).
  useEffect(() => {
    alive.current = true;
    if (firstLine) say(firstLine);
    else listenRef.current();
    return () => {
      alive.current = false;
      stopAll();
    };
    // Runs once per call.
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleMic = () => {
    if (status === 'listening') {
      stopAll();
      setStatus('paused');
    } else if (status === 'speaking') {
      // Tap while the partner talks: cut in and speak.
      stopAll();
      listenRef.current();
    } else if (status === 'paused') {
      silentTries.current = 0;
      listenRef.current();
    }
  };

  const retry = () => {
    if (error === 'mic_denied' || !lastSaid.current) {
      setError(null);
      listenRef.current();
    } else {
      thinkRef.current(lastSaid.current);
    }
  };

  const end = () => {
    alive.current = false;
    stopAll();
    onClose();
  };

  return (
    <div className="practice-call" role="dialog" aria-modal="true" aria-label={t('practice.call.title')}>
      <p className="practice-label">{t('practice.call.title')}</p>
      <p className="mt-1 max-w-full truncate text-sm font-semibold text-ink">{title}</p>

      <button
        type="button"
        className={cn('practice-orb focus-ring', `is-${status}`)}
        onClick={toggleMic}
        disabled={status === 'thinking' || status === 'error'}
        aria-label={t(status === 'listening' ? 'practice.call.pause' : 'practice.call.talk')}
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
        {status === 'error' ? t(error === 'mic_denied' ? 'practice.chat.micErrors.denied' : `practice.errors.${error ?? 'failed'}`) : t(`practice.call.status.${status}`)}
      </p>

      <div className="practice-call-captions">
        {partner ? <p className="practice-call-partner">{partner}</p> : null}
        {status === 'listening' || (status === 'thinking' && heard) ? (
          <p className="practice-call-you">{heard || '…'}</p>
        ) : null}
      </div>

      <div className="mt-auto flex items-center gap-3 pt-6">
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
      <p className="mt-3 text-center text-[0.6875rem] text-faint">{t('practice.call.note')}</p>
    </div>
  );
}
