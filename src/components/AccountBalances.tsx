import type { AccountSummary } from '../lib/balances';
import { CASH } from '../lib/balances';
import { formatINR } from '../lib/format';

export default function AccountBalances({ balances }: { balances: AccountSummary[] }) {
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
