import type { SheetTransaction } from '../types';

export const SORT_OPTIONS = [
  { id: 'date-desc', label: 'Date: Newest First' },
  { id: 'date-asc', label: 'Date: Oldest First' },
  { id: 'amount-desc', label: 'Amount: Highest First' },
  { id: 'amount-asc', label: 'Amount: Lowest First' },
] as const;
export type SortOrder = (typeof SORT_OPTIONS)[number]['id'];

/** Times from earlier versions have no milliseconds, and the oldest rows no time at all. */
const stamp = (t: SheetTransaction) => {
  const time = t.time || '00:00:00';
  return `${t.date} ${time.includes('.') ? time : `${time}.000`}`;
};

/** Oldest first; rows saved at the same moment, or without a time, go by sheet position. */
const byAge = (a: SheetTransaction, b: SheetTransaction) => stamp(a).localeCompare(stamp(b)) || a.rowNumber - b.rowNumber;

const COMPARE: Record<SortOrder, (a: SheetTransaction, b: SheetTransaction) => number> = {
  'date-desc': (a, b) => byAge(b, a),
  'date-asc': byAge,
  'amount-desc': (a, b) => b.amount - a.amount || byAge(b, a),
  'amount-asc': (a, b) => a.amount - b.amount || byAge(b, a),
};

export const sortTransactions = (transactions: SheetTransaction[], order: SortOrder) =>
  [...transactions].sort(COMPARE[order]);
