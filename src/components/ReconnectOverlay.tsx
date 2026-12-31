import { useEffect, useState } from 'react';
import { LoaderCircle, RefreshCw } from 'lucide-react';
import { reconnect, waitForGis } from '../google/auth';
import { errorMessage } from '../lib/format';

/** Covers the app until the Google session is renewed. */
export default function ReconnectOverlay({ onSignOut }: { onSignOut: () => void }) {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');

  // The script has to be loaded before the tap: waiting inside the click handler loses the popup permission.
  useEffect(() => {
    waitForGis().then(
      () => setReady(true),
      (e) => setError(errorMessage(e)),
    );
  }, []);

  const handleReconnect = () => {
    setError('');
    reconnect().catch((e) => setError(errorMessage(e)));
  };

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="reconnect-title"
      aria-describedby="reconnect-text"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-6 backdrop-blur-sm"
    >
      <div className="w-full max-w-xs space-y-4 rounded-2xl bg-white p-6 text-center shadow-xl">
        <h2 id="reconnect-title" className="text-lg font-bold">
          Session Expired
        </h2>
        <p id="reconnect-text" className="text-sm text-slate-600">
          Reconnect your Google account to continue adding expenses.
        </p>
        <button type="button" className="btn-primary" onClick={handleReconnect} disabled={!ready}>
          {ready || error ? <RefreshCw size={18} /> : <LoaderCircle className="animate-spin" size={18} />} Reconnect with
          Google
        </button>
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
        <button type="button" className="text-sm text-slate-500 underline" onClick={onSignOut}>
          Sign out
        </button>
      </div>
    </div>
  );
}
