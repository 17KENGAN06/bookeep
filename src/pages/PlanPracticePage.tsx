import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Eye, Flame, Languages, Loader2, Puzzle, RotateCcw, Sparkles, SpellCheck, TextCursorInput, ThumbsDown, ThumbsUp, Trophy } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Container } from '@/components/common/Container';
import { DocumentTitle } from '@/components/common/DocumentTitle';
import { ErrorState } from '@/components/common/ErrorState';
import { Skeleton } from '@/components/common/Skeleton';
import { NotReady } from '@/components/vocab/NotReady';
import { GameProgress, OptionButton, SpeakButton, TypeAnswer, shuffle, useKeys } from '@/components/vocab/kit';
import { useVocab } from '@/hooks/useVocab';
import { PlanTranslateError } from '@/services/vocabPlan';
import type { PlanSentence, VocabPlan } from '@/types/vocab';
import { cn } from '@/utils/cn';
import { dayLabel } from '@/utils/vocabDays';
import { lastOpenDay, planDayKey, wordIndexesFor } from '@/utils/vocabPlan';

/**
 * Sentence practice for one day of a word plan: every word of the day in several short sentences,
 * in a row of small exercises. Wrong answers come back at the end until they are right.
 * Free practice: it doesn't move the 3 → 7 → 30 review.
 */

export const PRACTICE_KINDS = ['mix', 'pick', 'meaning', 'build', 'type', 'check'] as const;
export type PracticeKind = (typeof PRACTICE_KINDS)[number];

type Word = { key: string; term: string; definition: string; sentences: PlanSentence[] };

type Step =
  | { kind: 'intro'; word: Word }
  | { kind: 'pick'; word: Word; s: PlanSentence; options: string[] }
  | { kind: 'meaning'; word: Word; s: PlanSentence; options: string[] }
  | { kind: 'build'; word: Word; s: PlanSentence; tokens: string[] }
  | { kind: 'type'; word: Word; s: PlanSentence }
  | { kind: 'check'; word: Word; s: PlanSentence; shown: string; correct: boolean };

type Placed = { step: Step; id: number; retry: number };

const MAX_BUILD_TOKENS = 11;

function tokensOf(text: string) {
  return text.split(/\s+/).filter(Boolean);
}

function pickOptions(right: string, others: string[], count = 4) {
  const seen = new Set([right.trim().toLowerCase()]);
  const wrong: string[] = [];
  for (const item of shuffle(others)) {
    const key = item.trim().toLowerCase();
    if (!item || seen.has(key)) continue;
    seen.add(key);
    wrong.push(item);
    if (wrong.length >= count - 1) break;
  }
  return shuffle([right, ...wrong]);
}

/** The steps for one kind (or the mix of all), over the words that have sentences. */
function buildSteps(words: Word[], kind: PracticeKind): Step[] {
  const usable = words.filter((word) => word.sentences.length);
  const terms = usable.map((word) => word.term);
  const translations = usable.flatMap((word) => word.sentences.map((s) => s.translation));
  const nth = (word: Word, i: number) => word.sentences[i % word.sentences.length];
  const shortest = (word: Word) => [...word.sentences].sort((a, b) => tokensOf(a.text).length - tokensOf(b.text).length)[0];

  const make = {
    pick: (word: Word, s = nth(word, 0)): Step => ({ kind: 'pick', word, s, options: pickOptions(word.term, terms) }),
    meaning: (word: Word, s = nth(word, 1)): Step => ({
      kind: 'meaning',
      word,
      s,
      options: pickOptions(s.translation, translations.filter((item) => item !== s.translation), 3),
    }),
    build: (word: Word, s = nth(word, 2)): Step | null => {
      const chosen = tokensOf(s.text).length <= MAX_BUILD_TOKENS ? s : shortest(word);
      const tokens = tokensOf(chosen.text);
      if (tokens.length < 3 || tokens.length > MAX_BUILD_TOKENS) return null;
      let order = shuffle(tokens);
      for (let i = 0; i < 4 && order.join(' ') === tokens.join(' '); i += 1) order = shuffle(tokens);
      return { kind: 'build', word, s: chosen, tokens: order };
    },
    type: (word: Word, s = nth(word, 2)): Step => ({ kind: 'type', word, s }),
    check: (word: Word, s = nth(word, 0)): Step => {
      const other = shuffle(usable.filter((item) => item.key !== word.key))[0];
      const correct = !other || Math.random() < 0.5;
      return { kind: 'check', word, s, correct, shown: correct ? s.text : s.text.replace(s.form, other.sentences[0]?.form ?? other.term) };
    },
  };

  if (kind === 'mix') {
    // Meet each word, then see it in sentences in ever harder ways.
    const stages: Step[][] = [
      shuffle(usable).map((word): Step => ({ kind: 'intro', word })),
      shuffle(usable).map((word) => make.pick(word)),
      shuffle(usable).map((word) => make.meaning(word)),
      shuffle(usable)
        .map((word) => make.build(word))
        .filter((step): step is Step => Boolean(step)),
      shuffle(usable).map((word) => make.type(word)),
    ];
    return stages.flat();
  }
  const steps = usable.flatMap((word) =>
    word.sentences.map((s, i) => {
      if (kind === 'build') return make.build(word, s);
      if (kind === 'pick') return make.pick(word, s);
      if (kind === 'meaning') return make.meaning(word, s);
      if (kind === 'type') return make.type(word, nth(word, i + 1));
      return make.check(word, s);
    }),
  );
  return shuffle(steps.filter((step): step is Step => Boolean(step)));
}

