import { Link } from 'react-router-dom';
import { Trans, useTranslation } from 'react-i18next';
import { BrandLockup } from '@/components/brand/BrandLockup';
import { ButtonArrow, ButtonLink } from '@/components/common/Button';
import { Container } from '@/components/common/Container';
import { ADMIN_EMAIL, CONTACT_EMAIL } from '@/config/contact';
import { useAuth } from '@/hooks/useAuth';
import { scrollToPageTop } from '@/utils/scroll';

const STUDIO_URL = 'http://weisezahoy.com/';

const linkClass = 'footer-link focus-ring';

/**
 * Site footer: a statement with the catalogue CTA, four labelled columns (read, study, Bookeep, contact), an oversized
 * wordmark set into the floor of the band, and the legal line.
 */
export function Footer() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const year = new Date().getFullYear();
  const goalsTo = user ? '/goals' : '/login?next=/goals';
  const columns = [
    {
      key: 'nav.groups.read',
      links: [
        { to: '/', key: 'nav.home' },
        { to: '/books', key: 'nav.books' },
        { to: '/articles', key: 'nav.articles' },
      ],
    },
    {
      key: 'nav.groups.study',
      links: [
        { to: '/library', key: 'nav.library' },
        { to: '/vocabulary', key: 'nav.vocabulary' },
        { to: '/coach', key: 'nav.practice' },
        { to: goalsTo, key: 'nav.goals' },
      ],
    },
    {
      key: 'common.appName',
      links: [
        { to: '/subscribe', key: 'nav.subscribe' },
        { to: '/about', key: 'nav.about' },
        { to: '/contact', key: 'nav.contact' },
        { to: '/privacy', key: 'nav.privacy' },
      ],
    },
  ];

  return (
    <footer className="site-footer relative isolate z-10 mt-24 overflow-hidden pb-[env(safe-area-inset-bottom)]">
      <Container className="relative pt-16 sm:pt-20">
        <div className="max-w-xl">
          <BrandLockup to="/" size="md" />
          <p className="mt-8 font-display text-[1.875rem] leading-[1.12] font-semibold tracking-[-0.035em] text-ink sm:text-[2.5rem]">
            {t('footer.tagline')}
          </p>
          <ButtonLink to="/books" variant="secondary" className="mt-8 w-full min-[480px]:w-auto">
            {t('home.ctaPrimary')}
            <ButtonArrow />
          </ButtonLink>
        </div>

        <nav aria-label={t('nav.primary')} className="mt-14 grid grid-cols-2 gap-x-6 gap-y-10 sm:gap-x-10 lg:grid-cols-4">
          {columns.map((column) => (
            <div key={column.key} className="footer-col">
              <p className="footer-label">{t(column.key)}</p>
              <ul className="mt-5 grid gap-3 text-[0.9375rem]">
                {column.links.map((link) => (
                  <li key={link.key}>
                    <Link
                      to={link.to}
                      onClick={link.to === '/' ? () => scrollToPageTop() : undefined}
                      className={linkClass}
                    >
                      {t(link.key)}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}

          <div className="footer-col col-span-2 lg:col-span-1">
            <p className="footer-label">{t('nav.contact')}</p>
            <ul className="mt-5 grid gap-5 min-[480px]:grid-cols-2 lg:grid-cols-1">
              <li>
                <p className="text-xs text-faint">{t('contact.channels.support.title')}</p>
                <a className={`${linkClass} mt-1 inline-flex text-[0.9375rem] font-semibold text-ink`} href={`mailto:${CONTACT_EMAIL}`}>
                  {CONTACT_EMAIL}
                </a>
              </li>
              <li>
                <p className="text-xs text-faint">{t('contact.channels.admin.title')}</p>
                <a className={`${linkClass} mt-1 inline-flex text-[0.9375rem] font-semibold text-ink`} href={`mailto:${ADMIN_EMAIL}`}>
                  {ADMIN_EMAIL}
                </a>
              </li>
            </ul>
          </div>
        </nav>

        <div className="mt-16 flex flex-col gap-4 border-t border-line pt-6 text-xs leading-relaxed text-muted sm:flex-row sm:items-center sm:justify-between">
          <p>
            © {year} {t('common.appName')}
          </p>
          <p>
            <Trans
              i18nKey="footer.credit"
              components={{
                studio: <a className="text-link" href={STUDIO_URL} target="_blank" rel="noopener noreferrer" />,
              }}
            />
          </p>
        </div>
      </Container>

      <p aria-hidden className="footer-wordmark">
        {t('common.appName')}
      </p>
    </footer>
  );
}
