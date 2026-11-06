'use client';

import type { ColumnDef, RowData } from '@tanstack/react-table';

import { Badge } from '@/components/ui/badge';
import { getStockStatus, type StockStatus } from '@/lib/inventory-metrics';
import type { Inventory, Order, OrderItem, Product } from '@/types/db';

declare module '@tanstack/react-table' {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ColumnMeta<TData extends RowData, TValue> {
    /** Right-align and use tabular figures. */
    align?: 'right';
    /** Render this column as the heading of the mobile card. */
    cardTitle?: boolean;
  }
}

export interface ColumnContext {
  t: (key: string) => string;
  locale: string;
}

const STATUS_BADGE_CLASS: Record<StockStatus, string> = {
  inStock: 'bg-success/15 text-success',
  low: 'bg-warning/15 text-warning',
  out: 'bg-destructive/15 text-destructive',
};

function formatCurrency(value: number, locale: string) {
  return new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD' }).format(value);
}

function formatDate(value: string, locale: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

// UUIDs are unreadable at full length; the first block is enough to tell rows
// apart, and the full value stays in the tooltip and is still searchable.
function ShortId({ id }: { id: string }) {
  return (
    <span title={id} className="font-mono text-xs">
      {id.slice(0, 8)}
    </span>
  );
}

export function createProductColumns({ t, locale }: ColumnContext): ColumnDef<Product>[] {
  return [
    { accessorKey: 'name', header: t('name'), meta: { cardTitle: true } },
    {
      accessorKey: 'sku',
      header: t('sku'),
      cell: ({ getValue }) => <span className="font-mono text-xs">{getValue<string>()}</span>,
    },
    {
      accessorKey: 'category',
      header: t('category'),
      cell: ({ getValue }) => <Badge variant="secondary">{getValue<string>()}</Badge>,
    },
    {
      accessorKey: 'price',
      header: t('price'),
      meta: { align: 'right' },
      cell: ({ getValue }) => formatCurrency(getValue<number>(), locale),
    },
    { accessorKey: 'reorder_threshold', header: t('reorderThreshold'), meta: { align: 'right' } },
    {
      accessorKey: 'created_at',
      header: t('createdAt'),
      enableGlobalFilter: false,
      cell: ({ getValue }) => formatDate(getValue<string>(), locale),
    },
  ];
}

export function createInventoryColumns(
  { t, locale }: ColumnContext,
  productById: Record<string, Product>
): ColumnDef<Inventory>[] {
  const statusOf = (row: Inventory): StockStatus | null => {
    const product = productById[row.product_id];
    return product ? getStockStatus(row.quantity_on_hand, product.reorder_threshold) : null;
  };

  return [
    {
      id: 'product',
      accessorFn: (row) => productById[row.product_id]?.name ?? row.product_id,
      header: t('product'),
      meta: { cardTitle: true },
    },
    {
      // Sorting and searching use the translated label, matching what's shown.
      id: 'status',
      accessorFn: (row) => {
        const status = statusOf(row);
        return status ? t(`status.${status}`) : '';
      },
      header: t('stockStatus'),
      cell: ({ row, getValue }) => {
        const status = statusOf(row.original);
        return status ? (
          <Badge className={STATUS_BADGE_CLASS[status]}>{getValue<string>()}</Badge>
        ) : (
          '—'
        );
      },
    },
    { accessorKey: 'quantity_on_hand', header: t('quantityOnHand'), meta: { align: 'right' } },
    {
      accessorKey: 'warehouse_location',
      header: t('warehouseLocation'),
      cell: ({ getValue }) => getValue<string | null>() ?? '—',
    },
    {
      accessorKey: 'updated_at',
      header: t('updatedAt'),
      enableGlobalFilter: false,
      cell: ({ getValue }) => formatDate(getValue<string>(), locale),
    },
  ];
}

export function createOrderColumns({ t, locale }: ColumnContext): ColumnDef<Order>[] {
  return [
    {
      accessorKey: 'id',
      header: t('orderId'),
      meta: { cardTitle: true },
      cell: ({ getValue }) => <ShortId id={getValue<string>()} />,
    },
    {
      accessorKey: 'ordered_at',
      header: t('orderedAt'),
      enableGlobalFilter: false,
      cell: ({ getValue }) => formatDate(getValue<string>(), locale),
    },
    {
      accessorKey: 'created_at',
      header: t('createdAt'),
      enableGlobalFilter: false,
      cell: ({ getValue }) => formatDate(getValue<string>(), locale),
    },
  ];
}

export function createOrderItemColumns(
  { t, locale }: ColumnContext,
  productById: Record<string, Product>
): ColumnDef<OrderItem>[] {
  return [
    {
      id: 'product',
      accessorFn: (row) => productById[row.product_id]?.name ?? row.product_id,
      header: t('product'),
      meta: { cardTitle: true },
    },
    {
      accessorKey: 'id',
      header: t('itemId'),
      cell: ({ getValue }) => <ShortId id={getValue<string>()} />,
    },
    {
      accessorKey: 'order_id',
      header: t('orderId'),
      cell: ({ getValue }) => <ShortId id={getValue<string>()} />,
    },
    { accessorKey: 'quantity', header: t('quantity'), meta: { align: 'right' } },
    {
      accessorKey: 'unit_price',
      header: t('unitPrice'),
      meta: { align: 'right' },
      cell: ({ getValue }) => formatCurrency(getValue<number>(), locale),
    },
  ];
}
