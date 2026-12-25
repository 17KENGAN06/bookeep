import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, BookOpen, CalendarDays, Check, CheckSquare, ChevronDown, Download, Folder, FolderMinus, FolderPlus, Info, LoaderCircle, Pencil, Plus, Search, Sparkles, Square, Star, Trash2, Upload, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Container } from '@/components/common/Container';
import { DocumentTitle } from '@/components/common/DocumentTitle';
import { ErrorState } from '@/components/common/ErrorState';
import { Skeleton } from '@/components/common/Skeleton';
import { useToast } from '@/components/common/Toast';
import { ExportDialog, ImportDialog } from '@/components/vocab/ImportExport';
import { NotReady } from '@/components/vocab/NotReady';
import { SpeakButton } from '@/components/vocab/kit';
import { LEVELS, MODES } from '@/components/vocab/modes';
import { AddToSetDialog } from '@/components/vocab/AddToSetDialog';
import { cardsInSets, useVocab } from '@/hooks/useVocab';
import { dayLabel, groupByDay } from '@/utils/vocabDays';
import type { VocabCard } from '@/types/vocab';
import { cn } from '@/utils/cn';
import { explainSelection } from '@/services/explain';
import type { UiLanguage } from '@/types/book';
import { countStatuses } from '@/pages/VocabularyPage';

