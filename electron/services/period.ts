import { autoGroupBy, diffDays, type GroupBy } from '../../shared/dates';
import type { PeriodQuery } from '../../shared/types';
import { Validator, tr } from './common';

const GROUPS: GroupBy[] = ['day', 'week', 'month', 'year'];

export function validatePeriod(q: Partial<PeriodQuery>): { from: string; to: string; groupBy: GroupBy; days: number } {
  const v = new Validator();
  const from = v.date('from', q.from, { label: 'Start date', required: true });
  const to = v.date('to', q.to, { label: 'End date', required: true });
  if (from && to && from > to) v.fail('to', tr('The end date must be on or after the start date.'));
  v.check();
  const f = from as string;
  const t = to as string;
  let groupBy: GroupBy = GROUPS.includes(q.groupBy as GroupBy) ? (q.groupBy as GroupBy) : autoGroupBy(f, t);
  const days = diffDays(f, t) + 1;
  // Keep charts readable and fast.
  if (groupBy === 'day' && days > 400) groupBy = 'week';
  if (groupBy === 'week' && days > 2000) groupBy = 'month';
  return { from: f, to: t, groupBy, days };
}
