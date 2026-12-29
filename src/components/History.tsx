import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Eye, LoaderCircle, RefreshCw } from 'lucide-react';
import { fetchExpenses, type ExpenseResult } from '../google/sheets';
import { refreshOnTap } from '../google/auth';
import { currentMonth, currentWeek, formatDate, isValidDate, MAX_DATE, MIN_DATE } from '../lib/dates';
import { errorMessage, formatINR, sumAmounts } from '../lib/format';
import { buildReport, reportFileName, type Report } from '../lib/pdf';
import PdfModal from './PdfModal';

const FILTERS = [
  { id: 'week', label: 'Weekly' },
  { id: 'month', label: 'Monthly' },
  { id: 'custom', label: 'Custom' },
] as const;
type Filter = (typeof FILTERS)[number]['id'];

export default function History({ userName, reloadKey }: { userName: string; reloadKey: number }) {
  const [filter, setFilter] = useState<Filter>('week');
  const [custom, setCustom] = useState(currentMonth);
  const [result, setResult] = useState<ExpenseResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<{ url: string; fileName: string } | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const latestRequest = useRef(0);

  const range = filter === 'week' ? currentWeek() : filter === 'month' ? currentMonth() : custom;
  const { start, end } = range;
  const rangeError = !isValidDate(start) || !isValidDate(end) ? 'Pick both dates.' : start > end ? 'The start date is after the end date.' : '';

  const load = useCallback(async () => {
    const request = ++latestRequest.current;
    setResult(null);
    setError('');
    if (rangeError) return setLoading(false);
    setLoading(true);
    try {
      const data = await fetchExpenses({ start, end });
      // Ignore answers for a filter the user has already left.
      if (request === latestRequest.current) setResult(data);
    } catch (e) {
      if (request === latestRequest.current) setError(errorMessage(e));
    } finally {
      if (request === latestRequest.current) setLoading(false);
    }
  }, [start, end, rangeError]);

  useEffect(() => {
    load();
  }, [load, reloadKey]);

  const closePreview = useCallback(() => setPreview(null), []);
  useEffect(() => {
    const url = preview?.url;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [preview]);

  const expenses = result?.expenses ?? [];
  const report: Report = {
    title: filter === 'week' ? 'Weekly' : filter === 'month' ? 'Monthly' : 'Custom Range',
    range: { start, end },
    userName,
    expenses,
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
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-200 p-1">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={filter === f.id}
            className={`h-10 rounded-lg text-sm font-semibold ${filter === f.id ? 'bg-white shadow-sm' : 'text-slate-600'}`}
            onClick={() => {
              refreshOnTap();
              setFilter(f.id);
            }}
          >
            {f.label}
          </button>
        ))}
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

      <section className="rounded-2xl bg-emerald-700 p-5 text-white">
        <div className="flex items-start justify-between">
          <p className="text-sm text-emerald-100">Total spent</p>
          <button
            type="button"
            aria-label="Refresh"
            className="-m-2 p-2"
            onClick={() => {
              refreshOnTap();
              load();
            }}
          >
            <RefreshCw size={18} />
          </button>
        </div>
        <p data-testid="total" className="text-3xl font-bold break-words">
          {result ? formatINR(sumAmounts(expenses)) : '—'}
        </p>
        {!rangeError && (
          <p className="mt-1 text-sm text-emerald-100">
            {formatDate(start)} – {formatDate(end)}
          </p>
        )}
      </section>

      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="btn-secondary" disabled={!result || pdfBusy} onClick={() => makePdf('view')}>
          <Eye size={16} /> View PDF
        </button>
        <button type="button" className="btn-secondary" disabled={!result || pdfBusy} onClick={() => makePdf('download')}>
          <Download size={16} /> Download PDF
        </button>
      </div>

      {(rangeError || error) && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">
          {rangeError || error}
        </p>
      )}
      {!!result?.skipped && (
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          {result.skipped} row(s) in your sheet have an unreadable date or amount and are not counted.
        </p>
      )}

      {loading ? (
        <LoaderCircle className="mx-auto animate-spin text-emerald-700" aria-label="Loading" />
      ) : result && expenses.length === 0 ? (
        <p className="py-8 text-center text-slate-500">No expenses in this period.</p>
      ) : (
        <ul className="space-y-2">
          {expenses.map((e, i) => (
            <li key={i} className="flex justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3">
              <div className="min-w-0">
                <p className="font-medium break-words">{e.particulars}</p>
                <p className="text-xs text-slate-500">
                  {[formatDate(e.date), e.mode, e.bankAccount].filter(Boolean).join(' · ')}
                </p>
              </div>
              <p className="shrink-0 font-semibold">{formatINR(e.amount)}</p>
            </li>
          ))}
        </ul>
      )}

      {preview && <PdfModal url={preview.url} fileName={preview.fileName} onClose={closePreview} />}
    </div>
  );
}
