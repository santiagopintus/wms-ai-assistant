import type { Queryable } from "./lib/db.js";

export async function getStock(db: Queryable, sku: string) {
  const { rows } = await db.query<{
    sku: string;
    name: string;
    category: string;
    price: number;
    reorder_threshold: number;
    quantity_on_hand: number | null;
    warehouse_location: string | null;
  }>(
    `SELECT p.sku, p.name, p.category, p.price::float8 AS price, p.reorder_threshold,
            i.quantity_on_hand, i.warehouse_location
     FROM products p
     LEFT JOIN inventory i ON i.product_id = p.id
     WHERE p.sku = $1`,
    [sku],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    sku: row.sku,
    name: row.name,
    category: row.category,
    price: row.price,
    reorderThreshold: row.reorder_threshold,
    quantityOnHand: row.quantity_on_hand ?? 0,
    warehouseLocation: row.warehouse_location,
  };
}

export async function getAllStock(db: Queryable, sortBy: "quantity" | "name") {
  const orderBy =
    sortBy === "name" ? "p.name ASC" : "quantity_on_hand DESC NULLS LAST";
  const { rows } = await db.query<{
    sku: string;
    name: string;
    category: string;
    price: number;
    quantity_on_hand: number | null;
    warehouse_location: string | null;
  }>(
    `SELECT p.sku, p.name, p.category, p.price::float8 AS price,
            i.quantity_on_hand, i.warehouse_location
     FROM products p
     LEFT JOIN inventory i ON i.product_id = p.id
     ORDER BY ${orderBy}
     LIMIT 500`,
  );
  return rows.map((r) => ({
    sku: r.sku,
    name: r.name,
    category: r.category,
    price: r.price,
    quantityOnHand: r.quantity_on_hand ?? 0,
    warehouseLocation: r.warehouse_location,
  }));
}

export async function getTopSellingProducts(
  db: Queryable,
  n: number,
  periodDays: number,
) {
  const { rows } = await db.query<{
    sku: string;
    name: string;
    category: string;
    units_sold: string;
    revenue: string;
  }>(
    `SELECT p.sku, p.name, p.category,
            SUM(oi.quantity) AS units_sold,
            SUM(oi.quantity * oi.unit_price) AS revenue
     FROM order_items oi
     JOIN orders o ON o.id = oi.order_id
     JOIN products p ON p.id = oi.product_id
     WHERE o.ordered_at >= NOW() - make_interval(days => $1::int)
     GROUP BY p.sku, p.name, p.category
     ORDER BY units_sold DESC
     LIMIT $2`,
    [periodDays, n],
  );
  return rows.map((r) => ({
    sku: r.sku,
    name: r.name,
    category: r.category,
    unitsSold: Number(r.units_sold),
    revenue: Number(Number(r.revenue).toFixed(2)),
  }));
}

export async function getLowStockItems(
  db: Queryable,
  thresholdOverride?: number,
) {
  const { rows } = await db.query<{
    sku: string;
    name: string;
    category: string;
    reorder_threshold: number;
    quantity_on_hand: number | null;
  }>(
    `SELECT p.sku, p.name, p.category, p.reorder_threshold, i.quantity_on_hand
     FROM products p
     LEFT JOIN inventory i ON i.product_id = p.id
     WHERE COALESCE(i.quantity_on_hand, 0) <= COALESCE($1, p.reorder_threshold)
     ORDER BY COALESCE(i.quantity_on_hand, 0) ASC
     LIMIT 500`,
    [thresholdOverride ?? null],
  );
  return rows.map((r) => ({
    sku: r.sku,
    name: r.name,
    category: r.category,
    reorderThreshold: r.reorder_threshold,
    quantityOnHand: r.quantity_on_hand ?? 0,
  }));
}

/**
 * The schema has no stock ledger, so history is derived: walking backwards
 * from today's quantity and adding back each day's units sold. Restocks are
 * not recorded, so this is an estimate (and the tool says so).
 */
export async function getStockHistory(
  db: Queryable,
  sku: string,
  days: number,
) {
  const current = await getStock(db, sku);
  if (!current) return null;

  const { rows } = await db.query<{ day: string; units_sold: string }>(
    `SELECT to_char(d.day, 'YYYY-MM-DD') AS day,
            COALESCE(SUM(oi.quantity), 0) AS units_sold
     FROM generate_series(
            (CURRENT_DATE - ($2::int - 1)),
            CURRENT_DATE,
            interval '1 day'
          ) AS d(day)
     LEFT JOIN orders o ON o.ordered_at::date = d.day::date
     LEFT JOIN order_items oi ON oi.order_id = o.id
          AND oi.product_id = (SELECT id FROM products WHERE sku = $1)
     GROUP BY d.day
     ORDER BY d.day`,
    [sku, days],
  );

  // Walk newest -> oldest: level at end of day D = current + sales after D.
  let soldAfter = 0;
  const points = [...rows]
    .reverse()
    .map((r) => {
      const unitsSold = Number(r.units_sold);
      const point = {
        date: r.day,
        unitsSold,
        estimatedQuantity: current.quantityOnHand + soldAfter,
      };
      soldAfter += unitsSold;
      return point;
    })
    .reverse();

  return { currentQuantity: current.quantityOnHand, points };
}

export async function getCatalog(db: Queryable) {
  const [cats, locs] = await Promise.all([
    db.query<{ category: string; products: string }>(
      `SELECT category, COUNT(*) AS products FROM products GROUP BY category ORDER BY category`,
    ),
    db.query<{ warehouse_location: string }>(
      `SELECT DISTINCT warehouse_location FROM inventory
       WHERE warehouse_location IS NOT NULL ORDER BY 1`,
    ),
  ]);
  return {
    categories: cats.rows.map((r) => ({
      name: r.category,
      products: Number(r.products),
    })),
    locations: locs.rows.map((r) => r.warehouse_location),
  };
}
