import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  ClipboardCheck,
  Dumbbell,
  GraduationCap,
  LoaderCircle,
  MessageCircle,
  Minus,
  Phone,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, NavLink, Outlet, useNavigate, useSearchParams } from 'react-router-dom';
import { Container } from '@/components/common/Container';
import { DocumentTitle } from '@/components/common/DocumentTitle';
import { SpeakButton } from '@/components/vocab/kit';
import { ReportView } from '@/components/coach/ReportView';
import { TranslateButton, TranslationText, useLineTranslation } from '@/components/coach/Translate';
import {
  COACH_TYPES,
  deleteReport,
  listReports,
  type PracticeReport,
  getDrill,
  getOverview,
  getTest,
  readGoals,
  readPracticeSetup,
  sameAnswer,
  saveGoals,
  savePracticeLanguage,
  sendDrillResult,
  sendTestResult,
  type CoachOverview,
  type DrillItem,
  type TestItem,
  type WeekGoals,
} from '@/services/coach';
import { PracticeError, type PracticeErrorCode } from '@/services/practice';
import type { BookLanguage, UiLanguage } from '@/types/book';
import { cn } from '@/utils/cn';

const errorCode = (error: unknown): PracticeErrorCode => (error instanceof PracticeError ? error.code : 'failed');

/* ── Layout: tabs over every coach page ─────────────────── */

export function CoachLayout() {
  const { t } = useTranslation();
  const tabs = [
    { to: '/coach', end: true, icon: Target, label: t('coach.tabs.overview') },
    { to: '/coach/chat', end: false, icon: MessageCircle, label: t('coach.tabs.talk') },
    { to: '/coach/drills', end: false, icon: Dumbbell, label: t('coach.tabs.drills') },
    { to: '/coach/reports', end: false, icon: ClipboardCheck, label: t('coach.tabs.reports') },
    { to: '/coach/test', end: false, icon: GraduationCap, label: t('coach.tabs.test') },
  ];
  return (
    <>
      <Container className="max-w-5xl pt-5 sm:pt-7">
        <nav className="coach-tabs" aria-label={t('coach.title')}>
          {tabs.map((tab) => (
            <NavLink key={tab.to} to={tab.to} end={tab.end} className={({ isActive }) => cn('coach-tab', isActive && 'is-active')}>
              <tab.icon className="h-4 w-4" aria-hidden />
              <span>{tab.label}</span>
            </NavLink>
          ))}
        </nav>
      </Container>
      <Outlet />
    </>
  );
}

/* ── Shared bits ────────────────────────────────────────── */

function useCoachLanguage() {
  const [language, setLanguage] = useState<BookLanguage>(() => readPracticeSetup().language);
  const change = (next: BookLanguage) => {
    savePracticeLanguage(next);
    setLanguage(next);
  };
  return [language, change] as const;
}

function LanguageSeg({ language, onChange }: { language: BookLanguage; onChange: (language: BookLanguage) => void }) {
  const { t } = useTranslation();
  return (
    <div className="seg" role="radiogroup" aria-label={t('practice.setup.language')}>
      {(['en', 'fi'] as const).map((item) => (
        <button key={item} type="button" role="radio" aria-checked={language === item} className="seg-item" onClick={() => onChange(item)}>
          {item === 'en' ? 'English' : 'Suomi'}
        </button>
      ))}
    </div>
  );
}

function ErrorLine({ code, onRetry }: { code: PracticeErrorCode; onRetry?: () => void }) {
  const { t } = useTranslation();
  return (
    <p className="practice-error">
      {t(`practice.errors.${code}`)}
      {onRetry && code !== 'subscription_required' && code !== 'daily_limit' ? (
        <button type="button" className="text-link ml-2 inline-flex items-center gap-1" onClick={onRetry}>
          <RotateCcw className="h-3.5 w-3.5" aria-hidden />
          {t('practice.errors.retry')}
        </button>
      ) : null}
    </p>
  );
}

// The overview is fetched once per language per visit; the drill page reuses it for the weak spots.
const overviewCache = new Map<string, CoachOverview>();

