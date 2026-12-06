import type { ReactNode } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { BookOpen, Check, Lock } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Container } from '@/components/common/Container';
import { DocumentTitle } from '@/components/common/DocumentTitle';
import { useAuth } from '@/hooks/useAuth';
import { useBookAccess } from '@/hooks/useBookAccess';

/** The vocabulary is for signed-in readers with a subscription (testers and admins count). */
export function VocabGate({ children }: { children: ReactNode }) {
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
      <DocumentTitle title={t('vocab.title')} noindex />
      <Container className="max-w-2xl py-16 sm:py-24">
        <div className="feature-panel px-6 py-12 text-center sm:px-10">
          <span aria-hidden className="icon-tile mx-auto mb-6 text-accent">
            <Lock />
          </span>
          <p className="eyebrow justify-center">{t('vocab.locked.eyebrow')}</p>
          <h1 className="mt-3 font-display text-2xl font-semibold tracking-tight text-ink sm:text-3xl">{t('vocab.locked.title')}</h1>
          <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-muted sm:text-[0.9375rem]">{t('vocab.locked.text')}</p>
          <ul className="mx-auto mt-6 max-w-sm space-y-2 text-left text-sm text-ink/90">
            {(['save', 'games', 'review'] as const).map((key) => (
              <li key={key} className="flex items-start gap-2.5">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden />
                {t(`vocab.locked.perks.${key}`)}
              </li>
            ))}
          </ul>
          <div className="mt-8 flex flex-wrap justify-center gap-2">
            <Link to="/subscribe" className="btn btn-primary">
              {t('vocab.locked.cta')}
            </Link>
            <Link to="/books" className="btn btn-ghost">
              <BookOpen className="h-4 w-4" aria-hidden />
              {t('vocab.empty.cta')}
            </Link>
          </div>
        </div>
      </Container>
    </>
  );
}