/** The sentence with its word replaced by a gap, or with the word lit up. */
function Sentence({ s, mode, filled, lang }: { s: PlanSentence; mode: 'gap' | 'mark' | 'plain'; filled?: string | null; lang: string }) {
  const at = s.text.indexOf(s.form);
  if (mode === 'plain' || at < 0) {
    return (
      <p className="sp-sentence" lang={lang}>
        {s.text}
      </p>
    );
  }
  return (
    <p className="sp-sentence" lang={lang}>
      {s.text.slice(0, at)}
      {mode === 'gap' ? (
        <span className={cn('sp-gap', filled && 'is-filled')}>{filled ?? '\u00a0'.repeat(Math.max(4, s.form.length))}</span>
      ) : (
        <mark className="sp-mark">{s.form}</mark>
      )}
      {s.text.slice(at + s.form.length)}
    </p>
  );
}

function Feedback({ right, children }: { right: boolean; children?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className={cn('vocab-feedback', right ? 'is-right' : 'is-wrong')} aria-live="polite">
      <p className="font-semibold">{right ? t('vocab.game.correct') : t('vocab.game.wrong')}</p>
      {children ? <div className="mt-1 text-sm">{children}</div> : null}
    </div>
  );
}

function NextButton({ onNext }: { onNext: () => void }) {
  const { t } = useTranslation();
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <button ref={ref} type="button" className="btn btn-primary" onClick={onNext}>
      {t('vocab.game.next')}
    </button>
  );
}

