import { useCallback, useEffect, useRef, useState } from 'react';
import { Calendar, ChevronDown, Download, Eye, LoaderCircle, RefreshCw } from 'lucide-react';
import { deleteTransaction, fetchHistory, updateTransaction, type HistoryResult } from '../google/sheets';
import { checkSession } from '../google/auth';
import { currentMonth, currentWeek, formatDate, formatTime, isValidDate, MAX_DATE, MIN_DATE } from '../lib/dates';
import { errorMessage, formatINR, listPeople, summarize, summarizeByPerson } from '../lib/format';
import { summarizeActivity } from '../lib/balances';
import { buildReport, reportFileName, type Report } from '../lib/pdf';
import { SORT_OPTIONS, sortTransactions, type SortOrder } from '../lib/sort';
import PdfModal from './PdfModal';
import AccountBalances from './AccountBalances';
import PersonSummary from './PersonSummary';
import SwipeRow from './SwipeRow';
import EditTransaction from './EditTransaction';
import { useSettings } from '../google/settings';
import { TRANSACTION_TYPES, type SheetTransaction, type Spender, type Transaction, type TransactionType } from '../types';

const FILTERS = [
  { id: 'week', label: 'Weekly' },
  { id: 'month', label: 'Monthly' },
  { id: 'custom', label: 'Custom' },
] as const;
type Filter = (typeof FILTERS)[number]['id'];

const TYPE_OPTIONS = (['All', ...TRANSACTION_TYPES] as const).map((id) => ({ id, label: id === 'All' ? 'All Types' : id }));

const TYPE_STYLES: Record<TransactionType, { amount: string; badge: string }> = {
  Expense: { amount: 'text-rose-700', badge: 'bg-rose-100 text-rose-800' },
  Deposit: { amount: 'text-emerald-700', badge: 'bg-emerald-100 text-emerald-800' },
  Withdraw: { amount: 'text-amber-700', badge: 'bg-amber-100 text-amber-800' },
};

interface FilterSelectProps<T extends string> {
  label: string;
  value: T;
  options: readonly { id: T; label: string }[];
  /** Shown in place of the chosen option's label, where that is too long for the box */
  display?: string;
  onChange: (value: T) => void;
}

