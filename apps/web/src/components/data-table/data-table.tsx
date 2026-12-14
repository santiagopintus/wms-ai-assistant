'use client';

import {
  type Cell,
  type ColumnDef,
  type Header,
  type SortingState,
  type VisibilityState,
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
} from '@tanstack/react-table';
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  Search,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { SlowServerNotice } from '@/components/slow-server-notice';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';

const PAGE_SIZE = 10;
const SKELETON_ROWS = 6;
const SKELETON_CARDS = 4;

interface DataTableProps<TData, TValue> {
  columns: ColumnDef<TData, TValue>[];
  data: TData[] | undefined;
  isLoading: boolean;
  isError: boolean;
  /**
   * `page`: the dashboard layout (search box, cards on narrow panels).
   * `compact`: always a dense table, for components inside the copilot chat.
   */
  variant?: 'page' | 'compact';
  /** Defaults to true for `page` and false for `compact`. */
  searchable?: boolean;
  pageSize?: number;
  /** Columns to hide but keep searchable (e.g. SKU shown inside the name cell). */
  columnVisibility?: VisibilityState;
}

function SortButton<TData, TValue>({ header }: { header: Header<TData, TValue> }) {
  const sorted = header.column.getIsSorted();
  const Icon = sorted === 'asc' ? ArrowUp : sorted === 'desc' ? ArrowDown : ChevronsUpDown;

  return (
    <Button
      variant="ghost"
      size="sm"
      className={cn(
        '-mx-3 h-8 px-3 has-[>svg]:px-3',
        sorted ? 'text-foreground' : 'text-muted-foreground'
      )}
      onClick={header.column.getToggleSortingHandler()}
    >
      {flexRender(header.column.columnDef.header, header.getContext())}
      <Icon className={cn('size-3.5', sorted ? 'text-primary' : 'opacity-60')} />
    </Button>
  );
}

function ariaSort(sorted: false | 'asc' | 'desc') {
  if (sorted === 'asc') return 'ascending';
  if (sorted === 'desc') return 'descending';
  return undefined;
}

function CardField<TData, TValue>({ cell }: { cell: Cell<TData, TValue> }) {
  const { header } = cell.column.columnDef;

  return (
    <div className="flex items-center justify-between gap-4 py-1">
      <dt className="text-muted-foreground">
        {typeof header === 'string' ? header : cell.column.id}
      </dt>
      <dd className="min-w-0 truncate text-right tabular-nums">
        {flexRender(cell.column.columnDef.cell, cell.getContext())}
      </dd>
    </div>
  );
}

