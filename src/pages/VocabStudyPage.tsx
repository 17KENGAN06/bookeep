import { useEffect, useMemo, useState, type ComponentType } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Info, Shuffle, Star } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Container } from '@/components/common/Container';
import { DocumentTitle } from '@/components/common/DocumentTitle';
import { ErrorState } from '@/components/common/ErrorState';
import { Skeleton } from '@/components/common/Skeleton';
import { planDayCards } from '@/components/vocab/MonthPlan';
import { NotReady } from '@/components/vocab/NotReady';
import { shuffle, type Direction, type GameProps } from '@/components/vocab/kit';
import { modeInfo } from '@/components/vocab/modes';
import { Flashcards } from '@/components/vocab/games/Flashcards';
import { GapGame, gapFor } from '@/components/vocab/games/Gap';
import { Learn } from '@/components/vocab/games/Learn';
import { Listen } from '@/components/vocab/games/Listen';
import { Match } from '@/components/vocab/games/Match';
import { Review } from '@/components/vocab/games/Review';
import { Scramble, scrambleFits } from '@/components/vocab/games/Scramble';
import { Test } from '@/components/vocab/games/Test';
import { TrueFalse } from '@/components/vocab/games/TrueFalse';
import { Write } from '@/components/vocab/games/Write';
import { cardsInSets, splitCards, useVocab } from '@/hooks/useVocab';
import { dayKey, dayLabel, isDayKey } from '@/utils/vocabDays';
import { lastOpenDay, planDayKey } from '@/utils/vocabPlan';
import type { StudyMode } from '@/types/vocab';
import { cn } from '@/utils/cn';

const GAMES: Record<StudyMode, ComponentType<GameProps>> = {
  flashcards: Flashcards,
  learn: Learn,
  test: Test,
  write: Write,
  match: Match,
  review: Review,
  gap: GapGame,
  listen: Listen,
  scramble: Scramble,
  truefalse: TrueFalse,
};

const DIRECTION_KEY = 'bookeep_vocab_direction';
const ROUND_KEY = 'bookeep_vocab_round';
/** Words in one round of a long game, unless the reader asks for all of them. */
const ROUND_SIZES = [10, 20, 0] as const;

function readRoundSize(): number {
  try {
    const value = Number(localStorage.getItem(ROUND_KEY) ?? 10);
    return (ROUND_SIZES as readonly number[]).includes(value) ? value : 10;
  } catch {
    return 10;
  }
}

function readDirection(): Direction {
  try {
    return localStorage.getItem(DIRECTION_KEY) === 'definition' ? 'definition' : 'term';
  } catch {
    return 'term';
  }
}

/**
 * One game for one set or for the words of one day (/vocabulary/day/:day/:mode),
 * or the daily review over every set (/vocabulary/review). Only the review moves words along
 * 3 → 7 → 30 days; the games are free practice and never change it.
 */
