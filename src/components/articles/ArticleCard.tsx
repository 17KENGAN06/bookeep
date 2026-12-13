import { ArrowUpRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { articlePath } from '@/seo/shared';
import type { ResolvedArticle } from '@/content/articles';
import { formatArticleDate } from '@/utils/articleDate';
import { cn } from '@/utils/cn';

/** Article in a list: date and reading time, title, description. The whole card is the link. */
export function ArticleCard({ article, index, className }: { article: ResolvedArticle; index?: number; className?: string }) {
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage ?? 'en';

  return (
    <Link
      to={articlePath(article.slug)}
      className={cn(
        'lux-card focus-ring group flex h-full flex-col p-6 transition-[border-color,transform] duration-300 ease-[var(--ease-lux)] hover:-translate-y-0.5 hover:border-line-strong sm:p-7',
        className,
      )}
    >
      <div className="flex items-center justify-between gap-4 text-xs text-faint">
        <span className="tabular-nums">
          {typeof index === 'number' ? `${String(index + 1).padStart(2, '0')} · ` : ''}
          {formatArticleDate(article.published, language)}
        </span>
        <span>{t('articles.minutes', { count: article.minutes })}</span>
      </div>
      <h2
        lang={article.language}
        className="mt-6 font-display text-[1.375rem] leading-[1.2] font-semibold tracking-[-0.025em] text-ink sm:text-[1.5rem]"
      >
        {article.title}
      </h2>
      <p lang={article.language} className="mt-3 flex-1 text-[0.9375rem] leading-relaxed text-muted">
        {article.description}
      </p>
      <span className="mt-7 inline-flex items-center gap-1.5 text-sm font-semibold text-ink">
        {t('articles.readMore')}
        <ArrowUpRight
          aria-hidden
          className="h-4 w-4 text-accent transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
        />
      </span>
    </Link>
  );
}
