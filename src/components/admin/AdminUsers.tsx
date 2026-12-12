import { useCallback, useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/common/Button';
import { useToast } from '@/components/common/Toast';
import { useAuth } from '@/hooks/useAuth';
import { forgetBookAccess } from '@/hooks/useBookAccess';
import {
  fetchAdminUsers,
  fetchAdminUsersOverview,
  fetchAdminUserStats,
  isMissingFunction,
  isStripeManaged,
  setPremium,
  setTester,
  type AdminUserFilter,
  type AdminUserOverview,
  type AdminUserStats,
} from '@/services/adminUsers';
import { cn } from '@/utils/cn';

const ACTIVE = new Set(['trialing', 'active', 'past_due']);
const FILTERS: AdminUserFilter[] = ['all', 'new', 'active', 'premium'];
const PREMIUM_STEPS: Array<{ days: number | null; key: string }> = [
  { days: 7, key: 'week' },
  { days: 30, key: 'month' },
  { days: 365, key: 'year' },
  { days: null, key: 'forever' },
];
const DAY = 24 * 60 * 60 * 1000;

type LoadState = 'loading' | 'success' | 'error';

function hasPremium(user: AdminUserOverview) {
  if (!user.subscription_status || !ACTIVE.has(user.subscription_status)) return false;
  return !user.subscription_end || new Date(user.subscription_end).getTime() > Date.now() - DAY;
}

/** Users panel: who signed up, what they do on the site, Premium and tester access by hand. */
export function AdminUsers() {
  const { t, i18n } = useTranslation();
  const { notify } = useToast();
  const { user } = useAuth();
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<AdminUserFilter>('all');
  const [users, setUsers] = useState<AdminUserOverview[]>([]);
  const [stats, setStats] = useState<AdminUserStats | null>(null);
  const [status, setStatus] = useState<LoadState>('loading');
  // Migration 014 not run yet: the old list (011) without activity or Premium buttons.
  const [legacy, setLegacy] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async (value: string, which: AdminUserFilter) => {
    setStatus('loading');
    try {
      const [list, totals] = await Promise.all([fetchAdminUsersOverview(value, which), fetchAdminUserStats()]);
      setUsers(list);
      setStats(totals);
      setLegacy(false);
      setStatus('success');
    } catch (error) {
      if (!isMissingFunction(error)) {
        console.error('Users list failed', error);
        setStatus('error');
        return;
      }
      try {
        const list = await fetchAdminUsers(value);
        setUsers(
          list.map((item) => ({
            ...item,
            provider: null,
            subscription_manual: false,
            last_read_at: null,
            books_started: 0,
            pages_week: 0,
            pages_total: 0,
            words_saved: 0,
            explains_total: 0,
          })),
        );
        setStats(null);
        setLegacy(true);
        setStatus('success');
      } catch (fallbackError) {
        console.error('Users list failed', fallbackError);
        setStatus('error');
      }
    }
  }, []);

  // Wait for a pause in typing before asking the database.
  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(query), 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    void load(search, filter);
  }, [load, search, filter]);

  const lang = i18n.resolvedLanguage ?? 'en';
  const dateOf = (value: string | null) => (value ? new Date(value).toLocaleDateString(lang) : '—');
  const ago = (value: string | null) => {
    if (!value) return t('admin.users.never');
    const diff = Date.now() - new Date(value).getTime();
    const format = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' });
    if (diff < 60 * 60 * 1000) return format.format(-Math.max(1, Math.round(diff / 60000)), 'minute');
    if (diff < DAY) return format.format(-Math.round(diff / 3600000), 'hour');
    if (diff < 30 * DAY) return format.format(-Math.round(diff / DAY), 'day');
    return dateOf(value);
  };

  async function toggleTester(target: AdminUserOverview) {
    const enabled = !target.is_tester;
    setBusy(target.id);
    try {
      await setTester(target.id, enabled);
      setUsers((list) => list.map((item) => (item.id === target.id ? { ...item, is_tester: enabled } : item)));
      if (target.id === user?.id) forgetBookAccess();
      notify(enabled ? t('admin.testers.granted', { email: target.email ?? '' }) : t('admin.testers.revoked', { email: target.email ?? '' }));
    } catch (error) {
      console.error('Tester change failed', error);
      notify(t('admin.testers.error'), 'error');
    } finally {
      setBusy(null);
    }
  }

  async function changePremium(target: AdminUserOverview, days: number | null) {
    const email = target.email ?? target.id;
    if (days === 0 && !window.confirm(t('admin.users.revokeConfirm', { email }))) return;
    setBusy(target.id);
    try {
      const end = await setPremium(target.id, days);
      setUsers((list) =>
        list.map((item) =>
          item.id === target.id
            ? {
                ...item,
                subscription_status: days === 0 ? 'canceled' : 'active',
                subscription_end: days === 0 ? new Date().toISOString() : end,
                subscription_manual: true,
              }
            : item,
        ),
      );
      if (target.id === user?.id) forgetBookAccess();
      notify(
        days === 0
          ? t('admin.users.premiumRevoked', { email })
          : end
            ? t('admin.users.premiumUntil', { email, date: dateOf(end) })
            : t('admin.users.premiumForever', { email }),
      );
      void fetchAdminUserStats().then(setStats).catch(() => undefined);
    } catch (error) {
      console.error('Premium change failed', error);
      notify(isStripeManaged(error) ? t('admin.users.stripeManaged') : t('admin.users.premiumError'), 'error');
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="mt-8 rounded-2xl border border-line bg-surface p-5 sm:p-6">
      <div>
        <h2 className="font-display text-xl font-semibold text-ink">{t('admin.users.title')}</h2>
        <p className="mt-2 max-w-2xl text-sm text-muted">{t('admin.users.lead')}</p>
      </div>

      {stats ? (
        <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {(
            [
              ['total', stats.total],
              ['newToday', stats.new_today],
              ['newWeek', stats.new_week],
              ['newMonth', stats.new_month],
              ['activeWeek', stats.active_week],
              ['premium', stats.premium],
            ] as const
          ).map(([key, value]) => (
            <div key={key} className="rounded-xl border border-line bg-bg px-3.5 py-3">
              <dt className="text-[0.68rem] tracking-[0.12em] text-muted uppercase">{t(`admin.users.stats.${key}`)}</dt>
              <dd className="font-display mt-1 text-2xl font-semibold text-ink">{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      {legacy ? (
        <p className="mt-5 rounded-xl border border-line bg-surface-2/60 px-4 py-3 text-sm text-muted">{t('admin.users.needsMigration')}</p>
      ) : null}

      <div className="mt-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <label className="relative block w-full max-w-md">
          <span className="sr-only">{t('admin.testers.search')}</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('admin.testers.search')}
            className="focus-ring w-full rounded-xl border border-line bg-bg py-2.5 pr-3 pl-9 text-sm text-ink"
          />
        </label>
        {legacy ? null : (
          <div role="radiogroup" aria-label={t('admin.users.filterLabel')} className="flex flex-wrap gap-2">
            {FILTERS.map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={filter === value}
                onClick={() => setFilter(value)}
                className={cn(
                  'focus-ring rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors',
                  filter === value ? 'border-accent bg-accent text-on-accent' : 'border-line text-muted hover:text-ink',
                )}
              >
                {t(`admin.users.filters.${value}`)}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="mt-5">
        {status === 'error' ? (
          <div className="flex flex-wrap items-center gap-3 text-sm text-muted">
            <span>{t('admin.testers.loadError')}</span>
            <Button type="button" variant="secondary" className="min-h-10 px-3 text-xs" onClick={() => void load(search, filter)}>
              {t('admin.testers.retry')}
            </Button>
          </div>
        ) : status === 'loading' && users.length === 0 ? (
          <p className="text-sm text-muted">{t('admin.testers.loading')}</p>
        ) : users.length === 0 ? (
          <p className="text-sm text-muted">{t('admin.testers.empty')}</p>
        ) : (
          <ul className={cn('divide-y divide-line/70 overflow-hidden rounded-xl border border-line', status === 'loading' && 'opacity-60')}>
            {users.map((item) => {
              const premium = hasPremium(item);
              const stripe = premium && !item.subscription_manual && item.subscription_status !== null && !legacy;
              const isNew = Date.now() - new Date(item.created_at).getTime() < 7 * DAY;
              const read = item.books_started > 0 || item.pages_total > 0;
              const locked = Boolean(busy) && busy !== item.id;
              return (
                <li key={item.id} className="flex flex-col gap-3 px-4 py-4">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-ink">
                      {item.email ?? item.id}
                      {item.id === user?.id ? <span className="ml-2 text-xs text-muted">({t('admin.testers.you')})</span> : null}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted">
                      {isNew ? <span className="pill pill-accent">{t('admin.users.badgeNew')}</span> : null}
                      {item.is_admin ? <span className="pill pill-accent">{t('admin.testers.badgeAdmin')}</span> : null}
                      {item.is_tester ? <span className="pill pill-accent">{t('admin.testers.badgeTester')}</span> : null}
                      {premium ? (
                        <span className="pill">
                          {item.subscription_end
                            ? t('admin.users.badgePremiumUntil', { date: dateOf(item.subscription_end) })
                            : t('admin.users.badgePremiumForever')}
                          {legacy ? '' : ` · ${item.subscription_manual ? t('admin.users.sourceManual') : t('admin.users.sourceStripe')}`}
                        </span>
                      ) : null}
                      <span>{t('admin.testers.registered', { date: dateOf(item.created_at) })}</span>
                      {item.provider ? <span>· {item.provider === 'google' ? 'Google' : 'Email'}</span> : null}
                      <span>· {t('admin.users.lastSignIn', { when: ago(item.last_sign_in_at) })}</span>
                    </div>
                    {legacy ? null : (
                      <p className="mt-1.5 text-xs text-muted">
                        {read
                          ? [
                              t('admin.users.lastRead', { when: ago(item.last_read_at) }),
                              t('admin.users.books', { count: item.books_started }),
                              t('admin.users.pages', { week: item.pages_week, total: item.pages_total }),
                              t('admin.users.words', { count: item.words_saved }),
                              t('admin.users.explains', { count: item.explains_total }),
                            ].join(' · ')
                          : [
                              t('admin.users.notReading'),
                              item.words_saved ? t('admin.users.words', { count: item.words_saved }) : null,
                              item.explains_total ? t('admin.users.explains', { count: item.explains_total }) : null,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {legacy ? null : stripe ? (
                      <span className="text-xs text-muted">{t('admin.users.stripeManaged')}</span>
                    ) : (
                      <>
                        <span className="mr-1 text-xs font-semibold text-ink">{t('admin.users.premiumLabel')}</span>
                        {PREMIUM_STEPS.map((step) => (
                          <Button
                            key={step.key}
                            type="button"
                            variant="secondary"
                            className="min-h-9 px-3 text-xs"
                            disabled={locked || busy === item.id || (step.days === null && premium && !item.subscription_end)}
                            onClick={() => void changePremium(item, step.days)}
                          >
                            {t(`admin.users.give.${step.key}`)}
                          </Button>
                        ))}
                        {premium ? (
                          <Button
                            type="button"
                            variant="ghost"
                            className="min-h-9 px-3 text-xs"
                            disabled={locked || busy === item.id}
                            onClick={() => void changePremium(item, 0)}
                          >
                            {t('admin.users.revoke')}
                          </Button>
                        ) : null}
                      </>
                    )}
                    {item.is_admin && !item.is_tester ? null : (
                      <Button
                        type="button"
                        variant={item.is_tester ? 'secondary' : 'quiet'}
                        className="min-h-9 px-3 text-xs sm:ml-auto"
                        isLoading={busy === item.id}
                        disabled={locked}
                        onClick={() => void toggleTester(item)}
                      >
                        {item.is_tester ? t('admin.testers.revoke') : t('admin.testers.grant')}
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