export function VocabSetPage() {
  const { t, i18n } = useTranslation();
  const { setId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const vocab = useVocab();
  const navigate = useNavigate();
  const { notify } = useToast();
  const set = vocab.sets.find((item) => item.id === setId);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const cards = useMemo(() => cardsInSets(vocab, [setId]), [vocab.cards, vocab.links, setId]);
  const counts = useMemo(() => countStatuses(cards), [cards]);
  const [adding2, setAdding2] = useState<string[] | null>(null);
  const [query, setQuery] = useState('');
  const [starredOnly, setStarredOnly] = useState(false);
  const [adding, setAdding] = useState(params.get('add') === '1');
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);

  useEffect(() => {
    if (params.get('add')) {
      params.delete('add');
      setParams(params, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return cards
      .filter((card) => !starredOnly || card.starred)
      .filter((card) => !q || `${card.term} ${card.definition} ${card.explanation}`.toLowerCase().includes(q));
  }, [cards, query, starredOnly]);

  // Words by the day they were added, newest first (the review steps live in the Review part).
  const groups = useMemo(
    () =>
      groupByDay(shown).map((day) => ({
        key: day.key,
        title: dayLabel(day.key, i18n.resolvedLanguage ?? 'en', { today: t('vocab.days.today'), yesterday: t('vocab.days.yesterday') }),
        cards: day.cards,
      })),
    [shown, t, i18n.resolvedLanguage],
  );
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  // The newest day is open; the rest open by default only in a small set, or while searching.
  const isOpen = (key: string) => openGroups[key] ?? (key === groups[0]?.key || cards.length <= 12 || Boolean(query.trim()));

  if (vocab.authLoading) return <div className="min-h-[40vh]" />;
  if (!vocab.signedIn) return <Navigate to={`/login?next=/vocabulary/sets/${setId}`} replace />;
  if (vocab.status === 'not_ready') return <Container className="py-16"><NotReady /></Container>;
  if (vocab.status === 'error') return <Container className="py-16"><ErrorState onRetry={vocab.reload} /></Container>;
  if (vocab.status !== 'ready') {
    return (
      <Container className="py-12">
        <Skeleton className="h-10 w-64 rounded-card" />
        <Skeleton className="mt-6 h-64 rounded-card" />
      </Container>
    );
  }
  if (!set) return <Navigate to="/vocabulary" replace />;

  const toggle = (id: string) =>
    setSelected((list) => (list.includes(id) ? list.filter((item) => item !== id) : [...list, id]));
  const stopSelecting = () => {
    setSelecting(false);
    setSelected([]);
    setConfirmBulkDelete(false);
  };
  const today = new Date().toDateString();
  const addedToday = cards.filter((card) => new Date(card.created_at).toDateString() === today).map((card) => card.id);

  // "New set…" in the move menu: a set named after today's date, in this set's folder.
  const moveSelected = async (target: string) => {
    if (!selected.length || !target) return;
    try {
      let setIdTo = target;
      if (target === '__new') {
        const name = new Intl.DateTimeFormat(i18n.resolvedLanguage ?? 'en', { day: 'numeric', month: 'long' }).format(new Date());
        setIdTo = (await vocab.createSet(name, '', null, set.folder_id)).id;
      }
      const toSet = vocab.sets.find((item) => item.id === setIdTo);
      await vocab.moveCards(selected, setIdTo);
      notify(t('vocab.select.moved', { count: selected.length, set: toSet?.title ?? '' }));
      stopSelecting();
      if (target === '__new') navigate(`/vocabulary/sets/${setIdTo}`);
    } catch {
      notify(t('vocab.errors.save'), 'error');
    }
  };

  const removeSet = async () => {
    try {
      await vocab.deleteSet(set.id);
      notify(t('vocab.set.deleted'));
      navigate('/vocabulary');
    } catch {
      notify(t('vocab.errors.save'), 'error');
    }
  };

  return (
    <>
      <DocumentTitle title={`${set.title} · ${t('vocab.title')}`} noindex />
      <Container className="pt-8 pb-4 sm:pt-12">
        <Link to="/vocabulary" className="text-link inline-flex items-center gap-1.5 text-sm">
          <ArrowLeft className="h-4 w-4" aria-hidden />
          {t('vocab.title')}
        </Link>

        <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            {renaming ? (
              <RenameForm
                initial={set.title}
                onCancel={() => setRenaming(false)}
                onSave={async (title) => {
                  setRenaming(false);
                  await vocab.updateSet(set.id, { title }).catch(() => notify(t('vocab.errors.save'), 'error'));
                }}
              />
            ) : (
              <div className="flex items-center gap-2">
                <h1 className="font-display text-3xl font-semibold tracking-tight break-words text-ink sm:text-4xl">{set.title}</h1>
                <button type="button" className="icon-btn icon-btn-sm" onClick={() => setRenaming(true)} aria-label={t('vocab.set.rename')} title={t('vocab.set.rename')}>
                  <Pencil className="h-4 w-4" aria-hidden />
                </button>
              </div>
            )}
            <p className="mt-2 text-sm text-muted">
              {t('vocab.set.cards', { count: cards.length })} · {t('vocab.status.mastered')} {counts.mastered}
            </p>
            <label className="mt-3 inline-flex items-center gap-2 text-sm text-muted">
              <Folder className="h-4 w-4" aria-hidden />
              <span className="sr-only">{t('vocab.folders.label')}</span>
              <select
                className="field-control !min-h-9 !w-auto !py-0 !pr-8 text-sm"
                value={set.folder_id ?? ''}
                onChange={(event) =>
                  void vocab
                    .updateSet(set.id, { folder_id: event.target.value || null })
                    .catch(() => notify(t('vocab.errors.save'), 'error'))
                }
              >
                <option value="">{t('vocab.folders.none')}</option>
                {vocab.folders.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setImporting(true)}>
              <Upload className="h-4 w-4" aria-hidden />
              {t('vocab.io.import')}
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setExporting(true)} disabled={!cards.length}>
              <Download className="h-4 w-4" aria-hidden />
              {t('vocab.io.export')}
            </button>
            {confirmDelete ? (
              <span className="inline-flex items-center gap-1">
                <button type="button" className="btn btn-sm !bg-danger !text-white" onClick={() => void removeSet()}>
                  {t('vocab.set.confirmDelete')}
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmDelete(false)}>
                  {t('vocab.cancel')}
                </button>
              </span>
            ) : (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmDelete(true)}>
                <Trash2 className="h-4 w-4" aria-hidden />
                {t('vocab.set.delete')}
              </button>
            )}
          </div>
        </div>

        <h2 className="mt-10 text-xs font-bold tracking-[0.18em] text-muted uppercase">{t('vocab.study')}</h2>
        <p className="vocab-howto mt-3">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden />
          <span>{t('vocab.reviewTab.gamesFree')}</span>
        </p>
        <p className="mt-6 text-sm text-muted">{t('vocab.levels.intro')}</p>
        {LEVELS.map((level) => (
          <section key={level} className="mt-5">
            <h3 className="flex items-baseline gap-2 text-sm font-semibold text-ink">
              <span className={cn('vocab-level-dot', `is-${level}`)} aria-hidden />
              {t(`vocab.levels.${level}`)}
              <span className="font-normal text-faint">{t(`vocab.levels.${level}Hint`)}</span>
            </h3>
            <div className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {MODES.filter((item) => item.level === level && item.mode !== 'review').map(({ mode, icon: Icon, minCards }) => {
                const tooFew = cards.length < minCards;
                return (
                  <Link
                    key={mode}
                    to={`/vocabulary/sets/${set.id}/${mode}`}
                    className={cn('vocab-mode', tooFew && 'is-disabled')}
                    aria-disabled={tooFew}
                    onClick={(event) => tooFew && event.preventDefault()}
                  >
                    <Icon className="h-5 w-5" aria-hidden />
                    <span className="mt-3 block font-semibold text-ink">{t(`vocab.modes.${mode}.name`)}</span>
                    <span className="mt-0.5 block text-xs leading-snug text-muted">
                      {tooFew ? t('vocab.modes.needCards', { count: minCards }) : t(`vocab.modes.${mode}.text`)}
                    </span>
                  </Link>
                );
              })}
            </div>
          </section>
        ))}

        <div className="mt-10 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-2xl font-semibold tracking-tight text-ink">{t('vocab.cards')}</h2>
          <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
            <label className="relative min-w-0 flex-1 sm:max-w-64">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-faint" aria-hidden />
              <input
                className="field-control !min-h-10 !pl-9 text-sm"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t('vocab.search')}
                aria-label={t('vocab.search')}
              />
            </label>
            <button
              type="button"
              className={cn('btn btn-ghost btn-sm', starredOnly && 'text-accent')}
              aria-pressed={starredOnly}
              onClick={() => setStarredOnly((value) => !value)}
            >
              <Star className="h-4 w-4" fill={starredOnly ? 'currentColor' : 'none'} aria-hidden />
              {t('vocab.starred')}
            </button>
            {cards.length ? (
              <button
                type="button"
                className={cn('btn btn-ghost btn-sm', selecting && 'text-accent')}
                aria-pressed={selecting}
                onClick={() => (selecting ? stopSelecting() : setSelecting(true))}
              >
                <CheckSquare className="h-4 w-4" aria-hidden />
                {t('vocab.select.toggle')}
              </button>
            ) : null}
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setAdding(true)}>
              <Plus className="h-4 w-4" aria-hidden />
              {t('vocab.card.add')}
            </button>
          </div>
        </div>

        {selecting ? (
          <div className="vocab-select-bar">
            <span className="font-semibold text-ink tabular-nums">{t('vocab.select.count', { count: selected.length })}</span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelected(shown.map((card) => card.id))}>
              {t('vocab.select.all')}
            </button>
            {addedToday.length ? (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelected(addedToday)}>
                {t('vocab.select.today', { count: addedToday.length })}
              </button>
            ) : null}
            <span className="flex-1" />
            <button type="button" className="btn btn-primary btn-sm" disabled={!selected.length} onClick={() => setAdding2(selected)}>
              <FolderPlus className="h-4 w-4" aria-hidden />
              {t('vocab.add.toSet')}
            </button>
            <select
              className="field-control !min-h-9 !w-auto !py-0 !pr-8 text-sm"
              value=""
              disabled={!selected.length}
              onChange={(event) => void moveSelected(event.target.value)}
              aria-label={t('vocab.select.moveTo')}
            >
              <option value="">{t('vocab.select.moveTo')}</option>
              {vocab.sets
                .filter((item) => item.id !== set.id)
                .map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title}
                  </option>
                ))}
              <option value="__new">{t('vocab.select.newSet')}</option>
            </select>
            {confirmBulkDelete ? (
              <button
                type="button"
                className="btn btn-sm !bg-danger !text-white"
                onClick={() => {
                  // Words added from other sets only leave this set; this set's own words are deleted.
                  const own = cards.filter((card) => selected.includes(card.id) && card.set_id === set.id).map((card) => card.id);
                  const linked = selected.filter((id) => !own.includes(id));
                  void Promise.all([own.length ? vocab.deleteCards(own) : null, linked.length ? vocab.removeFromSet(linked, set.id) : null]).catch(() =>
                    notify(t('vocab.errors.save'), 'error'),
                  );
                  stopSelecting();
                }}
              >
                {t('vocab.select.confirmDelete', { count: selected.length })}
              </button>
            ) : (
              <button type="button" className="btn btn-ghost btn-sm" disabled={!selected.length} onClick={() => setConfirmBulkDelete(true)}>
                <Trash2 className="h-4 w-4" aria-hidden />
                {t('vocab.card.delete')}
              </button>
            )}
          </div>
        ) : null}

        {adding ? (
          <CardForm
            className="mt-4"
            keepOpen
            onCancel={() => setAdding(false)}
            onSave={async (term, definition) => {
              await vocab.addCards(set.id, [{ term, definition }]).catch(() => notify(t('vocab.errors.save'), 'error'));
            }}
          />
        ) : null}

        {cards.length === 0 && !adding ? (
          <div className="mt-6 rounded-card border border-dashed border-line px-6 py-10 text-center text-sm text-muted">
            {t('vocab.card.empty')}
          </div>
        ) : (
          <div className="mt-5 space-y-3">
            {groups.map((group) =>
              group.cards.length ? (
                <section key={group.key} className={cn('word-group', group.key === groups[0]?.key && 'is-today')}>
                  <button
                    type="button"
                    className="word-group-head"
                    aria-expanded={isOpen(group.key)}
                    onClick={() => setOpenGroups((value) => ({ ...value, [group.key]: !isOpen(group.key) }))}
                  >
                    <span className="word-group-icon" aria-hidden>
                      <CalendarDays className="h-3.5 w-3.5" />
                    </span>
                    <span className="min-w-0 flex-1 text-left">
                      <span className="block truncate font-semibold text-ink first-letter:uppercase">{group.title}</span>
                    </span>
                    <span className="word-group-count tabular-nums">{group.cards.length}</span>
                    <ChevronDown className={cn('h-4 w-4 shrink-0 text-muted transition-transform', isOpen(group.key) && 'rotate-180')} aria-hidden />
                  </button>
                  {isOpen(group.key) ? (
                    <ul className="word-list">
                      {group.cards.map((card) => (
                        <CardRow
                          key={card.id}
                          card={card}
                          setId={set.id}
                          onAddToSet={() => setAdding2([card.id])}
                          selecting={selecting}
                          checked={selected.includes(card.id)}
                          onToggle={() => toggle(card.id)}
                        />
                      ))}
                    </ul>
                  ) : null}
                </section>
              ) : null,
            )}
          </div>
        )}
        {cards.length > 0 && shown.length === 0 ? <p className="mt-6 text-center text-sm text-faint">{t('vocab.noMatches')}</p> : null}
      </Container>

      {importing ? (
        <ImportDialog
          onClose={() => setImporting(false)}
          onImport={async (rows) => {
            await vocab.addCards(set.id, rows);
            notify(t('vocab.io.imported', { count: rows.length }));
          }}
        />
      ) : null}
      {adding2 ? <AddToSetDialog cardIds={adding2} onClose={() => setAdding2(null)} onDone={stopSelecting} /> : null}
      {exporting ? <ExportDialog onClose={() => setExporting(false)} cards={cards} title={set.title} /> : null}
    </>
  );
}

