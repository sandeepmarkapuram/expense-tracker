import { useCallback, useEffect, useState } from 'react';
import { LoaderCircle, Pencil, X } from 'lucide-react';
import { fetchMonthStart, type MonthStart } from '../google/sheets';
import { isValidDate, monthTabName } from '../lib/dates';
import { errorMessage, formatINR } from '../lib/format';
import type { BankAccount } from '../types';

/** State for the "Starting balances" card shown before a month's first entry. */
export function useStartingBalances(date: string, accounts: BankAccount[] | null, reloadKey: number) {
  const month = isValidDate(date) ? date.slice(0, 7) : '';
  const [loaded, setLoaded] = useState<(MonthStart & { month: string }) | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  /** Only what the user changed, so everything else is carried forward afresh on save. */
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [dismissed, setDismissed] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    setEdits({});
    setDismissed(false);
  }, [month]);

  useEffect(() => {
    setError('');
    if (!month) return setLoading(false);
    let stale = false;
    setLoading(true);
    fetchMonthStart(`${month}-01`)
      .then((data) => !stale && setLoaded({ ...data, month }))
      .catch((e) => !stale && setError(errorMessage(e)))
      .finally(() => !stale && setLoading(false));
    return () => {
      stale = true;
    };
  }, [month, accounts, reloadKey, version]);

  const current = loaded?.month === month && loaded.isNew ? loaded : null;
  const reload = useCallback(() => {
    setEdits({});
    setVersion((v) => v + 1);
  }, []);

  /** Undefined when this is not a month's first entry; null when a value is invalid. */
  const openings = (): Record<string, number> | null | undefined => {
    if (!current) return undefined;
    const values: Record<string, number> = {};
    for (const [account, raw] of Object.entries(edits)) {
      if (raw.trim() === '') continue;
      const value = Math.round(Number(raw) * 100) / 100;
      if (!Number.isFinite(value)) return null;
      values[account] = value;
    }
    return values;
  };

  return { month, current, loading, error, edits, setEdits, dismissed, setDismissed, reload, openings };
}

export default function StartingBalances({ state }: { state: ReturnType<typeof useStartingBalances> }) {
  const { month, current, loading, error, edits, setEdits, dismissed, setDismissed, reload } = state;

  if (error) {
    return (
      <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">
        Could not load starting balances: {error}{' '}
        <button type="button" className="font-semibold underline" onClick={reload}>
          Retry
        </button>
      </p>
    );
  }
  if (!current) {
    return loading ? (
      <p className="flex items-center gap-2 text-sm text-slate-500">
        <LoaderCircle className="animate-spin" size={16} /> Checking balances…
      </p>
    ) : null;
  }

  const label = monthTabName(`${month}-01`);
  if (dismissed) {
    return (
      <button
        type="button"
        className="flex items-center gap-2 text-sm font-semibold text-emerald-700"
        onClick={() => setDismissed(false)}
      >
        <Pencil size={14} /> Edit starting balances for {label}
      </button>
    );
  }

  return (
    <section className="space-y-2 rounded-xl border border-sky-200 bg-sky-50 p-3">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">Starting balances for {label}</h2>
        <button type="button" aria-label="Dismiss" className="p-1 text-slate-500" onClick={() => setDismissed(true)}>
          <X size={18} />
        </button>
      </div>
      <p className="text-xs text-slate-600">Saved with your first entry of the month. Change any value that is off.</p>
      {current.balances.map(({ account, opening }) => (
        <label key={account} className="flex items-center gap-2">
          <span className="min-w-0 flex-1 text-sm break-words">{account}</span>
          <input
            type="number"
            inputMode="decimal"
            step="0.01"
            aria-label={`${account} starting balance`}
            className="field max-w-40 text-right"
            placeholder={formatINR(opening)}
            value={edits[account] ?? opening.toFixed(2)}
            onChange={(e) => setEdits((all) => ({ ...all, [account]: e.target.value }))}
            onWheel={(e) => e.currentTarget.blur()}
          />
        </label>
      ))}
    </section>
  );
}
