'use client';

import { LineChart } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { StockResult } from 'wms-contracts';

import { useChatActions } from '@/components/generative/chat-actions';
import { StockStatusBadge } from '@/components/generative/stock-status-badge';
import { ToolEmpty, ToolFrame } from '@/components/generative/tool-frame';
import { Button } from '@/components/ui/button';
import { formatCurrency, formatNumber } from '@/lib/format';
import { getStockStatus, type StockStatus } from '@/lib/inventory-metrics';
import { HISTORY_FOLLOW_UP_DAYS } from '@/lib/tool-parts';
import { cn } from '@/lib/utils';

const BAR_CLASS: Record<StockStatus, string> = {
  inStock: 'bg-success',
  low: 'bg-warning',
  out: 'bg-destructive',
};

export function StockCard({ data }: { data: StockResult }) {
  const t = useTranslations('Dashboard.copilot.tools');
  const locale = useLocale();
  const { ask, isBusy } = useChatActions();
  const product = data.product;

  if (!data.found || !product) {
    return (
      <ToolFrame toolName="get_stock">
        <ToolEmpty>{t('empty.notFound', { sku: data.sku })}</ToolEmpty>
      </ToolFrame>
    );
  }

  const { quantityOnHand: quantity, reorderThreshold: threshold } = product;
  const status = getStockStatus(quantity, threshold);
  // Twice the threshold fills the bar, so the marker sits in the middle and
  // healthy stock still reads as "well above" without one outlier flattening it.
  const max = Math.max(quantity, threshold * 2, 1);
  const percent = (value: number) => `${Math.min(100, (value / max) * 100)}%`;

  return (
    <ToolFrame
      toolName="get_stock"
      subtitle={<span className="font-mono">{product.sku}</span>}
      badge={<StockStatusBadge status={status} />}
    >
      <p className="mb-3 font-medium">{product.name}</p>

      <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
        <span>
          <span className="text-2xl font-semibold tabular-nums">
            {formatNumber(quantity, locale)}
          </span>{' '}
          <span className="text-muted-foreground">{t('stockCard.onHand')}</span>
        </span>
        <span className="text-xs text-muted-foreground tabular-nums">
          {t('stockCard.threshold', { threshold })}
        </span>
      </div>
      <div
        role="meter"
        aria-label={t('stockCard.meterLabel', { quantity, threshold })}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={quantity}
        className="relative mb-3 h-2.5 rounded-full bg-muted"
      >
        <div
          className={cn('h-full rounded-full transition-[width]', BAR_CLASS[status])}
          style={{ width: percent(quantity) }}
        />
        <div
          aria-hidden
          className="absolute -top-1 h-4.5 w-0.5 rounded-full bg-foreground/70"
          style={{ left: percent(threshold) }}
        />
      </div>

      <dl className="mb-3 grid grid-cols-2 gap-x-3 gap-y-1 text-sm @xs:grid-cols-3">
        <div>
          <dt className="text-xs text-muted-foreground">{t('stockCard.category')}</dt>
          <dd className="truncate">{product.category}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{t('stockCard.price')}</dt>
          <dd className="tabular-nums">{formatCurrency(product.price, locale)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{t('stockCard.location')}</dt>
          <dd className="truncate">{product.warehouseLocation ?? '—'}</dd>
        </div>
      </dl>

      <Button
        variant="outline"
        size="sm"
        disabled={isBusy}
        onClick={() =>
          ask(t('followUp.history', { sku: product.sku, days: HISTORY_FOLLOW_UP_DAYS }))
        }
      >
        <LineChart />
        {t('stockCard.viewTrend', { days: HISTORY_FOLLOW_UP_DAYS })}
      </Button>
    </ToolFrame>
  );
}