function RenameForm({ initial, onSave, onCancel }: { initial: string; onSave: (title: string) => void; onCancel: () => void }) {
  const { t } = useTranslation();
  const [value, setValue] = useState(initial);
  return (
    <form
      className="flex max-w-xl items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (value.trim()) onSave(value.trim());
      }}
    >
      <input className="field-control flex-1 text-lg font-semibold" value={value} onChange={(event) => setValue(event.target.value)} maxLength={120} autoFocus aria-label={t('vocab.set.name')} />
      <button type="submit" className="icon-btn" aria-label={t('vocab.save')}>
        <Check className="h-4 w-4" aria-hidden />
      </button>
      <button type="button" className="icon-btn" onClick={onCancel} aria-label={t('vocab.cancel')}>
        <X className="h-4 w-4" aria-hidden />
      </button>
    </form>
  );
}

function CardForm({
  initial,
  onSave,
  onCancel,
  keepOpen = false,
  className,
}: {
  initial?: { term: string; definition: string; explanation?: string };
  onSave: (term: string, definition: string, explanation: string) => Promise<void> | void;
  onCancel: () => void;
  /** Adding: the form clears and stays for the next word. */
  keepOpen?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const [term, setTerm] = useState(initial?.term ?? '');
  const [definition, setDefinition] = useState(initial?.definition ?? '');
  const [explanation, setExplanation] = useState(initial?.explanation ?? '');
  const termRef = useRef<HTMLInputElement>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!term.trim()) return;
    await onSave(term.trim(), definition.trim(), explanation.trim());
    if (keepOpen) {
      setTerm('');
      setDefinition('');
      termRef.current?.focus();
    }
  };

  return (
    <form onSubmit={submit} className={cn('lux-card rounded-card p-4', className)} onKeyDown={(event) => event.key === 'Escape' && onCancel()}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-xs font-bold tracking-[0.14em] text-muted uppercase">{t('vocab.card.term')}</span>
          <input ref={termRef} className="field-control" value={term} onChange={(event) => setTerm(event.target.value)} maxLength={400} autoFocus lang="en" />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-bold tracking-[0.14em] text-muted uppercase">{t('vocab.card.definition')}</span>
          <input className="field-control" value={definition} onChange={(event) => setDefinition(event.target.value)} maxLength={1000} />
        </label>
        {initial ? (
          <label className="block sm:col-span-2">
            <span className="mb-1 block text-xs font-bold tracking-[0.14em] text-muted uppercase">{t('vocab.card.explanation')}</span>
            <input className="field-control" value={explanation} onChange={(event) => setExplanation(event.target.value)} maxLength={1000} lang="en" />
          </label>
        ) : null}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
        {keepOpen ? <span className="mr-auto text-xs text-faint">{t('vocab.card.enterHint')}</span> : null}
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>
          {keepOpen ? t('vocab.done') : t('vocab.cancel')}
        </button>
        <button type="submit" className="btn btn-primary btn-sm" disabled={!term.trim()}>
          {keepOpen ? <Plus className="h-4 w-4" aria-hidden /> : <Check className="h-4 w-4" aria-hidden />}
          {keepOpen ? t('vocab.card.add') : t('vocab.save')}
        </button>
      </div>
    </form>
  );
}

