import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { ArticleCard } from '@/components/articles/ArticleCard';
import { Container } from '@/components/common/Container';
import { DocumentTitle } from '@/components/common/DocumentTitle';
import { Reveal } from '@/components/common/Reveal';
import { PageHero } from '@/components/scene/PageHero';
import { getSiteUrl } from '@/config/site';
import { ARTICLES, resolveArticle } from '@/content/articles';
import { articlesListJsonLd, toSeoLanguage } from '@/seo/shared';

export function ArticlesPage() {
  const { t, i18n } = useTranslation();
  const language = toSeoLanguage(i18n.resolvedLanguage);
  const articles = useMemo(() => ARTICLES.map((article) => resolveArticle(article, language)), [language]);
  const jsonLd = useMemo(() => articlesListJsonLd(getSiteUrl(), articles, language), [articles, language]);

  return (
    <>
      <DocumentTitle title={t('articles.title')} description={t('articles.lead')} jsonLd={jsonLd} />
      <PageHero scene="library" eyebrow={t('articles.eyebrow')} title={t('articles.title')} lead={t('articles.lead')} />

      <Container>
        <ul className="grid gap-4 sm:gap-5 md:grid-cols-2 lg:grid-cols-3">
          {articles.map((article, index) => (
            <Reveal as="li" key={article.slug} delay={index * 60} className="min-w-0">
              <ArticleCard article={article} index={index} />
            </Reveal>
          ))}
        </ul>
      </Container>
    </>
  );
}
