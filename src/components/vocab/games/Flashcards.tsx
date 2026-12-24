import { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, RotateCw, Shuffle, Star, Undo2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { vocabActions } from '@/hooks/useVocab';
import { GameProgress, GameResult, SpeakButton, backOf, shuffle, useKeys, type GameProps } from '@/components/vocab/kit';
import type { VocabCard } from '@/types/vocab';
import { cn } from '@/utils/cn';

/** Flip cards; sort them into "know" and "still learning", then go again with the second pile. */
export function Flashcards({ cards, direction }: GameProps) {
  const { t } = useTranslation();
  const [deck, setDeck] = useState<VocabCard[]>(cards);
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [known, setKnown] = useState<string[]>([]);
  const [learning, setLearning] = useState<string[]>([]);
  const [shuffled, setShuffled] = useState(false);
  const done = index >= deck.length;
  const card = deck[index];
  const live = useMemo(() => new Map(cards.map((item) => [item.id, item])), [cards]);
  const current = card ? (live.get(card.id) ?? card) : null;

  const go = (next: number) => {
    setFlipped(false);
    setIndex(Math.max(0, Math.min(deck.length, next)));
  };

  const mark = (knowIt: boolean) => {
    if (!card) return;
    vocabActions.practice(card.id, knowIt);
    (knowIt ? setKnown : setLearning)((list) => [...list.filter((id) => id !== card.id), card.id]);
    (knowIt ? setLearning : setKnown)((list) => list.filter((id) => id !== card.id));
    go(index + 1);
  };

  const undo = () => {
    if (index === 0) return;
    const prev = deck[index - 1];
    setKnown((list) => list.filter((id) => id !== prev.id));
    setLearning((list) => list.filter((id) => id !== prev.id));
    go(index - 1);
  };

  const restart = (only?: string[]) => {
    const base = only ? cards.filter((item) => only.includes(item.id)) : cards;
    setDeck(shuffled ? shuffle(base) : base);
    setKnown([]);
    setLearning([]);
    go(0);
  };

  useKeys(
    (event) => {
      if (event.key === ' ' || event.key === 'Enter' || event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault();
        setFlipped((value) => !value);
      } else if (event.key === 'ArrowRight') mark(true);
      else if (event.key === 'ArrowLeft') mark(false);
    },
    !done,
  );

  if (done || !current) {
    return (
      <GameResult
        title={learning.length ? t('vocab.flash.resultLearning') : t('vocab.flash.resultAll')}
        score={`${known.length} / ${deck.length}`}
        detail={t('vocab.flash.resultDetail', { known: known.length, learning: learning.length })}
        onRestart={() => restart()}
        extra={
          learning.length ? (
            <button type="button" className="btn btn-secondary" onClick={() => restart(learning)}>
              {t('vocab.flash.repeatLearning', { count: learning.length })}
            </button>
          ) : null
        }
      />
    );
  }

  const front = direction === 'term' ? current.term : backOf(current);
  const back = direction === 'term' ? backOf(current) : current.term;
  const termFace = direction === 'term' ? 'front' : 'back';

  return (
    <div className="space-y-5">
      <GameProgress value={index} total={deck.length} />
      <div className="vocab-flip-scene">
        <button
          type="button"
          className={cn('vocab-flip', flipped && 'is-flipped')}
          onClick={() => setFlipped((value) => !value)}
          aria-label={t('vocab.flash.flip')}
        >
          <span className="vocab-face vocab-face--front">
            <span className={cn('vocab-face-text', termFace !== 'front' && 'vocab-face-text--def')} lang={termFace === 'front' ? 'en' : undefined}>
              {front}
            </span>
            <span className="vocab-face-hint">
              <RotateCw className="h-3.5 w-3.5" aria-hidden />
              {t('vocab.flash.tapToFlip')}
            </span>
          </span>
          <span className="vocab-face vocab-face--back">
            <span className={cn('vocab-face-text', termFace !== 'back' && 'vocab-face-text--def')} lang={termFace === 'back' ? 'en' : undefined}>
              {back}
            </span>
            {current.explanation && current.explanation !== back ? (
              <span className="mt-3 max-w-md text-sm leading-relaxed text-muted" lang="en">
                {current.explanation}
              </span>
            ) : null}
            {current.example ? (
              <span className="mt-3 max-w-md text-sm leading-relaxed text-ink/80" lang="en">
                {current.example}
              </span>
            ) : null}
            {current.context ? (
              <span className="mt-3 max-w-md text-xs leading-relaxed text-faint italic" lang="en">
                “{current.context}”
              </span>
            ) : null}
          </span>
        </button>
        <div className="vocab-flip-tools">
          <SpeakButton text={current.term} />
          <button
            type="button"
            className={cn('icon-btn icon-btn-sm', current.starred && 'text-accent')}
            onClick={() => void vocabActions.updateCard(current.id, { starred: !current.starred })}
            aria-pressed={current.starred}
            aria-label={t('vocab.star')}
            title={t('vocab.star')}
          >
            <Star className="h-4 w-4" fill={current.starred ? 'currentColor' : 'none'} aria-hidden />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <button type="button" className="vocab-sort is-learning" onClick={() => mark(false)}>
          <ArrowLeft className="h-4 w-4" aria-hidden />
          {t('vocab.flash.stillLearning')}
          <span className="tabular-nums opacity-70">{learning.length}</span>
        </button>
        <button type="button" className="vocab-sort is-known" onClick={() => mark(true)}>
          <span className="tabular-nums opacity-70">{known.length}</span>
          {t('vocab.flash.know')}
          <Check className="h-4 w-4" aria-hidden />
        </button>
      </div>

      <div className="flex items-center justify-between gap-2 text-sm">
        <button type="button" className="btn btn-quiet btn-sm" onClick={undo} disabled={index === 0}>
          <Undo2 className="h-4 w-4" aria-hidden />
          {t('vocab.flash.undo')}
        </button>
        <span className="hidden text-xs text-faint sm:inline">{t('vocab.flash.keys')}</span>
        <div className="flex gap-1">
          <button
            type="button"
            className={cn('btn btn-quiet btn-sm', shuffled && 'text-accent')}
            aria-pressed={shuffled}
            onClick={() => {
              const next = !shuffled;
              setShuffled(next);
              const rest = deck.slice(index);
              setDeck([...deck.slice(0, index), ...(next ? shuffle(rest) : cards.filter((item) => rest.some((r) => r.id === item.id)))]);
            }}
          >
            <Shuffle className="h-4 w-4" aria-hidden />
            {t('vocab.flash.shuffle')}
          </button>
          <button type="button" className="icon-btn icon-btn-sm" onClick={() => go(index + 1)} aria-label={t('vocab.game.skip')}>
            <ArrowRight className="h-4 w-4" aria-hidden />
          </button>
        </div>
      </div>
    </div>
  );
}
