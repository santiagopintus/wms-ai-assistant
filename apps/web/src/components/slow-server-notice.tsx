'use client';

import { Clock } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

import { cn } from '@/lib/utils';

// Mount it only while waiting: it appears after delayMs, in case the free-tier
// backend is waking from a cold start.
export function SlowServerNotice({ delayMs, className }: { delayMs: number; className?: string }) {
  const t = useTranslations('Dashboard');
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setIsVisible(true), delayMs);
    return () => clearTimeout(timer);
  }, [delayMs]);

  if (!isVisible) return null;

  return (
    <p
      role="status"
      className={cn(
        'flex items-start gap-2 rounded-lg border bg-card px-3 py-2.5 text-sm text-card-foreground shadow-sm',
        className
      )}
    >
      <Clock className="mt-0.5 size-4 shrink-0 text-primary" />
      {t('slowServerNotice')}
    </p>
  );
}
