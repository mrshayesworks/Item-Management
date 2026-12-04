import { roundQty } from '../../shared/money';
import type { AppDatabase } from '../db/database';

/** The latest stock count of each material (alias lc), for a query on `materials m`. */
export const LAST_COUNT_JOIN = `
LEFT JOIN (
  SELECT l.material_id, l.quantity AS qty, c.count_date
  FROM stock_count_lines l JOIN stock_counts c ON c.id = l.stock_count_id
  WHERE NOT EXISTS (
    SELECT 1 FROM stock_count_lines l2 JOIN stock_counts c2 ON c2.id = l2.stock_count_id
    WHERE l2.material_id = l.material_id
      AND (c2.count_date > c.count_date OR (c2.count_date = c.count_date AND c2.id > c.id))
  )
) lc ON lc.material_id = m.id`;

/**
 * Estimated stock: last physical count + bought since − used in sales since
 * (bought − used when the material was never counted). Needs LAST_COUNT_JOIN.
 */
export const STOCK_QTY = `(COALESCE(lc.qty, 0)
  + (SELECT COALESCE(SUM(p2.quantity), 0) FROM purchases p2
      WHERE p2.material_id = m.id AND (lc.count_date IS NULL OR p2.order_date > lc.count_date))
  - (SELECT COALESCE(SUM(sm2.quantity), 0) FROM sale_materials sm2 JOIN sales s2 ON s2.id = sm2.sale_id
      WHERE sm2.material_id = m.id AND (lc.count_date IS NULL OR s2.sale_date > lc.count_date)))`;

/** Name, unit and estimated stock of some materials. */
export function stockOf(db: AppDatabase, materialIds: number[]): Map<number, { name: string; unit: string; stock: number }> {
  const ids = Array.from(new Set(materialIds.filter((id) => Number.isInteger(id)))).slice(0, 500);
  if (!ids.length) return new Map();
  const rows = db.all<{ id: number; name: string; unit: string; stock: number }>(
    `SELECT m.id, m.name, m.unit, ${STOCK_QTY} AS stock FROM materials m ${LAST_COUNT_JOIN}
     WHERE m.id IN (${ids.map(() => '?').join(', ')})`,
    ids,
  );
  return new Map(rows.map((r) => [r.id, { name: r.name, unit: r.unit, stock: roundQty(r.stock) }]));
}
