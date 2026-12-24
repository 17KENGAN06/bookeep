import { vocabActions } from '@/hooks/useVocab';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { GameProgress, GameResult, OptionButton, Prompt, optionsFor, shuffle, sides, useKeys, type GameProps, dueFirst } from '@/components/vocab/kit';
import type { VocabCard } from '@/types/vocab';

const LENGTHS = [10, 20, 0] as const;

/** A quick multiple-choice test with a score and the words to go over again. */
export function Test({ cards, pool, direction }: GameProps) {
  const { t } = useTranslation();
  const [length, setLength] = useState<(typeof LENGTHS)[number]>(cards.length > 10 ? 10 : 0);
  const build = (size: number) => {
    const picked = shuffle(dueFirst(cards).slice(0, size || cards.length));
    return picked.map((card) => ({ card, options: optionsFor(card, cards, pool, direction) }));
  };
  const [questions, setQuestions] = useState(() => build(length));
  const [index, setIndex] = useState(0);
  const [chosen, setChosen] = useState<number | null>(null);
  const [wrong, setWrong] = useState<VocabCard[]>([]);
  const q = questions[index];
  const right = q ? sides(q.card, direction).answer : '';

  const choose = (i: number) => {
    if (chosen !== null || !q) return;
    setChosen(i);
    vocabActions.practice(q.card.id, q.options[i] === right);
    if (q.options[i] !== right) setWrong((list) => [...list, q.card]);
  };
  const next = () => {
    setChosen(null);
    setIndex((value) => value + 1);
  };

  useEffect(() => {
    if (chosen === null || !q || q.options[chosen] !== right) return;
    const id = window.setTimeout(next, 600);
    return () => window.clearTimeout(id);
  }, [chosen, q, right]);

  useKeys((event) => {
    const n = Number(event.key);
    if (chosen === null && q && n >= 1 && n <= q.options.length) choose(n - 1);
    else if (chosen !== null && event.key === 'Enter') next();
  }, Boolean(q));

  const restart = (size = length) => {
    setQuestions(build(size));
    setIndex(0);
    setChosen(null);
    setWrong([]);
  };

  const sizeSwitch = useMemo(
    () =>
      cards.length > 10 ? (
        <div className="seg" role="radiogroup" aria-label={t('vocab.test.length')}>
          {LENGTHS.filter((size) => size === 0 || size < cards.length).map((size) => (
            <button
              key={size}
              type="button"
              role="radio"
              aria-checked={length === size}
              className="seg-item"
              onClick={() => {
                setLength(size);
                restart(size);
              }}
            >
              {size ? t('vocab.test.questions', { count: size }) : t('vocab.test.all', { count: cards.length })}
            </button>
          ))}
        </div>
      ) : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cards.length, length, t],
  );

  if (!q) {
    const score = questions.length - wrong.length;
    const pct = Math.round((score / Math.max(1, questions.length)) * 100);
    return (
      <GameResult
        title={pct >= 90 ? t('vocab.test.great') : pct >= 60 ? t('vocab.test.good') : t('vocab.test.keepGoing')}
        score={`${pct}%`}
        detail={t('vocab.test.scoreDetail', { right: score, total: questions.length })}
        mistakes={wrong}
        onRestart={() => restart()}
      />
    );
  }

  const { prompt, promptIsTerm } = sides(q.card, direction);
  return (
    <div className="space-y-6">
      {index === 0 && chosen === null && sizeSwitch ? <div className="flex justify-center">{sizeSwitch}</div> : null}
      <GameProgress value={index} total={questions.length} />
      <Prompt text={prompt} isTerm={promptIsTerm} />
      <div className="grid gap-2.5 sm:grid-cols-2">
        {q.options.map((option, i) => (
          <OptionButton
            key={`${index}-${i}`}
            index={i}
            text={option}
            onPick={() => choose(i)}
            disabled={chosen !== null}
            state={chosen === null ? 'idle' : option === right ? 'right' : chosen === i ? 'wrong' : 'dim'}
          />
        ))}
      </div>
      {chosen !== null && q.options[chosen] !== right ? (
        <div className="flex justify-center">
          <button type="button" className="btn btn-primary" onClick={next} autoFocus>
            {t('vocab.game.next')}
          </button>
        </div>
      ) : null}
    </div>
  );
}
