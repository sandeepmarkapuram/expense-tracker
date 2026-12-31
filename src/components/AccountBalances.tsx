import type { AccountActivity, AccountSummary } from '../lib/balances';
import { CASH } from '../lib/balances';
import { formatINR } from '../lib/format';

interface Props {
  balances: AccountSummary[];
  /** Set while a type or person filter is on: opening and closing balances cannot be split that way */
  activity?: AccountActivity[];
}

export default function AccountBalances({ balances, activity }: Props) {
  if (activity) {
    return (
      <section aria-label="Activity by account" className="rounded-2xl border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-semibold">By Bank Account</h2>
        <p className="text-xs text-slate-500">Matching entries only. Set Type and Person to All to see balances.</p>
        {activity.length === 0 && <p className="mt-2 text-sm text-slate-500">No account activity.</p>}
        <ul className="divide-y divide-slate-100">
          {activity.map((a) => (
            <li key={a.account} className="py-2 last:pb-0">
              <p className="text-sm font-medium break-words">{a.account}</p>
              <p className="text-xs text-slate-500">
                Deposits {formatINR(a.deposits)} · Expenses {formatINR(a.expenses)} · Withdrawals {formatINR(a.withdrawals)}
              </p>
            </li>
          ))}
        </ul>
      </section>
    );
  }

  return (
    <section aria-label="Account balances" className="space-y-2">
      {balances.map((b) => (
        <div key={b.account} className="rounded-2xl border border-slate-200 bg-white p-4">
          <h2 className="font-semibold break-words">{b.account}</h2>
          <dl className="mt-2 space-y-1 text-sm">
            {[
              { label: 'Opening Balance', value: b.opening },
              { label: b.account === CASH ? 'Deposits and ATM cash (+)' : 'Deposits (+)', value: b.deposits },
              { label: 'Expenses (-)', value: b.expenses },
              { label: 'Withdrawals (-)', value: b.withdrawals },
              ...(b.adjustment === 0 ? [] : [{ label: 'Adjustment', value: b.adjustment }]),
            ].map((line) => (
              <div key={line.label} className="flex justify-between gap-3">
                <dt className="text-slate-500">{line.label}</dt>
                <dd>{formatINR(line.value)}</dd>
              </div>
            ))}
            <div className="flex justify-between gap-3 border-t border-slate-200 pt-1 font-bold">
              <dt>Closing Balance</dt>
              <dd className={b.closing < 0 ? 'text-rose-700' : ''}>{formatINR(b.closing)}</dd>
            </div>
          </dl>
        </div>
      ))}
    </section>
  );
}
