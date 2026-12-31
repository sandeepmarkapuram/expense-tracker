// Running balances per account. Pure functions; all sums are in paise.
// Months are "YYYY-MM" keys.
import type { Transaction } from '../types';
import type { DateRange } from './dates';

export const CASH = 'Cash';

/** A row already in the "Monthly Balances" tab. */
export interface StoredBalance {
  month: string;
  account: string;
  opening: number | null;
  closing: number | null;
  /** Zero-based sheet row */
  rowIndex: number;
}

export interface Ledger {
  /** Cash first, then every bank account */
  accounts: string[];
  /** Opening Balance from "Bank Accounts", used before any month exists */
  baseline: Map<string, number>;
  transactions: Transaction[];
  stored: StoredBalance[];
}

/** Openings the user typed for one month; accounts left out are carried forward. */
export interface Overrides {
  month: string;
  openings: Record<string, number>;
}

export interface MonthBalance {
  month: string;
  account: string;
  opening: number;
  closing: number;
}

export interface AccountSummary {
  account: string;
  opening: number;
  deposits: number;
  expenses: number;
  withdrawals: number;
  /** Difference made by openings edited by hand inside the range; usually 0 */
  adjustment: number;
  closing: number;
}

interface Flow {
  deposits: number;
  expenses: number;
  withdrawals: number;
}

const paise = (amount: number) => Math.round(amount * 100);
const net = (f: Flow) => f.deposits - f.expenses - f.withdrawals;
const monthOf = (iso: string) => iso.slice(0, 7);
const key = (month: string, account: string) => `${month}|${account}`;

/** What the transactions did to one account. A withdrawal leaves the bank and arrives as cash. */
function flowFor(account: string, transactions: Transaction[]): Flow {
  const flow = { deposits: 0, expenses: 0, withdrawals: 0 };
  for (const t of transactions) {
    const amount = paise(t.amount);
    if (t.type === 'Withdraw') {
      if (account === CASH) flow.deposits += amount;
      else if (t.bankAccount === account) flow.withdrawals += amount;
    } else if ((t.mode === CASH ? CASH : t.bankAccount) === account) {
      flow[t.type === 'Deposit' ? 'deposits' : 'expenses'] += amount;
    }
  }
  return flow;
}

export interface AccountActivity extends Flow {
  account: string;
}

/** What just these transactions did to each account, leaving out accounts they did not touch. */
export function summarizeActivity(accounts: string[], transactions: Transaction[]): AccountActivity[] {
  return accounts
    .map((account) => {
      const flow = flowFor(account, transactions);
      return { account, deposits: flow.deposits / 100, expenses: flow.expenses / 100, withdrawals: flow.withdrawals / 100 };
    })
    .filter((a) => a.deposits || a.expenses || a.withdrawals);
}

/**
 * Walks every known month, oldest first. A stored opening wins over the carried
 * one, unless it equals the previous stored closing: then it was carried forward
 * untouched and follows later changes to earlier months.
 */
export function computeBalances(ledger: Ledger, overrides?: Overrides) {
  const stored = new Map<string, StoredBalance>();
  for (const row of ledger.stored) {
    const k = key(row.month, row.account);
    if (!stored.has(k)) stored.set(k, row);
  }
  const months = [
    ...new Set([
      ...ledger.transactions.map((t) => monthOf(t.date)),
      ...ledger.stored.map((row) => row.month),
      ...(overrides ? [overrides.month] : []),
    ]),
  ].sort();

  const rows = new Map<string, MonthBalance>();
  for (const account of ledger.accounts) {
    let running = paise(ledger.baseline.get(account) ?? 0);
    // What an untouched opening would equal: the last stored closing, or the
    // baseline before any. Months without a stored row yet leave it as it is, so
    // a transaction moved into one still carries forward.
    let previousStoredClosing = running;
    for (const month of months) {
      const row = stored.get(key(month, account));
      const typed = overrides?.month === month ? overrides.openings[account] : undefined;
      let opening = running;
      if (typed !== undefined) opening = paise(typed);
      else if (row && row.opening !== null) {
        const carried = paise(row.opening) === previousStoredClosing;
        if (!carried) opening = paise(row.opening);
      }
      running = opening + net(flowFor(account, ledger.transactions.filter((t) => monthOf(t.date) === month)));
      if (row && row.closing !== null) previousStoredClosing = paise(row.closing);
      rows.set(key(month, account), { month, account, opening: opening / 100, closing: running / 100 });
    }
  }

  /** Opening balance of any month, including ones with no data yet. */
  const openingOf = (month: string, account: string): number => {
    const row = rows.get(key(month, account));
    if (row) return row.opening;
    const last = months.filter((m) => m < month).pop();
    return last ? rows.get(key(last, account))!.closing : (ledger.baseline.get(account) ?? 0);
  };

  return { rows: [...rows.values()], openingOf };
}

export function summarizeAccounts(ledger: Ledger, { start, end }: DateRange): AccountSummary[] {
  const { openingOf } = computeBalances(ledger);
  return ledger.accounts.map((account) => {
    /** Balance after the transactions of a date's month that pass `include`. */
    const balanceAt = (date: string, include: (t: Transaction) => boolean) =>
      paise(openingOf(monthOf(date), account)) +
      net(flowFor(account, ledger.transactions.filter((t) => monthOf(t.date) === monthOf(date) && include(t))));

    const opening = balanceAt(start, (t) => t.date < start);
    const closing = balanceAt(end, (t) => t.date <= end);
    const flow = flowFor(account, ledger.transactions.filter((t) => t.date >= start && t.date <= end));
    return {
      account,
      opening: opening / 100,
      deposits: flow.deposits / 100,
      expenses: flow.expenses / 100,
      withdrawals: flow.withdrawals / 100,
      adjustment: (closing - opening - net(flow)) / 100,
      closing: closing / 100,
    };
  });
}
