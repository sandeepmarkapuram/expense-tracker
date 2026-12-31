import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ChevronRight, LoaderCircle, Lock, Plus, X } from 'lucide-react';
import { createTrip, fetchTrips, type TripData } from '../google/trips';
import { refreshOnTap } from '../google/auth';
import { cleanNames, useSettings } from '../google/settings';
import { errorMessage } from '../lib/format';
import { toISODate } from '../lib/dates';
import { FREE_ACTIVE_TRIPS, hasFeature } from '../lib/plan';
import TripDetail from './TripDetail';

interface Props {
  userName: string;
  reloadKey: number;
  onUpgrade: () => void;
}

export default function Trips({ userName, reloadKey, onUpgrade }: Props) {
  const { members, plan } = useSettings();
  const [data, setData] = useState<TripData | null>(null);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState('');
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [people, setPeople] = useState<string[]>([]);
  const [person, setPerson] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');

  // Old data stays on screen while reloading, so a trip's form is not reset.
  const load = useCallback(async () => {
    setError('');
    try {
      setData(await fetchTrips());
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, reloadKey]);

  const activeCount = data?.trips.filter((t) => t.status === 'Active').length ?? 0;
  const canAddActive = hasFeature(plan, 'unlimitedTrips') || activeCount < FREE_ACTIVE_TRIPS;
  const open = data?.trips.find((t) => t.id === openId);

  const startCreating = () => {
    if (!canAddActive) return onUpgrade();
    setPeople(members);
    setName('');
    setPerson('');
    setFormError('');
    setCreating(true);
  };

  const addPerson = () => {
    setPeople((list) => cleanNames([...list, person]));
    setPerson('');
  };

  const create = async (event: FormEvent) => {
    event.preventDefault();
    const participants = cleanNames([...people, person]);
    if (!name.trim()) return setFormError('Name the trip or group.');
    if (participants.length < 2) return setFormError('Add at least 2 people.');
    refreshOnTap();
    setBusy(true);
    setFormError('');
    try {
      const id = crypto.randomUUID().slice(0, 8);
      await createTrip({ id, name: name.trim(), members: participants, status: 'Active', created: toISODate(new Date()) });
      await load();
      setCreating(false);
      setOpenId(id);
    } catch (e) {
      setFormError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const problem = (
    <>
      {error && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">
          {error}{' '}
          <button type="button" className="font-semibold underline" onClick={load}>
            Retry
          </button>
        </p>
      )}
      {!!data?.skipped && (
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          {data.skipped} row(s) in "Trip Expenses" have an unreadable amount and are not counted.
        </p>
      )}
    </>
  );

  if (open) {
    return (
      <div className="space-y-4">
        {problem}
        <TripDetail
          key={open.id}
          trip={open}
          expenses={data!.expenses.filter((e) => e.tripId === open.id)}
          userName={userName}
          canReopen={canAddActive}
          onBack={() => setOpenId('')}
          onChanged={load}
          onUpgrade={onUpgrade}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {problem}
      {creating ? (
        <form onSubmit={create} noValidate className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">New trip or group</h2>
            <button type="button" aria-label="Cancel" className="p-1 text-slate-500" onClick={() => setCreating(false)}>
              <X size={18} />
            </button>
          </div>
          <input
            className="field"
            placeholder="e.g., Weekend Trip, Roommates"
            aria-label="Trip name"
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoFocus
          />
          <ul className="flex flex-wrap gap-2">
            {people.map((p) => (
              <li key={p} className="flex items-center gap-1 rounded-full bg-emerald-100 py-1 pr-1 pl-3 text-sm">
                {p}
                <button
                  type="button"
                  aria-label={`Remove ${p}`}
                  className="p-1"
                  onClick={() => setPeople((list) => list.filter((x) => x !== p))}
                >
                  <X size={14} />
                </button>
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <input
              className="field"
              placeholder="Add a participant"
              aria-label="Add a participant"
              maxLength={30}
              value={person}
              onChange={(e) => setPerson(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                addPerson();
              }}
            />
            <button type="button" className="btn-secondary h-12 shrink-0" onClick={addPerson}>
              <Plus size={16} /> Add
            </button>
          </div>
          {formError && (
            <p role="alert" className="text-sm text-red-700">
              {formError}
            </p>
          )}
          <button type="submit" className="btn-primary" disabled={busy}>
            {busy && <LoaderCircle className="animate-spin" size={18} />} Create
          </button>
        </form>
      ) : (
        <button type="button" className="btn-primary" onClick={startCreating} disabled={!data}>
          {canAddActive ? <Plus size={18} /> : <Lock size={16} />} New Trip or Group
        </button>
      )}

      {!data && !error && <LoaderCircle className="mx-auto animate-spin text-emerald-700" aria-label="Loading" />}
      {data && data.trips.length === 0 && !creating && (
        <p className="py-8 text-center text-slate-500">No trips yet. Create one to split expenses with others.</p>
      )}
      <ul className="space-y-2">
        {[...(data?.trips ?? [])].reverse().map((t) => (
          <li key={t.id}>
            <button
              type="button"
              className="flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 text-left"
              onClick={() => {
                refreshOnTap();
                setOpenId(t.id);
              }}
            >
              <div className="min-w-0 flex-1">
                <p className="font-medium break-words">{t.name}</p>
                <p className="text-xs break-words text-slate-500">{t.members.join(', ')}</p>
              </div>
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-semibold ${t.status === 'Active' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}`}
              >
                {t.status}
              </span>
              <ChevronRight size={18} className="shrink-0 text-slate-400" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
