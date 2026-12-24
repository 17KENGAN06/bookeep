import { vocabActions } from '@/hooks/useVocab';
import { useEffect, useState } from 'react';
import { Check, Timer, Trophy, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { GameResult, backOf, readBest, saveBest, useKeys, type GameProps } from '@/components/vocab/kit';
import type { VocabCard } from '@/types/vocab';
import { cn } from '@/utils/cn';

const ROUND_SECONDS = 60;

type Pair = { card: VocabCard; shown: string; truth: boolean };

function nextPair(cards: VocabCard[], last?: VocabCard): Pair {
  let card = cards[Math.floor(Math.random() * cards.length)];
  if (cards.length > 1 && card.id === last?.id) card = cards[(cards.indexOf(card) + 1) % cards.length];
  const truth = Math.random() < 0.5;
  if (truth) return { card, shown: backOf(card), truth };
  const others = cards.filter((item) => backOf(item) && backOf(item) !== backOf(card));
  if (!others.length) return { card, shown: backOf(card), truth: true };
  return { card, shown: backOf(others[Math.floor(Math.random() * others.length)]), truth };
}

/** True or false: as many right calls as possible in 60 seconds. */
export function TrueFalse({ cards, setKey }: GameProps) {
  const { t } = useTranslation();
  const bestKey = `bookeep_vocab_tf_best:${setKey}`;
  const [running, setRunning] = useState(false);
  const [left, setLeft] = useState(ROUND_SECONDS);
  const [pair, setPair] = useState<Pair>(() => nextPair(cards));
  const [score, setScore] = useState(0);
  const [answered, setAnswered] = useState(0);
  const [streak, setStreak] = useState(0);
  const [flash, setFlash] = useState<'right' | 'wrong' | null>(null);
  const [mistakes, setMistakes] = useState<VocabCard[]>([]);
  const [best, setBest] = useState(() => readBest(bestKey));
  const over = running && left <= 0;

  useEffect(() => {
    if (!running || over) return;
    const id = window.setInterval(() => setLeft((value) => value - 1), 1000);
    return () => window.clearInterval(id);
  }, [running, over]);

  useEffect(() => {
    if (!over) return;
    if (score > (best ?? 0)) {
      saveBest(bestKey, score);
      setBest(score);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [over]);

  const call = (says: boolean) => {
    if (!running || over) return;
    const right = says === pair.truth;
    vocabActions.practice(pair.card.id, right);
    setAnswered((value) => value + 1);
    setScore((value) => value + (right ? 1 : 0));
    setStreak((value) => (right ? value + 1 : 0));
    if (!right) setMistakes((list) => (list.some((item) => item.id === pair.card.id) ? list : [...list, pair.card]));
    setFlash(right ? 'right' : 'wrong');
    window.setTimeout(() => setFlash(null), 250);
    setPair(nextPair(cards, pair.card));
  };

  const start = () => {
    setScore(0);
    setAnswered(0);
    setStreak(0);
    setMistakes([]);
    setLeft(ROUND_SECONDS);
    setPair(nextPair(cards));
    setRunning(true);
  };

  useKeys((event) => {
    if (!running) {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        start();
      }
      return;
    }
    if (event.key === 'ArrowLeft' || event.key.toLowerCase() === 'f') call(false);
    if (event.key === 'ArrowRight' || event.key.toLowerCase() === 't') call(true);
  }, !over);

  if (over) {
    return (
      <GameResult
        title={best === score && score > 0 ? t('vocab.tf.record') : t('vocab.tf.done')}
        score={String(score)}
        detail={t('vocab.tf.detail', { right: score, total: answered })}
        mistakes={mistakes}
        onRestart={start}
      />
    );
  }

  if (!running) {
    return (
      <div className="vocab-result">
        <p className="mx-auto max-w-md text-sm leading-relaxed text-muted">{t('vocab.tf.intro', { seconds: ROUND_SECONDS })}</p>
        {best ? (
          <p className="mt-3 inline-flex items-center gap-2 text-sm text-muted">
            <Trophy className="h-4 w-4" aria-hidden />
            {t('vocab.tf.best', { score: best })}
          </p>
        ) : null}
        <div className="mt-6">
          <button type="button" className="btn btn-primary" onClick={start}>
            {t('vocab.tf.start')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between text-sm">
        <span className={cn('inline-flex items-center gap-2 font-semibold tabular-nums', left <= 10 ? 'text-danger' : 'text-ink')}>
          <Timer className="h-4 w-4" aria-hidden />
          {left}
        </span>
        <span className="text-muted tabular-nums">
          {t('vocab.tf.score', { score })}
          {streak >= 3 ? <span className="ml-2 text-accent">×{streak}</span> : null}
        </span>
      </div>
      <div className={cn('vocab-review-card text-center transition-colors', flash && `is-flash-${flash}`)}>
        <p className="vocab-face-text" lang="en">
          {pair.card.term}
        </p>
        <p className="my-3 text-xs font-bold tracking-[0.18em] text-faint uppercase">=</p>
        <p className="vocab-face-text vocab-face-text--def">{pair.shown}</p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <button type="button" className="vocab-sort is-learning" onClick={() => call(false)}>
          <X className="h-4 w-4" aria-hidden />
          {t('vocab.tf.false')}
        </button>
        <button type="button" className="vocab-sort is-known" onClick={() => call(true)}>
          {t('vocab.tf.true')}
          <Check className="h-4 w-4" aria-hidden />
        </button>
      </div>
      <p className="hidden text-center text-xs text-faint sm:block">{t('vocab.tf.keys')}</p>
    </div>
  );
}
