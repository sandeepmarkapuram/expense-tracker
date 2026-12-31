import { useState, type FormEvent } from 'react';
import { LoaderCircle, Plus } from 'lucide-react';
import { addTripExpense } from '../google/trips';
import { refreshOnTap } from '../google/auth';
import { firstName } from '../google/settings';
import { isValidDate, MAX_DATE, MIN_DATE, toISODate } from '../lib/dates';
import { errorMessage, formatINR } from '../lib/format';
import { equalShares, toPaise } from '../utils/splitCalculator';
import { SPLIT_TYPES, type SplitType, type Trip } from '../types';

interface Props {
  trip: Trip;
  userName: string;
  onAdded: () => void;
}

export default function TripExpenseForm({ trip, userName, onAdded }: Props) {
  const me = trip.members.find((m) => m.toLowerCase() === firstName(userName).toLowerCase()) ?? trip.members[0];
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(() => toISODate(new Date()));
  const [paidBy, setPaidBy] = useState(me);
  const [splitType, setSplitType] = useState<SplitType>('Equal');
  const [excluded, setExcluded] = useState<string[]>([]);
  const [exact, setExact] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const value = Math.round(Number(amount) * 100) / 100;
  const included = trip.members.filter((m) => !excluded.includes(m));
  const exactShares = trip.members.map((m): [string, number] => [m, Math.round(Number(exact[m] || 0) * 100) / 100]);
  const remaining = (toPaise(value || 0) - exactShares.reduce((sum, [, s]) => sum + toPaise(s), 0)) / 100;
  const exactValid = value > 0 && remaining === 0 && exactShares.every(([, s]) => s >= 0);
  const preview = value > 0 && included.length > 0 ? equalShares(value, included) : {};

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!description.trim()) return setError('Enter a description.');
    if (!(value > 0)) return setError('Enter an amount greater than zero.');
    if (!isValidDate(date)) return setError('Pick a valid date.');
    if (splitType === 'Equal' && included.length === 0) return setError('Include at least one person.');
    if (splitType === 'Exact' && !exactValid) return setError('The shares must add up to the amount.');
    const shares =
      splitType === 'Equal' ? equalShares(value, included) : Object.fromEntries(exactShares.filter(([, s]) => s > 0));

    refreshOnTap();
    setBusy(true);
    setError('');
    try {
      await addTripExpense({ tripId: trip.id, date, description: description.trim(), amount: value, paidBy, splitType, shares });
      setDescription('');
      setAmount('');
      setExact({});
      onAdded();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
      <h3 className="font-semibold">Add trip expense</h3>
      <input
        className="field"
        placeholder="Description"
        aria-label="Description"
        maxLength={200}
        value={description}
        onChange={(e) => setDescription(e.target.value)}
      />
      <div className="grid grid-cols-2 gap-2">
        <input
          className="field"
          type="number"
          inputMode="decimal"
          min="0.01"
          step="0.01"
          placeholder="Amount (₹)"
          aria-label="Amount"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          onWheel={(e) => e.currentTarget.blur()}
        />
        <input
          className="field"
          type="date"
          aria-label="Date"
          value={date}
          min={MIN_DATE}
          max={MAX_DATE}
          onChange={(e) => setDate(e.target.value)}
        />
      </div>
      <label className="block">
        <span className="label">Paid By</span>
        <select className="field" value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
          {trip.members.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
      </label>

      <div role="group" aria-label="Split mode" className="grid grid-cols-2 gap-1 rounded-xl bg-slate-200 p-1">
        {SPLIT_TYPES.map((t) => (
          <button
            key={t}
            type="button"
            aria-pressed={splitType === t}
            className={`h-10 rounded-lg text-sm font-semibold ${splitType === t ? 'bg-white shadow-sm' : 'text-slate-600'}`}
            onClick={() => setSplitType(t)}
          >
            {t === 'Equal' ? 'Split Equally' : 'Exact Amounts'}
          </button>
        ))}
      </div>

      {trip.members.map((m) =>
        splitType === 'Equal' ? (
          <label key={m} className="flex min-h-9 items-center gap-3 text-sm">
            <input
              type="checkbox"
              className="size-5"
              checked={!excluded.includes(m)}
              onChange={(e) => setExcluded((list) => (e.target.checked ? list.filter((x) => x !== m) : [...list, m]))}
            />
            <span className="min-w-0 flex-1 break-words">{m}</span>
            <span className="text-slate-500">{preview[m] !== undefined && formatINR(preview[m])}</span>
          </label>
        ) : (
          <label key={m} className="flex items-center gap-2 text-sm">
            <span className="min-w-0 flex-1 break-words">{m}</span>
            <input
              className="field max-w-36 text-right"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              placeholder="0.00"
              value={exact[m] ?? ''}
              onChange={(e) => setExact((all) => ({ ...all, [m]: e.target.value }))}
              onWheel={(e) => e.currentTarget.blur()}
            />
          </label>
        ),
      )}
      {splitType === 'Exact' && value > 0 && (
        <p role="status" className={`text-sm font-semibold ${exactValid ? 'text-emerald-700' : 'text-rose-700'}`}>
          {remaining === 0
            ? exactValid
              ? 'Shares match the total.'
              : 'Shares cannot be negative.'
            : remaining > 0
              ? `${formatINR(remaining)} left to assign`
              : `${formatINR(-remaining)} over the total`}
        </p>
      )}

      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <button type="submit" className="btn-primary" disabled={busy || (splitType === 'Exact' && !exactValid)}>
        {busy ? <LoaderCircle className="animate-spin" size={18} /> : <Plus size={18} />} Add Expense
      </button>
    </form>
  );
}
