import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { CirclePlus, History as HistoryIcon, LogOut, Settings as SettingsIcon, Sheet, Users } from 'lucide-react';
import { checkSession, getAuthState, signOut, subscribe, type Session } from './google/auth';
import { getSpreadsheetId, resetSpreadsheetCache } from './google/sheets';
import { errorMessage } from './lib/format';
import AddExpense from './components/AddExpense';
import History from './components/History';
import SettingsDrawer from './components/SettingsDrawer';
import Trips from './components/Trips';
import { loadSettings } from './google/settings';
import LoginScreen from './components/LoginScreen';
import ReconnectOverlay from './components/ReconnectOverlay';

export default function App() {
  const { session, sessionExpired } = useSyncExternalStore(subscribe, getAuthState);
  if (!session) return <LoginScreen />;
  return <Home key={session.profile.sub} session={session} sessionExpired={sessionExpired} />;
}

function Home({ session, sessionExpired }: { session: Session; sessionExpired: boolean }) {
  const [tab, setTab] = useState<'add' | 'history' | 'trips'>('add');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  /** Lets the Add tab, which stays mounted, re-read balances after an edit or delete */
  const [changes, setChanges] = useState(0);
  const [setupError, setSetupError] = useState('');
  const { profile, spreadsheetId } = session;

  // Verify (or create) the spreadsheet on every load.
  useEffect(() => {
    setSetupError('');
    getSpreadsheetId()
      .then(loadSettings)
      .catch((e) => setSetupError(errorMessage(e)));
  }, [reloadKey]);

  // After a reconnect, load again whatever could not be loaded without a token.
  const wasExpired = useRef(sessionExpired);
  useEffect(() => {
    if (wasExpired.current && !sessionExpired) setReloadKey((k) => k + 1);
    wasExpired.current = sessionExpired;
  }, [sessionExpired]);

  const handleSignOut = () => {
    if (!window.confirm('Sign out on this device? Your sheet stays in your Google Drive.')) return;
    Object.keys(localStorage)
      .filter((key) => key.startsWith('expense-tracker:'))
      .forEach((key) => localStorage.removeItem(key));
    resetSpreadsheetCache();
    signOut();
  };

  return (
    <>
      {/* `inert` also blocks the keyboard, and covers any open dialog. */}
      <div className={`mx-auto min-h-dvh max-w-md ${sessionExpired ? 'pointer-events-none' : ''}`} inert={sessionExpired}>
        <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-slate-200 bg-white px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3">
          {profile.picture ? (
            <img src={profile.picture} alt="" referrerPolicy="no-referrer" className="size-9 rounded-full" />
          ) : (
            <div className="flex size-9 items-center justify-center rounded-full bg-emerald-100 font-bold">
              {profile.name[0]}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">{profile.name}</p>
            <p className="truncate text-xs text-slate-500">{profile.email}</p>
          </div>
          {spreadsheetId && (
            <a
              href={`https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`}
              target="_blank"
              rel="noreferrer"
              aria-label="Open spreadsheet"
              className="p-2 text-slate-600"
            >
              <Sheet size={20} />
            </a>
          )}
          <button
            type="button"
            aria-label="Settings"
            className="p-2 text-slate-600"
            onClick={() => {
              checkSession();
              setSettingsOpen(true);
            }}
          >
            <SettingsIcon size={20} />
          </button>
          <button type="button" aria-label="Sign Out" className="p-2 text-slate-600" onClick={handleSignOut}>
            <LogOut size={20} />
          </button>
        </header>

        {/* The Add tab also has to clear the save bar above the nav. */}
        <main
          className={`space-y-4 p-4 ${tab === 'add' ? 'pb-[calc(10rem+env(safe-area-inset-bottom))]' : 'pb-[calc(6rem+env(safe-area-inset-bottom))]'}`}
        >
          {setupError && (
            <div role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">
              Could not open your spreadsheet: {setupError}{' '}
              <button type="button" className="font-semibold underline" onClick={() => setReloadKey((k) => k + 1)}>
                Retry
              </button>
            </div>
          )}
          {/* Kept mounted so a half-typed expense survives a visit to History. */}
          <div hidden={tab !== 'add'}>
            <AddExpense userName={profile.name} reloadKey={reloadKey + changes} onUpgrade={() => setSettingsOpen(true)} />
          </div>
          {tab === 'history' && (
            <History userName={profile.name} userPicture={profile.picture} reloadKey={reloadKey} onChanged={() => setChanges((n) => n + 1)} />
          )}
          {tab === 'trips' && (
            <Trips userName={profile.name} reloadKey={reloadKey} onUpgrade={() => setSettingsOpen(true)} />
          )}
        </main>

        <nav className="fixed inset-x-0 bottom-0 z-10 mx-auto grid max-w-md grid-cols-3 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)]">
          {(
            [
              ['add', 'Add', CirclePlus],
              ['history', 'History', HistoryIcon],
              ['trips', 'Trips & Splits', Users],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              aria-current={tab === id ? 'page' : undefined}
              className={`flex h-16 flex-col items-center justify-center gap-1 text-xs font-semibold ${tab === id ? 'text-emerald-700' : 'text-slate-500'}`}
              onClick={() => {
                checkSession();
                setTab(id);
              }}
            >
              <Icon size={22} />
              {label}
            </button>
          ))}
        </nav>

        {settingsOpen && (
          <SettingsDrawer onClose={() => setSettingsOpen(false)} onSaved={() => setReloadKey((k) => k + 1)} />
        )}
      </div>
      {sessionExpired && <ReconnectOverlay onSignOut={handleSignOut} />}
    </>
  );
}
