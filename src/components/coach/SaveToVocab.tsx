import { useCallback, useMemo, useRef, useState } from 'react';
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

const AUTO_KEY = 'bookeep_auto_phrases';

export function readAutoPhrases() {
  try {
    return localStorage.getItem(AUTO_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function saveAutoPhrases(on: boolean) {
  try {
    localStorage.setItem(AUTO_KEY, on ? 'on' : 'off');
  } catch {
    /* ignore */
  }
}

export type CoachPhrase = { term: string; definition: string; context?: string };

/**
 * The phrase loop: advanced phrases from chats and calls go into the "AI · English" set on their
 * own, and the least practised of them are sent back so the AI brings them up again in talk.
 */
export function useCoachPhrases(language: BookLanguage) {
  const { t, i18n } = useTranslation();
  const vocab = useVocab();
  const vocabRef = useRef(vocab);
  vocabRef.current = vocab;
  const saving = useRef(Promise.resolve());

  const practising = useMemo(() => {
    const set = vocab.sets.find((item) => item.title === setTitle(language));
    if (!set) return [];
    return vocab.cards
      .filter((card) => card.set_id === set.id && card.term.length <= 60)
      .sort((a, b) => a.reps - b.reps || b.created_at.localeCompare(a.created_at))
      .slice(0, 6)
      .map((card) => card.term);
  }, [vocab.sets, vocab.cards, language]);

  const autoSave = useCallback(
    (items: CoachPhrase[]) => {
      if (!readAutoPhrases() || !items.length) return;
      // One save at a time, so two quick turns don't both create the set.
      saving.current = saving.current
        .then(async () => {
          const current = vocabRef.current;
          if (current.status === 'loading') return;
          const known = new Set(current.cards.map((card) => card.term.trim().toLowerCase()));
          const fresh = items
            .map((item) => ({ ...item, term: item.term.trim() }))
            .filter((item) => item.term && !known.has(item.term.toLowerCase()));
          if (!fresh.length) return;
          const remembered = localStorage.getItem(SET_KEY + language);
          let set =
            current.sets.find((item) => item.id === remembered) ?? current.sets.find((item) => item.title === setTitle(language));
          set ??= await current.createSet(setTitle(language), t('coach.vocabSetDescription'));
          try {
            localStorage.setItem(SET_KEY + language, set.id);
          } catch {
            /* private mode */
          }
          await current.addCards(
            set.id,
            fresh.map((item) => ({
              term: item.term,
              definition: item.definition.trim() || '—',
              context: item.context ?? '',
              definition_lang: i18n.resolvedLanguage ?? null,
            })),
          );
        })
        .catch(() => undefined);
    },
    [language, t, i18n.resolvedLanguage],
  );

  return { practising, autoSave };
}
