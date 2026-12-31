import type { UserProfile } from '../types';

const CLIENT_ID = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() ?? '';
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const SCOPES = `openid profile email ${DRIVE_SCOPE}`;
const STORAGE_KEY = 'expense-tracker:session';
const EXPIRY_MARGIN_MS = 60_000;

export const isConfigured = CLIENT_ID !== '';

export interface Session {
  profile: UserProfile;
  accessToken: string;
  expiresAt: number;
  spreadsheetId?: string;
}

export interface AuthState {
  session: Session | null;
  /** True when the access token has run out and the user has to tap to reconnect. */
  sessionExpired: boolean;
}

export class ReauthRequiredError extends Error {
  constructor(message = 'Your Google session expired.') {
    super(message);
    this.name = 'ReauthRequiredError';
  }
}

function load(): Session | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Session | null;
    return parsed?.profile?.sub ? parsed : null;
  } catch {
    return null;
  }
}

const isFresh = (session: Session) => !!session.accessToken && Date.now() < session.expiresAt - EXPIRY_MARGIN_MS;

function stateFor(session: Session | null): AuthState {
  return { session, sessionExpired: !!session && !isFresh(session) };
}

let state: AuthState = stateFor(load());
const listeners = new Set<() => void>();

function setState(next: AuthState) {
  state = next;
  if (next.session) localStorage.setItem(STORAGE_KEY, JSON.stringify(next.session));
  else localStorage.removeItem(STORAGE_KEY);
  listeners.forEach((listener) => listener());
}

export const getAuthState = () => state;

export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// Keep several open tabs in step (sign-out, refreshed token).
window.addEventListener('storage', (event) => {
  if (event.key !== STORAGE_KEY) return;
  state = stateFor(load());
  listeners.forEach((listener) => listener());
});

const gisLoaded = () => typeof google !== 'undefined' && !!google.accounts?.oauth2;

export function waitForGis(timeoutMs = 10_000): Promise<void> {
  if (gisLoaded()) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const timer = window.setInterval(() => {
      if (gisLoaded()) {
        window.clearInterval(timer);
        resolve();
      } else if (Date.now() - started > timeoutMs) {
        window.clearInterval(timer);
        reject(new Error('Could not load Google Sign-In. Check your connection and reload.'));
      }
    }, 50);
  });
}

/** Opens the Google popup. Must run synchronously inside a tap for strict popup blockers. */
export function requestGoogleToken(options: { prompt: string; loginHint?: string }) {
  return new Promise<google.accounts.oauth2.TokenResponse>((resolve, reject) => {
    const client = google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: SCOPES,
      prompt: options.prompt,
      login_hint: options.loginHint,
      callback: (response) => {
        if (response.error) reject(new Error(response.error_description ?? response.error));
        else if (!google.accounts.oauth2.hasGrantedAllScopes(response, DRIVE_SCOPE))
          reject(new Error('Drive access was not granted. Sign in again and tick the Google Drive permission.'));
        else resolve(response);
      },
      error_callback: (error) =>
        reject(
          new Error(
            error.type === 'popup_failed_to_open'
              ? 'The browser blocked the Google popup.'
              : error.type === 'popup_closed'
                ? 'The Google window was closed before finishing.'
                : (error.message ?? 'Google Sign-In failed.'),
          ),
        ),
    });
    client.requestAccessToken();
  });
}

async function fetchProfile(accessToken: string): Promise<UserProfile> {
  const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error('Could not read your Google profile.');
  const data = await res.json();
  return { sub: data.sub, email: data.email, name: data.name || data.email, picture: data.picture };
}

const expiryFrom = (response: google.accounts.oauth2.TokenResponse) =>
  Date.now() + Number(response.expires_in) * 1000;

export async function signIn(): Promise<void> {
  if (!gisLoaded()) {
    await waitForGis();
  }
  const response = await requestGoogleToken({ prompt: 'select_account' });
  const profile = await fetchProfile(response.access_token);
  setState({
    session: { profile, accessToken: response.access_token, expiresAt: expiryFrom(response) },
    sessionExpired: false,
  });
}

export function signOut() {
  setState({ session: null, sessionExpired: false });
}

/** Flags an expired token so the Reconnect screen shows. Never opens a popup. */
export function checkSession() {
  const { session, sessionExpired } = state;
  if (session && !sessionExpired && !isFresh(session)) setState({ session, sessionExpired: true });
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') checkSession();
});

/**
 * Gets a new token for the signed-in account. Call it directly from a tap, once
 * Google Sign-In has loaded, so that the popup is allowed to open.
 */
export async function reconnect(): Promise<void> {
  const current = state.session;
  if (!current) return;
  const response = await requestGoogleToken({ prompt: '', loginHint: current.profile.email });
  const profile = await fetchProfile(response.access_token);
  if (profile.sub !== current.profile.sub) throw new Error(`Please reconnect with ${current.profile.email}.`);
  // The user may have signed out while the popup was open.
  if (state.session?.profile.sub !== current.profile.sub) return;
  setState({
    session: { ...state.session, profile, accessToken: response.access_token, expiresAt: expiryFrom(response) },
    sessionExpired: false,
  });
}

/** The current access token, or a ReauthRequiredError once it has run out. */
export function ensureToken(): Promise<string> {
  checkSession();
  const { session, sessionExpired } = state;
  if (!session || sessionExpired) return Promise.reject(new ReauthRequiredError());
  return Promise.resolve(session.accessToken);
}

/** For a 401: Google rejected this token before its time. */
export function expireToken(token: string) {
  // A late answer for an old token must not expire its replacement.
  if (state.session?.accessToken !== token) return;
  setState({ session: { ...state.session, expiresAt: 0 }, sessionExpired: true });
}

export function saveSpreadsheetId(sub: string, spreadsheetId: string | undefined) {
  if (state.session?.profile.sub === sub) setState({ ...state, session: { ...state.session, spreadsheetId } });
}
