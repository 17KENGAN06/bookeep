import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { Menu, Target, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { BrandLockup } from '@/components/brand/BrandLockup';
import { Container } from '@/components/common/Container';
import { GoalsButton } from '@/components/layout/GoalsButton';
import { LanguageSwitcher } from '@/components/layout/LanguageSwitcher';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import { useAuth } from '@/hooks/useAuth';
import { cn } from '@/utils/cn';
import { scrollToPageTop } from '@/utils/scroll';

const links = [
  { to: '/', key: 'nav.home' },
  { to: '/books', key: 'nav.books' },
  { to: '/articles', key: 'nav.articles' },
  { to: '/library', key: 'nav.library' },
  { to: '/vocabulary', key: 'nav.vocabulary' },
  { to: '/practice', key: 'nav.practice' },
  { to: '/subscribe', key: 'nav.subscribe' },
  { to: '/about', key: 'nav.about' },
  { to: '/contact', key: 'nav.contact' },
] as const;

export function Header() {
  const { t } = useTranslation();
  const location = useLocation();
  const { user, signOut, isLoading } = useAuth();
  const [open, setOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!open) return;

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        menuButtonRef.current?.focus();
      }
    };

    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKey);

    const firstLink = panelRef.current?.querySelector<HTMLElement>('a, button');
    firstLink?.focus();

    return () => {
      document.body.style.overflow = '';
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const [scrolled, setScrolled] = useState(() => typeof window !== 'undefined' && window.scrollY > 12);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const goalsTo = user ? '/goals' : '/login?next=/goals';
  const accountClassName =
    'focus-ring hidden min-h-11 items-center rounded-[var(--radius-control)] px-3.5 text-sm font-semibold whitespace-nowrap text-ink transition-colors duration-200 hover:bg-surface-2 xl:inline-flex';

  return (
    <header
      className={cn(
        'sticky top-0 z-40 border-b pt-[env(safe-area-inset-top)] backdrop-blur-[14px] transition-[background-color,border-color] duration-200',
        scrolled ? 'border-line bg-[var(--app-glass-strong)]' : 'border-transparent bg-[var(--app-glass)]',
      )}
    >
      <Container>
        <div className="flex h-16 items-center justify-between gap-3 sm:h-[4.5rem]">
          <BrandLockup size="md" className="shrink-0" />

          <nav className="hidden min-w-0 items-center gap-1 xl:flex" aria-label={t('nav.primary')}>
            {links.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                end={link.to === '/'}
                onClick={() => {
                  if (link.to === '/') scrollToPageTop();
                }}
                className={({ isActive }) =>
                  cn(
                    'focus-ring relative inline-flex min-h-10 items-center rounded-[0.5625rem] px-3 text-sm font-medium tracking-[-0.01em] whitespace-nowrap transition-colors duration-200',
                    isActive
                      ? 'text-ink after:absolute after:bottom-1 after:left-3 after:right-3 after:h-[2px] after:rounded-full after:bg-accent'
                      : 'text-muted hover:bg-surface-2/60 hover:text-ink',
                  )
                }
              >
                {t(link.key)}
              </NavLink>
            ))}
          </nav>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <GoalsButton to={goalsTo} />
            <ThemeToggle />
            <LanguageSwitcher className="hidden sm:block" />
            {!isLoading ? (
              user ? (
                <button type="button" className={accountClassName} onClick={() => void signOut()}>
                  {t('auth.signOut')}
                </button>
              ) : (
                <Link to="/login" className={accountClassName}>
                  {t('nav.login')}
                </Link>
              )
            ) : null}
            <button
              ref={menuButtonRef}
              type="button"
              className="icon-btn xl:hidden"
              aria-expanded={open}
              aria-controls="mobile-nav"
              aria-haspopup="true"
              aria-label={open ? t('common.closeMenu') : t('common.openMenu')}
              onClick={() => setOpen((value) => !value)}
            >
              {open ? <X className="h-[18px] w-[18px]" /> : <Menu className="h-[18px] w-[18px]" />}
            </button>
          </div>
        </div>
      </Container>

      {/* Rendered into <body>: the header's backdrop blur makes it the box that a fixed
          child is placed in, so inside it the sheet was cut to the header's height and
          only the first link showed (tablets). */}
      {open ? createPortal(
        <div
          ref={panelRef}
          id="mobile-nav"
          data-lenis-prevent
          className="menu-sheet fixed inset-x-0 top-[calc(env(safe-area-inset-top)+4rem)] bottom-0 z-40 overflow-y-auto px-4 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:top-[calc(env(safe-area-inset-top)+4.5rem)] xl:hidden"
        >
          <div className="lux-panel mx-auto max-w-xl p-2 sm:p-3">
            <nav className="flex flex-col" aria-label={t('nav.primary')}>
              {links.map((link) => {
                const active = link.to === '/' ? location.pathname === '/' : location.pathname.startsWith(link.to);
                return (
                  <Link
                    key={link.to}
                    to={link.to}
                    onClick={() => {
                      setOpen(false);
                      if (link.to === '/') scrollToPageTop();
                    }}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'focus-ring flex min-h-14 items-center justify-between rounded-[var(--radius-control)] px-4 font-display text-[1.25rem] font-semibold tracking-[-0.025em] transition-colors duration-200',
                      active ? 'bg-surface text-ink' : 'text-ink/80 hover:bg-surface-2',
                    )}
                  >
                    {t(link.key)}
                    {active ? <span className="h-1.5 w-1.5 rounded-[2px] bg-accent" aria-hidden /> : null}
                  </Link>
                );
              })}
            </nav>
            <div className="hairline my-3" />
            <div className="flex flex-col gap-2 px-1 pb-1 sm:flex-row">
              <Link to={goalsTo} onClick={() => setOpen(false)} className="btn btn-primary w-full sm:flex-1">
                <Target className="h-4 w-4" aria-hidden />
                {t('nav.goals')}
              </Link>
              {!isLoading && user ? (
                <button
                  type="button"
                  className="btn btn-secondary w-full sm:flex-1"
                  onClick={() => {
                    setOpen(false);
                    void signOut();
                  }}
                >
                  {t('auth.signOut')}
                </button>
              ) : !isLoading ? (
                <Link to="/login" onClick={() => setOpen(false)} className="btn btn-secondary w-full sm:flex-1">
                  {t('nav.login')}
                </Link>
              ) : null}
            </div>
            <div className="mt-3 px-1 pb-1">
              <LanguageSwitcher variant="panel" />
            </div>
          </div>
        </div>,
        document.body,
      ) : null}
    </header>
  );
}
