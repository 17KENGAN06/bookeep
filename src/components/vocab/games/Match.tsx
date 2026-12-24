import { vocabActions } from '@/hooks/useVocab';
import { useEffect, useState } from 'react';
import { Timer, Trophy } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { GameResult, backOf, readBest, saveBest, shuffle, useStopwatch, type GameProps, dueFirst } from '@/components/vocab/kit';
import { cn } from '@/utils/cn';

type Tile = { id: string; cardId: string; text: string; isTerm: boolean };

const PAIRS = 6;
const PENALTY_MS = 1000;

function deal(cards: GameProps['cards']) {
  const picked = shuffle(dueFirst(cards).slice(0, PAIRS));
  return shuffle(
    picked.flatMap((card): Tile[] => [
      { id: `${card.id}-t`, cardId: card.id, text: card.term, isTerm: true },
      { id: `${card.id}-d`, cardId: card.id, text: backOf(card), isTerm: false },
    ]),
  );
}

/** Match: pair every word with its translation as fast as you can; a wrong pair costs a second. */
export function Match({ cards, setKey }: GameProps) {
  const { t } = useTranslation();
  const bestKey = `bookeep_vocab_match_best:${setKey}`;
  const [tiles, setTiles] = useState(() => deal(cards));
  const [selected, setSelected] = useState<string | null>(null);
  const [cleared, setCleared] = useState<string[]>([]);
  const [miss, setMiss] = useState<string[]>([]);
  const [started, setStarted] = useState(false);
  const pairs = tiles.length / 2;
  const finished = started && cleared.length === pairs;
  const clock = useStopwatch(started && !finished);
  const [best, setBest] = useState(() => readBest(bestKey));
  const [record, setRecord] = useState(false);

  useEffect(() => {
    if (!finished) return;
    if (!best || clock.ms < best) {
      saveBest(bestKey, Math.round(clock.ms));
      setBest(Math.round(clock.ms));
      setRecord(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finished]);

  const restart = () => {
    setTiles(deal(cards));
    setSelected(null);
    setCleared([]);
    setMiss([]);
    setRecord(false);
    setStarted(false);
    clock.reset();
  };

  const tap = (tile: Tile) => {
    if (cleared.includes(tile.cardId) || miss.length) return;
    if (!started) {
      clock.reset();
      setStarted(true);
    }
    if (!selected) {
      setSelected(tile.id);
      return;
    }
    if (selected === tile.id) {
      setSelected(null);
      return;
    }
    const first = tiles.find((item) => item.id === selected)!;
    if (first.cardId === tile.cardId) {
      setCleared((list) => [...list, tile.cardId]);
      vocabActions.practice(tile.cardId, true);
      setSelected(null);
    } else {
      setMiss([first.id, tile.id]);
      clock.add(PENALTY_MS);
      window.setTimeout(() => {
        setMiss([]);
        setSelected(null);
      }, 450);
    }
  };

  const seconds = (ms: number) => (ms / 1000).toFixed(1);

  if (finished) {
    return (
      <GameResult
        title={record ? t('vocab.match.record') : t('vocab.match.done')}
        score={`${seconds(clock.ms)} ${t('vocab.match.sec')}`}
        detail={best ? t('vocab.match.best', { time: seconds(best) }) : undefined}
        onRestart={restart}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between text-sm">
        <span className="inline-flex items-center gap-2 font-semibold text-ink tabular-nums">
          <Timer className="h-4 w-4 text-accent" aria-hidden />
          {seconds(clock.ms)} {t('vocab.match.sec')}
        </span>
        <span className="inline-flex items-center gap-2 text-muted">
          {best ? (
            <>
              <Trophy className="h-4 w-4" aria-hidden />
              {t('vocab.match.best', { time: seconds(best) })}
            </>
          ) : (
            t('vocab.match.hint')
          )}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
        {tiles.map((tile) => {
          const gone = cleared.includes(tile.cardId);
          return (
            <button
              key={tile.id}
              type="button"
              disabled={gone}
              onClick={() => tap(tile)}
              lang={tile.isTerm ? 'en' : undefined}
              className={cn(
                'vocab-tile',
                tile.isTerm && 'is-term',
                selected === tile.id && 'is-selected',
                miss.includes(tile.id) && 'is-miss',
                gone && 'is-gone',
              )}
            >
              {tile.text}
            </button>
          );
        })}
      </div>
    </div>
  );
}
