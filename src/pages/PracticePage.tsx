import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type FormEvent,
  type KeyboardEvent,
  type SetStateAction,
} from 'react';
import {
  ArrowUp,
  ClipboardCheck,
  LoaderCircle,
  X,
  Phone,
  Mic,
  Square,
  BookOpen,
  Briefcase,
  Building2,
  Clapperboard,
  Coffee,
  HeartPulse,
  MessageCircle,
  Palette,
  Plane,
  RotateCcw,
  ShoppingBag,
  SquarePen,
  UserRound,
  Brain,
  HandHeart,
  BookOpenText,
  Scale,
  Target,
  WandSparkles,
  Zap,
  Check,
  Lightbulb,
  UtensilsCrossed,
  type LucideIcon,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { Container } from '@/components/common/Container';
import { DocumentTitle } from '@/components/common/DocumentTitle';
import { CallPanel, canCall } from '@/components/practice/CallPanel';
import { CorrectionCard } from '@/components/practice/CorrectionCard';
import { useCoachPhrases } from '@/components/coach/SaveToVocab';
import type { PracticePhrase } from '@/services/practice';
import { ReportView } from '@/components/coach/ReportView';
import { createReport, type PracticeReport } from '@/services/coach';
import { TranslateButton, TranslationText, useLineTranslation } from '@/components/coach/Translate';
import { SpeakButton, unlockSpeech } from '@/components/vocab/kit';
import { unlockServerVoice } from '@/utils/serverVoice';
import { useDictation } from '@/hooks/useDictation';
import { useAuth } from '@/hooks/useAuth';
import { useBooks } from '@/hooks/useBooks';
import {
  PRACTICE_LEVELS,
  PRACTICE_MAX_MESSAGE,
  PRACTICE_TOPICS,
  PracticeError,
  UPPER_LEVEL,
  SUGGEST_LEVELS,
  type SuggestLevel,
  sendPractice,
  type PracticeCorrection,
  type PracticeErrorCode,
  type PracticeLevel,
  type PracticeTopic,
  type PracticeTurn,
} from '@/services/practice';
import type { Book, BookLanguage, UiLanguage } from '@/types/book';
import { getLocalizedTitle } from '@/utils/bookCopy';
import { coverUrl } from '@/utils/cover';
import { cn } from '@/utils/cn';

const TOPIC_ICONS: Record<(typeof PRACTICE_TOPICS)[number], LucideIcon> = {
  daily: Coffee,
  travel: Plane,
  food: UtensilsCrossed,
  work: Briefcase,
  hobbies: Palette,
  films: Clapperboard,
  shopping: ShoppingBag,
  health: HeartPulse,
  city: Building2,
  interview: UserRound,
  curveball: Zap,
  advice: HandHeart,
  stories: BookOpenText,
  debate: Scale,
  goals: Target,
  whatif: WandSparkles,
  psychology: Brain,
  ideas: Lightbulb,
};

type ChatMessage = {
  id: string;
  role: 'user' | 'ai';
  text: string;
  correction?: PracticeCorrection;
  /** The send failed: the message can be sent again. */
  failed?: PracticeErrorCode;
  /** Said during a voice call (no correction for these). */
  voice?: boolean;
  /** A1–A2: the partner's line in the site language, shown under it. */
  translation?: string;
  /** Saved phrases the learner used in this message. */
  used?: string[];
};

type Session = {
  language: BookLanguage;
  level: PracticeLevel;
  /** Level of the "say it better" suggestions (missing in older chats: one above `level`). */
  target?: SuggestLevel;
  topic: PracticeTopic;
  book?: { slug: string; title: string; description: string; label: string };
  /** AI coach mini-dialog: the grammar this chat trains (questions make the learner use it). */
  focus?: string;
  messages: ChatMessage[];
};

type Setup = Pick<Session, 'language' | 'level' | 'topic' | 'target'> & {
  bookSlug: string | null;
};

const MAX_STORED = 80;
const HISTORY_TURNS = 40;

function defaultTarget(level: PracticeLevel): SuggestLevel {
  return UPPER_LEVEL[level] as SuggestLevel;
}

function storageKey(userId: string | undefined) {
  return `bookeep_practice_v1:${userId ?? 'local'}`;
}

function loadJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function newId() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

export function PracticePage() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const ui = (i18n.resolvedLanguage ?? 'en') as UiLanguage;
  const key = storageKey(user?.id);
  const [session, setSession] = useState<Session | null>(() => loadJson<Session>(key));
  const [setup, setSetup] = useState<Setup>(
    () =>
      loadJson<Setup>('bookeep_practice_setup') ?? {
        language: 'en',
        level: 'A2',
        topic: 'free',
        bookSlug: null,
      },
  );

  useEffect(() => {
    setSession(loadJson<Session>(key));
  }, [key]);

  // Coach mini-dialog: /coach/chat?focus=tenses&learn=en starts a fresh chat that trains one weak spot.
  const [params, setParams] = useSearchParams();
  const focusParam = params.get('focus');
  useEffect(() => {
    if (!focusParam) return;
    const language: BookLanguage = params.get('learn') === 'fi' ? 'fi' : params.get('learn') === 'en' ? 'en' : setup.language;
    setSession({ language, level: setup.level, target: setup.target, topic: 'free', focus: focusParam, messages: [] });
    setParams({}, { replace: true });
  }, [focusParam, params, setParams, setup.language, setup.level, setup.target]);

  useEffect(() => {
    try {
      if (session)
        localStorage.setItem(
          key,
          JSON.stringify({
            ...session,
            messages: session.messages.slice(-MAX_STORED),
          }),
        );
      else localStorage.removeItem(key);
    } catch {
      /* storage full or blocked: the chat still works for this visit */
    }
  }, [key, session]);

  useEffect(() => {
    try {
      localStorage.setItem('bookeep_practice_setup', JSON.stringify(setup));
    } catch {
      /* ignore */
    }
  }, [setup]);

  return (
    <>
      <DocumentTitle title={t('practice.title')} noindex />
      {session ? (
        <ChatView session={session} setSession={setSession} ui={ui} />
      ) : (
        <SetupView setup={setup} setSetup={setSetup} onStart={setSession} />
      )}
    </>
  );
}

