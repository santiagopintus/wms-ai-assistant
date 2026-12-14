'use client';

import { useTranslations } from 'next-intl';

import { Badge } from '@/components/ui/badge';
import type { StockStatus } from '@/lib/inventory-metrics';
import { cn } from '@/lib/utils';

// Same palette as the dashboard's inventory table.
export const STATUS_BADGE_CLASS: Record<StockStatus, string> = {
  inStock: 'bg-success/15 text-success',
  low: 'bg-warning/15 text-warning',
  out: 'bg-destructive/15 text-destructive',
};

export function StockStatusBadge({
  status,
  className,
}: {
  status: StockStatus;
  className?: string;
}) {
  const t = useTranslations('Dashboard.columns.status');
  return <Badge className={cn(STATUS_BADGE_CLASS[status], className)}>{t(status)}</Badge>;
}
