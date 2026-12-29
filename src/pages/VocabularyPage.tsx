import { useMemo, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { BookOpen, CalendarDays, CalendarRange, Check, Folder, FolderPlus, Layers, Library, Pencil, Plus, Repeat, Trash2, Upload, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Container } from '@/components/common/Container';
import { DocumentTitle } from '@/components/common/DocumentTitle';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorState } from '@/components/common/ErrorState';
import { Skeleton } from '@/components/common/Skeleton';
import { useToast } from '@/components/common/Toast';
import { PageHero } from '@/components/scene/PageHero';
import { ImportDialog } from '@/components/vocab/ImportExport';
import { MonthPlans } from '@/components/vocab/MonthPlan';
import { NotReady } from '@/components/vocab/NotReady';
import { nextReviewIn, reviewQueue } from '@/components/vocab/games/Review';
import { ReviewLadder, useInDays } from '@/components/vocab/Ladder';
import { ReviewWords } from '@/components/vocab/ReviewWords';
import { WordsByDay } from '@/components/vocab/WordsByDay';
import { cardsInSets, useVocab } from '@/hooks/useVocab';
import type { VocabCard } from '@/types/vocab';
import { cardStatus } from '@/utils/srs';
import { cn } from '@/utils/cn';

export function countStatuses(cards: VocabCard[]) {
  const counts = { new: 0, learning: 0, mastered: 0 };
  for (const card of cards) counts[cardStatus(card)] += 1;
  return counts;
}

