import { useEffect, useState, useSyncExternalStore } from 'react';
import { Crown, LoaderCircle, Lock, Plus, Trash2, X } from 'lucide-react';
import { cleanNames, getSettings, loadSettings, saveSettings } from '../google/settings';
import { checkSession, getAuthState, subscribe } from '../google/auth';
import { errorMessage } from '../lib/format';
import { hasFeature, PRO_FEATURES } from '../lib/plan';
import { AI_PROVIDERS, type AiProvider, type Plan } from '../types';
import { PROVIDERS } from '../utils/aiProvider';

interface Draft {
  /** `original` is empty for newly added people */
  members: { original: string; name: string }[];
  plan: Plan;
  aiProvider: AiProvider;
  geminiApiKey: string;
  groqApiKey: string;
  openrouterApiKey: string;
  syncKey: boolean;
}

export default function SettingsDrawer({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  const { sessionExpired } = useSyncExternalStore(subscribe, getAuthState);

  // Edit what is in the sheet now, not a stale local copy.
  useEffect(() => {
    // A reconnect must not overwrite edits already in progress.
    if (sessionExpired || draft) return;
    let stale = false;
    setError('');
    loadSettings().then(
      () => {
        if (stale) return;
        const { members, ...rest } = getSettings();
        setDraft({ ...rest, members: members.map((name) => ({ original: name, name })) });
      },
      (e) => !stale && setError(errorMessage(e)),
    );
    return () => {
      stale = true;
    };
  }, [attempt, sessionExpired]);

  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = '';
    };
  }, []);

  const update = (changes: Partial<Draft>) => setDraft((d) => d && { ...d, ...changes });

  const addMember = () => {
    const [name] = cleanNames([newName]);
    if (!draft || !name) return;
    update({ members: [...draft.members, { original: '', name }] });
    setNewName('');
  };

  const save = async () => {
    if (!draft) return;
    const rows = [...draft.members, ...(newName.trim() ? [{ original: '', name: newName }] : [])];
    const names = cleanNames(rows.map((m) => m.name));
    if (rows.length === 0 || names.length !== rows.length) {
      return setError('Each person needs a different name.');
    }
    const renames = rows.flatMap((m, i): [string, string][] =>
      m.original && m.original !== names[i] ? [[m.original, names[i]]] : [],
    );
    if (renames.length > 0) {
      const list = renames.map(([a, b]) => `${a} → ${b}`).join(', ');
      if (!window.confirm(`Rename ${list}? Past rows in your monthly tabs are updated too. Trips are not changed.`)) return;
    }
    checkSession();
    setBusy(true);
    setError('');
    try {
      // Without Pro the AI controls are locked: keep what is already saved, keys included.
      const ai = hasFeature(draft.plan, 'gemini') ? draft : getSettings();
      const geminiApiKey = ai.geminiApiKey.trim();
      await saveSettings(
        {
          members: names,
          plan: draft.plan,
          aiProvider: ai.aiProvider,
          geminiApiKey,
          groqApiKey: ai.groqApiKey.trim(),
          openrouterApiKey: ai.openrouterApiKey.trim(),
          syncKey: ai.syncKey && geminiApiKey !== '',
        },
        renames,
      );
      onSaved();
      onClose();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  // Follows the preview toggle right away, before saving.
  const aiLocked = !draft || !hasFeature(draft.plan, 'gemini');
  const provider = draft && draft.aiProvider !== 'local' ? PROVIDERS[draft.aiProvider] : null;

  return (
    <div role="dialog" aria-modal="true" aria-label="Settings" className="fixed inset-0 z-40 flex justify-center bg-slate-900/40">
      <div className="flex h-full w-full max-w-md flex-col bg-slate-50">
        <div className="flex items-center justify-between border-b border-slate-200 bg-white px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3">
          <h2 className="font-semibold">Settings</h2>
          <button type="button" aria-label="Close" className="p-2" onClick={onClose} disabled={busy}>
            <X size={22} />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-4">
          {!draft && !error && <LoaderCircle className="mx-auto animate-spin text-emerald-700" aria-label="Loading" />}
          {draft && (
            <>
              <section className="space-y-2">
                <h3 className="text-sm font-semibold">Members</h3>
                {draft.members.map((member, i) => (
                  <div key={i} className="flex gap-2">
                    <input
                      className="field"
                      aria-label={`Member ${i + 1}`}
                      maxLength={30}
                      value={member.name}
                      onChange={(e) =>
                        update({ members: draft.members.map((m, j) => (j === i ? { ...m, name: e.target.value } : m)) })
                      }
                    />
                    <button
                      type="button"
                      className="btn-secondary h-12 shrink-0"
                      aria-label={`Remove ${member.name}`}
                      disabled={draft.members.length === 1}
                      onClick={() => update({ members: draft.members.filter((_, j) => j !== i) })}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                ))}
                <div className="flex gap-2">
                  <input
                    className="field"
                    placeholder="Add a person"
                    aria-label="Add a person"
                    maxLength={30}
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && addMember()}
                  />
                  <button type="button" className="btn-secondary h-12 shrink-0" onClick={addMember}>
                    <Plus size={16} /> Add
                  </button>
                </div>
                <p className="text-xs text-slate-500">Removing someone keeps their past entries.</p>
              </section>

              <section className="space-y-2">
                <h3 className="flex items-center gap-2 text-sm font-semibold">
                  Smart Boost AI
                  {aiLocked && (
                    <span className="flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">
                      <Lock size={12} aria-hidden /> Pro
                    </span>
                  )}
                </h3>
                {aiLocked && (
                  <p id="ai-locked" className="text-xs text-slate-500">
                    Upgrade to Pro to enable Smart Boost AI (Gemini / Groq / OpenRouter).
                  </p>
                )}
                <fieldset disabled={aiLocked} aria-describedby={aiLocked ? 'ai-locked' : undefined} className="space-y-2 disabled:opacity-50">
                  <select
                    className="field"
                    aria-label="AI provider"
                    value={draft.aiProvider}
                    onChange={(e) => update({ aiProvider: e.target.value as AiProvider })}
                  >
                    {AI_PROVIDERS.map((id) => (
                      <option key={id} value={id}>
                        {id === 'local' ? 'Offline / Local Only' : `${PROVIDERS[id].name} (Free Tier)`}
                      </option>
                    ))}
                  </select>
                  {provider && (
                    <>
                      <input
                        key={draft.aiProvider}
                        className="field"
                        type="password"
                        autoComplete="off"
                        placeholder={`${provider.name} API key`}
                        aria-label={`${provider.name} API key`}
                        value={draft[provider.keyField]}
                        onChange={(e) => update({ [provider.keyField]: e.target.value })}
                      />
                      <p className="text-xs text-slate-500">
                        Free key, no credit card: {provider.keySite}. It stays on this device.
                      </p>
                    </>
                  )}
                  {draft.aiProvider === 'gemini' && (
                    <label className="flex items-start gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="mt-1"
                        checked={draft.syncKey}
                        onChange={(e) => update({ syncKey: e.target.checked })}
                      />
                      <span>Also save the key in my sheet, for my other devices. Anyone you share the sheet with can read it.</span>
                    </label>
                  )}
                  <p className="text-xs text-slate-500">
                    {provider && !aiLocked
                      ? 'Typed or spoken text goes to the chosen provider. Receipt photos go to Gemini, then OpenRouter, if you have saved their keys. Free tiers may use what you send to improve their models.'
                      : 'Text and receipts are read on this device.'}{' '}
                    Voice-to-text is done by your browser, which may use its maker's servers.
                  </p>
                </fieldset>
              </section>

              <section className="space-y-2 rounded-2xl border border-amber-200 bg-amber-50 p-4">
                <label className="flex items-center justify-between gap-3 font-semibold">
                  <span className="flex items-center gap-2">
                    <Crown size={18} className="text-amber-600" /> Pro Features Preview
                  </span>
                  <input
                    type="checkbox"
                    className="size-5"
                    checked={draft.plan === 'pro'}
                    onChange={(e) => update({ plan: e.target.checked ? 'pro' : 'free' })}
                  />
                </label>
                <ul className="list-disc pl-5 text-sm text-amber-900">
                  {Object.values(PRO_FEATURES).map((feature) => (
                    <li key={feature}>{feature}</li>
                  ))}
                </ul>
                <p className="text-xs text-amber-900">Free for now. Payments are not connected yet.</p>
              </section>
            </>
          )}
          {/* A new tab, so unsaved edits here are not lost. */}
          <a href="/privacy" target="_blank" rel="noreferrer" className="block text-center text-sm text-slate-600 underline">
            Privacy Policy
          </a>
          {error && (
            <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">
              {error}{' '}
              {!draft && (
                <button type="button" className="font-semibold underline" onClick={() => setAttempt((n) => n + 1)}>
                  Retry
                </button>
              )}
            </p>
          )}
        </div>

        <div className="border-t border-slate-200 bg-white p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button type="button" className="btn-primary" onClick={save} disabled={!draft || busy}>
            {busy && <LoaderCircle className="animate-spin" size={18} />} Save Settings
          </button>
        </div>
      </div>
    </div>
  );
}
