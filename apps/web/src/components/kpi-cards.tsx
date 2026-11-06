'use client';

import { AlertTriangle, type LucideIcon, Package, ShoppingCart, Wallet } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import { Skeleton } from '@/components/ui/skeleton';
import { useInventory } from '@/hooks/use-inventory';
import { useOrderItems } from '@/hooks/use-order-items';
import { useOrders } from '@/hooks/use-orders';
import { useProducts } from '@/hooks/use-products';
import { countLowStock, sumRevenue } from '@/lib/inventory-metrics';
import { cn } from '@/lib/utils';

interface KpiCardProps {
  label: string;
  value: string | null;
  isLoading: boolean;
  icon: LucideIcon;
  iconClassName?: string;
}

function KpiCard({ label, value, isLoading, icon: Icon, iconClassName }: KpiCardProps) {
  return (
    <div className="min-w-0 rounded-xl border bg-card p-3 shadow-xs lg:p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium text-muted-foreground lg:text-sm">{label}</p>
        <Icon className={cn('size-4 shrink-0 text-muted-foreground', iconClassName)} />
      </div>
      {isLoading ? (
        <Skeleton className="mt-2 h-7 w-16" />
      ) : (
        <p className="mt-1 truncate text-xl font-semibold tracking-tight tabular-nums lg:text-2xl">
          {value ?? '—'}
        </p>
      )}
    </div>
  );
}

export function KpiCards() {
  const t = useTranslations('Dashboard.kpi');
  const locale = useLocale();

  const products = useProducts();
  const inventory = useInventory();
  const orders = useOrders();
  const orderItems = useOrderItems();

  const number = new Intl.NumberFormat(locale);
  const currency = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  });

  const lowStock =
    products.data && inventory.data ? countLowStock(products.data, inventory.data) : null;

  return (
    <div className="mb-5 grid grid-cols-2 gap-3 @2xl:grid-cols-4">
      <KpiCard
        label={t('products')}
        icon={Package}
        isLoading={products.isLoading}
        value={products.data ? number.format(products.data.length) : null}
      />
      <KpiCard
        label={t('lowStock')}
        icon={AlertTriangle}
        iconClassName={lowStock ? 'text-warning' : undefined}
        isLoading={products.isLoading || inventory.isLoading}
        value={lowStock === null ? null : number.format(lowStock)}
      />
      <KpiCard
        label={t('orders')}
        icon={ShoppingCart}
        isLoading={orders.isLoading}
        value={orders.data ? number.format(orders.data.length) : null}
      />
      <KpiCard
        label={t('revenue')}
        icon={Wallet}
        isLoading={orderItems.isLoading}
        value={orderItems.data ? currency.format(sumRevenue(orderItems.data)) : null}
      />
    </div>
  );
}
