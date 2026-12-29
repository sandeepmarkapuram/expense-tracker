import { useState } from 'react';
import { LoaderCircle, Plus, X } from 'lucide-react';
import type { BankAccount } from '../types';
import { addBankAccount } from '../google/sheets';
import { refreshOnTap } from '../google/auth';
import { errorMessage } from '../lib/format';

interface Props {
  accounts: BankAccount[] | null;
  loadError: string;
  onRetry: () => void;
  value: string;
  onChange: (label: string) => void;
  onAdded: (account: BankAccount) => void;
}

export default function BankAccountField({ accounts, loadError, onRetry, value, onChange, onAdded }: Props) {
  const [adding, setAdding] = useState(false);
  const [bankName, setBankName] = useState('');
  const [last4, setLast4] = useState('');
  const [opening, setOpening] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const close = () => {
    setAdding(false);
    setBankName('');
    setLast4('');
    setOpening('');
    setError('');
  };

  // Not a <form>: this sits inside the expense form, and forms cannot nest.
  const save = async () => {
    const name = bankName.trim();
    if (!name) return setError('Enter the bank name.');
    if (!/^\d{4}$/.test(last4)) return setError('Enter exactly 4 digits.');
    const openingBalance = Math.round(Number(opening) * 100) / 100;
    if (!Number.isFinite(openingBalance)) return setError('Enter a valid opening balance.');
    refreshOnTap();
    setBusy(true);
    setError('');
    try {
      onAdded(await addBankAccount(name, last4, openingBalance));
      close();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const saveOnEnter = (event: React.KeyboardEvent) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (!busy) save();
  };

  return (
    <div>
      <label className="label" htmlFor="bank">
        Bank Account
      </label>
      <div className="flex gap-2">
        <select id="bank" className="field" value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">{accounts === null && !loadError ? 'Loading…' : 'Select account'}</option>
          {accounts?.map((a) => (
            <option key={a.label} value={a.label}>
              {a.label}
            </option>
          ))}
        </select>
        {!adding && (
          <button type="button" className="btn-secondary h-12 shrink-0" onClick={() => setAdding(true)}>
            <Plus size={16} /> Add New
          </button>
        )}
      </div>

      {loadError && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {loadError}{' '}
          <button type="button" className="font-semibold underline" onClick={onRetry}>
            Retry
          </button>
        </p>
      )}

      {adding && (
        <div className="mt-3 space-y-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold">New bank account</span>
            <button type="button" aria-label="Cancel" className="p-1 text-slate-500" onClick={close}>
              <X size={18} />
            </button>
          </div>
          <input
            className="field"
            placeholder="Bank Name"
            aria-label="Bank Name"
            maxLength={40}
            value={bankName}
            onChange={(e) => setBankName(e.target.value)}
            onKeyDown={saveOnEnter}
            autoFocus
          />
          <input
            className="field"
            placeholder="Last 4 Digits"
            aria-label="Last 4 Digits"
            inputMode="numeric"
            autoComplete="off"
            value={last4}
            onChange={(e) => setLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
            onKeyDown={saveOnEnter}
          />
          <input
            className="field"
            type="number"
            inputMode="decimal"
            step="0.01"
            placeholder="Opening Balance (optional)"
            aria-label="Opening Balance (optional)"
            value={opening}
            onChange={(e) => setOpening(e.target.value)}
            onKeyDown={saveOnEnter}
            onWheel={(e) => e.currentTarget.blur()}
          />
          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}
          <button type="button" className="btn-primary" onClick={save} disabled={busy}>
            {busy && <LoaderCircle className="animate-spin" size={18} />}
            Save Account
          </button>
        </div>
      )}
    </div>
  );
}