function CardRow({
  card,
  setId,
  onAddToSet,
  selecting,
  checked,
  onToggle,
}: {
  card: VocabCard;
  /** The set this list shows: a word added here from another set only leaves it. */
  setId: string;
  onAddToSet: () => void;
  selecting: boolean;
  checked: boolean;
  onToggle: () => void;
}) {
  const { t, i18n } = useTranslation();
  const vocab = useVocab();
  const { notify } = useToast();
  const [editing, setEditing] = useState(false);
  const [simplifying, setSimplifying] = useState(false);
  const [open, setOpen] = useState(false);
  const needsHelp = !card.explanation || !card.example;

  // Plain-words explanation and an easy example for a card typed in or imported.
  const simplify = async () => {
    setSimplifying(true);
    try {
      const uiLanguage = (i18n.resolvedLanguage ?? 'en') as UiLanguage;
      const result = await explainSelection({
        selection: card.term,
        context: card.context,
        language: 'en',
        target: !card.definition && uiLanguage !== 'en' ? uiLanguage : null,
        level: 'B1',
        title: '',
      });
      await vocab.updateCard(card.id, {
        explanation: card.explanation || result.explanation,
        example: result.example || card.example,
        ...(!card.definition && result.translation ? { definition: result.translation, definition_lang: uiLanguage } : {}),
      });
    } catch {
      notify(t('vocab.simplify.failed'), 'error');
    } finally {
      setSimplifying(false);
    }
  };

  if (editing) {
    return (
      <li>
        <CardForm
          initial={card}
          onCancel={() => setEditing(false)}
          onSave={async (term, definition, explanation) => {
            setEditing(false);
            await vocab.updateCard(card.id, { term, definition, explanation }).catch(() => notify(t('vocab.errors.save'), 'error'));
          }}
        />
      </li>
    );
  }

  const details = Boolean((card.explanation && card.explanation !== card.definition) || card.example || card.context || needsHelp);
  return (
    <li className={cn('word-row', checked && 'is-checked', open && 'is-open')}>
      <div className="word-row-main" onClick={selecting ? onToggle : details ? () => setOpen((value) => !value) : undefined}>
        {selecting ? (
          <button type="button" className="shrink-0 text-accent" aria-pressed={checked} aria-label={card.term} onClick={(event) => { event.stopPropagation(); onToggle(); }}>
            {checked ? <CheckSquare className="h-5 w-5" aria-hidden /> : <Square className="h-5 w-5 text-faint" aria-hidden />}
          </button>
        ) : null}
        <div className="word-row-text">
          <span className="flex min-w-0 items-center gap-1">
            <span className="truncate font-semibold text-ink" lang="en">{card.term}</span>
            {card.starred ? <Star className="h-3 w-3 shrink-0 text-accent" fill="currentColor" aria-hidden /> : null}
          </span>
          <span className="truncate text-sm text-muted">{card.definition || '—'}</span>
        </div>
        {card.set_id !== setId ? (
          <span className="word-row-sets">
            <span className="word-set-chip">{vocab.sets.find((item) => item.id === card.set_id)?.title ?? '—'}</span>
          </span>
        ) : null}
        <div className={cn('word-row-actions', selecting && 'pointer-events-none opacity-40')} onClick={(event) => event.stopPropagation()}>
          <SpeakButton text={card.term} />
          <button
            type="button"
            className={cn('icon-btn icon-btn-sm', card.starred && 'text-accent')}
            onClick={() => void vocab.updateCard(card.id, { starred: !card.starred }).catch(() => undefined)}
            aria-pressed={card.starred}
            aria-label={t('vocab.star')}
            title={t('vocab.star')}
          >
            <Star className="h-4 w-4" fill={card.starred ? 'currentColor' : 'none'} aria-hidden />
          </button>
          <button type="button" className="icon-btn icon-btn-sm" onClick={onAddToSet} aria-label={t('vocab.add.toSet')} title={t('vocab.add.toSet')}>
            <FolderPlus className="h-4 w-4" aria-hidden />
          </button>
          <button type="button" className="icon-btn icon-btn-sm" onClick={() => setEditing(true)} aria-label={t('vocab.card.edit')} title={t('vocab.card.edit')}>
            <Pencil className="h-4 w-4" aria-hidden />
          </button>
          {card.set_id !== setId ? (
            <button
              type="button"
              className="icon-btn icon-btn-sm hover:!text-danger"
              onClick={() => void vocab.removeFromSet([card.id], setId).catch(() => notify(t('vocab.errors.save'), 'error'))}
              aria-label={t('vocab.card.removeFromSet')}
              title={t('vocab.card.removeFromSet')}
            >
              <FolderMinus className="h-4 w-4" aria-hidden />
            </button>
          ) : (
            <button
              type="button"
              className="icon-btn icon-btn-sm hover:!text-danger"
              onClick={() => void vocab.deleteCards([card.id]).catch(() => notify(t('vocab.errors.save'), 'error'))}
              aria-label={t('vocab.card.delete')}
              title={t('vocab.card.delete')}
            >
              <Trash2 className="h-4 w-4" aria-hidden />
            </button>
          )}
        </div>
        {details && !selecting ? (
          <ChevronDown className={cn('word-row-chevron', open && 'rotate-180')} aria-hidden />
        ) : null}
      </div>
      {open && !selecting ? (
        <div className="word-row-details">
          {card.explanation && card.explanation !== card.definition ? (
            <p className="text-xs leading-relaxed text-muted" lang="en">
              {card.explanation}
            </p>
          ) : null}
          {card.example ? (
            <p className="vocab-usage" lang="en">
              <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>
                <span className="sr-only">{t('vocab.card.example')}: </span>
                {card.example}
              </span>
            </p>
          ) : null}
          {card.context ? (
            <p className="vocab-usage is-book" lang="en">
              <BookOpen className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>
                <span className="sr-only">{t('vocab.card.fromBook')}: </span>“{card.context}”
              </span>
            </p>
          ) : null}
          {needsHelp ? (
            <button type="button" className="vocab-simplify" onClick={() => void simplify()} disabled={simplifying}>
              {simplifying ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Sparkles className="h-3.5 w-3.5" aria-hidden />}
              {t('vocab.simplify.action')}
            </button>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
