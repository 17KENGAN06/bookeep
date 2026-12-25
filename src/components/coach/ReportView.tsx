import { ArrowRight, Check, Footprints, Sparkles, Target } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { SaveToVocab } from '@/components/coach/SaveToVocab';
import type { PracticeReport } from '@/services/coach';

/** A review of one conversation: what went well, what to work on, phrases to keep. */
export function ReportView({ report }: { report: PracticeReport }) {
  const { t } = useTranslation();
  const r = report.report;
  return (
    <div className="space-y-5">
      {r.summary ? <p className="leading-relaxed text-ink">{r.summary}</p> : null}
      {r.didWell.length ? (
        <div>
          <p className="practice-label">{t('coach.report.didWell')}</p>
          <ul className="mt-1.5 flex flex-wrap gap-1.5">
            {r.didWell.map((item) => (
              <li key={item} className="coach-chip">
                <Check className="h-3.5 w-3.5 text-accent" aria-hidden />
                {item}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {r.workOn.length ? (
        <div>
          <p className="practice-label flex items-center gap-1.5">
            <Target className="h-3.5 w-3.5" aria-hidden />
            {t('coach.report.workOn')}
          </p>
          <ol className="mt-2 space-y-3">
            {r.workOn.map((item, index) => (
              <li key={index} className="coach-spot">
                <p className="font-semibold text-ink">{item.point}</p>
                {item.wrong || item.right ? (
                  <p className="mt-1 flex flex-wrap items-center gap-1.5 text-sm">
                    {item.wrong ? <span className="practice-wrong">{item.wrong}</span> : null}
                    {item.wrong && item.right ? <ArrowRight className="h-3 w-3 text-faint" aria-hidden /> : null}
                    {item.right ? <span className="practice-right">{item.right}</span> : null}
                  </p>
                ) : null}
                {item.category ? (
                  <Link className="text-link mt-1.5 inline-block text-sm" to={`/coach/drills?c=${item.category}&learn=${report.language}`}>
                    {t('coach.report.drill', { topic: t(`coach.types.${item.category}`) })}
                  </Link>
                ) : null}
              </li>
            ))}
          </ol>
        </div>
      ) : null}
      {r.phrases.length ? (
        <div>
          <p className="practice-label flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5" aria-hidden />
            {t('practice.correction.phrases')}
          </p>
          <ul className="mt-1.5 flex flex-wrap gap-1.5">
            {r.phrases.map((item) => (
              <li key={item.phrase} className="practice-phrase">
                <span className="font-semibold text-ink">{item.phrase}</span>
                {item.meaning ? <span className="text-muted">{item.meaning}</span> : null}
                <SaveToVocab term={item.phrase} definition={item.meaning} language={report.language} compact />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {r.nextStep ? (
        <p className="coach-next">
          <Footprints className="h-4 w-4 shrink-0 text-accent" aria-hidden />
          <span>{r.nextStep}</span>
        </p>
      ) : null}
    </div>
  );
}
