import type { Inventory, OrderItem, Product } from '@/types/db';

export type StockStatus = 'inStock' | 'low' | 'out';

// Same rule as the backend's getLowStockItems tool (quantity <= threshold), so
// the dashboard and the copilot never disagree about what counts as low stock.
export function getStockStatus(quantity: number, reorderThreshold: number): StockStatus {
  if (quantity <= 0) return 'out';
  return quantity <= reorderThreshold ? 'low' : 'inStock';
}

// A product with no inventory row counts as zero stock, also matching the tool.
export function countLowStock(products: Product[], inventory: Inventory[]): number {
  const quantityByProduct = new Map(inventory.map((i) => [i.product_id, i.quantity_on_hand]));
  return products.filter(
    (product) =>
      getStockStatus(quantityByProduct.get(product.id) ?? 0, product.reorder_threshold) !==
      'inStock'
  ).length;
}

export function sumRevenue(orderItems: OrderItem[]): number {
  return orderItems.reduce((total, item) => total + item.quantity * item.unit_price, 0);
}
