'use client';

import { max, scaleLinear } from 'd3';
import { useLocale, useTranslations } from 'next-intl';
import { useId } from 'react';
import type { TopSellersResult } from 'wms-contracts';

import { useChatActions } from '@/components/generative/chat-actions';
import { ToolEmpty, ToolFrame } from '@/components/generative/tool-frame';
import { formatCurrency, formatNumber } from '@/lib/format';
import { HISTORY_FOLLOW_UP_DAYS } from '@/lib/tool-parts';
import { useElementWidth } from '@/lib/use-element-width';
import { cn } from '@/lib/utils';

const ROW_HEIGHT = 38;
const BAR_HEIGHT = 12;
const LABEL_BASELINE = 14;
const BAR_TOP = 20;

/**
 * Horizontal bars with the product name above each bar: names stay readable
 * in a 280px sidebar, where a left label column would squeeze the bars.
 * Each bar is a button that asks for that SKU's stock trend.
 */
export function TopSellersChart({ data }: { data: TopSellersResult }) {
  const t = useTranslations('Dashboard.copilot.tools');
  const locale = useLocale();
  const { ask, isBusy } = useChatActions();
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const titleId = useId();
  const { items, periodDays } = data;

  if (items.length === 0) {
    return (
      <ToolFrame toolName="get_top_selling_products">
        <ToolEmpty>{t('empty.noSales', { days: periodDays })}</ToolEmpty>
      </ToolFrame>
    );
  }

  const height = items.length * ROW_HEIGHT;
  const x = scaleLinear()
    .domain([0, max(items, (d) => d.unitsSold) ?? 1])
    .range([0, width])
    .nice();

  const followUp = (sku: string) => {
    if (!isBusy) ask(t('followUp.history', { sku, days: HISTORY_FOLLOW_UP_DAYS }));
  };

  return (
    <ToolFrame
      toolName="get_top_selling_products"
      subtitle={t('topSellers.subtitle', { days: periodDays })}
    >
      <div ref={ref} className="w-full">
        <svg
          role="img"
          aria-labelledby={titleId}
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          className="block overflow-visible"
        >
          <title id={titleId}>
            {t('topSellers.chartLabel', { count: items.length, days: periodDays })}
          </title>
          {items.map((item, i) => {
            const units = formatNumber(item.unitsSold, locale);
            const label = t('topSellers.barLabel', {
              name: item.name,
              units: item.unitsSold,
              revenue: formatCurrency(item.revenue, locale),
            });
            return (
              <g
                key={item.sku}
                transform={`translate(0, ${i * ROW_HEIGHT})`}
                role="button"
                tabIndex={isBusy ? -1 : 0}
                aria-label={label}
                aria-disabled={isBusy || undefined}
                data-sku={item.sku}
                onClick={() => followUp(item.sku)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    followUp(item.sku);
                  }
                }}
                className={cn('group outline-none', isBusy ? 'cursor-default' : 'cursor-pointer')}
              >
                <title>{label}</title>
                {/* Focus/hover highlight: SVG groups don't draw focus outlines reliably. */}
                <rect
                  x={-4}
                  y={0}
                  width={width + 8}
                  height={ROW_HEIGHT - 2}
                  rx={6}
                  className="fill-transparent stroke-transparent group-hover:fill-accent group-focus-visible:stroke-ring group-focus-visible:stroke-2"
                />
                <text x={0} y={LABEL_BASELINE} className="fill-foreground" style={{ fontSize: 12 }}>
                  {/* Leave room for the value at the right edge. */}
                  {truncate(item.name, Math.max(8, Math.floor((width - 48) / 7)))}
                </text>
                <text
                  x={width}
                  y={LABEL_BASELINE}
                  textAnchor="end"
                  className="fill-muted-foreground tabular-nums"
                  style={{ fontSize: 12 }}
                >
                  {units}
                </text>
                <rect
                  x={0}
                  y={BAR_TOP}
                  width={width}
                  height={BAR_HEIGHT}
                  rx={3}
                  className="fill-muted"
                />
                <rect
                  x={0}
                  y={BAR_TOP}
                  width={Math.max(2, x(item.unitsSold))}
                  height={BAR_HEIGHT}
                  rx={3}
                  className={cn(
                    i === 0 ? 'fill-primary' : 'fill-primary/70',
                    'group-hover:fill-primary'
                  )}
                />
              </g>
            );
          })}
        </svg>
      </div>

      {/* sr-only on the table itself is ignored: tables size to their content. */}
      <div className="sr-only">
        <table>
          <caption>{t('topSellers.chartLabel', { count: items.length, days: periodDays })}</caption>
          <thead>
            <tr>
              <th scope="col">{t('topSellers.product')}</th>
              <th scope="col">{t('topSellers.units')}</th>
              <th scope="col">{t('topSellers.revenue')}</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.sku}>
                <th scope="row">
                  {item.name} ({item.sku})
                </th>
                <td>{formatNumber(item.unitsSold, locale)}</td>
                <td>{formatCurrency(item.revenue, locale)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">{t('topSellers.hint')}</p>
    </ToolFrame>
  );
}

function truncate(text: string, maxChars: number) {
  return text.length > maxChars ? `${text.slice(0, maxChars - 1)}…` : text;
}
