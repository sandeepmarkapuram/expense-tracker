import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CircleCheck, LoaderCircle, Save } from 'lucide-react';
import {
  DEPOSIT_MODES,
  EXPENSE_MODES,
  PEOPLE,
  TRANSACTION_TYPES,
  type BankAccount,
  type Person,
  type TransactionType,
} from '../types';
import { addTransaction, listBankAccounts } from '../google/sheets';
import { refreshOnTap } from '../google/auth';
import { isValidDate, MAX_DATE, MIN_DATE, monthTabName, toISODate } from '../lib/dates';
import { errorMessage, formatINR } from '../lib/format';
import BankAccountField from './BankAccountField';
import StartingBalances, { useStartingBalances } from './StartingBalances';

const LAST_BANK_KEY = 'expense-tracker:last-bank';

// Each type remembers its own mode; withdrawals have none.
const MODES = {
  Expense: { options: EXPENSE_MODES, key: 'expense-tracker:last-mode' },
  Deposit: { options: DEPOSIT_MODES, key: 'expense-tracker:last-deposit-mode' },
  Withdraw: null,
} as const;

const savedMode = (type: 'Expense' | 'Deposit') => {
  const { options, key } = MODES[type];
  return options.find((m) => m === localStorage.getItem(key)) ?? options[0];
};

const TYPE_STYLES: Record<TransactionType, { noun: string; button: string; placeholder: string }> = {
  Expense: { noun: 'Expense', button: 'bg-rose-700 active:bg-rose-800', placeholder: 'What did you spend on?' },
  Deposit: { noun: 'Deposit', button: 'bg-emerald-700 active:bg-emerald-800', placeholder: 'e.g., Salary, Refund, Freelance' },
  Withdraw: { noun: 'Withdrawal', button: 'bg-amber-700 active:bg-amber-800', placeholder: 'e.g., ATM Withdrawal' },
};

/** `reloadKey` changes after a reconnect so the account list is fetched again. */
export default function AddExpense({ userName, reloadKey }: { userName: string; reloadKey: number }) {
  const defaultPerson: Person = userName.toLowerCase().includes('soujanya') ? 'Soujanya' : 'Sandeep';
  const [spentBy, setSpentBy] = useState<Person>(defaultPerson);
  const [type, setType] = useState<TransactionType>('Expense');
  const [date, setDate] = useState(() => toISODate(new Date()));
  const [particulars, setParticulars] = useState('');
  const [amount, setAmount] = useState('');
  const [modes, setModes] = useState<{ Expense: string; Deposit: string }>(() => ({
    Expense: savedMode('Expense'),
    Deposit: savedMode('Deposit'),
  }));
  const [bank, setBank] = useState(() => localStorage.getItem(LAST_BANK_KEY) ?? '');
  const [accounts, setAccounts] = useState<BankAccount[] | null>(null);
  const [accountsError, setAccountsError] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const starting = useStartingBalances(date, accounts, reloadKey);

  const mode = type === 'Withdraw' ? '' : modes[type];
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
    const openings = starting.openings();
    if (openings === null) return setError('Check the starting balances: one is not a number.');

    refreshOnTap();
    setBusy(true);
    setError('');
    try {
      await addTransaction(
        {
          type,
          date,
          particulars: particulars.trim(),
          amount: value,
          mode,
          bankAccount: needsBank ? selectedBank : '',
          spentBy,
        },
        openings,
      );
      starting.reload();
      const config = MODES[type];
      if (config) localStorage.setItem(config.key, mode);
      setSuccess(`Saved ${TYPE_STYLES[type].noun.toLowerCase()} of ${formatINR(value)} to ${monthTabName(date)}.`);
      setParticulars('');
      setAmount('');
      setSpentBy(defaultPerson);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div role="group" aria-label="Transaction type" className="grid grid-cols-3 gap-1 rounded-xl bg-slate-200 p-1">
        {TRANSACTION_TYPES.map((t) => (
          <button
            key={t}
            type="button"
            aria-pressed={type === t}
            disabled={busy}
            className={`h-11 rounded-lg text-sm font-semibold ${type === t ? `${TYPE_STYLES[t].button} text-white shadow-sm` : 'text-slate-600'}`}
            onClick={() => {
              setType(t);
              setError('');
              setSuccess('');
            }}
          >
            {t}
          </button>
        ))}
      </div>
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
      <StartingBalances state={starting} />
      <div>
        <label className="label" htmlFor="particulars">
          Particulars
        </label>
        <input
          id="particulars"
          className="field"
          placeholder={TYPE_STYLES[type].placeholder}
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
        <label className="label" htmlFor="spent-by">
          {type === 'Expense' ? 'Spent By' : 'Done By'}
        </label>
        <select id="spent-by" className="field" value={spentBy} onChange={(e) => setSpentBy(e.target.value as Person)}>
          {PEOPLE.map((person) => (
            <option key={person}>{person}</option>
          ))}
        </select>
      </div>
      {type !== 'Withdraw' && (
        <div>
          <label className="label" htmlFor="mode">
            {type === 'Expense' ? 'Payment Mode' : 'Mode'}
          </label>
          <select
            id="mode"
            className="field"
            value={mode}
            onChange={(e) => setModes((m) => ({ ...m, [type]: e.target.value }))}
          >
            {MODES[type].options.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </div>
      )}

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

      <button type="submit" className={`btn-primary ${TYPE_STYLES[type].button}`} disabled={busy || starting.loading}>
        {busy ? <LoaderCircle className="animate-spin" size={20} /> : <Save size={20} />}
        {busy ? 'Saving…' : `Save ${TYPE_STYLES[type].noun}`}
      </button>
    </form>
  );
}
