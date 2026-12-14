'use client';

import type { ColumnDef } from '@tanstack/react-table';
import { LineChart } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo } from 'react';
import type { AllStockResult, LowStockResult } from 'wms-contracts';

import { useChatActions } from '@/components/generative/chat-actions';
import { StockStatusBadge } from '@/components/generative/stock-status-badge';
import { ToolEmpty, ToolFrame } from '@/components/generative/tool-frame';
import { DataTable } from '@/components/data-table/data-table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatCurrency, formatNumber } from '@/lib/format';
import { getStockStatus, type StockStatus } from '@/lib/inventory-metrics';
import { HISTORY_FOLLOW_UP_DAYS } from '@/lib/tool-parts';

type LowStockRow = LowStockResult['items'][number] & { status: StockStatus; ratio: number };
type StockRow = AllStockResult['items'][number];

const PAGE_SIZE = 8;

/** Opens the SKU's trend chart by asking the copilot, like a typed follow-up. */
function TrendButton({ sku }: { sku: string }) {
  const t = useTranslations('Dashboard.copilot.tools');
  const { ask, isBusy } = useChatActions();
  const label = t('table.viewTrend', { sku });

  return (
    <Button
      variant="ghost"
      size="icon-xs"
      className="size-7 text-muted-foreground hover:text-primary"
      aria-label={label}
      title={label}
      disabled={isBusy}
      onClick={() => ask(t('followUp.history', { sku, days: HISTORY_FOLLOW_UP_DAYS }))}
    >
      <LineChart />
    </Button>
  );
}

function trendColumn<T extends { sku: string }>(header: string): ColumnDef<T> {
  return {
    id: 'trend',
    header: () => <span className="sr-only">{header}</span>,
    enableSorting: false,
    enableGlobalFilter: false,
    cell: ({ row }) => <TrendButton sku={row.original.sku} />,
  };
}

const nameCell = ({ name, sku }: { name: string; sku: string }) => (
  <div className="min-w-24">
    <div className="leading-tight font-medium">{name}</div>
    <div className="font-mono text-[0.6875rem] text-muted-foreground">{sku}</div>
  </div>
);

export function LowStockTable({ data }: { data: LowStockResult }) {
  const t = useTranslations('Dashboard.copilot.tools');
  const columnT = useTranslations('Dashboard.columns');
  const locale = useLocale();

  // Most urgent first: out of stock, then the lowest share of the threshold.
  const rows = useMemo<LowStockRow[]>(
    () =>
      data.items
        .map((item) => ({
          ...item,
          status: getStockStatus(item.quantityOnHand, item.reorderThreshold),
          ratio: item.reorderThreshold > 0 ? item.quantityOnHand / item.reorderThreshold : 0,
        }))
        .sort((a, b) => a.ratio - b.ratio),
    [data.items]
  );

  const columns = useMemo<ColumnDef<LowStockRow>[]>(
    () => [
      {
        accessorKey: 'name',
        header: columnT('product'),
        cell: ({ row }) => nameCell(row.original),
      },
      // Hidden, but keeps SKUs searchable.
      { accessorKey: 'sku', header: columnT('sku') },
      {
        accessorKey: 'ratio',
        header: columnT('stockStatus'),
        cell: ({ row }) => <StockStatusBadge status={row.original.status} />,
      },
      {
        accessorKey: 'quantityOnHand',
        header: t('table.onHandOfThreshold'),
        meta: { align: 'right' },
        cell: ({ row }) =>
          `${formatNumber(row.original.quantityOnHand, locale)} / ${formatNumber(row.original.reorderThreshold, locale)}`,
      },
      trendColumn<LowStockRow>(t('table.trend')),
    ],
    [columnT, t, locale]
  );

  return (
    <ToolFrame
      toolName="get_low_stock_items"
      subtitle={data.items.length > 0 ? t('table.count', { count: data.items.length }) : undefined}
    >
      {rows.length === 0 ? (
        <ToolEmpty>{t('empty.noLowStock')}</ToolEmpty>
      ) : (
        <DataTable
          variant="compact"
          columns={columns}
          data={rows}
          isLoading={false}
          isError={false}
          pageSize={PAGE_SIZE}
          columnVisibility={{ sku: false }}
        />
      )}
    </ToolFrame>
  );
}

export function AllStockTable({ data }: { data: AllStockResult }) {
  const t = useTranslations('Dashboard.copilot.tools');
  const columnT = useTranslations('Dashboard.columns');
  const locale = useLocale();

  const columns = useMemo<ColumnDef<StockRow>[]>(
    () => [
      {
        accessorKey: 'name',
        header: columnT('product'),
        cell: ({ row }) => nameCell(row.original),
      },
      // Hidden, but keeps SKUs searchable.
      { accessorKey: 'sku', header: columnT('sku') },
      {
        accessorKey: 'category',
        header: columnT('category'),
        cell: ({ getValue }) => <Badge variant="secondary">{getValue<string>()}</Badge>,
      },
      {
        accessorKey: 'quantityOnHand',
        header: columnT('quantityOnHand'),
        meta: { align: 'right' },
        cell: ({ getValue }) => formatNumber(getValue<number>(), locale),
      },
      {
        accessorKey: 'price',
        header: columnT('price'),
        meta: { align: 'right' },
        cell: ({ getValue }) => formatCurrency(getValue<number>(), locale),
      },
      trendColumn<StockRow>(t('table.trend')),
    ],
    [columnT, t, locale]
  );

  return (
    <ToolFrame
      toolName="get_all_stock"
      subtitle={data.items.length > 0 ? t('table.count', { count: data.items.length }) : undefined}
    >
      {data.items.length === 0 ? (
        <ToolEmpty>{t('empty.noItems')}</ToolEmpty>
      ) : (
        <DataTable
          variant="compact"
          searchable
          columns={columns}
          data={data.items}
          isLoading={false}
          isError={false}
          pageSize={PAGE_SIZE}
          columnVisibility={{ sku: false }}
        />
      )}
    </ToolFrame>
  );
}
