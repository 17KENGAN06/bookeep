import type { ReactNode } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { Check, MessageCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Container } from '@/components/common/Container';
import { DocumentTitle } from '@/components/common/DocumentTitle';
import { useAuth } from '@/hooks/useAuth';
import { useBookAccess } from '@/hooks/useBookAccess';
import { CorrectionCard } from '@/components/practice/CorrectionCard';

/** Writing practice is for subscribers only (testers and admins count). The server checks it too. */
export function PracticeGate({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const location = useLocation();
  const { user, isLoading, isConfigured } = useAuth();
  const access = useBookAccess();

  if (isConfigured && !isLoading && !user) {
    return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  }
  if (!access.ready) return <div className="min-h-[60vh]" />;
  if (access.hasFullAccess) return <>{children}</>;

  return (
    <>
      <DocumentTitle title={t('practice.title')} noindex />
      <Container className="max-w-5xl py-14 sm:py-20">
        <div className="feature-panel grid gap-10 px-6 py-10 sm:px-10 sm:py-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.95fr)] lg:items-center">
          <div>
            <div className="mb-6">
              <span aria-hidden className="icon-tile text-accent">
                <MessageCircle />
              </span>
            </div>
            <p className="eyebrow">{t('practice.locked.eyebrow')}</p>
            <h1 className="mt-3 font-display text-2xl font-semibold tracking-tight text-ink sm:text-3xl">{t('practice.locked.title')}</h1>
            <p className="mt-3 max-w-md text-sm leading-relaxed text-muted sm:text-[0.9375rem]">{t('practice.locked.text')}</p>
            <ul className="mt-6 max-w-sm space-y-2 text-sm text-ink/90">
              {(['correct', 'topics', 'books'] as const).map((key) => (
                <li key={key} className="flex items-start gap-2.5">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden />
                  {t(`practice.locked.perks.${key}`)}
                </li>
              ))}
            </ul>
            <div className="mt-8 flex flex-wrap gap-2">
              <Link to="/subscribe" className="btn btn-primary">
                {t('practice.locked.cta')}
              </Link>
            </div>
          </div>

          {/* A sample of what the learner gets, so the value is visible before paying. */}
          <div aria-hidden className="practice-sample pointer-events-none select-none">
            <div className="practice-bubble practice-bubble--ai">{t('practice.locked.sample.ai')}</div>
            <div className="practice-bubble practice-bubble--user">{t('practice.locked.sample.user')}</div>
            <CorrectionCard
              original={t('practice.locked.sample.user')}
              upperLevel="B2"
              correction={{
                ok: false,
                corrected: t('practice.locked.sample.corrected'),
                natural: t('practice.locked.sample.natural'),
                phrases: [
                  { phrase: t('practice.locked.sample.phrase1'), meaning: t('practice.locked.sample.meaning1') },
                  { phrase: t('practice.locked.sample.phrase2'), meaning: t('practice.locked.sample.meaning2') },
                ],
                mistakes: [
                  { wrong: 'go', right: 'went', why: t('practice.locked.sample.why1') },
                  { wrong: 'in', right: 'to', why: t('practice.locked.sample.why2') },
                ],
                minor: t('practice.locked.sample.minor'),
                note: '',
              }}
            />
          </div>
        </div>
      </Container>
    </>
  );
}