function useOverview(language: BookLanguage, ui: UiLanguage) {
  const key = `${language}:${ui}`;
  const [data, setData] = useState<CoachOverview | null>(() => overviewCache.get(key) ?? null);
  const [error, setError] = useState<PracticeErrorCode | null>(null);
  const [loading, setLoading] = useState(false);
  const load = useCallback(
    async (refresh = false) => {
      setLoading(true);
      setError(null);
      try {
        const next = await getOverview(language, ui, refresh);
        overviewCache.set(key, next);
        setData(next);
      } catch (err) {
        setError(errorCode(err));
      } finally {
        setLoading(false);
      }
    },
    [key, language, ui],
  );
  useEffect(() => {
    setData(overviewCache.get(key) ?? null);
    void load();
  }, [key, load]);
  return { data, error, loading, reload: load };
}

/* ── Overview ───────────────────────────────────────────── */

function Ring({ value, goal, label, icon: Icon }: { value: number; goal: number; label: string; icon: typeof Phone }) {
  const share = goal ? Math.min(1, value / goal) : 0;
  const r = 30;
  const c = 2 * Math.PI * r;
  return (
    <div className="coach-ring">
      <div className="relative h-[76px] w-[76px]">
        <svg viewBox="0 0 76 76" className="h-full w-full -rotate-90" aria-hidden>
          <circle cx="38" cy="38" r={r} className="coach-ring-track" />
          <circle cx="38" cy="38" r={r} className="coach-ring-fill" strokeDasharray={c} strokeDashoffset={c * (1 - share)} />
        </svg>
        <span className="absolute inset-0 grid place-items-center">
          {share >= 1 ? <Check className="h-6 w-6 text-accent" aria-hidden /> : <Icon className="h-5 w-5 text-muted" aria-hidden />}
        </span>
      </div>
      <p className="mt-2 text-sm font-semibold text-ink tabular-nums">
        {value} / {goal}
      </p>
      <p className="text-xs text-muted">{label}</p>
    </div>
  );
}

function Trend({ trend }: { trend: 'up' | 'down' | 'flat' | 'new' }) {
  const { t } = useTranslation();
  if (trend === 'down')
    return (
      <span className="coach-trend coach-trend--good">
        <ArrowDownRight className="h-3.5 w-3.5" aria-hidden />
        {t('coach.trend.down')}
      </span>
    );
  if (trend === 'up')
    return (
      <span className="coach-trend coach-trend--bad">
        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
        {t('coach.trend.up')}
      </span>
    );
  if (trend === 'flat')
    return (
      <span className="coach-trend">
        <Minus className="h-3.5 w-3.5" aria-hidden />
        {t('coach.trend.flat')}
      </span>
    );
  return <span className="coach-trend">{t('coach.trend.new')}</span>;
}

