'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useMemo } from 'react';

import {
  type ColumnContext,
  createInventoryColumns,
  createOrderColumns,
  createOrderItemColumns,
  createProductColumns,
} from '@/components/data-table/columns';
import { DataTable } from '@/components/data-table/data-table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useInventory } from '@/hooks/use-inventory';
import { useOrderItems } from '@/hooks/use-order-items';
import { useOrders } from '@/hooks/use-orders';
import { useProducts } from '@/hooks/use-products';
import type { Product } from '@/types/db';

const TAB_KEYS = ['products', 'inventory', 'orders', 'orderItems'] as const;

export function WarehouseTabs() {
  const t = useTranslations('Dashboard');
  const columnT = useTranslations('Dashboard.columns');
  const locale = useLocale();

  const products = useProducts();
  const inventory = useInventory();
  const orders = useOrders();
  const orderItems = useOrderItems();

  const productById = useMemo(() => {
    const map: Record<string, Product> = {};
    for (const product of products.data ?? []) {
      map[product.id] = product;
    }
    return map;
  }, [products.data]);

  const context = useMemo<ColumnContext>(
    () => ({ t: (key) => columnT(key), locale }),
    [columnT, locale]
  );

  const productColumns = useMemo(() => createProductColumns(context), [context]);
  const inventoryColumns = useMemo(
    () => createInventoryColumns(context, productById),
    [context, productById]
  );
  const orderColumns = useMemo(() => createOrderColumns(context), [context]);
  const orderItemColumns = useMemo(
    () => createOrderItemColumns(context, productById),
    [context, productById]
  );

  return (
    <Tabs defaultValue="products" className="flex flex-col gap-4">
      <TabsList
        variant="line"
        className="w-full justify-start overflow-x-auto rounded-none border-b p-0 [scrollbar-width:none]"
      >
        {TAB_KEYS.map((key) => (
          <TabsTrigger
            key={key}
            value={key}
            className="flex-none px-3 group-data-[orientation=horizontal]/tabs:after:bottom-0 after:bg-primary data-[state=active]:text-primary dark:data-[state=active]:text-primary"
          >
            {t(`tabs.${key}`)}
          </TabsTrigger>
        ))}
      </TabsList>

      <TabsContent value="products">
        <DataTable
          columns={productColumns}
          data={products.data}
          isLoading={products.isLoading}
          isError={products.isError}
        />
      </TabsContent>

      <TabsContent value="inventory">
        <DataTable
          columns={inventoryColumns}
          data={inventory.data}
          isLoading={inventory.isLoading}
          isError={inventory.isError}
        />
      </TabsContent>

      <TabsContent value="orders">
        <DataTable
          columns={orderColumns}
          data={orders.data}
          isLoading={orders.isLoading}
          isError={orders.isError}
        />
      </TabsContent>

      <TabsContent value="orderItems">
        <DataTable
          columns={orderItemColumns}
          data={orderItems.data}
          isLoading={orderItems.isLoading}
          isError={orderItems.isError}
        />
      </TabsContent>
    </Tabs>
  );
}
