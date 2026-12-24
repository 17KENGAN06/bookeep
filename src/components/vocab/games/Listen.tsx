import { vocabActions } from '@/hooks/useVocab';
import { useEffect, useState } from 'react';
import { Snail, Volume2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { GameProgress, GameResult, TypeAnswer, backOf, canSpeak, shuffle, speak, type GameProps } from '@/components/vocab/kit';
import type { VocabCard } from '@/types/vocab';

/** Listen and write: the word is read aloud, you type what you hear. */
export function Listen({ cards }: GameProps) {
  const { t } = useTranslation();
  const [deck, setDeck] = useState(() => shuffle(cards));
  const [index, setIndex] = useState(0);
  const [wrong, setWrong] = useState<VocabCard[]>([]);
  const [showMeaning, setShowMeaning] = useState(false);
  const card = deck[index];

  useEffect(() => {
    setShowMeaning(false);
    if (card) {
      const id = window.setTimeout(() => speak(card.term), 250);
      return () => window.clearTimeout(id);
    }
  }, [card]);

  if (!canSpeak()) return <p className="vocab-empty-note">{t('vocab.listen.unsupported')}</p>;

  if (!card) {
    return (
      <GameResult
        title={wrong.length ? t('vocab.write.someLeft') : t('vocab.write.allRight')}
        score={`${deck.length - wrong.length} / ${deck.length}`}
        mistakes={wrong}
        onRestart={() => {
          setDeck(shuffle(cards));
          setIndex(0);
          setWrong([]);
        }}
      />
    );
  }

  return (
    <div className="space-y-6">
      <GameProgress value={index} total={deck.length} />
      <div className="vocab-prompt">
        <div className="flex items-center justify-center gap-3">
          <button type="button" className="vocab-listen-btn" onClick={() => speak(card.term)} aria-label={t('vocab.listen.play')}>
            <Volume2 className="h-7 w-7" aria-hidden />
          </button>
          <button type="button" className="icon-btn" onClick={() => speak(card.term, 0.6)} aria-label={t('vocab.listen.slow')} title={t('vocab.listen.slow')}>
            <Snail className="h-5 w-5" aria-hidden />
          </button>
        </div>
        <div className="mt-4 text-sm text-muted">
          {showMeaning ? (
            <span>{backOf(card)}</span>
          ) : (
            <button type="button" className="text-link" onClick={() => setShowMeaning(true)}>
              {t('vocab.listen.hint')}
            </button>
          )}
        </div>
      </div>
      <TypeAnswer
        expected={card.term}
        lang="en"
        placeholder={t('vocab.listen.placeholder')}
        autoFocusKey={String(index)}
        onDone={(right) => {
          vocabActions.practice(card.id, right);
          if (!right) setWrong((list) => [...list, card]);
          setIndex((value) => value + 1);
        }}
      />
    </div>
  );
}
