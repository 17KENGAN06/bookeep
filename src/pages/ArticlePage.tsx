import { useMemo } from 'react';
import { ArrowLeft, Languages } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArticleBody } from '@/components/articles/ArticleBody';
import { ArticleCard } from '@/components/articles/ArticleCard';
import { ButtonArrow, ButtonLink } from '@/components/common/Button';
import { Container } from '@/components/common/Container';
import { DocumentTitle } from '@/components/common/DocumentTitle';
import { EmptyState } from '@/components/common/EmptyState';
import { Reveal } from '@/components/common/Reveal';
import { PageHero } from '@/components/scene/PageHero';
import { ARTICLES, findArticle, resolveArticle } from '@/content/articles';
import { toSeoLanguage, type SeoArticle } from '@/seo/shared';
import { formatArticleDate } from '@/utils/articleDate';

export function ArticlePage() {
  const { slug = '' } = useParams();
  const { t, i18n } = useTranslation();
  const language = toSeoLanguage(i18n.resolvedLanguage);
  const source = findArticle(slug);
  const article = useMemo(() => (source ? resolveArticle(source, language) : null), [source, language]);
  const others = useMemo(
    () => ARTICLES.filter((item) => item.slug !== slug).slice(0, 2).map((item) => resolveArticle(item, language)),
    [slug, language],
  );

  if (!article) {
    return (
      <Container className="py-16">
        <DocumentTitle title={t('articles.notFound')} description={t('articles.notFoundText')} noindex />
        <EmptyState
          title={t('articles.notFound')}
          description={t('articles.notFoundText')}
          action={
            <ButtonLink to="/articles" variant="secondary">
              {t('articles.back')}
            </ButtonLink>
          }
        />
      </Container>
    );
  }

  const seo: SeoArticle = {
    slug: article.slug,
    title: article.title,
    description: article.description,
    published: article.published,
    updated: article.updated,
    language: article.language,
    languages: article.languages,
    words: article.words,
  };
  const headings = article.blocks.filter((block) => block.type === 'h2');
  const dateLanguage = i18n.resolvedLanguage ?? 'en';

  return (
    <>
      <DocumentTitle article={seo} />
      <PageHero
        scene="room"
        eyebrow={
          <>
            <time dateTime={article.published}>{formatArticleDate(article.published, dateLanguage)}</time>
            <span aria-hidden>·</span>
            <span>{t('articles.minutes', { count: article.minutes })}</span>
          </>
        }
        title={<span lang={article.language}>{article.title}</span>}
        lead={<span lang={article.language}>{article.lead}</span>}
        actions={
          <Link to="/articles" className="focus-ring inline-flex items-center gap-2 rounded-md text-sm font-semibold text-muted transition-colors hover:text-ink">
            <ArrowLeft aria-hidden className="h-4 w-4" />
            {t('articles.back')}
          </Link>
        }
      />

      <Container>
        <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_17rem] lg:gap-16">
          <article className="min-w-0 max-w-[42rem]">
            {article.language !== language ? (
              <p className="mb-8 flex items-start gap-3 rounded-[var(--radius-control)] border border-line bg-surface-2/60 px-4 py-3 text-sm leading-relaxed text-muted">
                <Languages aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                {t('articles.inEnglish')}
              </p>
            ) : null}
            <ArticleBody blocks={article.blocks} lang={article.language} />
          </article>

          <aside className="min-w-0">
            <div className="space-y-6 lg:sticky lg:top-28">
              {headings.length > 1 ? (
                <nav aria-label={t('articles.contents')} className="hidden lg:block">
                  <p className="footer-label">{t('articles.contents')}</p>
                  <ol className="mt-4 space-y-1 border-l border-line" lang={article.language}>
                    {headings.map((heading) =>
                      heading.type === 'h2' ? (
                        <li key={heading.id}>
                          <a
                            href={`#${heading.id}`}
                            className="-ml-px block border-l border-transparent py-1.5 pl-4 text-sm leading-snug text-muted transition hover:border-accent hover:text-ink"
                          >
                            {heading.text}
                          </a>
                        </li>
                      ) : null,
                    )}
                  </ol>
                </nav>
              ) : null}

              <div className="feature-panel p-6">
                <p className="font-display text-lg font-semibold tracking-tight text-ink">{t('articles.ctaTitle')}</p>
                <p className="mt-2 text-sm leading-relaxed text-muted">{t('articles.ctaText')}</p>
                <ButtonLink to="/books" className="mt-5 w-full">
                  {t('articles.ctaButton')}
                  <ButtonArrow />
                </ButtonLink>
              </div>
            </div>
          </aside>
        </div>

        {others.length ? (
          <section className="mt-20 border-t border-line pt-12 sm:mt-24" aria-labelledby="more-articles">
            <h2 id="more-articles" className="font-display text-2xl font-semibold tracking-tight text-ink sm:text-[1.875rem]">
              {t('articles.more')}
            </h2>
            <ul className="mt-8 grid gap-4 sm:gap-5 md:grid-cols-2">
              {others.map((item, index) => (
                <Reveal as="li" key={item.slug} delay={index * 60} className="min-w-0">
                  <ArticleCard article={item} />
                </Reveal>
              ))}
            </ul>
          </section>
        ) : null}
      </Container>
    </>
  );
}
