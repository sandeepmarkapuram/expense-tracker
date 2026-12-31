import type { Spender } from '../types';
import { formatINR, type summarizeByPerson } from '../lib/format';

interface Props {
  people: ReturnType<typeof summarizeByPerson>;
  selected: Spender | 'All';
}

export default function PersonSummary({ people, selected }: Props) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4">
      <h2 className="text-sm font-semibold">By Person</h2>
      <ul className="mt-2 divide-y divide-slate-100">
        {people.map((p) => (
          <li key={p.person} className={`py-2 ${selected !== 'All' && selected !== p.person ? 'opacity-50' : ''}`}>
            <div className="flex justify-between gap-3 text-sm">
              <span className="font-medium">{p.person}</span>
              <span className="font-bold text-rose-700">{formatINR(p.expenses)}</span>
            </div>
            <p className="text-xs text-slate-500">
              Deposits {formatINR(p.deposits)} · Withdrawals {formatINR(p.withdrawals)}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