/* ── Setup ─────────────────────────────────────────────── */

function SetupView({ setup, setSetup, onStart }: { setup: Setup; setSetup: (next: Setup) => void; onStart: (session: Session) => void }) {
  const { t, i18n } = useTranslation();
  const { books, status } = useBooks();
  const languageBooks = useMemo(() => books.filter((book) => book.language === setup.language), [books, setup.language]);
  const chosenBook = setup.topic === 'book' ? (languageBooks.find((book) => book.slug === setup.bookSlug) ?? null) : null;
  const canStart = setup.topic !== 'book' || Boolean(chosenBook);

  const pick = (topic: PracticeTopic, bookSlug: string | null = null) => setSetup({ ...setup, topic, bookSlug });

  const start = () => {
    if (!canStart) return;
    onStart({
      language: setup.language,
      level: setup.level,
      target: setup.target ?? defaultTarget(setup.level),
      topic: setup.topic,
      book: chosenBook ? bookInfo(chosenBook, i18n.resolvedLanguage ?? 'en') : undefined,
      messages: [],
    });
  };

  return (
    <Container className="max-w-5xl py-12 sm:py-16">
      <p className="eyebrow">{t('practice.eyebrow')}</p>
      <h1 className="display-title mt-4 !text-[clamp(2rem,4.5vw,3.25rem)]">{t('practice.title')}</h1>
      <p className="lead mt-4 max-w-2xl">{t('practice.lead')}</p>

      <div className="feature-panel mt-10 space-y-8 px-5 py-6 sm:px-8 sm:py-8">
        <div className="flex flex-wrap gap-x-10 gap-y-6">
          <fieldset>
            <legend className="practice-label mb-2.5">{t('practice.setup.language')}</legend>
            <div className="seg" role="radiogroup" aria-label={t('practice.setup.language')}>
              {(['en', 'fi'] as const).map((language) => (
                <button
                  key={language}
                  type="button"
                  role="radio"
                  aria-checked={setup.language === language}
                  className="seg-item"
                  onClick={() =>
                    setSetup({
                      ...setup,
                      language,
                      bookSlug: null,
                      topic: setup.topic === 'book' ? 'free' : setup.topic,
                    })
                  }
                >
                  {language === 'en' ? 'English' : 'Suomi'}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className="practice-label mb-2.5">{t('practice.setup.level')}</legend>
            <div className="seg" role="radiogroup" aria-label={t('practice.setup.level')}>
              {PRACTICE_LEVELS.map((level) => (
                <button
                  key={level}
                  type="button"
                  role="radio"
                  aria-checked={setup.level === level}
                  className="seg-item !px-3.5"
                  onClick={() => setSetup({ ...setup, level })}
                >
                  {level} <span className="ml-1 hidden font-medium text-faint sm:inline">{t(`practice.levels.${level}`)}</span>
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className="practice-label mb-2.5">{t('practice.setup.target')}</legend>
            <div className="seg" role="radiogroup" aria-label={t('practice.setup.target')}>
              {SUGGEST_LEVELS.map((target) => (
                <button
                  key={target}
                  type="button"
                  role="radio"
                  aria-checked={(setup.target ?? defaultTarget(setup.level)) === target}
                  className="seg-item !px-3.5"
                  onClick={() => setSetup({ ...setup, target })}
                >
                  {target}
                </button>
              ))}
            </div>
            <p className="mt-2 max-w-xs text-xs leading-snug text-faint">
              {t(
                SUGGEST_LEVELS.indexOf(setup.target ?? defaultTarget(setup.level)) <= SUGGEST_LEVELS.indexOf(setup.level as SuggestLevel)
                  ? 'practice.setup.targetSame'
                  : 'practice.setup.targetUp',
              )}
            </p>
          </fieldset>
        </div>

        <div>
          <p className="practice-label mb-3">{t('practice.setup.topic')}</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            <TopicTile
              icon={MessageCircle}
              label={t('practice.setup.free')}
              hint={t('practice.setup.freeHint')}
              active={setup.topic === 'free'}
              onClick={() => pick('free')}
              wide
            />
            {PRACTICE_TOPICS.map((topic) => (
              <TopicTile
                key={topic}
                icon={TOPIC_ICONS[topic]}
                label={t(`practice.topics.${topic}`)}
                active={setup.topic === topic}
                onClick={() => pick(topic)}
              />
            ))}
          </div>
        </div>

        <div>
          <p className="practice-label flex items-center gap-2">
            <BookOpen className="h-3.5 w-3.5 text-accent" aria-hidden />
            {t('practice.setup.book')}
          </p>
          <p className="mt-1 text-sm text-muted">{t('practice.setup.bookHint')}</p>
          {status === 'loading' && !languageBooks.length ? (
            <div className="mt-3 h-24 animate-pulse rounded-card bg-surface-2/60" />
          ) : languageBooks.length ? (
            <div className="mt-3 flex gap-2.5 overflow-x-auto pb-1" data-lenis-prevent>
              {languageBooks.map((book) => (
                <button
                  key={book.id}
                  type="button"
                  aria-pressed={setup.topic === 'book' && setup.bookSlug === book.slug}
                  onClick={() => pick('book', book.slug)}
                  className="practice-book focus-ring"
                >
                  {book.cover_path || book.thumbnail_path ? (
                    <img src={coverUrl(book, 160) ?? undefined} alt="" loading="lazy" className="practice-book-cover" />
                  ) : (
                    <span className="practice-book-cover grid place-items-center">
                      <BookOpen className="h-5 w-5 text-faint" aria-hidden />
                    </span>
                  )}
                  <span className="line-clamp-2 text-left text-[0.8125rem] font-semibold leading-snug text-ink">
                    {getLocalizedTitle(book, i18n.resolvedLanguage ?? 'en')}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <p className="mt-3 text-sm text-faint">{t('practice.setup.noBooks')}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-4 border-t border-line pt-6">
          <button type="button" className="btn btn-primary btn-lg" onClick={start} disabled={!canStart}>
            {t('practice.setup.start')}
          </button>
          <p className="text-sm text-muted">{t('practice.setup.how')}</p>
        </div>
      </div>
    </Container>
  );
}

function bookInfo(book: Book, uiLanguage: string) {
  const title = (book.language === 'fi' ? book.title_fi : book.title_en)?.trim() || book.title_original;
  const description = ((book.language === 'fi' ? book.description_fi : book.description_en) ?? book.description_en ?? '').trim();
  return {
    slug: book.slug,
    title,
    description: description.slice(0, 900),
    label: getLocalizedTitle(book, uiLanguage),
  };
}

function TopicTile({
  icon: Icon,
  label,
  hint,
  active,
  onClick,
  wide,
}: {
  icon: LucideIcon;
  label: string;
  hint?: string;
  active: boolean;
  onClick: () => void;
  wide?: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn('practice-topic focus-ring', wide && 'col-span-2 sm:col-span-1')}
    >
      <Icon className="h-4 w-4 shrink-0 text-accent" aria-hidden />
      <span className="min-w-0">
        <span className="block leading-tight [overflow-wrap:break-word] [hyphens:auto]">{label}</span>
        {hint ? <span className="mt-0.5 block text-xs leading-tight font-medium text-faint">{hint}</span> : null}
      </span>
    </button>
  );
}

/* ── Chat ──────────────────────────────────────────────── */

function ChatView({ session, setSession, ui }: { session: Session; setSession: Dispatch<SetStateAction<Session | null>>; ui: UiLanguage }) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState('');
  // Voice input: what was typed before the mic was pressed stays, the spoken words go after it.
  const dictationBase = useRef('');
  const dictation = useDictation(session.language === 'fi' ? 'fi-FI' : 'en-US', (heard) => {
    setDraft(dictationBase.current ? `${dictationBase.current} ${heard}` : heard);
  });
  const toggleMic = () => {
    if (dictation.listening) {
      dictation.stop();
      return;
    }
    dictationBase.current = draft.trim();
    dictation.start();
  };
  const [busy, setBusy] = useState(false);
  const [openError, setOpenError] = useState<PracticeErrorCode | null>(null);
  const [confirmNew, setConfirmNew] = useState(false);
  const [calling, setCalling] = useState(false);
  const callStart = useRef(0);
  const phrases = useCoachPhrases(session.language);
  const practisingRef = useRef(phrases.practising);
  practisingRef.current = phrases.practising;
  const [review, setReview] = useState<Review | null>(null);
  const reviewSource = useRef<{ source: 'chat' | 'call'; turns: PracticeTurn[] } | null>(null);

  const makeReview = useCallback(
    (source: 'chat' | 'call', items: ChatMessage[]) => {
      const turns = items.filter((item) => !item.failed).map((item) => ({ role: item.role, text: item.text }));
      if (turns.filter((turn) => turn.role === 'user').length < 2) return;
      reviewSource.current = { source, turns };
      setReview({ state: 'loading' });
      createReport(session.language, ui, session.level, source, turns)
        .then((result) => setReview({ state: 'done', report: result.report, saved: result.saved }))
        .catch((error: unknown) => setReview({ state: 'error', code: error instanceof PracticeError ? error.code : 'failed' }));
    },
    [session.language, session.level, ui],
  );
  const callable = useMemo(() => canCall(), []);
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const aborter = useRef<AbortController | null>(null);

  const topicLabel = session.focus
    ? t('coach.dialog.title')
    : session.topic === 'book' && session.book
      ? session.book.label
      : session.topic === 'free'
        ? t('practice.setup.free')
        : t(`practice.topics.${session.topic}`);

  const request = useCallback(
    (history: ChatMessage[], message: string) => {
      aborter.current?.abort();
      const controller = new AbortController();
      aborter.current = controller;
      return sendPractice(
        {
          language: session.language,
          ui,
          level: session.level,
          target: session.target ?? defaultTarget(session.level),
          topic: session.topic,
          bookTitle: session.book?.title,
          bookDescription: session.book?.description,
          history: history
            .filter((item) => !item.failed)
            .slice(-HISTORY_TURNS)
            .map((item) => ({ role: item.role, text: item.text })),
          message,
          focus: session.focus,
          practising: message ? practisingRef.current : undefined,
        },
        controller.signal,
      );
    },
    [session.language, session.level, session.target, session.topic, session.book, session.focus, ui],
  );

  // A new chat: the partner writes first. The opener has its own controller, so leaving the page
  // (or React's dev double-mount) cancels only this request and the next mount starts it again.
  const open = useCallback(
    async (signal: { cancelled: boolean }) => {
      setBusy(true);
      setOpenError(null);
      try {
        const result = await request([], '');
        if (signal.cancelled) return;
        setSession((current) =>
          current && !current.messages.length
            ? {
                ...current,
                messages: [{ id: newId(), role: 'ai', text: result.reply, translation: result.replyTranslation }],
              }
            : current,
        );
      } catch (error) {
        if (signal.cancelled || (error instanceof DOMException && error.name === 'AbortError')) return;
        setOpenError(error instanceof PracticeError ? error.code : 'failed');
      } finally {
        if (!signal.cancelled) setBusy(false);
      }
    },
    [request, setSession],
  );

  const needsOpener = session.messages.length === 0;
  useEffect(() => {
    if (!needsOpener) return;
    const signal = { cancelled: false };
    void open(signal);
    return () => {
      signal.cancelled = true;
    };
  }, [needsOpener, open]);

  useEffect(() => () => aborter.current?.abort(), []);

  // Keep the newest message in view.
  useEffect(() => {
    const element = scroller.current;
    if (element) element.scrollTo({ top: element.scrollHeight, behavior: 'smooth' });
  }, [session.messages, busy]);

  const send = async (text: string, retryId?: string) => {
    const message = text.trim();
    if (!message || busy || !session.messages.length) return;
    if (dictation.listening) dictation.cancel();
    const id = retryId ?? newId();
    const before = session.messages.filter((item) => item.id !== id);
    setSession({
      ...session,
      messages: [...before, { id, role: 'user', text: message }],
    });
    if (!retryId) setDraft('');
    setBusy(true);
    try {
      const result = await request(before, message);
      phrases.autoSave(
        (result.correction?.phrases ?? []).slice(0, 2).map((item) => ({
          term: item.phrase,
          definition: item.meaning,
          context: result.correction?.natural,
        })),
      );
      setSession((current) =>
        current
          ? {
              ...current,
              messages: [
                ...current.messages.map((item) =>
                  item.id === id
                    ? {
                        ...item,
                        correction: result.correction,
                        used: result.used,
                        failed: undefined,
                      }
                    : item,
                ),
                { id: newId(), role: 'ai', text: result.reply, translation: result.replyTranslation },
              ],
            }
          : current,
      );
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      const code = error instanceof PracticeError ? error.code : 'failed';
      setSession((current) =>
        current
          ? {
              ...current,
              messages: current.messages.map((item) => (item.id === id ? { ...item, failed: code } : item)),
            }
          : current,
      );
    } finally {
      setBusy(false);
      input.current?.focus({ preventScroll: true });
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void send(draft);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void send(draft);
    }
  };

  // Grow the box with the text, up to a few lines.
  useEffect(() => {
    const element = input.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, 160)}px`;
  }, [draft]);

  const callHistory = useCallback(
    () =>
      sessionRef.current.messages
        .filter((item) => !item.failed)
        .slice(-HISTORY_TURNS)
        .map((item) => ({ role: item.role, text: item.text })),
    [],
  );

  const askVoice = useCallback(
    (history: { role: 'user' | 'ai'; text: string }[], message: string, signal: AbortSignal, audio?: string, callStyle?: 'screen' | 'walk') =>
      sendPractice(
        {
          language: session.language,
          ui,
          level: session.level,
          target: session.target ?? defaultTarget(session.level),
          topic: session.topic,
          bookTitle: session.book?.title,
          bookDescription: session.book?.description,
          history,
          message,
          mode: 'voice',
          audio,
          callStyle,
          focus: session.focus,
          practising: practisingRef.current,
        },
        signal,
      ),
    [session.language, session.level, session.target, session.topic, session.book, session.focus, ui],
  );

  const addVoiceTurn = useCallback(
    (said: string, reply: string, better: string, translation?: string, extra?: { phrase?: PracticePhrase; used?: string[] }) => {
      if (extra?.phrase) phrases.autoSave([{ term: extra.phrase.phrase, definition: extra.phrase.meaning, context: better }]);
      setSession((current) =>
        current
          ? {
              ...current,
              messages: [
                ...current.messages,
                {
                  id: newId(),
                  role: 'user',
                  text: said,
                  voice: true,
                  used: extra?.used,
                  correction: better
                    ? {
                        ok: false,
                        corrected: said,
                        natural: better,
                        phrases: extra?.phrase ? [extra.phrase] : undefined,
                        mistakes: [],
                        note: '',
                      }
                    : undefined,
                },
                { id: newId(), role: 'ai', text: reply, voice: true, translation },
              ],
            }
          : current,
      );
    },
    [setSession, phrases],
  );

  const lastAi = [...session.messages].reverse().find((item) => item.role === 'ai');
  const lastAiLine = lastAi?.text ?? null;

  const restart = () => {
    aborter.current?.abort();
    setSession(null);
  };

  const tooLong = draft.length > PRACTICE_MAX_MESSAGE;
  const mistakesTotal = session.messages.reduce((sum, item) => sum + (item.correction?.mistakes.length ?? 0), 0);
  const userCount = session.messages.filter((item) => item.role === 'user' && item.correction).length;

  return (
    <Container className="max-w-3xl py-4 sm:py-8">
      <div className="practice-shell">
        {calling ? (
          <CallPanel
            language={session.language}
            title={topicLabel}
            firstLine={lastAiLine}
            firstTranslation={lastAi?.translation}
            getHistory={callHistory}
            ask={askVoice}
            onTurn={addVoiceTurn}
            onClose={() => {
              setCalling(false);
              // After a call: a review of what was said in it.
              makeReview('call', sessionRef.current.messages.slice(callStart.current));
            }}
            target={session.target ?? defaultTarget(session.level)}
            onTarget={(target) => setSession((current) => (current ? { ...current, target } : current))}
          />
        ) : null}
        {review ? (
          <ReviewSheet
            review={review}
            onClose={() => setReview(null)}
            onRetry={() => reviewSource.current && makeReview(reviewSource.current.source, reviewSource.current.turns.map((turn) => ({ id: newId(), ...turn })))}
          />
        ) : null}
        <header className="practice-head">
          <div className="min-w-0">
            <p className="truncate text-[0.9375rem] font-semibold text-ink">{topicLabel}</p>
            <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted">
              <span className="pill">{session.language === 'en' ? 'English' : 'Suomi'}</span>
              <span className="pill">{session.level}</span>
              {session.focus ? <span className="pill pill-accent">{t(`coach.types.${session.focus}`)}</span> : null}
              <label className="practice-target" title={t('practice.setup.target')}>
                <span aria-hidden>→</span>
                <select
                  value={session.target ?? defaultTarget(session.level)}
                  onChange={(event) => setSession((current) => (current ? { ...current, target: event.target.value as SuggestLevel } : current))}
                  aria-label={t('practice.setup.target')}
                >
                  {SUGGEST_LEVELS.map((target) => (
                    <option key={target} value={target}>
                      {target}
                    </option>
                  ))}
                </select>
              </label>
              {userCount ? (
                <span className="ml-1 hidden sm:inline">
                  {t('practice.chat.stats', {
                    count: userCount,
                    mistakes: mistakesTotal,
                  })}
                </span>
              ) : null}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {userCount >= 3 && !confirmNew ? (
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={() => makeReview('chat', session.messages)}
                disabled={busy || review?.state === 'loading'}
                title={t('coach.report.make')}
              >
                <ClipboardCheck className="h-4 w-4" aria-hidden />
                <span className="max-sm:sr-only">{t('coach.report.short')}</span>
              </button>
            ) : null}
            {callable && !confirmNew ? (
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => {
                  if (dictation.listening) dictation.cancel();
                  // Inside the tap: lets phones (iOS) play the partner's voice later.
                  unlockSpeech();
                  unlockServerVoice();
                  callStart.current = session.messages.length;
                  setCalling(true);
                }}
                disabled={busy || !session.messages.length}
              >
                <Phone className="h-4 w-4" aria-hidden />
                <span className="max-sm:sr-only">{t('practice.call.start')}</span>
              </button>
            ) : null}
            {confirmNew ? (
              <div className="flex shrink-0 items-center gap-1.5">
                <span className="hidden text-xs text-muted sm:inline">{t('practice.chat.confirmNew')}</span>
                <button type="button" className="btn btn-sm btn-primary" onClick={restart}>
                  {t('practice.chat.newChat')}
                </button>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirmNew(false)}>
                  {t('practice.chat.cancel')}
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn btn-sm btn-secondary shrink-0"
                onClick={() => (session.messages.some((item) => item.role === 'user') ? setConfirmNew(true) : restart())}
              >
                <SquarePen className="h-4 w-4" aria-hidden />
                <span className="max-sm:sr-only">{t('practice.chat.newChat')}</span>
              </button>
            )}
          </div>
        </header>

        <div ref={scroller} className="practice-scroll" data-lenis-prevent aria-live="polite">
          {session.messages.map((item) =>
            item.role === 'ai' ? (
              <AiLine key={item.id} text={item.text} language={session.language} translation={item.translation} />
            ) : (
              <div key={item.id} className="practice-turn">
                <div className={cn('practice-bubble practice-bubble--user', item.failed && 'opacity-60')}>
                  {item.voice ? (
                    <Mic className="mr-1.5 inline h-3.5 w-3.5 -translate-y-px opacity-70" aria-label={t('practice.call.spoken')} />
                  ) : null}
                  {item.text}
                </div>
                {item.used?.length ? <UsedPhrases phrases={item.used} /> : null}
                {item.correction ? (
                  <CorrectionCard
                    original={item.text}
                    correction={item.correction}
                    upperLevel={session.target ?? defaultTarget(session.level)}
                    language={session.language}
                    tipOnly={item.voice}
                    saveable
                  />
                ) : null}
                {item.failed ? (
                  <p className="practice-error">
                    {t(`practice.errors.${item.failed}`)}
                    {item.failed !== 'subscription_required' && item.failed !== 'daily_limit' ? (
                      <button
                        type="button"
                        className="text-link ml-2 inline-flex items-center gap-1"
                        onClick={() => void send(item.text, item.id)}
                        disabled={busy}
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                        {t('practice.errors.retry')}
                      </button>
                    ) : null}
                  </p>
                ) : null}
              </div>
            ),
          )}
          {busy ? (
            <div className="practice-bubble practice-bubble--ai practice-typing" aria-label={t('practice.chat.thinking')}>
              <span />
              <span />
              <span />
            </div>
          ) : null}
          {openError ? (
            <p className="practice-error self-start">
              {t(`practice.errors.${openError}`)}
              <button
                type="button"
                className="text-link ml-2 inline-flex items-center gap-1"
                onClick={() => void open({ cancelled: false })}
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                {t('practice.errors.retry')}
              </button>
            </p>
          ) : null}
        </div>

        <form className="practice-composer" onSubmit={submit}>
          <label htmlFor="practice-input" className="sr-only">
            {t('practice.chat.send')}
          </label>
          <textarea
            id="practice-input"
            ref={input}
            rows={1}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder={t(session.language === 'en' ? 'practice.chat.placeholderEn' : 'practice.chat.placeholderFi')}
            className="practice-input"
            lang={session.language}
            spellCheck={false}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="sentences"
            data-lenis-prevent
          />
          {dictation.supported ? (
            <button
              type="button"
              className={cn('practice-mic focus-ring', dictation.listening && 'is-listening')}
              onClick={toggleMic}
              disabled={busy && !dictation.listening}
              aria-pressed={dictation.listening}
              aria-label={t(dictation.listening ? 'practice.chat.micStop' : 'practice.chat.mic')}
              title={t(dictation.listening ? 'practice.chat.micStop' : 'practice.chat.mic')}
            >
              {dictation.listening ? <Square className="h-4 w-4 fill-current" aria-hidden /> : <Mic className="h-5 w-5" aria-hidden />}
            </button>
          ) : null}
          <button
            type="submit"
            className="practice-send focus-ring"
            disabled={busy || !draft.trim() || tooLong || !session.messages.length}
            aria-label={t('practice.chat.send')}
          >
            <ArrowUp className="h-5 w-5" aria-hidden />
          </button>
        </form>
        <p className={cn('practice-hint', tooLong || dictation.error ? 'text-danger' : dictation.listening ? 'text-ink' : 'max-sm:hidden')}>
          {tooLong
            ? t('practice.chat.tooLong', { max: PRACTICE_MAX_MESSAGE })
            : dictation.error
              ? t(`practice.chat.micErrors.${dictation.error}`)
              : dictation.listening
                ? t('practice.chat.listening')
                : t('practice.chat.hint')}
        </p>
      </div>
    </Container>
  );
}

/** A partner message with read-aloud and translate-on-tap. */
function AiLine({ text, language, translation }: { text: string; language: BookLanguage; translation?: string }) {
  const line = useLineTranslation(text, language, translation);
  return (
    <div className="practice-ai-row">
      <div className="practice-bubble practice-bubble--ai">
        {text}
        <TranslationText line={line} />
      </div>
      <div className="practice-line-tools">
        <SpeakButton text={text} className="practice-speak" language={language} />
        <TranslateButton line={line} className="practice-speak" />
      </div>
    </div>
  );
}

type Review = { state: 'loading' } | { state: 'done'; report: PracticeReport; saved: boolean } | { state: 'error'; code: PracticeErrorCode };

/** The conversation review, over the chat. */
function ReviewSheet({ review, onClose, onRetry }: { review: Review; onClose: () => void; onRetry: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="coach-sheet" role="dialog" aria-modal="true" aria-label={t('coach.report.title')}>
      <header className="practice-head">
        <div className="min-w-0">
          <p className="practice-label !text-accent">{t('coach.report.title')}</p>
          {review.state === 'done' && review.report.title ? (
            <p className="truncate text-[0.9375rem] font-semibold text-ink">{review.report.title}</p>
          ) : null}
        </div>
        <button type="button" className="icon-btn icon-btn-sm shrink-0" onClick={onClose} aria-label={t('coach.test.close')}>
          <X className="h-4 w-4" aria-hidden />
        </button>
      </header>
      <div className="coach-sheet-body" data-lenis-prevent>
        {review.state === 'loading' ? (
          <p className="flex items-center gap-2 text-muted">
            <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden />
            {t('coach.report.loading')}
          </p>
        ) : review.state === 'error' ? (
          <p className="practice-error">
            {t(`practice.errors.${review.code}`)}
            <button type="button" className="text-link ml-2 inline-flex items-center gap-1" onClick={onRetry}>
              <RotateCcw className="h-3.5 w-3.5" aria-hidden />
              {t('practice.errors.retry')}
            </button>
          </p>
        ) : (
          <>
            <ReportView report={review.report} />
            <p className="mt-5 text-xs text-faint">
              {review.saved ? (
                <Link className="text-link" to="/coach/reports">
                  {t('coach.report.savedLink')}
                </Link>
              ) : (
                t('coach.report.notSaved')
              )}
            </p>
          </>
        )}
      </div>
    </div>
  );
}

/** "You used a phrase you are learning": the point of the phrase loop, so it gets a moment. */
export function UsedPhrases({ phrases }: { phrases: string[] }) {
  const { t } = useTranslation();
  return (
    <p className="practice-used">
      <Check className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span>{t('practice.used', { phrases: phrases.map((item) => `«${item}»`).join(', ') })}</span>
    </p>
  );
}
