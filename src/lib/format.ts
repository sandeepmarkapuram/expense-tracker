import { UNSPECIFIED, type Spender, type TransactionType } from '../types';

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

/** The members, then any other names found in rows, then "Unspecified" if such rows exist. */
export function listPeople(members: string[], items: { spentBy: Spender }[]): Spender[] {
  const found = new Set(items.map((item) => item.spentBy));
  const known = new Set(members.map((m) => m.toLowerCase()));
  const others = [...found].filter((name) => name !== UNSPECIFIED && !known.has(name.toLowerCase())).sort();
  return [...members, ...others, ...(found.has(UNSPECIFIED) ? [UNSPECIFIED] : [])];
}

export function summarizeByPerson(
  members: string[],
  items: { type: TransactionType; amount: number; spentBy: Spender }[],
) {
  return listPeople(members, items).map((person) => ({
    person,
    ...summarize(items.filter((item) => item.spentBy.toLowerCase() === person.toLowerCase())),
  }));
}

/** Empty for an expired session: the Reconnect screen covers that, so no error box is shown. */
export const errorMessage = (error: unknown) => {
  if (!(error instanceof Error)) return 'Something went wrong.';
  return error.name === 'ReauthRequiredError' ? '' : error.message;
};