export function VocabularyPage() {
  const { t } = useTranslation();
  const vocab = useVocab();
  const navigate = useNavigate();
  const { notify } = useToast();
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [importing, setImporting] = useState(false);
  const [params, setParams] = useSearchParams();
  const folderParam = params.get('folder');
  // Two separate parts: "Words" (by day, sets and folders, free games) and "Review" (3 → 7 → 30 days).
  const tab = params.get('tab') === 'review' ? 'review' : params.get('tab') === 'plan' ? 'plan' : 'words';
  const view = tab === 'words' && (params.get('view') === 'sets' || folderParam) ? 'sets' : 'days';
  const openDay = params.get('day');
  const folder = vocab.folders.find((item) => item.id === folderParam) ?? null;
  const [newFolder, setNewFolder] = useState<string | null>(null);
  const [renamingFolder, setRenamingFolder] = useState<string | null>(null);
  const [confirmFolderDelete, setConfirmFolderDelete] = useState(false);
  const due = useMemo(() => reviewQueue(vocab.cards).length, [vocab.cards]);
  const nextIn = useMemo(() => nextReviewIn(vocab.cards), [vocab.cards]);
  const inDays = useInDays();
  const shownSets = folder ? vocab.sets.filter((set) => set.folder_id === folder.id) : vocab.sets;
  const folderCards = useMemo(() => {
    if (!folder) return [];
    return cardsInSets(vocab, vocab.sets.filter((set) => set.folder_id === folder.id).map((set) => set.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folder, vocab.sets, vocab.cards, vocab.links]);
  const openFolder = (id: string | null) => {
    setConfirmFolderDelete(false);
    setRenamingFolder(null);
    setParams(id ? { view: 'sets', folder: id } : { view: 'sets' }, { replace: true });
  };
  const addFolder = async (event: FormEvent) => {
    event.preventDefault();
    if (!newFolder?.trim()) return;
    try {
      const made = await vocab.createFolder(newFolder);
      setNewFolder(null);
      openFolder(made.id);
    } catch {
      notify(t('vocab.errors.save'), 'error');
    }
  };
  const bySet = useMemo(() => {
    const map = new Map<string, VocabCard[]>();
    const byId = new Map(vocab.cards.map((card) => [card.id, card]));
    for (const card of vocab.cards) map.set(card.set_id, [...(map.get(card.set_id) ?? []), card]);
    for (const link of vocab.links) {
      const card = byId.get(link.card_id);
      if (card && card.set_id !== link.set_id) map.set(link.set_id, [...(map.get(link.set_id) ?? []), card]);
    }
    return map;
  }, [vocab.cards, vocab.links]);

  if (vocab.authLoading) return <div className="min-h-[40vh]" />;
  if (!vocab.signedIn) return <Navigate to="/login?next=/vocabulary" replace />;

  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (!newTitle.trim()) return;
    try {
      const set = await vocab.createSet(newTitle, '', null, folder?.id ?? null);
      navigate(`/vocabulary/sets/${set.id}?add=1`);
    } catch {
      notify(t('vocab.errors.save'), 'error');
    }
  };

  return (
    <>
      <DocumentTitle title={t('vocab.title')} noindex />
      <PageHero
        scene="library"
        eyebrow={t('vocab.eyebrow')}
        title={t('vocab.title')}
        lead={t('vocab.lead')}
      />

      <Container>
        {vocab.status === 'loading' || vocab.status === 'idle' ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 3 }, (_, i) => (
              <Skeleton key={i} className="h-40 rounded-card" />
            ))}
          </div>
        ) : vocab.status === 'not_ready' ? (
          <NotReady />
        ) : vocab.status === 'error' ? (
          <ErrorState onRetry={vocab.reload} />
        ) : (
          <>
            <div className="vocab-tabs" role="tablist" aria-label={t('vocab.title')}>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'words'}
                className={cn('vocab-tab', tab === 'words' && 'is-active')}
                onClick={() => setParams({}, { replace: true })}
              >
                <Library className="h-4 w-4" aria-hidden />
                {t('vocab.tabs.words')}
                <span className="opacity-60 tabular-nums">{vocab.cards.length}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'review'}
                className={cn('vocab-tab', tab === 'review' && 'is-active')}
                onClick={() => setParams({ tab: 'review' }, { replace: true })}
              >
                <Repeat className="h-4 w-4" aria-hidden />
                {t('vocab.tabs.review')}
                {due ? <span className="vocab-tab-badge tabular-nums">{due}</span> : null}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'plan'}
                className={cn('vocab-tab', tab === 'plan' && 'is-active')}
                onClick={() => setParams({ tab: 'plan' }, { replace: true })}
              >
                <CalendarRange className="h-4 w-4" aria-hidden />
                {t('vocab.tabs.plan')}
              </button>
            </div>

            {tab === 'plan' ? (
              <MonthPlans />
            ) : tab === 'review' ? (
              <>
                <div className="lux-panel mt-6 flex flex-col gap-4 rounded-card p-5 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-bold tracking-[0.18em] text-muted uppercase">{t('vocab.review.today')}</p>
                    <p className="mt-1 flex items-baseline gap-3">
                      <span className="font-display text-4xl font-semibold tracking-tight text-ink tabular-nums">{due}</span>
                      <span className="text-sm text-muted">
                        {due
                          ? t('vocab.review.waiting', { count: due })
                          : nextIn !== null && vocab.cards.length
                            ? `${t('vocab.review.nothingDetail')} ${t('vocab.review.nextIn', { when: inDays(Math.max(1, nextIn)) })}`
                            : t('vocab.review.allDone')}
                      </span>
                    </p>
                    <p className="mt-2 text-xs leading-relaxed text-faint">{t('vocab.reviewTab.separate')}</p>
                  </div>
                  <Link
                    to="/vocabulary/review"
                    className="btn btn-primary shrink-0"
                    aria-disabled={!due}
                    onClick={(event) => !due && event.preventDefault()}
                    style={!due ? { opacity: 0.5, pointerEvents: 'none' } : undefined}
                  >
                    <Repeat className="h-4 w-4" aria-hidden />
                    {t('vocab.review.start')}
                  </Link>
                </div>
                {vocab.folders.length ? (
                  <div className="mt-4 flex flex-wrap gap-2">
                    {vocab.folders.map((item) => {
                      const count = reviewQueue(cardsInSets(vocab, vocab.sets.filter((set) => set.folder_id === item.id).map((set) => set.id))).length;
                      return count ? (
                        <Link key={item.id} to={`/vocabulary/review?folder=${item.id}`} className="vocab-folder-chip">
                          <Folder className="h-4 w-4" aria-hidden />
                          {item.title}
                          <span className="font-semibold text-accent tabular-nums">{count}</span>
                        </Link>
                      ) : null;
                    })}
                  </div>
                ) : null}
                {vocab.cards.length ? <ReviewLadder cards={vocab.cards} className="mt-8" /> : null}
                {vocab.cards.length ? <ReviewWords cards={vocab.cards} /> : null}
              </>
            ) : (
              <>
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
              <div className="seg" role="radiogroup" aria-label={t('vocab.view.label')}>
                <button type="button" role="radio" aria-checked={view === 'days'} className="seg-item inline-flex items-center" onClick={() => setParams({}, { replace: true })}>
                  <CalendarDays className="mr-1.5 h-4 w-4" aria-hidden />
                  {t('vocab.view.days')}
                </button>
                <button type="button" role="radio" aria-checked={view === 'sets'} className="seg-item inline-flex items-center" onClick={() => openFolder(null)}>
                  <Layers className="mr-1.5 h-4 w-4" aria-hidden />
                  {t('vocab.view.sets')}
                </button>
              </div>
            </div>

            {view === 'days' ? (
              vocab.cards.length ? (
                <WordsByDay openDay={openDay} />
              ) : (
                <EmptyState
                  className="mt-6"
                  icon={<BookOpen />}
                  title={t('vocab.empty.title')}
                  description={t('vocab.empty.text')}
                  action={
                    <Link to="/books" className="btn btn-primary">
                      {t('vocab.empty.cta')}
                    </Link>
                  }
                />
              )
            ) : (
              <>
            <div className="mt-6 flex flex-wrap items-center gap-2" role="tablist" aria-label={t('vocab.folders.label')}>
              <button
                type="button"
                role="tab"
                aria-selected={!folder}
                className={cn('vocab-folder-chip', !folder && 'is-active')}
                onClick={() => openFolder(null)}
              >
                <Layers className="h-4 w-4" aria-hidden />
                {t('vocab.folders.all')}
                <span className="opacity-60 tabular-nums">{vocab.sets.length}</span>
              </button>
              {vocab.folders.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={folder?.id === item.id}
                  className={cn('vocab-folder-chip', folder?.id === item.id && 'is-active')}
                  onClick={() => openFolder(item.id)}
                >
                  <Folder className="h-4 w-4" aria-hidden />
                  {item.title}
                  <span className="opacity-60 tabular-nums">{vocab.sets.filter((set) => set.folder_id === item.id).length}</span>
                </button>
              ))}
              {newFolder !== null ? (
                <form onSubmit={addFolder} className="flex items-center gap-1">
                  <input
                    className="field-control !min-h-10 !w-48 text-sm"
                    value={newFolder}
                    onChange={(event) => setNewFolder(event.target.value)}
                    placeholder={t('vocab.folders.namePlaceholder')}
                    aria-label={t('vocab.folders.name')}
                    maxLength={120}
                    autoFocus
                    onKeyDown={(event) => event.key === 'Escape' && setNewFolder(null)}
                  />
                  <button type="submit" className="icon-btn icon-btn-sm" aria-label={t('vocab.set.create')} disabled={!newFolder.trim()}>
                    <Check className="h-4 w-4" aria-hidden />
                  </button>
                  <button type="button" className="icon-btn icon-btn-sm" aria-label={t('vocab.cancel')} onClick={() => setNewFolder(null)}>
                    <X className="h-4 w-4" aria-hidden />
                  </button>
                </form>
              ) : (
                <button type="button" className="vocab-folder-chip is-add" onClick={() => setNewFolder('')}>
                  <FolderPlus className="h-4 w-4" aria-hidden />
                  {t('vocab.folders.new')}
                </button>
              )}
            </div>

            <div className="mt-6 flex flex-wrap items-end justify-between gap-4">
              {folder ? (
                <div className="min-w-0">
                  {renamingFolder !== null ? (
                    <form
                      className="flex items-center gap-2"
                      onSubmit={(event) => {
                        event.preventDefault();
                        if (!renamingFolder.trim()) return;
                        void vocab.renameFolder(folder.id, renamingFolder.trim()).catch(() => notify(t('vocab.errors.save'), 'error'));
                        setRenamingFolder(null);
                      }}
                    >
                      <input
                        className="field-control !min-h-11 text-lg font-semibold"
                        value={renamingFolder}
                        onChange={(event) => setRenamingFolder(event.target.value)}
                        maxLength={120}
                        autoFocus
                        aria-label={t('vocab.folders.name')}
                      />
                      <button type="submit" className="icon-btn" aria-label={t('vocab.save')}>
                        <Check className="h-4 w-4" aria-hidden />
                      </button>
                    </form>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-display text-2xl font-semibold tracking-tight break-words text-ink">{folder.title}</h2>
                      <button type="button" className="icon-btn icon-btn-sm" onClick={() => setRenamingFolder(folder.title)} aria-label={t('vocab.set.rename')} title={t('vocab.set.rename')}>
                        <Pencil className="h-4 w-4" aria-hidden />
                      </button>
                      {confirmFolderDelete ? (
                        <span className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            className="btn btn-sm !bg-danger !text-white"
                            onClick={() => {
                              void vocab.deleteFolder(folder.id).catch(() => notify(t('vocab.errors.save'), 'error'));
                              openFolder(null);
                            }}
                          >
                            {t('vocab.folders.confirmDelete')}
                          </button>
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmFolderDelete(false)}>
                            {t('vocab.cancel')}
                          </button>
                        </span>
                      ) : (
                        <button type="button" className="icon-btn icon-btn-sm hover:!text-danger" onClick={() => setConfirmFolderDelete(true)} aria-label={t('vocab.folders.delete')} title={t('vocab.folders.delete')}>
                          <Trash2 className="h-4 w-4" aria-hidden />
                        </button>
                      )}
                    </div>
                  )}
                  <p className="mt-1 text-sm text-muted">
                    {t('vocab.set.cards', { count: folderCards.length })}
                    {confirmFolderDelete ? ` · ${t('vocab.folders.deleteHint')}` : ''}
                  </p>
                </div>
              ) : (
                <h2 className="font-display text-2xl font-semibold tracking-tight text-ink">{t('vocab.sets')}</h2>
              )}
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn btn-secondary" onClick={() => setImporting(true)}>
                  <Upload className="h-4 w-4" aria-hidden />
                  {t('vocab.io.import')}
                </button>
                <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
                  <Plus className="h-4 w-4" aria-hidden />
                  {t('vocab.set.new')}
                </button>
              </div>
            </div>

            {creating ? (
              <form onSubmit={create} className="lux-card mt-4 flex flex-col gap-3 rounded-card p-4 sm:flex-row sm:items-center">
                <input
                  className="field-control flex-1"
                  value={newTitle}
                  onChange={(event) => setNewTitle(event.target.value)}
                  placeholder={t('vocab.set.namePlaceholder')}
                  aria-label={t('vocab.set.name')}
                  maxLength={120}
                  autoFocus
                />
                <div className="flex gap-2">
                  <button type="button" className="btn btn-ghost" onClick={() => setCreating(false)}>
                    {t('vocab.cancel')}
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={!newTitle.trim()}>
                    <Plus className="h-4 w-4" aria-hidden />
                    {t('vocab.set.create')}
                  </button>
                </div>
              </form>
            ) : null}

            {vocab.sets.length === 0 ? (
              <EmptyState
                className="mt-6"
                icon={<BookOpen />}
                title={t('vocab.empty.title')}
                description={t('vocab.empty.text')}
                action={
                  <Link to="/books" className="btn btn-primary">
                    {t('vocab.empty.cta')}
                  </Link>
                }
              />
            ) : shownSets.length === 0 ? (
              <div className="mt-6 rounded-card border border-dashed border-line px-6 py-10 text-center text-sm text-muted">
                {t('vocab.folders.empty')}
              </div>
            ) : (
              <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {shownSets.map((set) => {
                  const cards = bySet.get(set.id) ?? [];
                  const counts = countStatuses(cards);
                  const pct = cards.length ? Math.round((counts.mastered / cards.length) * 100) : 0;
                  const inFolder = !folder && set.folder_id ? vocab.folders.find((item) => item.id === set.folder_id) : null;
                  return (
                    <Link key={set.id} to={`/vocabulary/sets/${set.id}`} className="lux-card lift focus-ring flex flex-col rounded-card p-5">
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="min-w-0 font-display text-lg font-semibold tracking-tight break-words text-ink">{set.title}</h3>
                        {set.book_id ? (
                          <span className="pill shrink-0" title={t('vocab.set.fromBook')}>
                            <BookOpen className="mr-1 h-3 w-3" aria-hidden />
                            {t('vocab.set.book')}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 text-sm text-muted">
                        {t('vocab.set.cards', { count: cards.length })}
                        {inFolder ? (
                          <span className="ml-2 inline-flex items-center gap-1 text-faint">
                            <Folder className="h-3.5 w-3.5" aria-hidden />
                            {inFolder.title}
                          </span>
                        ) : null}
                      </p>
                      <div className="mt-auto pt-6">
                        <div className="meter">
                          <div className="meter-fill" style={{ width: `${pct}%` }} />
                        </div>
                        <div className="mt-2 flex justify-between text-xs text-faint">
                          <span>{t('vocab.set.masteredPct', { pct })}</span>
                        </div>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}

              </>
            )}
              </>
            )}

            <div className="mt-10 rounded-card border border-dashed border-line px-5 py-4 text-sm leading-relaxed text-muted">
              {t('vocab.tip')}
            </div>
          </>
        )}
      </Container>

      {importing ? (
        <ImportDialog
          askTitle
          onClose={() => setImporting(false)}
          onImport={async (rows, title) => {
            const set = await vocab.createSet(title, '', null, folder?.id ?? null);
            await vocab.addCards(set.id, rows);
            notify(t('vocab.io.imported', { count: rows.length }));
            navigate(`/vocabulary/sets/${set.id}`);
          }}
        />
      ) : null}
    </>
  );
}
