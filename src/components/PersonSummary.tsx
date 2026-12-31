import type { Spender } from '../types';
import { formatINR, type summarizeByPerson } from '../lib/format';

interface Props {
  people: ReturnType<typeof summarizeByPerson>;
  selected: Spender | 'All';
  /** The signed-in account, whose photo goes on the matching member */
  userName: string;
  userPicture?: string;
}

const firstName = (name: string) => name.trim().split(/\s+/)[0].toLowerCase();

export default function PersonSummary({ people, selected, userName, userPicture }: Props) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4">
      <h2 className="text-sm font-semibold">By Person</h2>
      <ul className="mt-2 divide-y divide-slate-100">
        {people.map((p) => (
          <li
            key={p.person}
            className={`flex items-center gap-3 py-3 last:pb-0 ${selected !== 'All' && selected !== p.person ? 'opacity-50' : ''}`}
          >
            {userPicture && firstName(p.person) === firstName(userName) ? (
              <img src={userPicture} alt="" referrerPolicy="no-referrer" className="size-9 shrink-0 rounded-full" />
            ) : (
              <span
                aria-hidden
                className="flex size-9 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-sm font-bold text-emerald-800"
              >
                {p.person.charAt(0).toUpperCase()}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{p.person}</p>
              <p className="text-xs text-slate-500">
                Deposits {formatINR(p.deposits)} · Withdrawals {formatINR(p.withdrawals)}
              </p>
            </div>
            <span className="shrink-0 text-sm font-bold text-rose-700 tabular-nums">{formatINR(p.expenses)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
