import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { BookLanguage } from '@/types/book';
import { termLanguage } from '@/utils/vocabLanguage';
import { Check, Lightbulb, RotateCcw, Volume2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { VocabCard } from '@/types/vocab';
import { checkAnswer, type Verdict } from '@/utils/vocabAnswer';
import { isDue } from '@/utils/srs';
import { StepSummary } from '@/components/vocab/Ladder';
import { cn } from '@/utils/cn';

/** Which side is shown as the question: the word, or its translation. */
export type Direction = 'term' | 'definition';

export type GameProps = {
  cards: VocabCard[];
  /** All the account's cards: wrong options for small sets come from here. */
  pool: VocabCard[];
  direction: Direction;
  setKey: string;
};

export function backOf(card: VocabCard) {
  return card.definition || card.explanation;
}

export function sides(card: VocabCard, direction: Direction) {
  return direction === 'term'
    ? { prompt: card.term, answer: backOf(card), promptIsTerm: true }
    : { prompt: backOf(card), answer: card.term, promptIsTerm: false };
}

export function shuffle<T>(items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Words due for review today first (each group shuffled), so a short game covers them. */
export function dueFirst(cards: readonly VocabCard[]): VocabCard[] {
  return [...shuffle(cards.filter((card) => isDue(card))), ...shuffle(cards.filter((card) => !isDue(card)))];
}

/** The right answer and up to three wrong ones, with no duplicate texts. */
export function optionsFor(card: VocabCard, cards: VocabCard[], pool: VocabCard[], direction: Direction, count = 4) {
  const answerOf = (item: VocabCard) => sides(item, direction).answer;
  const right = answerOf(card);
  const seen = new Set([right.trim().toLowerCase()]);
  const wrong: string[] = [];
  for (const source of [shuffle(cards), shuffle(pool)]) {
    for (const item of source) {
      if (wrong.length >= count - 1) break;
      const text = answerOf(item);
      const key = text.trim().toLowerCase();
      if (!text || seen.has(key)) continue;
      seen.add(key);
      wrong.push(text);
    }
  }
  return shuffle([right, ...wrong]);
}

const VOICE_LANG: Record<BookLanguage, string> = { en: 'en-US', fi: 'fi-FI' };
const VOICE_PREF_KEY = 'bookeep_voice_';

/** Voices the browser has for a language, best-sounding first. Empty until the browser loads them. */
export function voicesFor(language: BookLanguage) {
  if (!canSpeak()) return [];
  const prefix = language === 'fi' ? 'fi' : 'en';
  const nice = /natural|neural|online|google|samantha|aria|jenny|guy|satu|noora|selma|harri/i;
  return window.speechSynthesis
    .getVoices()
    .filter((voice) => voice.lang.toLowerCase().replace('_', '-').startsWith(prefix))
    .sort((a, b) => Number(nice.test(b.name)) - Number(nice.test(a.name)) || a.name.localeCompare(b.name));
}

export function getVoicePref(language: BookLanguage) {
  try {
    return localStorage.getItem(VOICE_PREF_KEY + language);
  } catch {
    return null;
  }
}

export function setVoicePref(language: BookLanguage, voiceURI: string) {
  try {
    localStorage.setItem(VOICE_PREF_KEY + language, voiceURI);
  } catch {
    /* ignore */
  }
}

/**
 * The voice to use: the one the reader picked, otherwise the best available one, which is then
 * remembered so the same voice is used every time (browsers list voices in changing order).
 */
function voiceFor(language: BookLanguage) {
  const voices = voicesFor(language);
  if (!voices.length) return null;
  const wanted = getVoicePref(language);
  const picked = voices.find((voice) => voice.voiceURI === wanted);
  if (picked) return picked;
  const exact = VOICE_LANG[language];
  const fallback = voices.find((voice) => voice.lang.replace('_', '-') === exact) ?? voices[0];
  setVoicePref(language, fallback.voiceURI);
  return fallback;
}

export function canSpeak() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function speak(text: string, rate = 0.95, forced?: BookLanguage) {
  if (!canSpeak()) return;
  const synth = window.speechSynthesis;
  synth.cancel();
  const language = forced ?? termLanguage(text);
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = VOICE_LANG[language];
  utterance.rate = rate;
  const voice = voiceFor(language);
  if (voice) utterance.voice = voice;
  synth.speak(utterance);
}

/**
 * Reads text aloud in a given language and reports when it is done (also on error, and after a
 * safety timeout: some browsers forget to fire "end"). Returns a function that stops it.
 */
/**
 * Phones (iOS Safari above all) only let a page talk after it spoke inside a tap. Call this in the
 * tap that opens a voice call, so the partner's later lines are heard.
 */
export function unlockSpeech() {
  if (!canSpeak()) return;
  try {
    const utterance = new SpeechSynthesisUtterance(' ');
    utterance.volume = 0;
    window.speechSynthesis.speak(utterance);
  } catch {
    /* ignore */
  }
}

export function speakText(text: string, language: BookLanguage, onEnd: () => void, rate = 0.97) {
  if (!canSpeak()) {
    onEnd();
    return () => undefined;
  }
  const synth = window.speechSynthesis;
  // Some Android builds drop an utterance queued right after cancel(): wait a moment then.
  const busy = synth.speaking || synth.pending;
  if (busy) synth.cancel();
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    window.clearTimeout(timer);
    onEnd();
  };
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = VOICE_LANG[language];
  utterance.rate = rate;
  const voice = voiceFor(language);
  if (voice) utterance.voice = voice;
  utterance.onend = finish;
  utterance.onerror = finish;
  const words = text.split(/\s+/).length;
  const timer = window.setTimeout(finish, 4000 + words * 600);
  if (busy) window.setTimeout(() => !done && synth.speak(utterance), 80);
  else synth.speak(utterance);
  return () => {
    done = true;
    window.clearTimeout(timer);
    synth.cancel();
  };
}

export function SpeakButton({
  text,
  className,
  size = 'sm',
  language,
}: {
  text: string;
  className?: string;
  size?: 'sm' | 'md';
  /** Known language of the text; otherwise it is guessed. */
  language?: BookLanguage;
}) {
  const { t } = useTranslation();
  if (!canSpeak()) return null;
  return (
    <button
      type="button"
      className={cn('icon-btn', size === 'sm' && 'icon-btn-sm', className)}
      onClick={(event) => {
        event.stopPropagation();
        speak(text, 0.95, language);
      }}
      aria-label={t('vocab.speak')}
      title={t('vocab.speak')}
    >
      <Volume2 className="h-4 w-4" aria-hidden />
    </button>
  );
}

/** Keyboard shortcuts while a game is on screen (ignored while typing in a field). */
export function useKeys(handler: (event: KeyboardEvent) => void, enabled = true) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    if (!enabled) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      ref.current(event);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled]);
}

