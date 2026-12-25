import { useMemo, useState, type FormEvent } from 'react';
import { BookOpen, Check, Folder, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useToast } from '@/components/common/Toast';
import { Modal } from '@/components/vocab/Modal';
import { useVocab } from '@/hooks/useVocab';
import type { VocabSet } from '@/types/vocab';
import { cn } from '@/utils/cn';

/**
 * Puts words into more sets in one tap. A word keeps its own set and the day it was added;
 * it is not copied, so its review steps stay one wherever it is shown.
 * With one word a tap toggles (adds or takes it out); with several a tap adds them all.
 */
export function AddToSetDialog({ cardIds, onClose, onDone }: { cardIds: string[]; onClose: () => void; onDone?: () => void }) {
  const { t } = useTranslation();
  const vocab = useVocab();
  const { notify } = useToast();
  const [newTitle, setNewTitle] = useState('');
  const single = cardIds.length === 1;
  const chosen = useMemo(() => vocab.cards.filter((card) => cardIds.includes(card.id)), [vocab.cards, cardIds]);

  // How many of the chosen words each set already holds (own words + added ones).
  const inSet = useMemo(() => {
    const counts = new Map<string, number>();
    const ids = new Set(cardIds);
    for (const card of chosen) counts.set(card.set_id, (counts.get(card.set_id) ?? 0) + 1);
    for (const link of vocab.links) if (ids.has(link.card_id)) counts.set(link.set_id, (counts.get(link.set_id) ?? 0) + 1);
    return counts;
  }, [chosen, vocab.links, cardIds]);
  const homeOf = single ? chosen[0]?.set_id : undefined;

  // Sets by folder: sets without a folder first, then each folder.
  const groups = useMemo(() => {
    const list: Array<{ id: string; title: string | null; sets: VocabSet[] }> = [];
    const loose = vocab.sets.filter((set) => !set.folder_id);
    if (loose.length) list.push({ id: '', title: null, sets: loose });
    for (const folder of vocab.folders) {
      const sets = vocab.sets.filter((set) => set.folder_id === folder.id);
      if (sets.length) list.push({ id: folder.id, title: folder.title, sets });
    }
    return list;
  }, [vocab.sets, vocab.folders]);

  const add = async (set: VocabSet) => {
    try {
      const has = inSet.get(set.id) ?? 0;
      if (single && has) {
        if (set.id === homeOf) return;
        await vocab.removeFromSet(cardIds, set.id);
        notify(t('vocab.add.removed', { set: set.title }));
        return;
      }
      const added = await vocab.addToSet(cardIds, set.id);
      notify(added ? t('vocab.add.added', { count: added, set: set.title }) : t('vocab.add.already'));
      if (!single) {
        onDone?.();
        onClose();
      }
    } catch {
      notify(vocab.linksReady ? t('vocab.errors.save') : t('vocab.add.notReady'), 'error');
    }
  };

  const createAndAdd = async (event: FormEvent) => {
    event.preventDefault();
    if (!newTitle.trim()) return;
    try {
      const set = await vocab.createSet(newTitle);
      setNewTitle('');
      const added = await vocab.addToSet(cardIds, set.id);
      notify(t('vocab.add.added', { count: added, set: set.title }));
      if (!single) {
        onDone?.();
        onClose();
      }
    } catch {
      notify(vocab.linksReady ? t('vocab.errors.save') : t('vocab.add.notReady'), 'error');
    }
  };

  return (
    <Modal title={single ? t('vocab.add.titleOne', { term: chosen[0]?.term ?? '' }) : t('vocab.add.title', { count: cardIds.length })} onClose={onClose}>
      <p className="text-sm leading-relaxed text-muted">{t('vocab.add.hint')}</p>

      <form onSubmit={createAndAdd} className="mt-4 flex gap-2">
        <input
          className="field-control flex-1"
          value={newTitle}
          onChange={(event) => setNewTitle(event.target.value)}
          placeholder={t('vocab.add.newPlaceholder')}
          aria-label={t('vocab.set.name')}
          maxLength={120}
        />
        <button type="submit" className="btn btn-primary" disabled={!newTitle.trim()}>
          <Plus className="h-4 w-4" aria-hidden />
          {t('vocab.add.create')}
        </button>
      </form>

      <div className="mt-4 max-h-[50vh] space-y-4 overflow-y-auto pr-1">
        {groups.map((group) => (
          <div key={group.id || 'none'}>
            {group.title ? (
              <p className="mb-1.5 flex items-center gap-1.5 text-xs font-bold tracking-[0.14em] text-muted uppercase">
                <Folder className="h-3.5 w-3.5" aria-hidden />
                {group.title}
              </p>
            ) : null}
            <ul className="space-y-1.5">
              {group.sets.map((set) => {
                const has = inSet.get(set.id) ?? 0;
                const full = has >= cardIds.length;
                const home = set.id === homeOf;
                return (
                  <li key={set.id}>
                    <button
                      type="button"
                      className={cn('add-set-option', full && 'is-in', home && 'is-home')}
                      onClick={() => void add(set)}
                      aria-pressed={full}
                      disabled={home}
                    >
                      <span className={cn('add-set-check', full && 'is-on')} aria-hidden>
                        {full ? <Check className="h-3.5 w-3.5" /> : null}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-left font-semibold text-ink">{set.title}</span>
                      {set.book_id ? <BookOpen className="h-3.5 w-3.5 shrink-0 text-faint" aria-label={t('vocab.set.book')} /> : null}
                      <span className="shrink-0 text-xs text-faint">
                        {home ? t('vocab.add.home') : !single && has ? t('vocab.add.some', { count: has }) : ''}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>

      <div className="mt-5 flex justify-end">
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          {t('vocab.done')}
        </button>
      </div>
    </Modal>
  );
}
