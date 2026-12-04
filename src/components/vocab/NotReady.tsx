import { Wrench } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { EmptyState } from '@/components/common/EmptyState';

/** The database tables are not there yet (migration 012 not run). */
export function NotReady() {
  const { t } = useTranslation();
  return <EmptyState icon={<Wrench />} title={t('vocab.notReady.title')} description={t('vocab.notReady.text')} />;
}