/** One exercise. `onAnswer` reports right/wrong once; `onNext` moves on. */
function StepView({ step, lang, onAnswer, onNext }: { step: Step; lang: string; onAnswer: (right: boolean) => void; onNext: () => void }) {
  const { t } = useTranslation();
  const [chosen, setChosen] = useState<string | null>(null);
  const [placed, setPlaced] = useState<number[]>([]);
  const [verdict, setVerdict] = useState<boolean | null>(null);
  const [showTranslation, setShowTranslation] = useState(false);

  const answer = (right: boolean) => {
    if (verdict !== null) return;
    setVerdict(right);
    onAnswer(right);
  };

  useKeys((event) => {
    if (verdict !== null) return;
    if ((step.kind === 'pick' || step.kind === 'meaning') && /^[1-4]$/.test(event.key)) {
      const option = step.options[Number(event.key) - 1];
      if (option) {
        setChosen(option);
        answer(option === (step.kind === 'pick' ? step.word.term : step.s.translation));
      }
    }
    if (step.kind === 'check' && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) answer((event.key === 'ArrowRight') === step.correct);
  });

  const speakLine = 's' in step ? <SpeakButton text={step.s.text} language={lang as 'en' | 'fi'} className="shrink-0" /> : null;
  const translationLine =
    's' in step && step.s.translation ? (
      showTranslation || verdict !== null ? (
        <p className="mt-2 text-sm text-muted">{step.s.translation}</p>
      ) : (
        <button type="button" className="mt-2 inline-flex items-center gap-1.5 text-sm text-faint hover:text-ink" onClick={() => setShowTranslation(true)}>
          <Eye className="h-4 w-4" aria-hidden />
          {t('vocab.practice.showTranslation')}
        </button>
      )
    ) : null;

  if (step.kind === 'intro') {
    const s = step.word.sentences[0];
    return (
      <div className="space-y-5">
        <div className="sp-card text-center">
          <p className="text-xs font-bold tracking-[0.16em] text-muted uppercase">{t('vocab.practice.newWord')}</p>
          <div className="mt-3 flex items-center justify-center gap-2">
            <p className="font-display text-3xl font-semibold tracking-tight text-ink sm:text-4xl" lang={lang}>
              {step.word.term}
            </p>
            <SpeakButton text={step.word.term} language={lang as 'en' | 'fi'} />
          </div>
          <p className="mt-2 text-lg text-accent">{step.word.definition}</p>
          {s ? (
            <div className="mx-auto mt-5 max-w-lg border-t border-line pt-4">
              <div className="flex items-start justify-center gap-2">
                <Sentence s={s} mode="mark" lang={lang} />
                <SpeakButton text={s.text} language={lang as 'en' | 'fi'} className="shrink-0" />
              </div>
              <p className="mt-1 text-sm text-muted">{s.translation}</p>
            </div>
          ) : null}
        </div>
        <NextButton onNext={onNext} />
      </div>
    );
  }

  if (step.kind === 'pick' || step.kind === 'meaning') {
    const right = step.kind === 'pick' ? step.word.term : step.s.translation;
    return (
      <div className="space-y-5">
        <div className="sp-card">
          <div className="flex items-start gap-2">
            <Sentence s={step.s} mode={step.kind === 'pick' ? 'gap' : 'mark'} filled={step.kind === 'pick' && verdict !== null ? step.s.form : null} lang={lang} />
            {step.kind === 'meaning' || verdict !== null ? speakLine : null}
          </div>
          {step.kind === 'pick' ? translationLine : null}
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {step.options.map((option, i) => (
            <OptionButton
              key={option}
              text={option}
              index={i}
              disabled={verdict !== null}
              state={verdict === null ? 'idle' : option === right ? 'right' : option === chosen ? 'wrong' : 'dim'}
              onPick={() => {
                setChosen(option);
                answer(option === right);
              }}
            />
          ))}
        </div>
        {verdict !== null ? (
          <>
            <Feedback right={verdict}>
              {step.kind === 'pick' ? (
                <span>
                  <span className="font-semibold text-ink" lang={lang}>{step.s.form}</span> · {step.word.definition}
                </span>
              ) : null}
            </Feedback>
            <NextButton onNext={onNext} />
          </>
        ) : null}
      </div>
    );
  }

  if (step.kind === 'build') {
    const target = tokensOf(step.s.text);
    const built = placed.map((i) => step.tokens[i]);
    const full = placed.length === step.tokens.length;
    return (
      <div className="space-y-5">
        <div className="sp-card">
          <p className="text-sm text-muted">{step.s.translation}</p>
          <div className={cn('sp-build-line mt-3', verdict === true && 'is-right', verdict === false && 'is-wrong')} lang={lang}>
            {placed.length ? (
              placed.map((index) => (
                <button
                  key={index}
                  type="button"
                  className="sp-token is-placed"
                  disabled={verdict !== null}
                  onClick={() => setPlaced((list) => list.filter((item) => item !== index))}
                >
                  {step.tokens[index]}
                </button>
              ))
            ) : (
              <span className="text-sm text-faint">{t('vocab.practice.buildHint')}</span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2" lang={lang}>
          {step.tokens.map((token, index) => (
            <button
              key={index}
              type="button"
              className={cn('sp-token', placed.includes(index) && 'is-used')}
              disabled={placed.includes(index) || verdict !== null}
              onClick={() => setPlaced((list) => [...list, index])}
            >
              {token}
            </button>
          ))}
        </div>
        {verdict === null ? (
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary" disabled={!full} onClick={() => answer(built.join(' ') === target.join(' '))}>
              {t('vocab.game.check')}
            </button>
            <button type="button" className="btn btn-ghost" disabled={!placed.length} onClick={() => setPlaced([])}>
              <RotateCcw className="h-4 w-4" aria-hidden />
              {t('vocab.practice.reset')}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => answer(false)}>
              {t('vocab.game.dontKnow')}
            </button>
          </div>
        ) : (
          <>
            <Feedback right={verdict}>
              {!verdict ? (
                <span className="flex items-start gap-2">
                  <span className="font-semibold text-ink" lang={lang}>{step.s.text}</span>
                </span>
              ) : null}
            </Feedback>
            <div className="flex flex-wrap items-center gap-2">
              <NextButton onNext={onNext} />
              {speakLine}
            </div>
          </>
        )}
      </div>
    );
  }

  if (step.kind === 'type') {
    return (
      <div className="space-y-5">
        <div className="sp-card">
          <div className="flex items-start gap-2">
            <Sentence s={step.s} mode="gap" filled={verdict !== null ? step.s.form : null} lang={lang} />
            {verdict !== null ? speakLine : null}
          </div>
          <p className="mt-2 text-sm text-muted">
            {t('vocab.practice.typeHint', { word: step.word.definition })}
          </p>
          {translationLine}
        </div>
        <TypeAnswer
          expected={step.s.form}
          lang={lang}
          autoFocusKey={`${step.word.key}-${step.s.text}`}
          placeholder={t('vocab.practice.typePlaceholder')}
          onDone={(right) => {
            if (verdict === null) answer(right);
            onNext();
          }}
        />
      </div>
    );
  }

  // check: is the word in the right place?
  return (
    <div className="space-y-5">
      <div className="sp-card">
        <p className="mb-3 text-sm text-muted">{t('vocab.practice.checkQuestion')}</p>
        <div className="flex items-start gap-2">
          <p className="sp-sentence" lang={lang}>
            {step.shown}
          </p>
          {verdict !== null ? speakLine : null}
        </div>
      </div>
      {verdict === null ? (
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className="vocab-option justify-center" onClick={() => answer(!step.correct)}>
            <ThumbsDown className="h-4 w-4" aria-hidden />
            {t('vocab.practice.checkNo')}
          </button>
          <button type="button" className="vocab-option justify-center" onClick={() => answer(step.correct)}>
            <ThumbsUp className="h-4 w-4" aria-hidden />
            {t('vocab.practice.checkYes')}
          </button>
        </div>
      ) : (
        <>
          <Feedback right={verdict}>
            {!step.correct ? (
              <span>
                {t('vocab.practice.checkFixed')} <span className="font-semibold text-ink" lang={lang}>{step.s.text}</span>
              </span>
            ) : (
              <span>{step.s.translation}</span>
            )}
          </Feedback>
          <NextButton onNext={onNext} />
        </>
      )}
    </div>
  );
}

function Session({ words, kind, lang, backTo }: { words: Word[]; kind: PracticeKind; lang: string; backTo: string }) {
  const { t } = useTranslation();
  const [run, setRun] = useState(0);
  const [only, setOnly] = useState<string[] | null>(null);
  const initial = useMemo(() => {
    const pool = only ? words.filter((word) => only.includes(word.key)) : words;
    return buildSteps(pool, kind).map((step, id): Placed => ({ step, id, retry: 0 }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run]);
  const [queue, setQueue] = useState<Placed[]>(initial);
  const [at, setAt] = useState(0);
  const [stats, setStats] = useState({ right: 0, wrong: 0, combo: 0, best: 0 });
  const [missed, setMissed] = useState<string[]>([]);
  const nextId = useRef(10_000);

  useEffect(() => {
    setQueue(initial);
    setAt(0);
    setStats({ right: 0, wrong: 0, combo: 0, best: 0 });
    setMissed([]);
  }, [initial]);

  if (!initial.length) return <p className="vocab-empty-note">{t('vocab.practice.noSentences')}</p>;

  const current = queue[at];
  if (!current) {
    const total = stats.right + stats.wrong;
    const pct = total ? Math.round((stats.right / total) * 100) : 100;
    const missedWords = words.filter((word) => missed.includes(word.key));
    return (
      <div className="vocab-result animate-rise">
        <span className="icon-tile mx-auto text-accent">
          <Trophy aria-hidden />
        </span>
        <h2 className="mt-4 font-display text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
          {pct >= 90 ? t('vocab.practice.doneGreat') : pct >= 60 ? t('vocab.practice.doneGood') : t('vocab.practice.doneKeep')}
        </h2>
        <p className="mt-4 font-display text-5xl font-semibold tracking-tight text-accent tabular-nums">{pct}%</p>
        <p className="mt-3 text-sm text-muted">
          {t('vocab.practice.summary', { right: stats.right, total })} · {t('vocab.practice.bestCombo', { count: stats.best })}
        </p>
        {missedWords.length ? (
          <div className="mx-auto mt-6 max-w-md text-left">
            <p className="mb-2 text-xs font-bold tracking-[0.16em] text-muted uppercase">{t('vocab.game.toRepeat')}</p>
            <ul className="divide-y divide-line rounded-card border border-line bg-surface-2">
              {missedWords.map((word) => (
                <li key={word.key} className="flex items-baseline justify-between gap-3 px-4 py-2.5 text-sm">
                  <span className="font-semibold text-ink" lang={lang}>{word.term}</span>
                  <span className="text-right text-muted">{word.definition}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <div className="mt-8 flex flex-wrap justify-center gap-2">
          {missedWords.length ? (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setOnly(missedWords.map((word) => word.key));
                setRun((value) => value + 1);
              }}
            >
              {t('vocab.practice.onlyMistakes')}
            </button>
          ) : null}
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setOnly(null);
              setRun((value) => value + 1);
            }}
          >
            <RotateCcw className="h-4 w-4" aria-hidden />
            {t('vocab.game.again')}
          </button>
          <Link to={backTo} className="btn btn-ghost">
            {t('vocab.practice.backToPlan')}
          </Link>
        </div>
      </div>
    );
  }

  const answered = (right: boolean) => {
    setStats((value) => {
      const combo = right ? value.combo + 1 : 0;
      return { right: value.right + (right ? 1 : 0), wrong: value.wrong + (right ? 0 : 1), combo, best: Math.max(value.best, combo) };
    });
    if (!right) {
      setMissed((list) => (list.includes(current.step.word.key) ? list : [...list, current.step.word.key]));
      // The same exercise comes back later (twice at most), freshly shuffled.
      if (current.retry < 2) {
        const again = buildSteps([current.step.word], current.step.kind === 'intro' ? 'pick' : (current.step.kind as PracticeKind))[0] ?? current.step;
        const step = current.step.kind === 'pick' || current.step.kind === 'meaning' ? { ...current.step, options: shuffle(current.step.options) } : again;
        setQueue((list) => [...list, { step, id: nextId.current++, retry: current.retry + 1 }]);
      }
    }
  };

  return (
    <div>
      <div className="mb-6 flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <GameProgress value={at} total={queue.length} />
        </div>
        <span className={cn('sp-combo', stats.combo >= 3 && 'is-hot')} aria-label={t('vocab.practice.combo', { count: stats.combo })}>
          <Flame className="h-4 w-4" aria-hidden />
          <span className="tabular-nums">{stats.combo}</span>
        </span>
      </div>
      <StepView key={current.id} step={current.step} lang={lang} onAnswer={answered} onNext={() => setAt((value) => value + 1)} />
    </div>
  );
}

const KIND_ICONS: Record<PracticeKind, typeof Sparkles> = {
  mix: Sparkles,
  pick: TextCursorInput,
  meaning: Languages,
  build: Puzzle,
  type: SpellCheck,
  check: ThumbsUp,
};

export function PlanPracticePage() {
  const { t, i18n } = useTranslation();
  const params = useParams();
  const [search, setSearch] = useSearchParams();
  const kind = (PRACTICE_KINDS as readonly string[]).includes(search.get('kind') ?? '') ? (search.get('kind') as PracticeKind) : 'mix';
  const vocab = useVocab();
  const plan: VocabPlan | undefined = vocab.plans.find((item) => item.id === params.planId);
  const day = Number(params.planDay) || 0;
  const indexes = useMemo(() => (plan ? wordIndexesFor(plan, day) : []), [plan, day]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const { ensureSentences, deliver } = vocab;
  const missing = plan ? indexes.filter((index) => !plan.words[index]?.sentences?.length).length : 0;

  useEffect(() => {
    if (!plan || day < 1 || day > lastOpenDay(plan)) return;
    void deliver(plan.id).catch(() => undefined);
    if (!missing) return;
    let active = true;
    setLoading(true);
    setError('');
    ensureSentences(plan.id, indexes)
      .catch((failure: unknown) => {
        if (active) setError(failure instanceof PlanTranslateError ? `vocab.plan.errors.${failure.code}` : 'vocab.plan.errors.failed');
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan?.id, day, attempt]);

  const cardsById = useMemo(() => new Map(vocab.cards.map((card) => [card.id, card])), [vocab.cards]);
  const words = useMemo<Word[]>(() => {
    if (!plan) return [];
    return indexes.map((index) => {
      const word = plan.words[index];
      const card = word.card_id ? cardsById.get(word.card_id) : undefined;
      const sentences = word.sentences?.length
        ? word.sentences
        : word.example && word.example.toLowerCase().includes(word.term.toLowerCase())
          ? [{ text: word.example, form: word.example.slice(word.example.toLowerCase().indexOf(word.term.toLowerCase()), word.example.toLowerCase().indexOf(word.term.toLowerCase()) + word.term.length), translation: '' }]
          : [];
      return { key: `${index}`, term: card?.term ?? word.term, definition: card?.definition || word.definition, sentences };
    });
  }, [plan, indexes, cardsById]);

  const backTo = plan ? `/vocabulary?tab=plan&plan=${plan.id}` : '/vocabulary?tab=plan';
  if (vocab.authLoading) return <div className="min-h-[40vh]" />;
  if (!vocab.signedIn) return <Navigate to="/login?next=/vocabulary" replace />;
  if (vocab.status === 'not_ready') return <Container className="py-16"><NotReady /></Container>;
  if (vocab.status === 'error') return <Container className="py-16"><ErrorState onRetry={vocab.reload} /></Container>;
  if (vocab.status !== 'ready') {
    return (
      <Container className="max-w-3xl py-12">
        <Skeleton className="h-80 rounded-card" />
      </Container>
    );
  }
  if (!plan || day < 1 || day > lastOpenDay(plan) || !indexes.length) return <Navigate to={backTo} replace />;

  const locale = i18n.resolvedLanguage ?? 'en';
  const title = t(`vocab.practice.kinds.${kind}.name`);
  const ready = !loading && !missing;

  return (
    <>
      <DocumentTitle title={`${title} · ${t('vocab.title')}`} noindex />
      <Container className="max-w-3xl pt-6 pb-16 sm:pt-10">
        <Link to={backTo} className="text-link inline-flex min-w-0 items-center gap-1.5 text-sm">
          <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden />
          <span className="truncate">
            {t('vocab.plan.setTitle')} · {dayLabel(planDayKey(plan, day), locale, { today: t('vocab.days.today'), yesterday: t('vocab.days.yesterday') })}
          </span>
        </Link>

        <div className="mt-6 mb-4">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-ink">{title}</h1>
          <p className="mt-1 text-sm text-muted">{t(`vocab.practice.kinds.${kind}.text`)}</p>
        </div>

        <div className="mb-6 flex flex-wrap gap-2" role="tablist" aria-label={t('vocab.practice.title')}>
          {PRACTICE_KINDS.map((item) => {
            const Icon = KIND_ICONS[item];
            return (
              <button
                key={item}
                type="button"
                role="tab"
                aria-selected={kind === item}
                className={cn('vocab-folder-chip !min-h-9 !text-[0.8125rem]', kind === item && 'is-active')}
                onClick={() => setSearch(item === 'mix' ? {} : { kind: item }, { replace: true })}
              >
                <Icon className="h-4 w-4" aria-hidden />
                {t(`vocab.practice.kinds.${item}.name`)}
              </button>
            );
          })}
        </div>

        {error && !ready ? (
          <div className="vocab-empty-note">
            <p>{t(error)}</p>
            <button type="button" className="btn btn-primary btn-sm mt-4" onClick={() => setAttempt((value) => value + 1)}>
              <RotateCcw className="h-4 w-4" aria-hidden />
              {t('vocab.practice.retry')}
            </button>
          </div>
        ) : !ready ? (
          <div className="vocab-empty-note flex items-center justify-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            {t('vocab.practice.preparing')}
          </div>
        ) : (
          <Session key={kind} words={words} kind={kind} lang={plan.language} backTo={backTo} />
        )}
      </Container>
    </>
  );
}

