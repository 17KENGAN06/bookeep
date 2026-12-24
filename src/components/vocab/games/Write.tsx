import { vocabActions } from '@/hooks/useVocab';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { GameProgress, GameResult, Prompt, TypeAnswer, shuffle, sides, type GameProps } from '@/components/vocab/kit';
import type { VocabCard } from '@/types/vocab';

/** Write: see one side, type the other. Then a second round with only the misses. */
export function Write({ cards, direction }: GameProps) {
  const { t } = useTranslation();
  const [deck, setDeck] = useState(() => shuffle(cards));
  const [index, setIndex] = useState(0);
  const [wrong, setWrong] = useState<VocabCard[]>([]);
  const [round, setRound] = useState(1);
  const card = deck[index];

  const start = (next: VocabCard[], nextRound: number) => {
    setDeck(shuffle(next));
    setIndex(0);
    setWrong([]);
    setRound(nextRound);
  };

  if (!card) {
    const right = deck.length - wrong.length;
    return (
      <GameResult
        title={wrong.length ? t('vocab.write.someLeft') : t('vocab.write.allRight')}
        score={`${right} / ${deck.length}`}
        detail={round > 1 ? t('vocab.write.round', { round }) : undefined}
        mistakes={wrong}
        onRestart={() => start(cards, 1)}
        extra={
          wrong.length ? (
            <button type="button" className="btn btn-secondary" onClick={() => start(wrong, round + 1)}>
              {t('vocab.write.retryMissed', { count: wrong.length })}
            </button>
          ) : null
        }
      />
    );
  }

  const { prompt, answer, promptIsTerm } = sides(card, direction);
  return (
    <div className="space-y-6">
      <GameProgress value={index} total={deck.length} />
      <Prompt text={prompt} isTerm={promptIsTerm} />
      <TypeAnswer
        expected={answer}
        lang={promptIsTerm ? undefined : 'en'}
        placeholder={promptIsTerm ? t('vocab.game.typeTranslation') : t('vocab.game.typeEnglish')}
        autoFocusKey={`${round}-${index}`}
        onDone={(right) => {
          vocabActions.practice(card.id, right);
          if (!right) setWrong((list) => [...list, card]);
          setIndex((value) => value + 1);
        }}
      />
    </div>
  );
}