export function CoachOverviewPage() {
  const { t, i18n } = useTranslation();
  const ui = (i18n.resolvedLanguage ?? 'en') as UiLanguage;
  const [language, setLanguage] = useCoachLanguage();
  const { data, error, loading, reload } = useOverview(language, ui);
  const [goals, setGoals] = useState<WeekGoals>(readGoals);
  const [editGoals, setEditGoals] = useState(false);
  const ready = data?.ready ? data : null;
  const profile = ready?.profile ?? null;
  const tips = useMemo(() => new Map((profile?.focus ?? []).map((item) => [item.category, item.tip])), [profile]);
  const testDue = !profile?.testAt || Date.now() - Date.parse(profile.testAt) > 30 * 86_400_000;
  const date = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString(ui, { day: 'numeric', month: 'short' }) : '');

  const step = (key: keyof WeekGoals, delta: number) => {
    const max = key === 'messages' ? 200 : 14;
    const next = { ...goals, [key]: Math.max(1, Math.min(max, goals[key] + delta * (key === 'messages' ? 5 : 1))) };
    setGoals(next);
    saveGoals(next);
  };

  return (
    <Container className="max-w-5xl py-8 sm:py-10">
      <DocumentTitle title={t('coach.title')} noindex />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">{t('coach.eyebrow')}</p>
          <h1 className="display-title mt-3 !text-[clamp(1.75rem,4vw,2.75rem)]">{t('coach.overview.title')}</h1>
        </div>
        <LanguageSeg language={language} onChange={setLanguage} />
      </div>

      {error && !data ? (
        <div className="mt-8">
          <ErrorLine code={error} onRetry={() => void reload()} />
        </div>
      ) : null}
      {!data && !error ? (
        <div className="mt-10 flex items-center gap-2 text-muted">
          <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden />
          {t('coach.loading')}
        </div>
      ) : null}

      {data ? (
        <div className="coach-grid mt-8">
          {/* Profile */}
          <section className="feature-panel coach-card coach-profile">
            <div className="flex items-start justify-between gap-3">
              <h2 className="coach-h2">
                <Sparkles className="h-4 w-4 text-accent" aria-hidden />
                {t('coach.profile.title')}
              </h2>
              <div className="flex flex-wrap justify-end gap-1.5">
                {profile?.levelEstimate ? (
                  <span className="pill" title={t('coach.profile.estimate')}>
                    {t('coach.profile.estimateShort')} {profile.levelEstimate}
                  </span>
                ) : null}
                {profile?.testLevel ? (
                  <span className="pill pill-accent" title={t('coach.profile.test')}>
                    {t('coach.profile.testShort')} {profile.testLevel}
                  </span>
                ) : null}
              </div>
            </div>
            {profile?.summary ? (
              <>
                <p className="mt-3 leading-relaxed text-ink">{profile.summary}</p>
                {profile.strengths.length ? (
                  <div className="mt-4">
                    <p className="practice-label">{t('coach.profile.strengths')}</p>
                    <ul className="mt-1.5 flex flex-wrap gap-1.5">
                      {profile.strengths.map((item) => (
                        <li key={item} className="coach-chip">
                          <Check className="h-3.5 w-3.5 text-accent" aria-hidden />
                          {item}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                <p className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-faint">
                  {t('coach.profile.updated', { date: date(profile.summaryAt) })}
                  <button type="button" className="text-link inline-flex items-center gap-1" onClick={() => void reload(true)} disabled={loading}>
                    <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} aria-hidden />
                    {t('coach.profile.refresh')}
                  </button>
                </p>
              </>
            ) : (
              <p className="mt-3 text-muted">{ready && ready.turns >= 8 ? t('coach.profile.soon') : t('coach.profile.empty', { count: ready?.turns ?? 0 })}</p>
            )}
          </section>

          {/* Week plan */}
          <section className="feature-panel coach-card">
            <div className="flex items-center justify-between gap-3">
              <h2 className="coach-h2">
                <Target className="h-4 w-4 text-accent" aria-hidden />
                {t('coach.plan.title')}
              </h2>
              <button type="button" className="text-link text-sm" onClick={() => setEditGoals((value) => !value)}>
                {editGoals ? t('coach.plan.done') : t('coach.plan.edit')}
              </button>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2">
              {(
                [
                  ['calls', Phone, ready?.week.calls ?? 0],
                  ['drills', Dumbbell, ready?.week.drills ?? 0],
                  ['messages', MessageCircle, ready?.week.messages ?? 0],
                ] as const
              ).map(([key, icon, value]) => (
                <div key={key} className="flex flex-col items-center">
                  <Ring value={value} goal={goals[key]} label={t(`coach.plan.${key}`)} icon={icon} />
                  {editGoals ? (
                    <div className="mt-2 flex items-center gap-1">
                      <button type="button" className="icon-btn icon-btn-sm" onClick={() => step(key, -1)} aria-label="−">
                        <Minus className="h-3.5 w-3.5" aria-hidden />
                      </button>
                      <button type="button" className="icon-btn icon-btn-sm" onClick={() => step(key, 1)} aria-label="+">
                        <Plus className="h-3.5 w-3.5" aria-hidden />
                      </button>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
            <p className="mt-4 text-xs text-faint">{t('coach.plan.note')}</p>
          </section>

          {/* Weak spots */}
          <section className="feature-panel coach-card coach-weak">
            <h2 className="coach-h2">
              <Dumbbell className="h-4 w-4 text-accent" aria-hidden />
              {t('coach.weak.title')}
            </h2>
            {!ready ? (
              <p className="mt-3 text-muted">{t('coach.weak.notReady')}</p>
            ) : ready.weak.length ? (
              <ol className="mt-4 space-y-3">
                {ready.weak.map((spot, index) => (
                  <li key={spot.category} className="coach-spot">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="coach-rank">{index + 1}</span>
                      <span className="font-semibold text-ink">{t(`coach.types.${spot.category}`)}</span>
                      <span className="text-xs text-muted tabular-nums">{t('coach.weak.count', { count: spot.count, share: spot.share })}</span>
                      <Trend trend={spot.trend} />
                    </div>
                    <div className="coach-bar mt-2" aria-hidden>
                      <span style={{ width: `${Math.max(4, Math.min(100, spot.share))}%` }} />
                    </div>
                    {spot.examples[0] ? (
                      <p className="mt-2 flex flex-wrap items-center gap-1.5 text-sm">
                        <span className="practice-wrong">{spot.examples[0].wrong}</span>
                        <ArrowRight className="h-3 w-3 text-faint" aria-hidden />
                        <span className="practice-right">{spot.examples[0].right}</span>
                      </p>
                    ) : null}
                    {tips.get(spot.category) ? <p className="mt-1.5 text-sm text-muted">{tips.get(spot.category)}</p> : null}
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      <Link className="btn btn-sm btn-primary" to={`/coach/drills?c=${spot.category}&learn=${language}`}>
                        <Dumbbell className="h-4 w-4" aria-hidden />
                        {t('coach.weak.drill')}
                      </Link>
                      <Link className="btn btn-sm btn-secondary" to={`/coach/chat?focus=${spot.category}&learn=${language}`}>
                        <MessageCircle className="h-4 w-4" aria-hidden />
                        {t('coach.weak.dialog')}
                      </Link>
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <div className="mt-3">
                <p className="text-muted">{t('coach.weak.empty')}</p>
                <Link className="btn btn-sm btn-primary mt-4" to="/coach/chat">
                  <MessageCircle className="h-4 w-4" aria-hidden />
                  {t('coach.weak.start')}
                </Link>
              </div>
            )}
          </section>

          {/* Level test */}
          <section className="feature-panel coach-card">
            <h2 className="coach-h2">
              <GraduationCap className="h-4 w-4 text-accent" aria-hidden />
              {t('coach.test.title')}
            </h2>
            {profile?.testLevel ? (
              <p className="mt-3 text-muted">
                {t('coach.test.last', { level: profile.testLevel, date: date(profile.testAt) })}
              </p>
            ) : (
              <p className="mt-3 text-muted">{t('coach.test.lead')}</p>
            )}
            <Link className={cn('btn btn-sm mt-4', testDue ? 'btn-primary' : 'btn-secondary')} to="/coach/test">
              {testDue ? t('coach.test.start') : t('coach.test.again')}
            </Link>
            {ready?.drillAccuracy !== null && ready?.drillAccuracy !== undefined ? (
              <p className="mt-4 text-xs text-faint">{t('coach.test.drillAccuracy', { value: ready.drillAccuracy })}</p>
            ) : null}
          </section>
        </div>
      ) : null}
    </Container>
  );
}

/* ── Drills ─────────────────────────────────────────────── */

type DrillRun = { category: string; items: DrillItem[]; index: number; answers: { given: string; ok: boolean }[] };

export function CoachDrillsPage() {
  const { t, i18n } = useTranslation();
  const ui = (i18n.resolvedLanguage ?? 'en') as UiLanguage;
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [language, setLanguage] = useCoachLanguage();
  const { data } = useOverview(language, ui);
  const weak = data?.ready ? data.weak : [];
  const [run, setRun] = useState<DrillRun | null>(null);
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<PracticeErrorCode | null>(null);
  const [saved, setSaved] = useState(false);

  const start = useCallback(
    async (category: string) => {
      setLoading(category);
      setError(null);
      setSaved(false);
      try {
        const examples = (overviewCache.get(`${language}:${ui}`) as { weak?: { category: string; examples: { wrong: string }[] }[] } | undefined)?.weak
          ?.find((spot) => spot.category === category)
          ?.examples.map((ex) => ex.wrong) ?? [];
        const result = await getDrill(language, ui, readPracticeSetup().level, category, examples);
        setRun({ category, items: result.items, index: 0, answers: [] });
      } catch (err) {
        setError(errorCode(err));
      } finally {
        setLoading(null);
      }
    },
    [language, ui],
  );

  // From the overview: /coach/drills?c=tenses starts that drill straight away.
  const fromLink = params.get('c');
  const started = useRef(false);
  useEffect(() => {
    if (!fromLink || started.current) return;
    const lang = params.get('learn');
    if ((lang === 'en' || lang === 'fi') && lang !== language) {
      setLanguage(lang);
      return;
    }
    if (!COACH_TYPES[language].includes(fromLink)) return;
    started.current = true;
    setParams({}, { replace: true });
    void start(fromLink);
  }, [fromLink, language, params, setLanguage, setParams, start]);

  const finished = run && run.index >= run.items.length;
  useEffect(() => {
    if (!run || !finished || saved) return;
    setSaved(true);
    void sendDrillResult(language, run.category, run.answers.filter((a) => a.ok).length, run.items.length).catch(() => undefined);
  }, [finished, language, run, saved]);

  if (run) {
    if (finished) {
      const correct = run.answers.filter((a) => a.ok).length;
      return (
        <Container className="max-w-2xl py-8 sm:py-10">
          <DocumentTitle title={t('coach.drills.title')} noindex />
          <div className="feature-panel coach-card text-center">
            <p className="eyebrow justify-center">{t(`coach.types.${run.category}`)}</p>
            <p className="mt-4 text-5xl font-bold text-ink tabular-nums">
              {correct}/{run.items.length}
            </p>
            <p className="mt-2 text-muted">{t(correct / run.items.length >= 0.75 ? 'coach.drills.great' : 'coach.drills.keepGoing')}</p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              <button type="button" className="btn btn-primary" onClick={() => void start(run.category)} disabled={Boolean(loading)}>
                {loading ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden /> : <RotateCcw className="h-4 w-4" aria-hidden />}
                {t('coach.drills.again')}
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => navigate(`/coach/chat?focus=${run.category}&learn=${language}`)}>
                <MessageCircle className="h-4 w-4" aria-hidden />
                {t('coach.weak.dialog')}
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setRun(null)}>
                {t('coach.drills.other')}
              </button>
            </div>
            {error ? (
              <div className="mt-4">
                <ErrorLine code={error} />
              </div>
            ) : null}
          </div>
        </Container>
      );
    }
    return (
      <DrillCard
        key={run.index}
        run={run}
        language={language}
        onAnswer={(answer) =>
          setRun((current) => (current ? { ...current, index: current.index + 1, answers: [...current.answers, answer] } : current))
        }
        onQuit={() => setRun(null)}
      />
    );
  }

  const weakSet = new Set(weak.map((spot) => spot.category));
  const others = COACH_TYPES[language].filter((type) => !weakSet.has(type));
  return (
    <Container className="max-w-5xl py-8 sm:py-10">
      <DocumentTitle title={t('coach.drills.title')} noindex />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">{t('coach.eyebrow')}</p>
          <h1 className="display-title mt-3 !text-[clamp(1.75rem,4vw,2.75rem)]">{t('coach.drills.title')}</h1>
          <p className="lead mt-3 max-w-2xl">{t('coach.drills.lead')}</p>
        </div>
        <LanguageSeg language={language} onChange={setLanguage} />
      </div>
      {error ? (
        <div className="mt-6">
          <ErrorLine code={error} />
        </div>
      ) : null}
      {weak.length ? (
        <>
          <p className="practice-label mt-8">{t('coach.drills.yours')}</p>
          <div className="coach-types mt-3">
            {weak.map((spot) => (
              <DrillTile key={spot.category} category={spot.category} weak loading={loading} onStart={start} language={language} />
            ))}
          </div>
        </>
      ) : null}
      <p className="practice-label mt-8">{weak.length ? t('coach.drills.all') : t('coach.drills.pick')}</p>
      <div className="coach-types mt-3">
        {others.map((category) => (
          <DrillTile key={category} category={category} loading={loading} onStart={start} language={language} />
        ))}
      </div>
    </Container>
  );
}

function DrillTile({
  category,
  weak,
  loading,
  onStart,
  language,
}: {
  category: string;
  weak?: boolean;
  loading: string | null;
  onStart: (category: string) => void;
  language: BookLanguage;
}) {
  const { t } = useTranslation();
  return (
    <div className={cn('coach-type', weak && 'coach-type--weak')}>
      <p className="font-semibold text-ink">{t(`coach.types.${category}`)}</p>
      <p className="mt-1 text-xs text-muted">{t(`coach.typeHints.${category}`)}</p>
      <div className="mt-3 flex flex-wrap gap-1.5">
        <button type="button" className="btn btn-sm btn-primary" onClick={() => onStart(category)} disabled={Boolean(loading)}>
          {loading === category ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden /> : <Dumbbell className="h-4 w-4" aria-hidden />}
          {t('coach.drills.exercises')}
        </button>
        <Link className="btn btn-sm btn-ghost" to={`/coach/chat?focus=${category}&learn=${language}`}>
          <MessageCircle className="h-4 w-4" aria-hidden />
          {t('coach.drills.dialogShort')}
        </Link>
      </div>
    </div>
  );
}

function DrillCard({
  run,
  language,
  onAnswer,
  onQuit,
}: {
  run: DrillRun;
  language: BookLanguage;
  onAnswer: (answer: { given: string; ok: boolean }) => void;
  onQuit: () => void;
}) {
  const { t } = useTranslation();
  const item = run.items[run.index];
  const promptLine = useLineTranslation(item.prompt, language);
  const [value, setValue] = useState(item.kind === 'fix' ? item.prompt : '');
  const [checked, setChecked] = useState<null | boolean>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    input.current?.focus({ preventScroll: true });
  }, []);

  const check = (event?: FormEvent) => {
    event?.preventDefault();
    if (checked !== null) {
      onAnswer({ given: value, ok: checked });
      return;
    }
    if (!value.trim()) return;
    const ok = [item.answer, ...item.accept].some((answer) => sameAnswer(value, answer));
    setChecked(ok);
  };

  return (
    <Container className="max-w-2xl py-8 sm:py-10">
      <DocumentTitle title={t('coach.drills.title')} noindex />
      <div className="flex items-center gap-3">
        <button type="button" className="icon-btn icon-btn-sm" onClick={onQuit} aria-label={t('coach.drills.quit')}>
          <X className="h-4 w-4" aria-hidden />
        </button>
        <div className="coach-progress flex-1" aria-hidden>
          <span style={{ width: `${(run.index / run.items.length) * 100}%` }} />
        </div>
        <span className="text-sm text-muted tabular-nums">
          {run.index + 1}/{run.items.length}
        </span>
      </div>
      <form className="feature-panel coach-card mt-5" onSubmit={check}>
        <p className="practice-label">
          {t(`coach.types.${run.category}`)} · {t(`coach.drills.kind.${item.kind}`)}
        </p>
        <div className="mt-3 flex items-start gap-2">
          <p className="coach-prompt flex-1">{item.prompt}</p>
          {item.kind !== 'translate' ? (
            <div className="flex shrink-0">
              <SpeakButton text={item.prompt.replace(/_{2,}/g, '…')} language={language} />
              <TranslateButton line={promptLine} />
            </div>
          ) : null}
        </div>
        {item.kind !== 'translate' ? <TranslationText line={promptLine} /> : null}
        <textarea
          ref={input}
          className="coach-input mt-4"
          rows={2}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              check();
            }
          }}
          readOnly={checked !== null}
          placeholder={t(`coach.drills.placeholder.${item.kind}`)}
          aria-label={t(`coach.drills.kind.${item.kind}`)}
        />
        {checked !== null ? (
          <div className={cn('coach-verdict mt-3', checked ? 'coach-verdict--ok' : 'coach-verdict--no')}>
            <p className="flex items-center gap-1.5 font-semibold">
              {checked ? <Check className="h-4 w-4" aria-hidden /> : <X className="h-4 w-4" aria-hidden />}
              {checked ? t('coach.drills.right') : t('coach.drills.wrong')}
            </p>
            {!checked ? <p className="mt-1 text-ink">{item.answer}</p> : null}
            {item.explain ? <p className="mt-1 text-sm text-muted">{item.explain}</p> : null}
            {!checked ? (
              <button type="button" className="text-link mt-2 text-sm" onClick={() => onAnswer({ given: value, ok: true })}>
                {t('coach.drills.iWasRight')}
              </button>
            ) : null}
          </div>
        ) : null}
        <div className="mt-4 flex justify-end">
          <button type="submit" className="btn btn-primary" disabled={checked === null && !value.trim()}>
            {checked === null ? t('coach.drills.check') : t('coach.drills.next')}
            <ArrowRight className="h-4 w-4" aria-hidden />
          </button>
        </div>
      </form>
    </Container>
  );
}

/* ── Level test ─────────────────────────────────────────── */

export function CoachTestPage() {
  const { t, i18n } = useTranslation();
  const ui = (i18n.resolvedLanguage ?? 'en') as UiLanguage;
  const [language, setLanguage] = useCoachLanguage();
  const [items, setItems] = useState<TestItem[] | null>(null);
  const [answers, setAnswers] = useState<number[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<PracticeErrorCode | null>(null);
  const [level, setLevel] = useState<string | null>(null);

  const start = async () => {
    setLoading(true);
    setError(null);
    setLevel(null);
    setAnswers([]);
    try {
      const result = await getTest(language, ui);
      setItems(result.items);
    } catch (err) {
      setError(errorCode(err));
    } finally {
      setLoading(false);
    }
  };

  const done = items && answers.length >= items.length;
  const scores = useMemo(() => {
    const result: Record<string, { correct: number; total: number }> = {};
    (items ?? []).forEach((item, index) => {
      const entry = (result[item.level] ??= { correct: 0, total: 0 });
      entry.total += 1;
      if (answers[index] === item.answer) entry.correct += 1;
    });
    return result;
  }, [answers, items]);

  useEffect(() => {
    if (!done || level) return;
    let cancelled = false;
    sendTestResult(language, scores)
      .then((result) => {
        if (!cancelled) setLevel(result.level);
      })
      .catch(() => {
        // Offline or before the migration: work the level out here.
        let local = 'A1';
        for (const name of ['A1', 'A2', 'B1', 'B2', 'C1']) {
          const s = scores[name];
          if (!s?.total || s.correct / s.total < 0.6) break;
          local = name;
        }
        if (!cancelled) setLevel(local);
      });
    overviewCache.clear();
    return () => {
      cancelled = true;
    };
  }, [done, language, level, scores]);

  if (items && !done) {
    const index = answers.length;
    const item = items[index];
    return (
      <Container className="max-w-2xl py-8 sm:py-10">
        <DocumentTitle title={t('coach.test.title')} noindex />
        <div className="flex items-center gap-3">
          <button type="button" className="icon-btn icon-btn-sm" onClick={() => setItems(null)} aria-label={t('coach.drills.quit')}>
            <X className="h-4 w-4" aria-hidden />
          </button>
          <div className="coach-progress flex-1" aria-hidden>
            <span style={{ width: `${(index / items.length) * 100}%` }} />
          </div>
          <span className="text-sm text-muted tabular-nums">
            {index + 1}/{items.length}
          </span>
        </div>
        <div className="feature-panel coach-card mt-5">
          <p className="coach-prompt">{item.question}</p>
          <div className="mt-5 grid gap-2 sm:grid-cols-2">
            {item.options.map((option, optionIndex) => (
              <button key={optionIndex} type="button" className="coach-option" onClick={() => setAnswers([...answers, optionIndex])}>
                {option}
              </button>
            ))}
          </div>
          <button type="button" className="text-link mt-4 text-sm" onClick={() => setAnswers([...answers, -1])}>
            {t('coach.test.dontKnow')}
          </button>
        </div>
      </Container>
    );
  }

  return (
    <Container className="max-w-2xl py-8 sm:py-10">
      <DocumentTitle title={t('coach.test.title')} noindex />
      {done ? (
        <div className="feature-panel coach-card text-center">
          <p className="eyebrow justify-center">{t('coach.test.result')}</p>
          {level ? <p className="mt-4 text-6xl font-bold text-accent">{level}</p> : <LoaderCircle className="mx-auto mt-6 h-6 w-6 animate-spin text-muted" />}
          <p className="mt-2 text-muted">{level ? t(`coach.levelNames.${level}`) : ''}</p>
          <ul className="mx-auto mt-6 max-w-sm space-y-2 text-left">
            {['A1', 'A2', 'B1', 'B2', 'C1'].map((name) => {
              const s = scores[name];
              if (!s) return null;
              return (
                <li key={name} className="flex items-center gap-3 text-sm">
                  <span className="w-7 font-semibold text-ink">{name}</span>
                  <div className="coach-bar flex-1">
                    <span style={{ width: `${(s.correct / s.total) * 100}%` }} />
                  </div>
                  <span className="w-10 text-right text-muted tabular-nums">
                    {s.correct}/{s.total}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="mx-auto mt-5 max-w-md text-xs text-faint">{t('coach.test.levelNote')}</p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <Link className="btn btn-primary" to="/coach">
              {t('coach.test.toOverview')}
            </Link>
            <button type="button" className="btn btn-ghost" onClick={() => setItems(null)}>
              {t('coach.test.close')}
            </button>
          </div>
        </div>
      ) : (
        <div className="feature-panel coach-card">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="eyebrow">{t('coach.eyebrow')}</p>
              <h1 className="display-title mt-3 !text-[clamp(1.75rem,4vw,2.5rem)]">{t('coach.test.title')}</h1>
            </div>
            <LanguageSeg language={language} onChange={setLanguage} />
          </div>
          <p className="lead mt-3">{t('coach.test.intro')}</p>
          <button type="button" className="btn btn-primary mt-6" onClick={() => void start()} disabled={loading}>
            {loading ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden /> : <GraduationCap className="h-4 w-4" aria-hidden />}
            {t('coach.test.start')}
          </button>
          {error ? (
            <div className="mt-4">
              <ErrorLine code={error} onRetry={() => void start()} />
            </div>
          ) : null}
        </div>
      )}
    </Container>
  );
}

/* ── Reviews of past conversations ──────────────────────── */

export function CoachReportsPage() {
  const { t, i18n } = useTranslation();
  const ui = (i18n.resolvedLanguage ?? 'en') as UiLanguage;
  const [language, setLanguage] = useCoachLanguage();
  const [reports, setReports] = useState<PracticeReport[] | null>(null);
  const [ready, setReady] = useState(true);
  const [error, setError] = useState<PracticeErrorCode | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const result = await listReports(language);
      setReady(result.ready);
      setReports(result.reports);
      setOpen((current) => current ?? result.reports[0]?.id ?? null);
    } catch (err) {
      setError(errorCode(err));
    }
  }, [language]);

  useEffect(() => {
    setReports(null);
    setOpen(null);
    void load();
  }, [load]);

  const remove = async (id: string) => {
    setConfirm(null);
    const before = reports;
    setReports((list) => (list ? list.filter((item) => item.id !== id) : list));
    try {
      await deleteReport(id);
    } catch (err) {
      setReports(before);
      setError(errorCode(err));
    }
  };

  const date = (iso: string) => new Date(iso).toLocaleString(ui, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  return (
    <Container className="max-w-3xl py-8 sm:py-10">
      <DocumentTitle title={t('coach.reports.title')} noindex />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">{t('coach.eyebrow')}</p>
          <h1 className="display-title mt-3 !text-[clamp(1.75rem,4vw,2.75rem)]">{t('coach.reports.title')}</h1>
          <p className="lead mt-3 max-w-2xl">{t('coach.reports.lead')}</p>
        </div>
        <LanguageSeg language={language} onChange={setLanguage} />
      </div>
      {error ? (
        <div className="mt-6">
          <ErrorLine code={error} onRetry={() => void load()} />
        </div>
      ) : null}
      {!reports && !error ? (
        <div className="mt-8 flex items-center gap-2 text-muted">
          <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden />
          {t('coach.loading')}
        </div>
      ) : null}
      {reports && !reports.length ? (
        <div className="feature-panel coach-card mt-8">
          <p className="text-muted">{ready ? t('coach.reports.empty') : t('coach.weak.notReady')}</p>
          <Link className="btn btn-sm btn-primary mt-4" to="/coach/chat">
            <Phone className="h-4 w-4" aria-hidden />
            {t('coach.reports.start')}
          </Link>
        </div>
      ) : null}
      {reports?.length ? (
        <ul className="mt-8 space-y-3">
          {reports.map((item) => {
            const expanded = open === item.id;
            return (
              <li key={item.id} className="feature-panel coach-card !py-4">
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 items-start gap-3 text-left"
                    onClick={() => setOpen(expanded ? null : item.id)}
                    aria-expanded={expanded}
                  >
                    <span className="coach-rank mt-0.5 shrink-0">
                      {item.source === 'call' ? <Phone className="h-3.5 w-3.5" aria-hidden /> : <MessageCircle className="h-3.5 w-3.5" aria-hidden />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold text-ink">{item.title || t(`coach.reports.${item.source}`)}</span>
                      <span className="mt-0.5 block text-xs text-muted">
                        {date(item.created_at)} · {t('coach.reports.turns', { count: item.turns })}
                        {item.report.level ? ` · ${item.report.level}` : ''}
                      </span>
                    </span>
                    <ChevronDown className={cn('mt-1 h-4 w-4 shrink-0 text-faint transition-transform', expanded && 'rotate-180')} aria-hidden />
                  </button>
                  <button
                    type="button"
                    className="icon-btn icon-btn-sm shrink-0"
                    onClick={() => setConfirm(confirm === item.id ? null : item.id)}
                    aria-label={t('coach.reports.delete')}
                    title={t('coach.reports.delete')}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </button>
                </div>
                {confirm === item.id ? (
                  <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
                    <button type="button" className="btn btn-sm btn-danger" onClick={() => void remove(item.id)}>
                      <Trash2 className="h-4 w-4" aria-hidden />
                      {t('coach.reports.delete')}
                    </button>
                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirm(null)}>
                      {t('practice.chat.cancel')}
                    </button>
                  </div>
                ) : null}
                {expanded ? (
                  <div className="mt-4 border-t border-line pt-4">
                    <ReportView report={item} />
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </Container>
  );
}
