import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CircleCheck, LoaderCircle, Save } from 'lucide-react';
import { PAYMENT_MODES, type BankAccount, type PaymentMode } from '../types';
import { addExpense, listBankAccounts } from '../google/sheets';
import { refreshOnTap } from '../google/auth';
import { isValidDate, MAX_DATE, MIN_DATE, monthTabName, toISODate } from '../lib/dates';
import { errorMessage, formatINR } from '../lib/format';
import BankAccountField from './BankAccountField';

const LAST_BANK_KEY = 'expense-tracker:last-bank';
const LAST_MODE_KEY = 'expense-tracker:last-mode';

const savedMode = () => PAYMENT_MODES.find((m) => m === localStorage.getItem(LAST_MODE_KEY)) ?? 'PhonePe';

/** `reloadKey` changes after a reconnect so the account list is fetched again. */
export default function AddExpense({ reloadKey }: { reloadKey: number }) {
  const [date, setDate] = useState(() => toISODate(new Date()));
  const [particulars, setParticulars] = useState('');
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState<PaymentMode>(savedMode);
  const [bank, setBank] = useState(() => localStorage.getItem(LAST_BANK_KEY) ?? '');
  const [accounts, setAccounts] = useState<BankAccount[] | null>(null);
  const [accountsError, setAccountsError] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const needsBank = mode !== 'Cash';

  const loadAccounts = useCallback(async () => {
    setAccountsError('');
    try {
      setAccounts(await listBankAccounts());
    } catch (e) {
      setAccountsError(errorMessage(e));
    }
  }, []);

  useEffect(() => {
    loadAccounts();
  }, [loadAccounts, reloadKey]);

  const chooseBank = (label: string) => {
    setBank(label);
    localStorage.setItem(LAST_BANK_KEY, label);
  };

  const handleAdded = (account: BankAccount) => {
    setAccounts((list) => [...(list ?? []).filter((a) => a.label !== account.label), account]);
    chooseBank(account.label);
  };

  // A remembered account that was removed from the sheet counts as unselected.
  const selectedBank = accounts?.some((a) => a.label === bank) ? bank : '';

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSuccess('');
    const value = Math.round(Number(amount) * 100) / 100;
    if (!isValidDate(date)) return setError('Pick a valid date.');
    if (!particulars.trim()) return setError('Enter the particulars.');
    if (!(value > 0)) return setError('Enter an amount greater than zero.');
    if (needsBank && !selectedBank) return setError('Select a bank account, or add a new one.');

    refreshOnTap();
    setBusy(true);
    setError('');
    try {
      await addExpense({
        date,
        particulars: particulars.trim(),
        amount: value,
        mode,
        bankAccount: needsBank ? selectedBank : '',
      });
      localStorage.setItem(LAST_MODE_KEY, mode);
      setSuccess(`Saved ${formatINR(value)} to ${monthTabName(date)}.`);
      setParticulars('');
      setAmount('');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div>
        <label className="label" htmlFor="date">
          Date
        </label>
        <input
          id="date"
          type="date"
          className="field"
          value={date}
          min={MIN_DATE}
          max={MAX_DATE}
          onChange={(e) => setDate(e.target.value)}
        />
      </div>
      <div>
        <label className="label" htmlFor="particulars">
          Particulars
        </label>
        <input
          id="particulars"
          className="field"
          placeholder="What did you spend on?"
          maxLength={200}
          value={particulars}
          onChange={(e) => setParticulars(e.target.value)}
        />
      </div>
      <div>
        <label className="label" htmlFor="amount">
          Amount (₹)
        </label>
        <input
          id="amount"
          type="number"
          inputMode="decimal"
          min="0.01"
          step="0.01"
          className="field"
          placeholder="0.00"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          onWheel={(e) => e.currentTarget.blur()}
        />
      </div>
      <div>
        <label className="label" htmlFor="mode">
          Payment Mode
        </label>
        <select id="mode" className="field" value={mode} onChange={(e) => setMode(e.target.value as PaymentMode)}>
          {PAYMENT_MODES.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
      </div>

      {needsBank && (
        <BankAccountField
          accounts={accounts}
          loadError={accountsError}
          onRetry={() => {
            refreshOnTap();
            loadAccounts();
          }}
          value={selectedBank}
          onChange={chooseBank}
          onAdded={handleAdded}
        />
      )}

      {error && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">
          {error}
        </p>
      )}
      {success && (
        <p role="status" className="flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">
          <CircleCheck size={18} /> {success}
        </p>
      )}

      <button type="submit" className="btn-primary" disabled={busy}>
        {busy ? <LoaderCircle className="animate-spin" size={20} /> : <Save size={20} />}
        {busy ? 'Saving…' : 'Save Expense'}
      </button>
    </form>
  );
}
