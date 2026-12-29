import { SPENDERS, type Spender, type TransactionType } from '../types';

const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const plain = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const formatINR = (amount: number) => rupees.format(amount);
export const formatNumber = (amount: number) => plain.format(amount);

/** Sums in paise to avoid floating point drift. */
export const sumAmounts = (items: { amount: number }[]) =>
  items.reduce((total, item) => total + Math.round(item.amount * 100), 0) / 100;

export function summarize(items: { type: TransactionType; amount: number }[]) {
  const total = (type: TransactionType) => sumAmounts(items.filter((item) => item.type === type));
  const expenses = total('Expense');
  const deposits = total('Deposit');
  // Withdrawals only move money from the bank to cash, so they are not part of the net flow.
  const netFlow = sumAmounts([{ amount: deposits }, { amount: -expenses }]);
  return { expenses, deposits, withdrawals: total('Withdraw'), netFlow };
}

/** Totals per person. "Unspecified" is listed only when such rows exist. */
export function summarizeByPerson(items: { type: TransactionType; amount: number; spentBy: Spender }[]) {
  return SPENDERS.flatMap((person) => {
    const own = items.filter((item) => item.spentBy === person);
    return person === 'Unspecified' && own.length === 0 ? [] : [{ person, ...summarize(own) }];
  });
}

export const errorMessage = (error: unknown) => (error instanceof Error ? error.message : 'Something went wrong.');
