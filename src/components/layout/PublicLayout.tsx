import { Suspense } from 'react';
import { Outlet } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AmbientBackdrop } from '@/components/layout/AmbientBackdrop';
import { Footer } from '@/components/layout/Footer';
import { Header } from '@/components/layout/Header';

export function PublicLayout() {
  const { t } = useTranslation();

  return (
    <div className="relative flex min-h-dvh flex-col overflow-x-clip">
      <AmbientBackdrop />
      <a href="#main-content" className="skip-link">
        {t('common.skipToContent')}
      </a>
      <Header />
      <main id="main-content" className="relative z-10 flex-1" tabIndex={-1}>
        {/* Lazy pages (vocabulary) load under the header, which stays on screen. */}
        <Suspense fallback={<div className="min-h-[60vh]" />}>
          <Outlet />
        </Suspense>
      </main>
      <Footer />
    </div>
  );
}
