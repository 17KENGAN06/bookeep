import { vocabActions } from '@/hooks/useVocab';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  GameProgress,
  GameResult,
  OptionButton,
  Prompt,
  TypeAnswer,
  backOf,
  optionsFor,
  shuffle,
  sides,
  useKeys,
  type GameProps,
} from '@/components/vocab/kit';
import type { VocabCard } from '@/types/vocab';

type Step = { card: VocabCard; stage: 'choose' | 'write'; key: number };

/**
 * Learn: every word is first recognised (pick from four), then recalled (typed in English).
 * A miss puts the word back a few places later, until every word has been typed right.
 */
export function Learn({ cards, pool, direction }: GameProps) {
  const { t } = useTranslation();
  const canChoose = useMemo(() => new Set([...cards, ...pool].map((card) => backOf(card))).size >= 2, [cards, pool]);
  const fresh = () =>
    shuffle(cards).map((card, i): Step => ({ card, stage: canChoose ? 'choose' : 'write', key: i }));
  const [queue, setQueue] = useState<Step[]>(fresh);
  const [mastered, setMastered] = useState<string[]>([]);
  const [missed, setMissed] = useState<Record<string, number>>({});
  const [picked, setPicked] = useState<number | null>(null);
  const counter = useRef(cards.length);
  const step = queue[0];
  const options = useMemo(
    () => (step?.stage === 'choose' ? optionsFor(step.card, cards, pool, direction) : []),
    // A new option list for each new step only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [step?.key],
  );

  const advance = (right: boolean) => {
    const [head, ...rest] = queue;
    if (!head) return;
    setPicked(null);
    counter.current += 1;
    if (right && head.stage === 'write') {
      setMastered((list) => [...list, head.card.id]);
      setQueue(rest);
      return;
    }
    if (!right) setMissed((map) => ({ ...map, [head.card.id]: (map[head.card.id] ?? 0) + 1 }));
    const next: Step = { card: head.card, stage: right ? 'write' : head.stage, key: counter.current };
    const at = Math.min(rest.length, right ? 2 + Math.floor(Math.random() * 3) : 3);
    setQueue([...rest.slice(0, at), next, ...rest.slice(at)]);
  };

  const right = step ? sides(step.card, direction).answer : '';
  const pick = (i: number) => {
    if (picked !== null) return;
    setPicked(i);
    if (step) vocabActions.practice(step.card.id, options[i] === right);
  };
  const pickedRight = picked !== null && options[picked] === right;

  useEffect(() => {
    if (!pickedRight) return;
    const id = window.setTimeout(() => advance(true), 650);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickedRight]);

  useKeys(
    (event) => {
      const n = Number(event.key);
      if (picked === null && n >= 1 && n <= options.length) pick(n - 1);
      else if (picked !== null && !pickedRight && event.key === 'Enter') advance(false);
    },
    step?.stage === 'choose',
  );

  if (!step) {
    const hard = cards.filter((card) => (missed[card.id] ?? 0) > 0);
    return (
      <GameResult
        title={t('vocab.learn.done')}
        score={`${cards.length}`}
        detail={t('vocab.learn.doneDetail', { count: cards.length })}
        mistakes={hard}
        onRestart={() => {
          setQueue(fresh());
          setMastered([]);
          setMissed({});
        }}
      />
    );
  }

  const { prompt, promptIsTerm } = sides(step.card, direction);

  return (
    <div className="space-y-6">
      <GameProgress value={mastered.length} total={cards.length} label={t('vocab.learn.progress', { done: mastered.length, total: cards.length })} />
      {step.stage === 'choose' ? (
        <>
          <Prompt text={prompt} isTerm={promptIsTerm} />
          <p className="text-center text-xs font-semibold tracking-[0.14em] text-faint uppercase">{t('vocab.learn.choose')}</p>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {options.map((option, i) => (
              <OptionButton
                key={`${step.key}-${i}`}
                index={i}
                text={option}
                onPick={() => pick(i)}
                disabled={picked !== null}
                state={
                  picked === null ? 'idle' : option === right ? 'right' : picked === i ? 'wrong' : 'dim'
                }
              />
            ))}
          </div>
          {picked !== null && !pickedRight ? (
            <div className="flex justify-center">
              <button type="button" className="btn btn-primary" onClick={() => advance(false)} autoFocus>
                {t('vocab.game.next')}
              </button>
            </div>
          ) : null}
        </>
      ) : (
        <>
          <Prompt text={backOf(step.card)} isTerm={false} hint={t('vocab.learn.write')} />
          <TypeAnswer expected={step.card.term} lang="en" onDone={advance} autoFocusKey={String(step.key)} placeholder={t('vocab.game.typeEnglish')} />
        </>
      )}
    </div>
  );
}
