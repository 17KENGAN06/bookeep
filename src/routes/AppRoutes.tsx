import { Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { PublicLayout } from '@/components/layout/PublicLayout';
import { AboutPage } from '@/pages/AboutPage';
import { AuthCallbackPage } from '@/pages/AuthCallbackPage';
import { BookDetailsPage } from '@/pages/BookDetailsPage';
import { BooksPage } from '@/pages/BooksPage';
import { ContactPage } from '@/pages/ContactPage';
import { HomePage } from '@/pages/HomePage';
import { LibraryPage } from '@/pages/LibraryPage';
import { LoginPage } from '@/pages/LoginPage';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { PrivacyPage } from '@/pages/PrivacyPage';
import { ReadingGoalsPage } from '@/pages/ReadingGoalsPage';
import { RegisterPage } from '@/pages/RegisterPage';
import { SubscribePage } from '@/pages/SubscribePage';
import { lazyPage, loadReaderPage } from '@/routes/lazyPage';
import { ProtectedAdminRoute } from '@/routes/ProtectedAdminRoute';
import { RequireAuth } from '@/routes/RequireAuth';
import { VocabGate } from '@/components/vocab/VocabGate';
import { PracticeGate } from '@/components/practice/PracticeGate';

const AdminLayout = lazyPage(() => import('@/components/admin/AdminLayout').then((module) => module.AdminLayout));
const AdminBookFormPage = lazyPage(() => import('@/pages/admin/AdminBookFormPage').then((module) => module.AdminBookFormPage));
const AdminDashboardPage = lazyPage(() => import('@/pages/admin/AdminDashboardPage').then((module) => module.AdminDashboardPage));
const AdminLoginPage = lazyPage(() => import('@/pages/admin/AdminLoginPage').then((module) => module.AdminLoginPage));
const ReaderPage = lazyPage(loadReaderPage);
const ArticlesPage = lazyPage(() => import('@/pages/ArticlesPage').then((module) => module.ArticlesPage));
const ArticlePage = lazyPage(() => import('@/pages/ArticlePage').then((module) => module.ArticlePage));
const PlanPracticePage = lazyPage(() => import('@/pages/PlanPracticePage').then((module) => module.PlanPracticePage));
const VocabularyPage = lazyPage(() => import('@/pages/VocabularyPage').then((module) => module.VocabularyPage));
const VocabSetPage = lazyPage(() => import('@/pages/VocabSetPage').then((module) => module.VocabSetPage));
const PracticePage = lazyPage(() => import('@/pages/PracticePage').then((module) => module.PracticePage));
const CoachLayout = lazyPage(() => import('@/pages/CoachPage').then((module) => module.CoachLayout));
const CoachOverviewPage = lazyPage(() => import('@/pages/CoachPage').then((module) => module.CoachOverviewPage));
const CoachDrillsPage = lazyPage(() => import('@/pages/CoachPage').then((module) => module.CoachDrillsPage));
const CoachTestPage = lazyPage(() => import('@/pages/CoachPage').then((module) => module.CoachTestPage));
const CoachReportsPage = lazyPage(() => import('@/pages/CoachPage').then((module) => module.CoachReportsPage));
const VocabStudyPage = lazyPage(() => import('@/pages/VocabStudyPage').then((module) => module.VocabStudyPage));

function PageFallback() {
  return <div className="min-h-dvh bg-bg" />;
}

export function AppRoutes() {
  return (
    <Suspense fallback={<PageFallback />}>
      <Routes>
        <Route path="/admin/login" element={<AdminLoginPage />} />
        <Route element={<ProtectedAdminRoute />}>
          <Route element={<AdminLayout />}>
            <Route path="/admin" element={<AdminDashboardPage />} />
            <Route path="/admin/books/new" element={<AdminBookFormPage />} />
            <Route path="/admin/books/:id/edit" element={<AdminBookFormPage />} />
          </Route>
        </Route>

        <Route element={<RequireAuth />}>
          <Route path="/read/:slug" element={<ReaderPage />} />
        </Route>

        <Route element={<PublicLayout />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/books" element={<BooksPage />} />
          <Route path="/books/:slug" element={<BookDetailsPage />} />
          <Route path="/articles" element={<ArticlesPage />} />
          <Route path="/articles/:slug" element={<ArticlePage />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/contact" element={<ContactPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/library" element={<LibraryPage />} />
          <Route path="/goals" element={<ReadingGoalsPage />} />
          <Route path="/vocabulary" element={<VocabGate><VocabularyPage /></VocabGate>} />
          <Route path="/vocabulary/review" element={<VocabGate><VocabStudyPage /></VocabGate>} />
          <Route path="/vocabulary/sets/:setId" element={<VocabGate><VocabSetPage /></VocabGate>} />
          <Route path="/vocabulary/sets/:setId/:mode" element={<VocabGate><VocabStudyPage /></VocabGate>} />
          <Route path="/coach" element={<PracticeGate><CoachLayout /></PracticeGate>}>
            <Route index element={<CoachOverviewPage />} />
            <Route path="chat" element={<PracticePage />} />
            <Route path="drills" element={<CoachDrillsPage />} />
            <Route path="test" element={<CoachTestPage />} />
            <Route path="reports" element={<CoachReportsPage />} />
          </Route>
          <Route path="/practice" element={<Navigate to="/coach/chat" replace />} />
          <Route path="/vocabulary/day/:day/:mode" element={<VocabGate><VocabStudyPage /></VocabGate>} />
          <Route path="/vocabulary/plan/:planId/:planDay/practice" element={<VocabGate><PlanPracticePage /></VocabGate>} />
          <Route path="/vocabulary/plan/:planId/:planDay/:mode" element={<VocabGate><VocabStudyPage /></VocabGate>} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/subscribe" element={<SubscribePage />} />
          <Route path="/auth/callback" element={<AuthCallbackPage />} />
          <Route path="/how-it-works" element={<Navigate to="/about" replace />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