export function GameProgress({ value, total, label }: { value: number; total: number; label?: ReactNode }) {
  const pct = total ? Math.round((value / total) * 100) : 0;
  return (
    <div className="flex items-center gap-3">
      <div className="meter flex-1" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={value}>
        <div className="meter-fill" style={{ width: `${pct}%` }} />
      </div>
      <span className="shrink-0 text-xs font-semibold text-muted tabular-nums">{label ?? `${value} / ${total}`}</span>
    </div>
  );
}

/** The question in big type, with the word read aloud on request. */
export function Prompt({ text, isTerm, hint }: { text: string; isTerm: boolean; hint?: ReactNode }) {
  return (
    <div className="vocab-prompt">
      <div className="flex items-start justify-center gap-2">
        <p className={cn('vocab-prompt-text', !isTerm && 'vocab-prompt-text--def')} lang={isTerm ? 'en' : undefined}>
          {text}
        </p>
        {isTerm ? <SpeakButton text={text} className="mt-1 shrink-0" /> : null}
      </div>
      {hint ? <div className="mt-3 text-sm text-muted">{hint}</div> : null}
    </div>
  );
}

export function OptionButton({
  text,
  state,
  index,
  onPick,
  disabled,
}: {
  text: string;
  state: 'idle' | 'right' | 'wrong' | 'dim';
  index: number;
  onPick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={cn('vocab-option', `is-${state}`)}
      onClick={onPick}
      disabled={disabled}
    >
      <span className="vocab-option-key" aria-hidden>
        {index + 1}
      </span>
      <span className="min-w-0 flex-1 text-left">{text}</span>
      {state === 'right' ? <Check className="h-4 w-4 shrink-0" aria-hidden /> : null}
      {state === 'wrong' ? <X className="h-4 w-4 shrink-0" aria-hidden /> : null}
    </button>
  );
}

export type Checked = { verdict: Verdict; given: string; expected: string };

/** The answer with its first `shown` letters visible and the rest as blanks: "ap___". */
export function hintLine(expected: string, shown: number) {
  let letters = 0;
  return [...expected.trim()]
    .map((ch) => {
      if (!/\p{L}|\p{N}/u.test(ch)) return ch;
      letters += 1;
      return letters <= shown ? ch : '_';
    })
    .join('');
}

function letterCount(text: string) {
  return [...text].filter((ch) => /\p{L}|\p{N}/u.test(ch)).length;
}

/**
 * Text answer with the verdict under it. Enter checks, Enter again goes on; a wrong answer can
 * be overruled ("I was right") for typos the checker did not forgive.
 */
