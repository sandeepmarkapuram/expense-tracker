import { useEffect, useState } from 'react';
import { LoaderCircle, LogIn, Wallet } from 'lucide-react';
import { isConfigured, signIn, waitForGis } from '../google/auth';
import { errorMessage } from '../lib/format';

export default function LoginScreen() {
  const [gisReady, setGisReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    waitForGis().then(
      () => setGisReady(true),
      (e) => setError(errorMessage(e)),
    );
  }, []);

  const handleSignIn = async () => {
    setBusy(true);
    setError('');
    try {
      await signIn();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center gap-6 p-6 text-center">
      <div className="rounded-3xl bg-emerald-700 p-5 text-white">
        <Wallet size={40} />
      </div>
      <div>
        <h1 className="text-2xl font-bold">Expense Tracker</h1>
        <p className="mt-2 text-slate-600">Your expenses are saved in a Google Sheet in your own Drive.</p>
      </div>
      {isConfigured ? (
        <button type="button" className="btn-primary" onClick={handleSignIn} disabled={!gisReady || busy}>
          {busy ? <LoaderCircle className="animate-spin" size={20} /> : <LogIn size={20} />}
          Sign in with Google
        </button>
      ) : (
        <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
          Setup needed: add <code>VITE_GOOGLE_CLIENT_ID</code> to a <code>.env</code> file and restart the app.
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <a href="/privacy" className="text-sm text-slate-500 underline">
        Privacy Policy
      </a>
    </main>
  );
}
