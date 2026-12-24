import { vocabActions } from '@/hooks/useVocab';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { GameProgress, GameResult, TypeAnswer, backOf, shuffle, type GameProps } from '@/components/vocab/kit';
import type { VocabCard } from '@/types/vocab';

type Gap = { card: VocabCard; before: string; word: string; after: string };

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** A sentence with the saved word cut out (as it is written there). */
export function gapFor(card: VocabCard): Gap | null {
  const pattern = new RegExp(`(^|[^\\p{L}])(${escapeRegExp(card.term.trim())})(?=$|[^\\p{L}])`, 'iu');
  // The book's sentence first; the easy example sentence otherwise.
  for (const sentence of [card.context, card.example]) {
    if (!sentence) continue;
    const match = pattern.exec(sentence);
    if (!match) continue;
    const start = match.index + match[1].length;
    return {
      card,
      before: sentence.slice(0, start),
      word: match[2],
      after: sentence.slice(start + match[2].length),
    };
  }
  return null;
}

/** Fill the gap: the sentence from the book where the word was found, with the word missing. */
export function GapGame({ cards }: GameProps) {
  const { t } = useTranslation();
  const usable = useMemo(() => cards.map(gapFor).filter((gap): gap is Gap => gap !== null), [cards]);
  const [deck, setDeck] = useState(() => shuffle(usable));
  const [index, setIndex] = useState(0);
  const [wrong, setWrong] = useState<VocabCard[]>([]);
  const gap = deck[index];

  if (!usable.length) {
    return <p className="vocab-empty-note">{t('vocab.gap.none')}</p>;
  }

  if (!gap) {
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

  const blank = gap.word.replace(/\p{L}/gu, '_').replace(/_+/g, (run) => '＿'.repeat(Math.min(8, Math.max(3, run.length))));

  return (
    <div className="space-y-6">
      <GameProgress value={index} total={deck.length} />
      {usable.length < cards.length && index === 0 ? (
        <p className="text-center text-xs text-faint">{t('vocab.gap.partial', { count: usable.length, total: cards.length })}</p>
      ) : null}
      <div className="vocab-prompt">
        <p className="vocab-gap-text" lang="en">
          {gap.before}
          <span className="vocab-gap-blank">{blank}</span>
          {gap.after}
        </p>
        <p className="mt-4 text-sm text-muted">
          <span className="font-semibold text-ink">{t('vocab.gap.meaning')}</span> {backOf(gap.card)}
        </p>
      </div>
      <TypeAnswer
        expected={gap.word}
        lang="en"
        placeholder={t('vocab.game.typeEnglish')}
        autoFocusKey={String(index)}
        onDone={(right) => {
          vocabActions.practice(gap.card.id, right);
          if (!right) setWrong((list) => [...list, gap.card]);
          setIndex((value) => value + 1);
        }}
      />
    </div>
  );
}
