import { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Download, Lock, RefreshCw, Share2 } from 'lucide-react';
import { setTripStatus } from '../google/trips';
import { refreshOnTap } from '../google/auth';
import { useSettings } from '../google/settings';
import { errorMessage, formatINR } from '../lib/format';
import { formatDate } from '../lib/dates';
import { hasFeature } from '../lib/plan';
import { buildTripReport, tripFileName } from '../lib/tripPdf';
import { calculateSplit, type SplitResult } from '../utils/splitCalculator';
import type { Trip, TripExpense } from '../types';
import TripExpenseForm from './TripExpenseForm';

/** Plain text laid out for WhatsApp (*bold*). */
function summaryText(trip: Trip, { total, balances, transfers }: SplitResult) {
  return [
    `*${trip.name}*`,
    `Total spent: ${formatINR(total)}`,
    '',
    '*Paid / Share*',
    ...balances.map((b) => `• ${b.name}: paid ${formatINR(b.paid)}, share ${formatINR(b.share)}`),
    '',
    '*Who owes whom*',
    ...(transfers.length
      ? transfers.map((t) => `• ${t.from} pays ${t.to} ${formatINR(t.amount)}`)
      : ['Everyone is settled up ✅']),
  ].join('\n');
}

interface Props {
  trip: Trip;
  expenses: TripExpense[];
  userName: string;
  canReopen: boolean;
  onBack: () => void;
  onChanged: () => void;
  onUpgrade: () => void;
}

export default function TripDetail({ trip, expenses, userName, canReopen, onBack, onChanged, onUpgrade }: Props) {
  const { plan } = useSettings();
  const split = useMemo(() => calculateSplit(trip.members, expenses), [trip.members, expenses]);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const active = trip.status === 'Active';

  const share = async () => {
    const text = summaryText(trip, split);
    setNotice('');
    try {
      if (navigator.share) return await navigator.share({ title: trip.name, text });
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') return; // The user closed the sheet.
    }
    try {
      await navigator.clipboard.writeText(text);
      setNotice('Summary copied. Paste it into WhatsApp.');
    } catch {
      setNotice('Could not share or copy the summary on this device.');
    }
  };

  const exportPdf = async () => {
    if (!hasFeature(plan, 'tripPdf')) return onUpgrade();
    setBusy(true);
    setNotice('');
    try {
      (await buildTripReport(trip, expenses, split)).save(tripFileName(trip));
    } catch (e) {
      setNotice(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const toggleStatus = async () => {
    if (!active && !canReopen) return onUpgrade();
    refreshOnTap();
    setBusy(true);
    setNotice('');
    try {
      await setTripStatus(trip.id, active ? 'Settled' : 'Active');
      onChanged();
    } catch (e) {
      setNotice(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <button type="button" aria-label="Back to trips" className="-ml-2 p-2" onClick={onBack}>
          <ArrowLeft size={20} />
        </button>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-lg font-bold">{trip.name}</h2>
          <p className="text-xs text-slate-500">
            {trip.status} · Total {formatINR(split.total)}
          </p>
        </div>
        <button
          type="button"
          aria-label="Refresh"
          className="p-2 text-slate-600"
          onClick={() => {
            refreshOnTap();
            onChanged();
          }}
        >
          <RefreshCw size={18} />
        </button>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-semibold">Who Owes Whom</h3>
        {split.transfers.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">Everyone is settled up.</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {split.transfers.map((t) => (
              <li key={`${t.from}>${t.to}`} className="flex items-center justify-between gap-3 text-sm">
                <span className="flex min-w-0 items-center gap-1.5 break-words">
                  {t.from} <ArrowRight size={14} aria-label="pays" /> {t.to}
                </span>
                <span className="shrink-0 font-bold">{formatINR(t.amount)}</span>
              </li>
            ))}
          </ul>
        )}
        <ul className="mt-3 divide-y divide-slate-100 border-t border-slate-200">
          {split.balances.map((b) => (
            <li key={b.name} className="flex justify-between gap-3 py-2 text-sm">
              <div className="min-w-0">
                <p className="font-medium break-words">{b.name}</p>
                <p className="text-xs text-slate-500">
                  Paid {formatINR(b.paid)} · Share {formatINR(b.share)}
                </p>
              </div>
              <span className={`shrink-0 font-semibold ${b.net < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                {b.net > 0 ? '+' : ''}
                {formatINR(b.net)}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="btn-secondary" onClick={share}>
          <Share2 size={16} /> Share Summary
        </button>
        <button type="button" className="btn-secondary" onClick={exportPdf} disabled={busy}>
          <Download size={16} /> Export Trip PDF {!hasFeature(plan, 'tripPdf') && <Lock size={12} aria-label="Pro" />}
        </button>
      </div>
      {notice && (
        <p role="status" className="rounded-xl bg-slate-100 p-3 text-sm">
          {notice}
        </p>
      )}
      {split.invalid.length > 0 && (
        <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          Not counted because the split in your sheet does not add up:{' '}
          {split.invalid.map((e) => e.description || 'unnamed expense').join(', ')}.
        </p>
      )}

      {active && <TripExpenseForm trip={trip} userName={userName} onAdded={onChanged} />}

      <ul className="space-y-2">
        {[...expenses].reverse().map((e, i) => (
          <li key={i} className="flex justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3">
            <div className="min-w-0">
              <p className="font-medium break-words">{e.description}</p>
              <p className="text-xs text-slate-500">
                {[e.date && formatDate(e.date), `${e.paidBy} paid`, `${e.splitType}: ${Object.keys(e.shares).join(', ')}`]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
            <p className="shrink-0 font-semibold">{formatINR(e.amount)}</p>
          </li>
        ))}
      </ul>

      <button type="button" className="btn-secondary w-full" onClick={toggleStatus} disabled={busy}>
        {active ? 'Mark as Settled' : 'Reopen Trip'}
      </button>
    </div>
  );
}
