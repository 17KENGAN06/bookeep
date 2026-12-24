import { vocabActions } from '@/hooks/useVocab';
import { useEffect, useMemo, useState } from 'react';
import { Delete, Lightbulb } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { GameProgress, GameResult, backOf, shuffle, useKeys, type GameProps } from '@/components/vocab/kit';
import type { VocabCard } from '@/types/vocab';
import { cn } from '@/utils/cn';

const LETTER = /\p{L}/u;
const MAX_LETTERS = 18;

function lettersOf(term: string) {
  return [...term].filter((ch) => LETTER.test(ch));
}

/** Words short enough (and long enough) to unscramble. */
export function scrambleFits(card: VocabCard) {
  const count = lettersOf(card.term).length;
  return count >= 2 && count <= MAX_LETTERS;
}

type Tile = { id: number; ch: string };

function tilesFor(card: VocabCard): Tile[] {
  const letters = lettersOf(card.term).map((ch, id) => ({ id, ch: ch.toLowerCase() }));
  let mixed = shuffle(letters);
  // Never start already solved.
  for (let i = 0; i < 5 && mixed.map((tile) => tile.ch).join('') === letters.map((tile) => tile.ch).join(''); i += 1) {
    mixed = shuffle(letters);
  }
  return mixed;
}

/** Unscramble: build the English word from its shuffled letters. */
export function Scramble({ cards }: GameProps) {
  const { t } = useTranslation();
  const usable = useMemo(() => cards.filter(scrambleFits), [cards]);
  const [deck, setDeck] = useState(() => shuffle(usable));
  const [index, setIndex] = useState(0);
  const [tiles, setTiles] = useState<Tile[]>([]);
  const [placed, setPlaced] = useState<Tile[]>([]);
  const [state, setState] = useState<'play' | 'right' | 'wrong'>('play');
  const [hints, setHints] = useState(0);
  const [wrong, setWrong] = useState<VocabCard[]>([]);
  const card = deck[index];
  const target = card ? lettersOf(card.term).map((ch) => ch.toLowerCase()) : [];

  useEffect(() => {
    if (!card) return;
    setTiles(tilesFor(card));
    setPlaced([]);
    setState('play');
    setHints(0);
  }, [card]);

  const finish = (all: Tile[]) => {
    const right = all.map((tile) => tile.ch).join('') === target.join('');
    setState(right ? 'right' : 'wrong');
    vocabActions.practice(card!.id, right && hints <= 1);
    if (!right || hints > 1) setWrong((list) => (list.some((item) => item.id === card!.id) ? list : [...list, card!]));
    if (right) window.setTimeout(() => setIndex((value) => value + 1), 700);
  };

  const put = (tile: Tile) => {
    if (state !== 'play') return;
    const next = [...placed, tile];
    setPlaced(next);
    if (next.length === target.length) finish(next);
  };

  const back = () => {
    if (state === 'wrong') setState('play');
    setPlaced((list) => list.slice(0, Math.max(hints, list.length - 1)));
  };

  // A hint places the next correct letter (and clears anything wrong after it).
  const hint = () => {
    const keep = placed.slice(0, hints);
    const need = target[hints];
    if (need === undefined) return;
    const used = new Set(keep.map((tile) => tile.id));
    const tile = tiles.find((item) => !used.has(item.id) && item.ch === need);
    if (!tile) return;
    setState('play');
    const next = [...keep, tile];
    setHints(hints + 1);
    setPlaced(next);
    if (next.length === target.length) finish(next);
  };

  useKeys(
    (event) => {
      if (event.key === 'Backspace') back();
      else if (state === 'wrong' && event.key === 'Enter') setIndex((value) => value + 1);
      else if (event.key.length === 1 && LETTER.test(event.key)) {
        const used = new Set(placed.map((tile) => tile.id));
        const tile = tiles.find((item) => !used.has(item.id) && item.ch === event.key.toLowerCase());
        if (tile) put(tile);
      }
    },
    Boolean(card),
  );

  if (!usable.length) return <p className="vocab-empty-note">{t('vocab.scramble.none')}</p>;

  if (!card) {
    return (
      <GameResult
        title={wrong.length ? t('vocab.write.someLeft') : t('vocab.write.allRight')}
        score={`${deck.length - wrong.length} / ${deck.length}`}
        mistakes={wrong}
        onRestart={() => {
          setDeck(shuffle(usable));
          setIndex(0);
          setWrong([]);
        }}
      />
    );
  }

  // Slots keep the word's spaces and hyphens, so a phrase shows its shape.
  let slot = 0;
  const shape = [...card.term].map((ch, i) => {
    if (!LETTER.test(ch)) return <span key={i} className="vocab-slot-gap">{ch === ' ' ? '' : ch}</span>;
    const tile = placed[slot];
    slot += 1;
    return (
      <span key={i} className={cn('vocab-slot', tile && 'is-filled')}>
        {tile?.ch ?? ''}
      </span>
    );
  });
  const used = new Set(placed.map((tile) => tile.id));

  return (
    <div className="space-y-6">
      <GameProgress value={index} total={deck.length} />
      <div className="vocab-prompt">
        <p className="vocab-prompt-text vocab-prompt-text--def">{backOf(card)}</p>
      </div>
      <div className={cn('vocab-slots', state === 'right' && 'is-right', state === 'wrong' && 'is-wrong')} lang="en" aria-live="polite">
        {shape}
      </div>
      {state === 'wrong' ? (
        <div className="vocab-feedback is-wrong text-center">
          <p>
            {t('vocab.game.correctAnswer')} <span className="font-semibold text-ink" lang="en">{card.term}</span>
          </p>
        </div>
      ) : null}
      <div className="flex flex-wrap justify-center gap-2">
        {tiles.map((tile) => (
          <button
            key={tile.id}
            type="button"
            className="vocab-letter"
            disabled={used.has(tile.id) || state !== 'play'}
            onClick={() => put(tile)}
          >
            {tile.ch}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <button type="button" className="btn btn-ghost btn-sm" onClick={back} disabled={placed.length <= hints}>
          <Delete className="h-4 w-4" aria-hidden />
          {t('vocab.scramble.erase')}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={hint} disabled={state === 'right'}>
          <Lightbulb className="h-4 w-4" aria-hidden />
          {t('vocab.scramble.hint')}
        </button>
        {state === 'wrong' ? (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setIndex((value) => value + 1)} autoFocus>
            {t('vocab.game.next')}
          </button>
        ) : null}
      </div>
    </div>
  );
}