export function DataTable<TData, TValue>({
  columns,
  data,
  isLoading,
  isError,
  variant = 'page',
  searchable = variant === 'page',
  pageSize: initialPageSize = PAGE_SIZE,
  columnVisibility,
}: DataTableProps<TData, TValue>) {
  const isCompact = variant === 'compact';
  const t = useTranslations('Dashboard.table');
  const [sorting, setSorting] = useState<SortingState>([]);
  const [globalFilter, setGlobalFilter] = useState('');

  const table = useReactTable({
    data: data ?? [],
    columns,
    state: { sorting, globalFilter },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    // The default skips columns whose first row is null, like warehouse_location.
    getColumnCanGlobalFilter: () => true,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: {
      pagination: { pageIndex: 0, pageSize: initialPageSize },
      columnVisibility,
    },
  });

  const rows = table.getRowModel().rows;
  const total = table.getFilteredRowModel().rows.length;
  const { pageIndex, pageSize } = table.getState().pagination;
  const message = isError ? t('error') : data?.length ? t('noResults') : t('noData');

  return (
    <div className={cn('flex flex-col', isCompact ? 'gap-2' : 'gap-3')}>
      {searchable && (
        <div className={cn('relative w-full', !isCompact && '@lg:max-w-xs')}>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={globalFilter}
            onChange={(event) => setGlobalFilter(event.target.value)}
            placeholder={t('search')}
            aria-label={t('search')}
            className={cn('bg-card pl-9', isCompact && 'h-8 text-sm')}
          />
        </div>
      )}

      {/* Cards and table respond to the panel's width, not the window's, so they
          also adapt when the copilot sidebar is resized. */}
      {/* Compact tables never switch to cards: they live in the narrow chat panel. */}
      {!isCompact && (
        <div className="@3xl:hidden">
          {isLoading ? (
            <div className="grid gap-3 @lg:grid-cols-2">
              {Array.from({ length: SKELETON_CARDS }).map((_, i) => (
                <Skeleton key={i} className="h-36 rounded-xl" />
              ))}
            </div>
          ) : rows.length === 0 ? (
            <p
              className={cn(
                'rounded-xl border bg-card px-4 py-10 text-center text-sm',
                isError ? 'text-destructive' : 'text-muted-foreground'
              )}
            >
              {message}
            </p>
          ) : (
            <ul className="grid gap-3 @lg:grid-cols-2">
              {rows.map((row) => {
                const cells = row.getVisibleCells();
                const titleCell = cells.find((cell) => cell.column.columnDef.meta?.cardTitle);

                return (
                  <li key={row.id} className="rounded-xl border bg-card p-4 shadow-xs">
                    {titleCell && (
                      <p className="mb-2 truncate font-medium">
                        {flexRender(titleCell.column.columnDef.cell, titleCell.getContext())}
                      </p>
                    )}
                    <dl className="divide-y text-sm">
                      {cells
                        .filter((cell) => cell !== titleCell)
                        .map((cell) => (
                          <CardField key={cell.id} cell={cell} />
                        ))}
                    </dl>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      <div
        className={cn(
          'overflow-hidden rounded-xl border bg-card shadow-xs',
          isCompact ? 'rounded-lg shadow-none' : 'hidden @3xl:block'
        )}
      >
        <Table className={cn(isCompact && 'text-[0.8125rem]')}>
          <TableHeader className="bg-muted/60">
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id} className="hover:bg-transparent">
                {headerGroup.headers.map((header) => (
                  <TableHead
                    key={header.id}
                    scope="col"
                    aria-sort={ariaSort(header.column.getIsSorted())}
                    className={cn(
                      isCompact ? 'h-8 px-2.5 text-xs' : 'px-4',
                      header.column.columnDef.meta?.align === 'right' && 'text-right'
                    )}
                  >
                    {header.isPlaceholder ? null : header.column.getCanSort() ? (
                      <SortButton header={header} />
                    ) : (
                      flexRender(header.column.columnDef.header, header.getContext())
                    )}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {isLoading ? (
              Array.from({ length: SKELETON_ROWS }).map((_, i) => (
                <TableRow key={i}>
                  {columns.map((_, j) => (
                    <TableCell key={j} className="px-4 py-3">
                      <Skeleton className="h-4 w-full" />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : rows.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell
                  colSpan={columns.length}
                  className={cn(
                    'h-28 text-center',
                    isError ? 'text-destructive' : 'text-muted-foreground'
                  )}
                >
                  {message}
                </TableCell>
              </TableRow>
            ) : (
              rows.map((row) => (
                <TableRow key={row.id}>
                  {row.getVisibleCells().map((cell) => (
                    <TableCell
                      key={cell.id}
                      className={cn(
                        isCompact ? 'px-2.5 py-1.5' : 'px-4 py-2.5',
                        cell.column.columnDef.meta?.align === 'right' && 'text-right tabular-nums'
                      )}
                    >
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {total > 0 && (
        <div className="flex items-center justify-between gap-3">
          <p
            className={cn('text-muted-foreground tabular-nums', isCompact ? 'text-xs' : 'text-sm')}
          >
            {t('showing', {
              from: pageIndex * pageSize + 1,
              to: Math.min((pageIndex + 1) * pageSize, total),
              total,
            })}
          </p>
          {table.getPageCount() > 1 && (
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="icon-sm"
                aria-label={t('previous')}
                title={t('previous')}
                disabled={!table.getCanPreviousPage()}
                onClick={() => table.previousPage()}
              >
                <ChevronLeft />
              </Button>
              <Button
                variant="outline"
                size="icon-sm"
                aria-label={t('next')}
                title={t('next')}
                disabled={!table.getCanNextPage()}
                onClick={() => table.nextPage()}
              >
                <ChevronRight />
              </Button>
            </div>
          )}
        </div>
      )}

      {isLoading && <SlowServerNotice delayMs={3000} />}
    </div>
  );
}
