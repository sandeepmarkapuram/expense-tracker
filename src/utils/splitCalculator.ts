// Who owes whom. Pure functions; all arithmetic is in paise.
import type { TripExpense } from '../types';

export interface MemberBalance {
  name: string;
  paid: number;
  share: number;
  /** paid - share: positive is owed money, negative owes */
  net: number;
}

export interface Transfer {
  from: string;
  to: string;
  amount: number;
}

export interface SplitResult {
  balances: MemberBalance[];
  transfers: Transfer[];
  total: number;
  /** Expenses left out because their data is inconsistent (hand edits) */
  invalid: TripExpense[];
}

export const toPaise = (amount: number) => Math.round(amount * 100);

/** Equal shares in rupees that add up exactly; the first names absorb the spare paise. */
export function equalShares(amount: number, names: string[]): Record<string, number> {
  const total = toPaise(amount);
  const base = Math.floor(total / names.length);
  return Object.fromEntries(names.map((name, i) => [name, (base + (i < total - base * names.length ? 1 : 0)) / 100]));
}

function sharesOf(expense: TripExpense): [string, number][] | null {
  const names = Object.keys(expense.shares);
  if (names.length === 0 || !(expense.amount > 0) || !expense.paidBy) return null;
  const shares = expense.splitType === 'Equal' ? equalShares(expense.amount, names) : expense.shares;
  const entries = Object.entries(shares).map(([name, share]): [string, number] => [name, toPaise(share)]);
  const sum = entries.reduce((total, [, share]) => total + share, 0);
  return sum === toPaise(expense.amount) && entries.every(([, share]) => share >= 0) ? entries : null;
}

/** Splits balances into as many groups summing to zero as possible. */
function zeroSumGroups(values: number[]): number[][] {
  const n = values.length;
  const all = values.map((_, i) => i);
  // The exact search is exponential; larger groups are settled greedily.
  if (n === 0 || n > 16) return n ? [all] : [];
  const sum = new Array<number>(1 << n).fill(0);
  const best = new Array<number>(1 << n).fill(0);
  for (let mask = 1; mask < 1 << n; mask++) {
    const low = 31 - Math.clz32(mask & -mask);
    sum[mask] = sum[mask & (mask - 1)] + values[low];
    for (let i = 0; i < n; i++) {
      if (mask & (1 << i)) best[mask] = Math.max(best[mask], best[mask ^ (1 << i)]);
    }
    if (sum[mask] === 0) best[mask]++;
  }
  // Walk back, closing a group each time the remaining set sums to zero.
  const groups: number[][] = [];
  let mask = (1 << n) - 1;
  let group: number[] = [];
  while (mask) {
    const target = best[mask] - (sum[mask] === 0 ? 1 : 0);
    const i = all.find((j) => mask & (1 << j) && best[mask ^ (1 << j)] === target)!;
    group.push(i);
    mask ^= 1 << i;
    if (sum[mask] === 0) {
      groups.push(group);
      group = [];
    }
  }
  return groups;
}

/** The fewest transfers that bring every balance to zero. */
export function settle(balances: { name: string; net: number }[]): Transfer[] {
  const open = balances.map((b) => ({ name: b.name, net: toPaise(b.net) })).filter((b) => b.net !== 0);
  return zeroSumGroups(open.map((b) => b.net)).flatMap((group) => {
    const people = group.map((i) => ({ ...open[i] }));
    const transfers: Transfer[] = [];
    for (;;) {
      people.sort((a, b) => a.net - b.net);
      const debtor = people[0];
      const creditor = people[people.length - 1];
      const amount = Math.min(-debtor.net, creditor.net);
      if (!(amount > 0)) return transfers;
      transfers.push({ from: debtor.name, to: creditor.name, amount: amount / 100 });
      debtor.net += amount;
      creditor.net -= amount;
    }
  });
}

export function calculateSplit(members: string[], expenses: TripExpense[]): SplitResult {
  const paid = new Map<string, number>(members.map((m) => [m, 0]));
  const owed = new Map<string, number>(members.map((m) => [m, 0]));
  const invalid: TripExpense[] = [];
  let total = 0;

  // Names typed by hand may differ in case from the trip's member list.
  const names = new Map(members.map((m) => [m.toLowerCase(), m]));
  const canonical = (name: string) => {
    const key = name.trim().toLowerCase();
    if (!names.has(key)) names.set(key, name.trim());
    return names.get(key)!;
  };
  const add = (map: Map<string, number>, name: string, value: number) => map.set(name, (map.get(name) ?? 0) + value);

  for (const expense of expenses) {
    const shares = sharesOf(expense);
    if (!shares) {
      invalid.push(expense);
      continue;
    }
    total += toPaise(expense.amount);
    add(paid, canonical(expense.paidBy), toPaise(expense.amount));
    for (const [name, share] of shares) add(owed, canonical(name), share);
  }

  const balances = [...new Set([...paid.keys(), ...owed.keys()])].map((name) => {
    const p = paid.get(name) ?? 0;
    const s = owed.get(name) ?? 0;
    return { name, paid: p / 100, share: s / 100, net: (p - s) / 100 };
  });
  return { balances, transfers: settle(balances), total: total / 100, invalid };
}
