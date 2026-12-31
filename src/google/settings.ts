// Settings live in the "Settings" tab (Key | Value) of the user's own sheet,
// with a localStorage copy for instant start-up.
import { useSyncExternalStore } from 'react';
import { AI_PROVIDERS, UNSPECIFIED, type Plan, type Settings } from '../types';
import { getAuthState } from './auth';
import {
  batchUpdate,
  ensureTab,
  readRows,
  readSpenderNames,
  renameSpenders,
  text,
  appendRow,
  withSpreadsheet,
} from './sheets';

const TAB = 'Settings';
const TAB_ID = 3;
const HEADERS = ['Key', 'Value'];
const CACHE_KEY = 'expense-tracker:settings';
/** Kept apart from the cached settings; none of these but an opted-in Gemini key reaches the sheet. */
const DEVICE_KEYS = {
  geminiApiKey: 'expense-tracker:gemini-key',
  groqApiKey: 'expense-tracker:groq-key',
  openrouterApiKey: 'expense-tracker:openrouter-key',
} as const;
const PROVIDER_KEY = 'expense-tracker:ai-provider';

export const firstName = (fullName: string) => fullName.trim().split(/\s+/)[0]?.replace(/,/g, '') || 'Me';

/** Trimmed, without blanks, commas, the reserved names or case-insensitive repeats. */
export function cleanNames(names: string[]): string[] {
  const seen = new Set([UNSPECIFIED.toLowerCase(), 'all']);
  return names.flatMap((raw) => {
    const name = raw.replace(/,/g, ' ').trim().replace(/\s+/g, ' ');
    if (!name || seen.has(name.toLowerCase())) return [];
    seen.add(name.toLowerCase());
    return [name];
  });
}

/** A JSON array, or a hand-typed comma-separated list. */
function parseMembers(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed)) return cleanNames(parsed.map(String));
  } catch {
    // Not JSON.
  }
  return cleanNames(value.split(','));
}

function initial(): Settings {
  const name = getAuthState().session?.profile.name ?? '';
  const stored = localStorage.getItem(PROVIDER_KEY);
  const device = {
    aiProvider: AI_PROVIDERS.find((p) => p === stored) ?? 'gemini',
    geminiApiKey: localStorage.getItem(DEVICE_KEYS.geminiApiKey) ?? '',
    groqApiKey: localStorage.getItem(DEVICE_KEYS.groqApiKey) ?? '',
    openrouterApiKey: localStorage.getItem(DEVICE_KEYS.openrouterApiKey) ?? '',
  };
  const defaults: Settings = { members: [firstName(name)], plan: 'free', syncKey: false, ...device };
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null') as Partial<Settings> | null;
    return { ...defaults, ...cached, ...device };
  } catch {
    return defaults;
  }
}

let state: { sub: string; settings: Settings } | null = null;
const listeners = new Set<() => void>();

export function getSettings(): Settings {
  const sub = getAuthState().session?.profile.sub ?? '';
  if (state?.sub !== sub) state = { sub, settings: initial() };
  return state.settings;
}

function publish(settings: Settings) {
  state = { sub: getAuthState().session?.profile.sub ?? '', settings };
  const { aiProvider, geminiApiKey, groqApiKey, openrouterApiKey, ...cached } = settings;
  localStorage.setItem(CACHE_KEY, JSON.stringify(cached));
  localStorage.setItem(PROVIDER_KEY, aiProvider);
  const keys = { geminiApiKey, groqApiKey, openrouterApiKey };
  for (const [name, storageKey] of Object.entries(DEVICE_KEYS)) {
    const value = keys[name as keyof typeof keys];
    if (value) localStorage.setItem(storageKey, value);
    else localStorage.removeItem(storageKey);
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const useSettings = () => useSyncExternalStore(subscribe, getSettings);

// One write at a time, so a missing key is not appended twice.
let queue: Promise<unknown> = Promise.resolve();
function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task);
  queue = run.catch(() => {});
  return run;
}

async function readSettingRows(id: string) {
  const sheetId = await ensureTab(id, TAB_ID, TAB, HEADERS);
  const [rows] = await readRows(id, [TAB], 'A2:B');
  const values = new Map<string, { value: string; rowIndex: number }>();
  rows.forEach((row, i) => {
    const key = String(row[0] ?? '').trim();
    if (key && !values.has(key)) values.set(key, { value: String(row[1] ?? '').trim(), rowIndex: i + 1 });
  });
  return { sheetId, values };
}

async function writeSettingRows(id: string, entries: Record<string, string>) {
  const { sheetId, values } = await readSettingRows(id);
  const requests = Object.entries(entries).map(([key, value]) => {
    const old = values.get(key);
    return old
      ? {
          updateCells: {
            start: { sheetId, rowIndex: old.rowIndex, columnIndex: 1 },
            rows: [{ values: [text(value)] }],
            fields: 'userEnteredValue',
          },
        }
      : appendRow(sheetId, [text(key), text(value)]);
  });
  await batchUpdate(id, requests);
}

/** Reads the tab, filling in whatever is missing. */
export function loadSettings(): Promise<void> {
  return enqueue(() =>
    withSpreadsheet(async (id) => {
      const local = getSettings();
      const { values } = await readSettingRows(id);
      const missing: Record<string, string> = {};

      let members = parseMembers(values.get('Members')?.value ?? '');
      if (members.length === 0) {
        // Sheets from earlier versions already have names in Spent By.
        const me = firstName(getAuthState().session?.profile.name ?? '');
        members = cleanNames([...(await readSpenderNames(id)), me]);
        missing.Members = JSON.stringify(members);
      }
      const plan: Plan = values.get('Plan')?.value.toLowerCase() === 'pro' ? 'pro' : 'free';
      if (!values.has('Plan')) missing.Plan = plan;
      if (Object.keys(missing).length > 0) await writeSettingRows(id, missing);

      const sheetKey = values.get('GeminiApiKey')?.value ?? '';
      publish({ ...local, members, plan, geminiApiKey: sheetKey || local.geminiApiKey, syncKey: sheetKey !== '' });
    }),
  );
}

/** `renames` also rewrites those names in past rows. */
export function saveSettings(next: Settings, renames: [string, string][] = []): Promise<void> {
  return enqueue(() =>
    withSpreadsheet(async (id) => {
      if (renames.length > 0) await renameSpenders(renames);
      await writeSettingRows(id, {
        Members: JSON.stringify(next.members),
        Plan: next.plan,
        GeminiApiKey: next.syncKey ? next.geminiApiKey : '',
      });
      publish(next);
    }),
  );
}
