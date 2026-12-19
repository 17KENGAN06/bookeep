import { useState } from 'react';
import { Languages, LoaderCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cachedTranslation, translateText } from '@/services/coach';
import type { BookLanguage, UiLanguage } from '@/types/book';
import { cn } from '@/utils/cn';

/**
 * Translation on demand into the site language: nothing is requested until the learner taps,
 * and a line translated once is remembered.
 */
export function useLineTranslation(text: string, language: BookLanguage, given?: string) {
  const { i18n } = useTranslation();
  const ui = (i18n.resolvedLanguage ?? 'en') as UiLanguage;
  // A translation that came with the line (beginners) is shown straight away.
  const [open, setOpen] = useState(Boolean(given));
  const [translation, setTranslation] = useState<string | null>(given ?? null);
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle');
  // Translating into the language being learned makes no sense: no button then.
  const available = ui !== language && Boolean(text.trim());

  const toggle = async () => {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    const known = translation ?? cachedTranslation(text, language, ui);
    if (known) {
      setTranslation(known);
      return;
    }
    setState('loading');
    try {
      setTranslation(await translateText(text, language, ui));
      setState('idle');
    } catch {
      setState('error');
    }
  };
  return { available, open, translation, state, toggle };
}

export type LineTranslation = ReturnType<typeof useLineTranslation>;

export function TranslateButton({ line, className }: { line: LineTranslation; className?: string }) {
  const { t } = useTranslation();
  if (!line.available) return null;
  const label = line.open ? t('coach.translateHide') : t('coach.translate');
  return (
    <button
      type="button"
      className={cn('icon-btn icon-btn-sm', line.open && 'text-accent', className)}
      onClick={(event) => {
        event.stopPropagation();
        void line.toggle();
      }}
      aria-label={label}
      aria-pressed={line.open}
      title={label}
    >
      {line.state === 'loading' ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden /> : <Languages className="h-4 w-4" aria-hidden />}
    </button>
  );
}

export function TranslationText({ line, className }: { line: LineTranslation; className?: string }) {
  const { t } = useTranslation();
  if (!line.open) return null;
  if (line.state === 'error')
    return <p className={cn('practice-translation text-danger', className)}>{t('coach.translateFailed')}</p>;
  if (!line.translation) return null;
  return <p className={cn('practice-translation', className)}>{line.translation}</p>;
}