export function VocabStudyPage() {
  const { t, i18n } = useTranslation();
  const params = useParams();
  const day = isDayKey(params.day) ? params.day : null;
  // /vocabulary/plan/:planId/:planDay/:mode plays one day of a month plan.
  const planDay = params.planId ? Number(params.planDay) || 0 : 0;
  const allSets = !params.setId && !day && !params.planId;
  const setId = params.setId ?? '';
  const info = modeInfo(allSets ? 'review' : params.mode);
  const vocab = useVocab();
  const [direction, setDirection] = useState<Direction>(readDirection);
  const [starredOnly, setStarredOnly] = useState(false);
  const [round, setRound] = useState(0);
  const [roundSize, setRoundSize] = useState(readRoundSize);
  const set = vocab.sets.find((item) => item.id === setId);
  const plan = params.planId ? vocab.plans.find((item) => item.id === params.planId) : undefined;
  const { deliver } = vocab;
  // Opened straight from a link: today's plan words may not be cards yet.
  useEffect(() => {
    if (plan) void deliver(plan.id).catch(() => undefined);
  }, [plan, deliver]);
  // /vocabulary/review?folder=… reviews one folder's sets.
  const [search] = useSearchParams();
  const folder = allSets ? vocab.folders.find((item) => item.id === search.get('folder')) : undefined;
  const reviewPlan = allSets ? vocab.plans.find((item) => item.id === search.get('plan')) : undefined;
  const planScope = allSets && (search.get('scope') === 'plan' || Boolean(reviewPlan));
  const setCards = useMemo(() => {
    if (params.planId) return plan && planDay <= lastOpenDay(plan) ? planDayCards(plan, planDay, vocab.cards) : [];
    const parts = splitCards(vocab);
    // A day of words from books (plan words have their own days in the plan).
    if (day) return parts.book.filter((card) => dayKey(card.created_at) === day);
    if (!allSets) return cardsInSets(vocab, [setId]);
    // /vocabulary/review: words from books. ?scope=plan: words of all plans; ?plan=…: one plan.
    if (reviewPlan) return vocab.cards.filter((card) => card.set_id === reviewPlan.set_id);
    if (planScope) return parts.plan;
    if (!folder) return parts.book;
    return cardsInSets(vocab, vocab.sets.filter((item) => item.folder_id === folder.id).map((item) => item.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allSets, day, folder, vocab.cards, vocab.links, vocab.sets, vocab.plans, setId, plan, planDay, planScope, reviewPlan]);
  const hasStarred = setCards.some((card) => card.starred);
  const cards = useMemo(
    () => (starredOnly && hasStarred ? setCards.filter((card) => card.starred) : setCards),
    [setCards, starredOnly, hasStarred],
  );
  // Long games play a short round (10 words by default) taken from the words the game can use.
  const playable = useMemo(() => {
    if (info?.mode === 'gap') return cards.filter((card) => gapFor(card));
    if (info?.mode === 'scramble') return cards.filter(scrambleFits);
    return cards;
  }, [cards, info?.mode]);
  const limited = Boolean(info?.rounds && roundSize && playable.length > roundSize);
  // The game gets the cards as they were when it started; later edits (stars, reviews) don't reshuffle it.
  const frozen = useMemo(
    () =>
      limited
        ? shuffle(playable).slice(0, roundSize)
        : info?.mode === 'gap' || info?.mode === 'scramble'
          ? playable
          : cards,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [round, starredOnly, vocab.status, setId, day, folder?.id, roundSize, info?.mode, plan?.id, planDay, setCards.length, planScope, reviewPlan?.id],
  );

  const gameKey = `${info?.mode}-${round}`;

  const backTo = params.planId
    ? `/vocabulary?tab=plan&plan=${params.planId}`
    : day
    ? `/vocabulary?day=${day}`
    : allSets
      ? reviewPlan
        ? `/vocabulary?tab=plan&plan=${reviewPlan.id}`
        : planScope
          ? '/vocabulary?tab=plan'
          : '/vocabulary?tab=review'
      : `/vocabulary/sets/${setId}`;
  const dayWords = { today: t('vocab.days.today'), yesterday: t('vocab.days.yesterday') };
  const dayTitle = day
    ? dayLabel(day, i18n.resolvedLanguage ?? 'en', dayWords)
    : plan && planDay
      ? `${t('vocab.plan.setTitle')} · ${dayLabel(planDayKey(plan, planDay), i18n.resolvedLanguage ?? 'en', dayWords)}`
      : '';
  // A day's words can't be "reviewed" here: the review lives on its own page.
  if ((day || params.planId) && info?.mode === 'review') return <Navigate to="/vocabulary/review" replace />;

  if (vocab.authLoading) return <div className="min-h-[40vh]" />;
  if (!vocab.signedIn) return <Navigate to="/login?next=/vocabulary" replace />;
  if (!info) return <Navigate to={backTo} replace />;
  if (vocab.status === 'not_ready') return <Container className="py-16"><NotReady /></Container>;
  if (vocab.status === 'error') return <Container className="py-16"><ErrorState onRetry={vocab.reload} /></Container>;
  if (vocab.status !== 'ready') {
    return (
      <Container className="max-w-3xl py-12">
        <Skeleton className="h-80 rounded-card" />
      </Container>
    );
  }
  if (params.planId && !plan) return <Navigate to="/vocabulary?tab=plan" replace />;
  if (!allSets && !day && !params.planId && !set) return <Navigate to="/vocabulary" replace />;

  const Game = GAMES[info.mode];
  const title = t(`vocab.modes.${info.mode}.name`);
  // Gap and scramble explain themselves when no word fits; the rest need a few cards.
  const enough = info.mode === 'gap' || info.mode === 'scramble' ? cards.length >= info.minCards : frozen.length >= info.minCards;
  const changeRoundSize = (value: number) => {
    setRoundSize(value);
    setRound((value) => value + 1);
    try {
      localStorage.setItem(ROUND_KEY, String(value));
    } catch {
      // ignore
    }
  };
  const changeDirection = (value: Direction) => {
    setDirection(value);
    setRound((value) => value + 1);
    try {
      localStorage.setItem(DIRECTION_KEY, value);
    } catch {
      // ignore
    }
  };

  return (
    <>
      <DocumentTitle title={`${title} · ${t('vocab.title')}`} noindex />
      <Container className="max-w-3xl pt-6 pb-16 sm:pt-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link to={backTo} className="text-link inline-flex min-w-0 items-center gap-1.5 text-sm">
            <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden />
            <span className="truncate">{day || params.planId ? dayTitle : allSets ? (planScope ? t('vocab.split.planReview') : (folder?.title ?? t('vocab.title'))) : set?.title}</span>
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            {hasStarred ? (
              <button
                type="button"
                className={cn('btn btn-ghost btn-sm', starredOnly && 'text-accent')}
                aria-pressed={starredOnly}
                onClick={() => {
                  setStarredOnly((value) => !value);
                  setRound((value) => value + 1);
                }}
              >
                <Star className="h-4 w-4" fill={starredOnly ? 'currentColor' : 'none'} aria-hidden />
                {t('vocab.starred')}
              </button>
            ) : null}
            {info.directional ? (
              <div className="seg" role="radiogroup" aria-label={t('vocab.direction.label')}>
                <button type="button" role="radio" aria-checked={direction === 'term'} className="seg-item !px-3 text-xs" onClick={() => changeDirection('term')}>
                  {t('vocab.direction.term')}
                </button>
                <button type="button" role="radio" aria-checked={direction === 'definition'} className="seg-item !px-3 text-xs" onClick={() => changeDirection('definition')}>
                  {t('vocab.direction.definition')}
                </button>
              </div>
            ) : null}
          </div>
        </div>

        <div className="mt-6 mb-6 flex items-center gap-3">
          <span className="icon-tile icon-tile-sm text-accent">
            <info.icon aria-hidden />
          </span>
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-semibold tracking-tight text-ink">{title}</h1>
            <p className="text-sm text-muted">{t(`vocab.modes.${info.mode}.text`)}</p>
          </div>
        </div>

        <p className="vocab-howto mb-5">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden />
          <span>{t(`vocab.howto.${info.mode}`)}</span>
        </p>

        {info.rounds && playable.length > ROUND_SIZES[0] ? (
          <div className="mb-6 flex flex-wrap items-center gap-2 text-sm text-muted">
            <span>{t('vocab.round.label')}</span>
            <div className="seg" role="radiogroup" aria-label={t('vocab.round.label')}>
              {ROUND_SIZES.filter((size) => !size || size < playable.length).map((size) => (
                <button
                  key={size}
                  type="button"
                  role="radio"
                  aria-checked={roundSize === size}
                  className="seg-item !px-3 text-xs"
                  onClick={() => changeRoundSize(size)}
                >
                  {size ? size : t('vocab.round.all', { count: playable.length })}
                </button>
              ))}
            </div>
            {limited ? (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRound((value) => value + 1)}>
                <Shuffle className="h-4 w-4" aria-hidden />
                {t('vocab.round.other')}
              </button>
            ) : null}
          </div>
        ) : null}

        {enough ? (
          <Game key={gameKey} cards={frozen} pool={vocab.cards} direction={direction} setKey={params.planId ? `plan-${params.planId}-${planDay}` : day ? `day-${day}` : allSets ? (planScope ? `plan-review-${reviewPlan?.id ?? 'all'}` : 'all') : setId} />
        ) : (
          <p className="vocab-empty-note">{t('vocab.modes.needCards', { count: info.minCards })}</p>
        )}
      </Container>
    </>
  );
}