/** The native select lies invisible on top, so the box can show its own label and chevron. */
function FilterSelect<T extends string>({ label, value, options, display, onChange }: FilterSelectProps<T>) {
  return (
    <div className="relative flex h-12 min-w-0 items-center gap-1 rounded-xl border border-slate-200 bg-slate-100/70 px-3 focus-within:border-emerald-600 focus-within:ring-2 focus-within:ring-emerald-600/20">
      <div aria-hidden className="min-w-0 flex-1">
        <p className="text-[10px] leading-3 font-semibold tracking-wide text-slate-500 uppercase">{label}</p>
        <p className="truncate text-xs leading-5 font-semibold text-slate-800">
          {display ?? options.find((o) => o.id === value)?.label}
        </p>
      </div>
      <ChevronDown size={14} className="shrink-0 text-slate-400" aria-hidden />
      <select
        aria-label={label}
        className="absolute inset-0 w-full cursor-pointer appearance-none text-base opacity-0"
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
      >
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

const rowKey = (t: SheetTransaction) => `${t.tabName}:${t.rowNumber}`;

interface Props {
  userName: string;
  userPicture?: string;
  reloadKey: number;
  onChanged: () => void;
}

export default function History({ userName, userPicture, reloadKey, onChanged }: Props) {
  const [filter, setFilter] = useState<Filter>('week');
  const [typeFilter, setTypeFilter] = useState<TransactionType | 'All'>('All');
  const [personFilter, setPersonFilter] = useState<Spender | 'All'>('All');
  const [sortOrder, setSortOrder] = useState<SortOrder>('date-desc');
  const [custom, setCustom] = useState(currentMonth);
  const [result, setResult] = useState<HistoryResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<{ url: string; fileName: string } | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const latestRequest = useRef(0);
  /** The one row that is swiped open or asking for confirmation */
  const [active, setActive] = useState<{ key: string; mode: 'swiped' | 'confirm' } | null>(null);
  const [deletingKey, setDeletingKey] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [editing, setEditing] = useState<SheetTransaction | null>(null);
  const [toast, setToast] = useState('');
  const { members } = useSettings();

  const range = filter === 'week' ? currentWeek() : filter === 'month' ? currentMonth() : custom;
  const { start, end } = range;
  const rangeError = !isValidDate(start) || !isValidDate(end) ? 'Pick both dates.' : start > end ? 'The start date is after the end date.' : '';

  /** `quiet` keeps the current list on screen while it is fetched again. */
  const load = useCallback(async (quiet = false) => {
    const request = ++latestRequest.current;
    setActive(null);
    if (!quiet) setResult(null);
    setError('');
    if (rangeError) {
      setLoading(false);
      return null;
    }
    if (!quiet) setLoading(true);
    try {
      const data = await fetchHistory({ start, end });
      // Ignore answers for a filter the user has already left.
      if (request === latestRequest.current) setResult(data);
      return data;
    } catch (e) {
      if (request === latestRequest.current) {
        // Row numbers in an old list can no longer be trusted.
        setResult(null);
        setError(errorMessage(e));
      }
      return null;
    } finally {
      if (request === latestRequest.current) setLoading(false);
    }
  }, [start, end, rangeError]);

  useEffect(() => {
    setDeleteError('');
    load();
  }, [load, reloadKey]);

  // A delete can outlast a filter change, so it refreshes whatever range is showing by then.
  const latestLoad = useRef(load);
  latestLoad.current = load;

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 3000);
    return () => clearTimeout(timer);
  }, [toast]);

  const remove = async (transaction: SheetTransaction) => {
    checkSession();
    setActive(null);
    setDeleteError('');
    setToast('');
    setDeletingKey(rowKey(transaction));
    let deleted = false;
    try {
      await deleteTransaction(transaction);
      deleted = true;
    } catch (e) {
      setDeleteError(errorMessage(e));
    }
    // Also after a failure: the request may have reached Google, or the sheet changed.
    const data = await latestLoad.current(true);
    setDeletingKey('');
    if (!deleted) return;
    setToast(data && !data.syncFailed ? 'Transaction deleted & balance updated' : 'Transaction deleted');
    onChanged();
  };

  /** Throws when nothing was saved, so the form stays open with what was typed. */
  const save = async (original: SheetTransaction, updated: Transaction) => {
    setDeleteError('');
    setToast('');
    try {
      await updateTransaction(original, updated);
    } catch (e) {
      await latestLoad.current(true);
      throw e;
    }
    const data = await latestLoad.current(true);
    setEditing(null);
    setToast(data && !data.syncFailed ? 'Transaction updated & balance synced' : 'Transaction updated');
    onChanged();
  };

  const closePreview = useCallback(() => setPreview(null), []);
  useEffect(() => {
    const url = preview?.url;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [preview]);

  const all = result?.transactions ?? [];
  // The list, totals, breakdowns and PDF all follow the period, type and person
  // filters; the list and PDF table also follow the sort order.
  const transactions = sortTransactions(
    all.filter(
      (t) => (typeFilter === 'All' || t.type === typeFilter) && (personFilter === 'All' || t.spentBy.toLowerCase() === personFilter.toLowerCase()),
    ),
    sortOrder,
  );
  const summary = summarize(transactions);
  const people =
    personFilter === 'All' ? summarizeByPerson(members, transactions) : [{ person: personFilter, ...summary }];
  const activity =
    typeFilter === 'All' && personFilter === 'All'
      ? undefined
      : summarizeActivity((result?.balances ?? []).map((b) => b.account), transactions);
  const names = listPeople(members, all);
  // A chosen name stays listed even when the new period has no rows for it.
  if (personFilter !== 'All' && !names.includes(personFilter)) names.push(personFilter);
  const personOptions = [{ id: 'All', label: 'All People' }, ...names.map((name) => ({ id: name, label: name }))];
  const stats = [
    { label: 'Total Expenses', value: summary.expenses, color: TYPE_STYLES.Expense.amount },
    { label: 'Total Deposits', value: summary.deposits, color: TYPE_STYLES.Deposit.amount },
    { label: 'Total Withdrawals', value: summary.withdrawals, color: TYPE_STYLES.Withdraw.amount },
    { label: 'Net Flow', value: summary.netFlow, color: summary.netFlow < 0 ? 'text-rose-700' : 'text-emerald-700' },
  ];
  const report: Report = {
    title: filter === 'week' ? 'Weekly' : filter === 'month' ? 'Monthly' : 'Custom Range',
    range: { start, end },
    userName,
    typeFilter,
    personFilter,
    people,
    transactions,
    summary,
    balances: result?.balances ?? [],
    activity,
  };

  const makePdf = async (action: 'view' | 'download') => {
    setPdfBusy(true);
    try {
      const doc = await buildReport(report);
      if (action === 'download') doc.save(reportFileName(report));
      else setPreview({ url: URL.createObjectURL(doc.output('blob')), fileName: reportFileName(report) });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPdfBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2">
        <FilterSelect
          label="Period"
          value={filter}
          options={FILTERS}
          onChange={(value) => {
            checkSession();
            setFilter(value);
          }}
        />
        <FilterSelect label="Type" value={typeFilter} options={TYPE_OPTIONS} onChange={setTypeFilter} />
        <FilterSelect label="Person" value={personFilter} options={personOptions} onChange={setPersonFilter} />
        <FilterSelect
          label="Sort"
          value={sortOrder}
          options={SORT_OPTIONS}
          // "First" would be cut off on narrow phones; the open list has the full wording.
          display={SORT_OPTIONS.find((o) => o.id === sortOrder)!.label.replace(' First', '')}
          onChange={setSortOrder}
        />
      </div>

      {filter === 'custom' && (
        <div className="grid grid-cols-2 gap-3">
          {(['start', 'end'] as const).map((key) => (
            <label key={key} className="min-w-0">
              <span className="label">{key === 'start' ? 'From' : 'To'}</span>
              <input
                type="date"
                className="field"
                value={custom[key]}
                min={MIN_DATE}
                max={MAX_DATE}
                onChange={(e) => setCustom((c) => ({ ...c, [key]: e.target.value }))}
              />
            </label>
          ))}
        </div>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex items-center justify-between gap-3">
          <p className="flex min-w-0 items-center gap-2 text-sm font-medium text-slate-600">
            <Calendar size={16} className="shrink-0 text-slate-400" aria-hidden />
            {!rangeError && `${formatDate(start)} – ${formatDate(end)}`}
          </p>
          <button
            type="button"
            aria-label="Refresh"
            className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-600 active:bg-slate-100"
            onClick={() => {
              checkSession();
              load();
            }}
          >
            <RefreshCw size={16} />
          </button>
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-2">
          {stats.map((stat) => (
            <div key={stat.label} className="min-w-0 rounded-xl border border-slate-100 bg-slate-50/50 p-3">
              <dt className="text-xs font-medium text-slate-500">{stat.label}</dt>
              <dd className={`mt-1 text-lg font-bold break-words tabular-nums max-[359px]:text-sm ${stat.color}`}>
                {result ? formatINR(stat.value) : '—'}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      {result && <PersonSummary people={people} userName={userName} userPicture={userPicture} />}
      {result && <AccountBalances balances={result.balances} activity={activity} />}
      {result?.syncFailed && (
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          The "Monthly Balances" tab could not be updated. Tap refresh to try again.
        </p>
      )}

      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="btn-secondary" disabled={!result || pdfBusy} onClick={() => makePdf('view')}>
          <Eye size={16} /> View PDF
        </button>
        <button type="button" className="btn-secondary" disabled={!result || pdfBusy} onClick={() => makePdf('download')}>
          <Download size={16} /> Download PDF
        </button>
      </div>

      {[rangeError || error, deleteError].filter(Boolean).map((message) => (
        <p key={message} role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">
          {message}
        </p>
      ))}
      {!!result?.skipped && (
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          {result.skipped} row(s) in your sheet have an unreadable date or amount and are not counted.
        </p>
      )}

      {loading ? (
        <LoaderCircle className="mx-auto animate-spin text-emerald-700" aria-label="Loading" />
      ) : result && transactions.length === 0 ? (
        <p className="py-8 text-center text-slate-500">No {typeFilter === 'All' ? 'transactions' : `${typeFilter.toLowerCase()} entries`}
          {personFilter !== 'All' && ` by ${personFilter}`} in this period.</p>
      ) : (
        <ul className="space-y-2">
          {transactions.map((e) => {
            const key = rowKey(e);
            return (
              <SwipeRow
                key={key}
                label={`${e.particulars}, ${formatINR(e.amount)}`}
                open={active?.key === key && active.mode === 'swiped'}
                confirming={active?.key === key && active.mode === 'confirm'}
                deleting={deletingKey === key}
                disabled={!!deletingKey}
                onOpen={() => setActive({ key, mode: 'swiped' })}
                onClose={() => setActive(null)}
                onAskDelete={() => setActive({ key, mode: 'confirm' })}
                onDelete={() => remove(e)}
                onEdit={() => {
                  checkSession();
                  setActive(null);
                  setEditing(e);
                }}
              >
                <div className="min-w-0 flex-1">
                  <p className="font-medium break-words">{e.particulars}</p>
                  <p className="text-xs text-slate-500">
                    <span className={`mr-1.5 rounded-full px-2 py-0.5 font-semibold ${TYPE_STYLES[e.type].badge}`}>
                      {e.type}
                    </span>
                    <span className="mr-1.5 rounded-full border border-slate-200 px-2 py-0.5 text-slate-600">
                      {e.spentBy}
                    </span>
                    {[e.time ? `${formatDate(e.date)} • ${formatTime(e.time)}` : formatDate(e.date), e.mode, e.bankAccount]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                <p className={`shrink-0 font-semibold ${TYPE_STYLES[e.type].amount}`}>{formatINR(e.amount)}</p>
              </SwipeRow>
            );
          })}
        </ul>
      )}

      {toast && (
        <p
          role="status"
          className="fixed inset-x-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-20 mx-auto max-w-sm rounded-xl bg-slate-900 px-4 py-3 text-center text-sm font-semibold text-white shadow-lg"
        >
          {toast}
        </p>
      )}

      {editing && (
        <EditTransaction transaction={editing} onSave={(updated) => save(editing, updated)} onClose={() => setEditing(null)} />
      )}

      {preview && <PdfModal url={preview.url} fileName={preview.fileName} onClose={closePreview} />}
    </div>
  );
}
