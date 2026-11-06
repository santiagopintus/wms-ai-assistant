import type { Inventory, OrderItem, Product } from '@/types/db';

import { countLowStock, getStockStatus, sumRevenue } from './inventory-metrics';

function product(id: string, reorder_threshold: number): Product {
  return { id, sku: id, name: id, category: 'Tools', price: 1, reorder_threshold, created_at: '' };
}

function stock(product_id: string, quantity_on_hand: number): Inventory {
  return { product_id, quantity_on_hand, warehouse_location: null, updated_at: '' };
}

describe('getStockStatus', () => {
  it('treats zero as out of stock, even with a zero threshold', () => {
    expect(getStockStatus(0, 0)).toBe('out');
  });

  it('treats a quantity equal to the threshold as low', () => {
    expect(getStockStatus(10, 10)).toBe('low');
  });

  it('treats a quantity above the threshold as in stock', () => {
    expect(getStockStatus(11, 10)).toBe('inStock');
  });
});

describe('countLowStock', () => {
  it('counts low and out-of-stock products, including those with no inventory row', () => {
    const products = [product('a', 10), product('b', 10), product('c', 10), product('d', 10)];
    const inventory = [stock('a', 50), stock('b', 5), stock('c', 0)];

    expect(countLowStock(products, inventory)).toBe(3);
  });
});

describe('sumRevenue', () => {
  it('multiplies quantity by unit price across items', () => {
    const items: OrderItem[] = [
      { id: '1', order_id: 'x', product_id: 'a', quantity: 2, unit_price: 10.5 },
      { id: '2', order_id: 'x', product_id: 'b', quantity: 1, unit_price: 4 },
    ];

    expect(sumRevenue(items)).toBe(25);
  });

  it('is zero with no items', () => {
    expect(sumRevenue([])).toBe(0);
  });
});
