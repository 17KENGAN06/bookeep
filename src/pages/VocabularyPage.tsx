import { useMemo, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { BookOpen, FolderPlus, Layers, Plus, Repeat, Sparkles, Upload, type LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Container } from '@/components/common/Container';
import { DocumentTitle } from '@/components/common/DocumentTitle';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorState } from '@/components/common/ErrorState';
import { Skeleton } from '@/components/common/Skeleton';
import { useToast } from '@/components/common/Toast';
import { PageHero } from '@/components/scene/PageHero';
import { ImportDialog } from '@/components/vocab/ImportExport';
import { NotReady } from '@/components/vocab/NotReady';
import { reviewQueue } from '@/components/vocab/games/Review';
import { useVocab } from '@/hooks/useVocab';
import type { VocabCard } from '@/types/vocab';
import { cardStatus } from '@/utils/srs';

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
  const due = useMemo(() => reviewQueue(vocab.cards).length, [vocab.cards]);
  const totals = useMemo(() => countStatuses(vocab.cards), [vocab.cards]);
  const bySet = useMemo(() => {
    const map = new Map<string, VocabCard[]>();
    for (const card of vocab.cards) map.set(card.set_id, [...(map.get(card.set_id) ?? []), card]);
    return map;
  }, [vocab.cards]);

  if (vocab.authLoading) return <div className="min-h-[40vh]" />;
  if (!vocab.signedIn) return <Navigate to="/login?next=/vocabulary" replace />;

  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (!newTitle.trim()) return;
    try {
      const set = await vocab.createSet(newTitle);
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
        aside={
          vocab.status === 'ready' ? (
            <div className="lux-panel w-full rounded-card p-5 lg:ml-auto lg:w-80">
              <p className="text-[11px] font-bold tracking-[0.18em] text-muted uppercase">{t('vocab.review.today')}</p>
              <p className="mt-2 font-display text-4xl font-semibold tracking-tight text-ink tabular-nums">{due}</p>
              <p className="mt-1 text-sm text-muted">{due ? t('vocab.review.waiting', { count: due }) : t('vocab.review.allDone')}</p>
              <Link
                to="/vocabulary/review"
                className="btn btn-primary mt-4 w-full"
                aria-disabled={!due}
                onClick={(event) => !due && event.preventDefault()}
                style={!due ? { opacity: 0.5, pointerEvents: 'none' } : undefined}
              >
                <Repeat className="h-4 w-4" aria-hidden />
                {t('vocab.review.start')}
              </Link>
            </div>
          ) : null
        }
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
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Stat icon={Layers} label={t('vocab.stats.words')} value={vocab.cards.length} />
              <Stat icon={Sparkles} label={t('vocab.status.new')} value={totals.new} />
              <Stat icon={Repeat} label={t('vocab.status.learning')} value={totals.learning} />
              <Stat icon={BookOpen} label={t('vocab.status.mastered')} value={totals.mastered} accent />
            </div>

            <div className="mt-10 flex flex-wrap items-end justify-between gap-4">
              <h2 className="font-display text-2xl font-semibold tracking-tight text-ink">{t('vocab.sets')}</h2>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn btn-secondary" onClick={() => setImporting(true)}>
                  <Upload className="h-4 w-4" aria-hidden />
                  {t('vocab.io.import')}
                </button>
                <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
                  <FolderPlus className="h-4 w-4" aria-hidden />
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
            ) : (
              <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {vocab.sets.map((set) => {
                  const cards = bySet.get(set.id) ?? [];
                  const counts = countStatuses(cards);
                  const setDue = reviewQueue(cards).length;
                  const pct = cards.length ? Math.round((counts.mastered / cards.length) * 100) : 0;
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
                      <p className="mt-1 text-sm text-muted">{t('vocab.set.cards', { count: cards.length })}</p>
                      <div className="mt-auto pt-6">
                        <div className="meter">
                          <div className="meter-fill" style={{ width: `${pct}%` }} />
                        </div>
                        <div className="mt-2 flex justify-between text-xs text-faint">
                          <span>{t('vocab.set.masteredPct', { pct })}</span>
                          {setDue ? <span className="font-semibold text-accent">{t('vocab.set.due', { count: setDue })}</span> : null}
                        </div>
                      </div>
                    </Link>
                  );
                })}
              </div>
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
            const set = await vocab.createSet(title);
            await vocab.addCards(set.id, rows);
            notify(t('vocab.io.imported', { count: rows.length }));
            navigate(`/vocabulary/sets/${set.id}`);
          }}
        />
      ) : null}
    </>
  );
}

function Stat({ icon: Icon, label, value, accent = false }: { icon: LucideIcon; label: string; value: number; accent?: boolean }) {
  return (
    <div className="lux-card flex flex-col justify-between rounded-card px-4 py-4 sm:px-5">
      <div className="flex items-start justify-between gap-2">
        <p className="text-[10px] leading-snug font-bold tracking-[0.18em] text-muted uppercase sm:text-[11px]">{label}</p>
        <Icon className={accent ? 'h-4 w-4 shrink-0 text-accent' : 'h-4 w-4 shrink-0 text-faint'} aria-hidden />
      </div>
      <p className="mt-3 font-display text-2xl font-semibold tracking-tight text-ink tabular-nums sm:text-[2rem]">{value}</p>
    </div>
  );
}