export function TypeAnswer({
  expected,
  placeholder,
  onDone,
  lang,
  autoFocusKey,
}: {
  expected: string;
  placeholder?: string;
  lang?: string;
  /** Called when the reader moves on, with whether the answer counts as right. */
  onDone: (right: boolean) => void;
  autoFocusKey: string;
}) {
  const { t } = useTranslation();
  const [value, setValue] = useState('');
  const [checked, setChecked] = useState<Checked | null>(null);
  // Each hint opens one more letter of the answer (never the whole word).
  const [hints, setHints] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const maxHints = Math.max(1, letterCount(expected) - 1);

  useEffect(() => {
    setValue('');
    setChecked(null);
    setHints(0);
    inputRef.current?.focus();
  }, [autoFocusKey]);

  useEffect(() => {
    if (checked) nextRef.current?.focus();
  }, [checked]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (checked) {
      onDone(checked.verdict !== 'wrong');
      return;
    }
    if (!value.trim()) return;
    setChecked({ verdict: checkAnswer(value, expected), given: value, expected });
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      {hints && !checked ? (
        <p className="vocab-hint-line text-center text-lg" lang={lang} aria-live="polite">
          {hintLine(expected, hints)}
        </p>
      ) : null}
      <input
        ref={inputRef}
        className={cn(
          'field-control vocab-input',
          checked?.verdict === 'wrong' && 'is-wrong',
          checked && checked.verdict !== 'wrong' && 'is-right',
        )}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        readOnly={Boolean(checked)}
        placeholder={placeholder ?? t('vocab.game.typeAnswer')}
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        lang={lang}
        aria-label={placeholder ?? t('vocab.game.typeAnswer')}
      />
      {checked ? (
        <div className={cn('vocab-feedback', checked.verdict === 'wrong' ? 'is-wrong' : 'is-right')} aria-live="polite">
          <p className="font-semibold">
            {checked.verdict === 'correct'
              ? t('vocab.game.correct')
              : checked.verdict === 'close'
                ? t('vocab.game.almost')
                : t('vocab.game.wrong')}
          </p>
          {checked.verdict !== 'correct' ? (
            <p className="mt-1 text-sm">
              {t('vocab.game.correctAnswer')} <span className="font-semibold text-ink" lang={lang}>{expected}</span>
            </p>
          ) : null}
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {checked ? (
          <>
            <button ref={nextRef} type="submit" className="btn btn-primary">
              {t('vocab.game.next')}
            </button>
            {checked.verdict === 'wrong' ? (
              <button type="button" className="btn btn-ghost" onClick={() => onDone(true)}>
                {t('vocab.game.override')}
              </button>
            ) : null}
          </>
        ) : (
          <>
            <button type="submit" className="btn btn-primary" disabled={!value.trim()}>
              {t('vocab.game.check')}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={hints >= maxHints}
              onClick={() => {
                setHints((value) => value + 1);
                inputRef.current?.focus();
              }}
            >
              <Lightbulb className="h-4 w-4" aria-hidden />
              {hints ? t('vocab.game.moreHint') : t('vocab.game.hint')}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setChecked({ verdict: 'wrong', given: '', expected })}
            >
              {t('vocab.game.dontKnow')}
            </button>
          </>
        )}
      </div>
    </form>
  );
}

export function GameResult({
  title,
  score,
  detail,
  mistakes,
  onRestart,
  extra,
  steps = true,
}: {
  /** Show what the game's answers did to today's reviews (off for the review itself). */
  steps?: boolean;
  title: string;
  score?: ReactNode;
  detail?: ReactNode;
  mistakes?: VocabCard[];
  onRestart: () => void;
  extra?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className="vocab-result animate-rise">
      <p className="eyebrow justify-center">{t('vocab.game.finished')}</p>
      <h2 className="mt-3 font-display text-2xl font-semibold tracking-tight text-ink sm:text-3xl">{title}</h2>
      {score ? <p className="mt-4 font-display text-5xl font-semibold tracking-tight text-accent tabular-nums">{score}</p> : null}
      {detail ? <p className="mt-3 text-sm text-muted">{detail}</p> : null}
      {steps ? <StepSummary /> : null}
      {mistakes?.length ? (
        <div className="mx-auto mt-6 max-w-md text-left">
          <p className="mb-2 text-xs font-bold tracking-[0.16em] text-muted uppercase">{t('vocab.game.toRepeat')}</p>
          <ul className="divide-y divide-line rounded-card border border-line bg-surface-2">
            {mistakes.map((card) => (
              <li key={card.id} className="flex items-baseline justify-between gap-3 px-4 py-2.5 text-sm">
                <span className="font-semibold text-ink" lang="en">
                  {card.term}
                </span>
                <span className="text-right text-muted">{backOf(card)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="mt-8 flex flex-wrap justify-center gap-2">
        {extra}
        <button type="button" className="btn btn-primary" onClick={onRestart}>
          <RotateCcw className="h-4 w-4" aria-hidden />
          {t('vocab.game.again')}
        </button>
      </div>
    </div>
  );
}

/** Seconds since start, ticking. */
export function useStopwatch(running: boolean) {
  const [ms, setMs] = useState(0);
  const start = useRef(0);
  const reset = useCallback(() => {
    start.current = performance.now();
    setMs(0);
  }, []);
  useEffect(() => {
    if (!running) return;
    if (!start.current) start.current = performance.now();
    const id = window.setInterval(() => setMs(performance.now() - start.current), 100);
    return () => window.clearInterval(id);
  }, [running]);
  return { ms, reset, add: (extra: number) => (start.current -= extra) };
}

export function readBest(key: string) {
  try {
    const value = Number(localStorage.getItem(key));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

export function saveBest(key: string, value: number) {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // ignore
  }
}
