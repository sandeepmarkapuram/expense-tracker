import { useEffect, useState, useSyncExternalStore, type FormEvent } from 'react';
import { LoaderCircle, Save, X } from 'lucide-react';
import { listBankAccounts } from '../google/sheets';
import { checkSession, getAuthState, subscribe } from '../google/auth';
import { useSettings } from '../google/settings';
import { isValidDate, MAX_DATE, MIN_DATE } from '../lib/dates';
import { errorMessage } from '../lib/format';
import {
  DEPOSIT_MODES,
  EXPENSE_MODES,
  TRANSACTION_TYPES,
  type SheetTransaction,
  type Transaction,
  type TransactionType,
} from '../types';

interface Props {
  transaction: SheetTransaction;
  /** Rejects when nothing was saved */
  onSave: (updated: Transaction) => Promise<void>;
  onClose: () => void;
}

/** The choices, plus the row's current value if it is not one of them (hand edits, removed entries). */
const including = (options: readonly string[], current: string) =>
  current && !options.includes(current) ? [...options, current] : [...options];

export default function EditTransaction({ transaction, onSave, onClose }: Props) {
  const { members } = useSettings();
  const [type, setType] = useState<TransactionType>(transaction.type);
  const [date, setDate] = useState(transaction.date);
  const [particulars, setParticulars] = useState(transaction.particulars);
  const [amount, setAmount] = useState(String(transaction.amount));
  const [chosenMode, setMode] = useState(transaction.mode);
  const [bank, setBank] = useState(transaction.bankAccount);
  const [spentBy, setSpentBy] = useState(transaction.spentBy);
  const [accounts, setAccounts] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const modes: readonly string[] = type === 'Deposit' ? DEPOSIT_MODES : EXPENSE_MODES;
  const modeOptions = type === transaction.type ? including(modes, transaction.mode) : [...modes];
  const mode = type === 'Withdraw' ? '' : modeOptions.includes(chosenMode) ? chosenMode : modeOptions[0];
  const needsBank = mode !== 'Cash';

  const { sessionExpired } = useSyncExternalStore(subscribe, getAuthState);
  useEffect(() => {
    if (sessionExpired) return;
    listBankAccounts().then(
      (list) => setAccounts(list.map((a) => a.label)),
      (e) => {
        const message = errorMessage(e);
        if (message) setError(`Could not load bank accounts: ${message}`);
      },
    );
  }, [sessionExpired]);

  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = '';
    };
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const value = Math.round(Number(amount) * 100) / 100;
    if (!isValidDate(date)) return setError('Pick a valid date.');
    if (!particulars.trim()) return setError('Enter the particulars.');
    if (!(value > 0)) return setError('Enter an amount greater than zero.');
    if (needsBank && !bank) return setError('Select a bank account.');
    checkSession();
    setBusy(true);
    setError('');
    try {
      await onSave({
        type,
        date,
        particulars: particulars.trim(),
        amount: value,
        mode,
        bankAccount: needsBank ? bank : '',
        spentBy,
      });
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Edit transaction"
      className="fixed inset-0 z-40 flex items-end justify-center bg-slate-900/40 sm:items-center"
      onKeyDown={(e) => e.key === 'Escape' && !busy && onClose()}
    >
      <form onSubmit={submit} noValidate className="max-h-[92dvh] w-full max-w-md space-y-3 overflow-y-auto rounded-t-2xl bg-slate-50 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:rounded-2xl">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Edit transaction</h2>
          <button type="button" aria-label="Close" className="p-2" disabled={busy} onClick={onClose}>
            <X size={22} />
          </button>
        </div>
        <div role="group" aria-label="Transaction type" className="grid grid-cols-3 gap-1 rounded-xl bg-slate-200 p-1">
          {TRANSACTION_TYPES.map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={type === t}
              className={`h-10 rounded-lg text-sm font-semibold ${type === t ? 'bg-white shadow-sm' : 'text-slate-600'}`}
              onClick={() => setType(t)}
            >
              {t}
            </button>
          ))}
        </div>
        <label className="block">
          <span className="label">Date</span>
          <input type="date" className="field" value={date} min={MIN_DATE} max={MAX_DATE} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label className="block">
          <span className="label">Particulars</span>
          <input className="field" maxLength={200} value={particulars} autoFocus onChange={(e) => setParticulars(e.target.value)} />
        </label>
        <label className="block">
          <span className="label">Amount (₹)</span>
          <input
            type="number"
            inputMode="decimal"
            min="0.01"
            step="0.01"
            className="field"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            onWheel={(e) => e.currentTarget.blur()}
          />
        </label>
        {type !== 'Withdraw' && (
          <label className="block">
            <span className="label">{type === 'Expense' ? 'Payment Mode' : 'Mode'}</span>
            <select className="field" value={mode} onChange={(e) => setMode(e.target.value)}>
              {modeOptions.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
        )}
        {needsBank && (
          <label className="block">
            <span className="label">Bank Account</span>
            <select className="field" value={bank} onChange={(e) => setBank(e.target.value)}>
              <option value="">Select account</option>
              {including(accounts, bank).map((label) => (
                <option key={label}>{label}</option>
              ))}
            </select>
          </label>
        )}
        <label className="block">
          <span className="label">{type === 'Expense' ? 'Spent By' : 'Done By'}</span>
          <select className="field" value={spentBy} onChange={(e) => setSpentBy(e.target.value)}>
            {including(members, transaction.spentBy).map((person) => (
              <option key={person}>{person}</option>
            ))}
          </select>
        </label>
        {error && (
          <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">
            {error}
          </p>
        )}
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className="btn-secondary h-12" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={busy}>
            {busy ? <LoaderCircle className="animate-spin" size={20} /> : <Save size={20} />}
            {busy ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </div>
  );
}
