import { useCallback, useEffect, useRef, useState } from 'react';

// The Web Speech API is not in every TypeScript DOM lib yet: the small part used here.
type RecognitionResult = { isFinal: boolean; 0: { transcript: string } };
type RecognitionEvent = { resultIndex: number; results: ArrayLike<RecognitionResult> };
export type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  onstart?: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type RecognitionCtor = new () => Recognition;

export function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const scope = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

export type DictationError = 'denied' | 'no_speech' | 'failed';

/**
 * Speech-to-text in the browser (Chrome, Edge, Safari). Nothing goes through our server.
 * `onText` gets the text heard so far in this take (interim words included), to be put after
 * whatever was typed before the mic was pressed.
 */
export function useDictation(lang: string, onText: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<DictationError | null>(null);
  const recognition = useRef<Recognition | null>(null);
  const callback = useRef(onText);
  callback.current = onText;
  const supported = recognitionCtor() !== null;

  const stop = useCallback(() => {
    recognition.current?.stop();
  }, []);

  /** Stops and drops anything still being heard (used when the message is sent). */
  const cancel = useCallback(() => {
    const engine = recognition.current;
    if (!engine) return;
    engine.onresult = null;
    engine.abort();
  }, []);

  const start = useCallback(() => {
    const Ctor = recognitionCtor();
    if (!Ctor) return;
    recognition.current?.abort();
    const engine = new Ctor();
    engine.lang = lang;
    engine.continuous = true;
    engine.interimResults = true;
    const finals: string[] = [];
    engine.onresult = (event) => {
      let interim = '';
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        if (result.isFinal) finals[index] = result[0].transcript.trim();
        else interim += result[0].transcript;
      }
      callback.current([...finals.filter(Boolean), interim.trim()].filter(Boolean).join(' '));
    };
    engine.onerror = (event) => {
      if (event.error === 'aborted') return;
      setError(event.error === 'not-allowed' || event.error === 'service-not-allowed' ? 'denied' : event.error === 'no-speech' ? 'no_speech' : 'failed');
    };
    engine.onend = () => {
      setListening(false);
      if (recognition.current === engine) recognition.current = null;
    };
    recognition.current = engine;
    setError(null);
    try {
      engine.start();
      setListening(true);
    } catch {
      setError('failed');
    }
  }, [lang]);

  useEffect(() => () => recognition.current?.abort(), []);

  return { supported, listening, error, start, stop, cancel };
}
