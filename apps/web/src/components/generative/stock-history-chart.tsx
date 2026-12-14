'use client';

import { area, bisector, extent, line, max, scaleLinear, scaleUtc } from 'd3';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useMemo, useState } from 'react';
import type { StockHistoryResult } from 'wms-contracts';

import { ToolEmpty, ToolFrame } from '@/components/generative/tool-frame';
import { Badge } from '@/components/ui/badge';
import { formatDay, formatNumber, parseDay } from '@/lib/format';
import { useElementWidth } from '@/lib/use-element-width';

const HEIGHT = 170;
const MARGIN = { top: 10, right: 10, bottom: 22, left: 34 };

type Point = StockHistoryResult['points'][number] & { time: Date };

/** Estimated stock level per day. Pointer or arrow keys move the tooltip. */
export function StockHistoryChart({ data }: { data: StockHistoryResult }) {
  const t = useTranslations('Dashboard.copilot.tools');
  const locale = useLocale();
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const titleId = useId();
  const descId = useId();
  const [active, setActive] = useState<number | null>(null);

  const points = useMemo<Point[]>(
    () => data.points.map((p) => ({ ...p, time: parseDay(p.date) })),
    [data.points]
  );

  if (!data.found) {
    return (
      <ToolFrame toolName="get_stock_history">
        <ToolEmpty>{t('empty.notFound', { sku: data.sku })}</ToolEmpty>
      </ToolFrame>
    );
  }

  const estimatedBadge = (
    <Badge variant="outline" title={t('history.estimatedHint')} className="text-warning">
      {t('history.estimated')}
    </Badge>
  );

  if (points.length === 0) {
    return (
      <ToolFrame toolName="get_stock_history" badge={estimatedBadge}>
        <ToolEmpty>{t('empty.noHistory', { sku: data.sku })}</ToolEmpty>
      </ToolFrame>
    );
  }

  const innerWidth = Math.max(40, width - MARGIN.left - MARGIN.right);
  const innerHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
  const [first, last] = extent(points, (p) => p.time) as [Date, Date];
  const x = scaleUtc().domain([first, last]).range([0, innerWidth]);
  const y = scaleLinear()
    .domain([0, max(points, (p) => p.estimatedQuantity) || 1])
    .range([innerHeight, 0])
    .nice();

  const linePath = line<Point>()
    .x((p) => x(p.time))
    .y((p) => y(p.estimatedQuantity))(points);
  const areaPath = area<Point>()
    .x((p) => x(p.time))
    .y0(innerHeight)
    .y1((p) => y(p.estimatedQuantity))(points);

  const xTicks = x.ticks(Math.max(2, Math.floor(innerWidth / 80)));
  const yTicks = y.ticks(4);
  const activePoint = active === null ? null : points[active];
  const totalSold = points.reduce((sum, p) => sum + p.unitsSold, 0);
  const chartLabel = t('history.chartLabel', { sku: data.sku, days: points.length });
  const description = t('history.description', {
    from: formatNumber(points[0].estimatedQuantity, locale),
    to: formatNumber(points[points.length - 1].estimatedQuantity, locale),
    sold: formatNumber(totalSold, locale),
  });

  function handlePointerMove(event: React.PointerEvent<SVGRectElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const time = x.invert(event.clientX - bounds.left);
    const index = bisector<Point, Date>((p) => p.time).center(points, time);
    setActive(index);
  }

  function handleKeyDown(event: React.KeyboardEvent<SVGSVGElement>) {
    const lastIndex = points.length - 1;
    const step: Record<string, (i: number) => number> = {
      ArrowRight: (i) => Math.min(lastIndex, i + 1),
      ArrowLeft: (i) => Math.max(0, i - 1),
      Home: () => 0,
      End: () => lastIndex,
    };
    const move = step[event.key];
    if (!move) return;
    event.preventDefault();
    setActive((i) => move(i ?? lastIndex));
  }

  return (
    <ToolFrame
      toolName="get_stock_history"
      subtitle={
        <>
          <span className="font-mono">{data.sku}</span> ·{' '}
          {t('history.subtitle', { days: points.length })}
        </>
      }
      badge={estimatedBadge}
    >
      <div className="mb-2 flex items-baseline gap-4 text-sm">
        <span>
          <span className="text-xl font-semibold tabular-nums">
            {formatNumber(data.currentQuantity ?? 0, locale)}
          </span>{' '}
          <span className="text-muted-foreground">{t('history.current')}</span>
        </span>
        <span className="text-muted-foreground tabular-nums">
          {t('history.soldTotal', { sold: totalSold })}
        </span>
      </div>

      <div ref={ref} className="relative w-full">
        <svg
          role="img"
          aria-labelledby={titleId}
          aria-describedby={descId}
          tabIndex={0}
          width={width}
          height={HEIGHT}
          viewBox={`0 0 ${width} ${HEIGHT}`}
          onKeyDown={handleKeyDown}
          onBlur={() => setActive(null)}
          className="block rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <title id={titleId}>{chartLabel}</title>
          <desc id={descId}>{description}</desc>
          <g transform={`translate(${MARGIN.left},${MARGIN.top})`}>
            {yTicks.map((tick) => (
              <g key={tick} transform={`translate(0,${y(tick)})`}>
                <line x2={innerWidth} className="stroke-border" strokeDasharray="2 3" />
                <text
                  x={-6}
                  dy="0.32em"
                  textAnchor="end"
                  className="fill-muted-foreground"
                  style={{ fontSize: 10 }}
                >
                  {formatNumber(tick, locale)}
                </text>
              </g>
            ))}
            {xTicks.map((tick) => (
              <text
                key={tick.toISOString()}
                x={x(tick)}
                y={innerHeight + 15}
                textAnchor="middle"
                className="fill-muted-foreground"
                style={{ fontSize: 10 }}
              >
                {formatDay(tick.toISOString(), locale)}
              </text>
            ))}
            <path d={areaPath ?? undefined} className="fill-primary/10" />
            <path
              d={linePath ?? undefined}
              className="fill-none stroke-primary"
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {activePoint && (
              <g transform={`translate(${x(activePoint.time)},0)`}>
                <line y2={innerHeight} className="stroke-muted-foreground/50" />
                <circle
                  cy={y(activePoint.estimatedQuantity)}
                  r={4}
                  className="fill-primary stroke-card"
                  strokeWidth={2}
                />
              </g>
            )}
            <rect
              width={innerWidth}
              height={innerHeight}
              className="fill-transparent"
              onPointerMove={handlePointerMove}
              onPointerLeave={() => setActive(null)}
            />
          </g>
        </svg>

        {activePoint && (
          <div
            role="status"
            className="pointer-events-none absolute top-0 rounded-md border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-md"
            style={tooltipPosition(MARGIN.left + x(activePoint.time), width)}
          >
            <div className="font-medium">{formatDay(activePoint.date, locale, 'medium')}</div>
            <div className="tabular-nums">
              {t('history.level')}: {formatNumber(activePoint.estimatedQuantity, locale)}
            </div>
            <div className="text-muted-foreground tabular-nums">
              {t('history.sold')}: {formatNumber(activePoint.unitsSold, locale)}
            </div>
          </div>
        )}
      </div>

      <p className="mt-1 text-xs text-muted-foreground">{t('history.estimatedHint')}</p>

      {/* sr-only on the table itself is ignored: tables size to their content. */}
      <div className="sr-only">
        <table>
          <caption>{chartLabel}</caption>
          <thead>
            <tr>
              <th scope="col">{t('history.date')}</th>
              <th scope="col">{t('history.level')}</th>
              <th scope="col">{t('history.sold')}</th>
            </tr>
          </thead>
          <tbody>
            {points.map((p) => (
              <tr key={p.date}>
                <th scope="row">{formatDay(p.date, locale, 'medium')}</th>
                <td>{p.estimatedQuantity}</td>
                <td>{p.unitsSold}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </ToolFrame>
  );
}

/** Keep the tooltip inside the panel: flip it to the left of the cursor near the right edge. */
function tooltipPosition(left: number, width: number): React.CSSProperties {
  return left > width / 2
    ? { right: Math.max(0, width - left + 8) }
    : { left: Math.max(0, left + 8) };
}
