import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { ChevronDown, Menu, Target, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { BrandLockup } from '@/components/brand/BrandLockup';
import { Container } from '@/components/common/Container';
import { GoalsButton } from '@/components/layout/GoalsButton';
import { LanguageSwitcher } from '@/components/layout/LanguageSwitcher';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import { useAuth } from '@/hooks/useAuth';
import { cn } from '@/utils/cn';
import { scrollToPageTop } from '@/utils/scroll';

type NavItem = { to: string; key: string; hint?: string };
type NavGroup = { key: string; items: readonly NavItem[] };

const home: NavItem = { to: '/', key: 'nav.home' };
const books: NavItem = { to: '/books', key: 'nav.books', hint: 'nav.hints.books' };
const articles: NavItem = { to: '/articles', key: 'nav.articles', hint: 'nav.hints.articles' };
const library: NavItem = { to: '/library', key: 'nav.library', hint: 'nav.hints.library' };
const vocabulary: NavItem = { to: '/vocabulary', key: 'nav.vocabulary', hint: 'nav.hints.vocabulary' };
const coach: NavItem = { to: '/coach', key: 'nav.practice', hint: 'nav.hints.practice' };
const subscribe: NavItem = { to: '/subscribe', key: 'nav.subscribe' };
const about: NavItem = { to: '/about', key: 'nav.about', hint: 'nav.hints.about' };
const contact: NavItem = { to: '/contact', key: 'nav.contact', hint: 'nav.hints.contact' };

/** Desktop bar: a few direct links, the rest folded into two small menus. The logo leads home. */
const desktopNav: readonly (NavItem | NavGroup)[] = [
  books,
  articles,
  { key: 'nav.groups.study', items: [library, vocabulary, coach] },
  subscribe,
  { key: 'nav.groups.about', items: [about, contact] },
];

/** Burger menu: the same pages in three labelled sections. */
const mobileNav: readonly NavGroup[] = [
  { key: 'nav.groups.read', items: [home, books, articles] },
  { key: 'nav.groups.study', items: [library, vocabulary, coach] },
  { key: 'nav.groups.about', items: [subscribe, about, contact] },
];

function isGroup(entry: NavItem | NavGroup): entry is NavGroup {
  return 'items' in entry;
}

function isActivePath(pathname: string, to: string) {
  return to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(`${to}/`);
}

const barLinkClass = (active: boolean) =>
  cn(
    'focus-ring relative inline-flex min-h-10 items-center gap-1 rounded-[0.5625rem] px-3 text-sm font-medium tracking-[-0.01em] whitespace-nowrap transition-colors duration-200',
    active
      ? 'text-ink after:absolute after:bottom-1 after:left-3 after:right-3 after:h-[2px] after:rounded-full after:bg-accent'
      : 'text-muted hover:bg-surface-2/60 hover:text-ink',
  );

function NavDropdown({ group }: { group: NavGroup }) {
  const { t } = useTranslation();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<number | undefined>(undefined);
  // A mouse opens the menu on hover; the click that follows must not close it again.
  const openedByHover = useRef(false);
  const menuId = useId();
  const active = group.items.some((item) => isActivePath(location.pathname, item.to));

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        rootRef.current?.querySelector<HTMLElement>('button')?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  useEffect(() => () => window.clearTimeout(closeTimer.current), []);

  return (
    <div
      ref={rootRef}
      className="relative"
      onPointerEnter={(event) => {
        if (event.pointerType !== 'mouse') return;
        window.clearTimeout(closeTimer.current);
        if (!open) openedByHover.current = true;
        setOpen(true);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType !== 'mouse') return;
        openedByHover.current = false;
        closeTimer.current = window.setTimeout(() => setOpen(false), 160);
      }}
    >
      <button
        type="button"
        className={barLinkClass(active)}
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => {
          const keepOpen = openedByHover.current;
          openedByHover.current = false;
          setOpen((value) => (keepOpen ? true : !value));
        }}
      >
        {t(group.key)}
        <ChevronDown className={cn('h-3.5 w-3.5 opacity-70 transition-transform duration-200', open && 'rotate-180')} aria-hidden />
      </button>
      {open ? (
        <div id={menuId} className="nav-menu">
          {group.items.map((item) => {
            const current = isActivePath(location.pathname, item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                aria-current={current ? 'page' : undefined}
                className={cn('nav-menu-item', current && 'is-active')}
                onClick={() => setOpen(false)}
              >
                <span className="nav-menu-title">{t(item.key)}</span>
                {item.hint ? <span className="nav-menu-hint">{t(item.hint)}</span> : null}
              </Link>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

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
            {desktopNav.map((entry) =>
              isGroup(entry) ? (
                <NavDropdown key={entry.key} group={entry} />
              ) : (
                <NavLink key={entry.to} to={entry.to} className={({ isActive }) => barLinkClass(isActive)}>
                  {t(entry.key)}
                </NavLink>
              ),
            )}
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
              {mobileNav.map((group, index) => (
                <div key={group.key} className={cn(index > 0 && 'mt-2')}>
                  <p className="px-4 pt-2 pb-1 text-[0.6875rem] font-semibold tracking-[0.12em] text-muted uppercase">
                    {t(group.key)}
                  </p>
                  {group.items.map((link) => {
                    const active = isActivePath(location.pathname, link.to);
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
                          'focus-ring flex min-h-12 items-center justify-between rounded-[var(--radius-control)] px-4 font-display text-[1.125rem] font-semibold tracking-[-0.02em] transition-colors duration-200',
                          active ? 'bg-surface text-ink' : 'text-ink/80 hover:bg-surface-2',
                        )}
                      >
                        {t(link.key)}
                        {active ? <span className="h-1.5 w-1.5 rounded-[2px] bg-accent" aria-hidden /> : null}
                      </Link>
                    );
                  })}
                </div>
              ))}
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
