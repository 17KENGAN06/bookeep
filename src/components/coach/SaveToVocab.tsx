import { useState } from 'react';
import { BookmarkCheck, BookmarkPlus, LoaderCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useVocab } from '@/hooks/useVocab';
import { cn } from '@/utils/cn';
import type { BookLanguage } from '@/types/book';

const SET_KEY = 'bookeep_coach_set_';

function setTitle(language: BookLanguage) {
  return `AI · ${language === 'fi' ? 'Suomi' : 'English'}`;
}

/**
 * "To vocabulary": a phrase from the AI coach goes into the learner's "AI · English" set in one tap,
 * where the spaced-repetition review picks it up like any other card.
 */
export function SaveToVocab({
  term,
  definition,
  explanation,
  language,
  className,
  compact,
}: {
  term: string;
  definition: string;
  explanation?: string;
  language: BookLanguage;
  className?: string;
  /** Icon only. */
  compact?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const vocab = useVocab();
  const [state, setState] = useState<'idle' | 'saving' | 'error'>('idle');
  const clean = term.trim();
  const saved = vocab.cards.some((card) => card.term.trim().toLowerCase() === clean.toLowerCase());

  const save = async () => {
    if (saved || state === 'saving' || !clean) return;
    setState('saving');
    try {
      const remembered = localStorage.getItem(SET_KEY + language);
      let set = vocab.sets.find((item) => item.id === remembered) ?? vocab.sets.find((item) => item.title === setTitle(language));
      set ??= await vocab.createSet(setTitle(language), t('coach.vocabSetDescription'));
      try {
        localStorage.setItem(SET_KEY + language, set.id);
      } catch {
        /* private mode */
      }
      await vocab.addCards(set.id, [
        {
          term: clean,
          definition: definition.trim() || '—',
          explanation: explanation ?? '',
          definition_lang: i18n.resolvedLanguage ?? null,
        },
      ]);
      setState('idle');
    } catch {
      setState('error');
    }
  };

  const label = saved ? t('coach.saved') : state === 'error' ? t('coach.saveFailed') : t('coach.save');
  return (
    <button
      type="button"
      className={cn('coach-save', saved && 'coach-save--done', state === 'error' && 'coach-save--error', className)}
      onClick={() => void save()}
      disabled={vocab.status === 'loading' || state === 'saving'}
      aria-label={label}
      title={label}
    >
      {state === 'saving' ? (
        <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden />
      ) : saved ? (
        <BookmarkCheck className="h-3.5 w-3.5" aria-hidden />
      ) : (
        <BookmarkPlus className="h-3.5 w-3.5" aria-hidden />
      )}
      {compact ? null : <span>{label}</span>}
    </button>
  );
}
