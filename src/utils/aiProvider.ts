// Direct browser calls with the user's own free-tier API key. No server of ours is involved.
import { hasFeature } from '../lib/plan';
import type { AiProvider, Settings } from '../types';
import { geminiText } from './gemini';

type Service = Exclude<AiProvider, 'local'>;

export type AiConfig = Pick<Settings, 'plan' | 'aiProvider' | 'geminiApiKey' | 'groqApiKey' | 'openrouterApiKey'>;

export interface InlineImage {
  mimeType: string;
  /** Base64 without the data: prefix */
  data: string;
}

export const PROVIDERS = {
  gemini: {
    name: 'Google Gemini',
    keyField: 'geminiApiKey',
    keySite: 'aistudio.google.com',
    textModels: ['gemini-3.5-flash-lite'],
    visionModels: ['gemini-3.8-flash', 'gemini-3.5-flash-lite'],
  },
  groq: {
    name: 'Groq',
    keyField: 'groqApiKey',
    keySite: 'console.groq.com',
    textModels: ['openai/gpt-oss-20b'],
    visionModels: [],
  },
  openrouter: {
    name: 'OpenRouter',
    keyField: 'openrouterApiKey',
    keySite: 'openrouter.ai/keys',
    textModels: ['google/gemma-4-31b-it:free', 'openrouter/free'],
    visionModels: ['google/gemma-4-31b-it:free', 'openrouter/free'],
  },
} as const;

const CHAT_URLS = {
  groq: 'https://api.groq.com/openai/v1/chat/completions',
  openrouter: 'https://openrouter.ai/api/v1/chat/completions',
};

export interface Attempt {
  service: Service;
  model: string;
  apiKey: string;
}

const attemptsFor = (ai: AiConfig, service: Service, models: 'textModels' | 'visionModels'): Attempt[] => {
  const apiKey = ai[PROVIDERS[service].keyField];
  return apiKey ? PROVIDERS[service][models].map((model) => ({ service, model, apiKey })) : [];
};

/** The one gate for every external AI call: none without Pro, even with a saved key. */
const isOffline = (ai: AiConfig) => ai.aiProvider === 'local' || !hasFeature(ai.plan, 'gemini');

/** Text goes to the chosen provider only. */
export const textAttempts = (ai: AiConfig) =>
  isOffline(ai) ? [] : attemptsFor(ai, ai.aiProvider as Service, 'textModels');

/** Photos go to Gemini, then OpenRouter, whichever have keys. */
export const visionAttempts = (ai: AiConfig) =>
  isOffline(ai)
    ? []
    : [...attemptsFor(ai, 'gemini', 'visionModels'), ...attemptsFor(ai, 'openrouter', 'visionModels')];

async function request(
  { service, model, apiKey }: Attempt,
  prompt: string,
  schema: object,
  image?: InlineImage,
): Promise<{ status: number; text: string; error?: string }> {
  const signal = AbortSignal.timeout(image ? 30_000 : 15_000);
  if (service === 'gemini') return geminiText(apiKey, model, prompt, schema, signal, image);

  // These are not all able to enforce a schema, so it is also spelled out.
  const instructions = `${prompt}\nReply with only a JSON object matching this schema: ${JSON.stringify(schema)}`;
  const content = image
    ? [
        { type: 'text', text: instructions },
        { type: 'image_url', image_url: { url: `data:${image.mimeType};base64,${image.data}` } },
      ]
    : instructions;
  const res = await fetch(CHAT_URLS[service], {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content }],
      ...(service === 'groq' ? { response_format: { type: 'json_object' }, reasoning_effort: 'low' } : {}),
    }),
    signal,
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, text: data?.choices?.[0]?.message?.content ?? '', error: data?.error?.message };
}

/** The JSON object in an answer, which some models wrap in code fences or prose. */
function parseObject(text: string): Record<string, unknown> {
  const value: unknown = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new SyntaxError('Not an object.');
  return value as Record<string, unknown>;
}

/**
 * Tries each attempt in turn until one gives an answer `accept` can use. Never
 * throws: `failure` says why the first attempt did not work.
 */
export async function aiJson<T>(
  attempts: Attempt[],
  prompt: string,
  schema: object,
  accept: (data: Record<string, unknown>) => T | null,
  image?: InlineImage,
): Promise<{ value?: T; failure: string }> {
  let failure = '';
  const rejected = new Set<Service>();
  for (const attempt of attempts) {
    if (rejected.has(attempt.service)) continue;
    let reason: string;
    try {
      const { status, text, error } = await request(attempt, prompt, schema, image);
      if (status >= 200 && status < 300) {
        const value = accept(parseObject(text));
        if (value !== null) return { value, failure: '' };
        reason = 'no usable answer';
      } else {
        // A bad key fails for every model of that provider.
        if (status === 401 || status === 403) rejected.add(attempt.service);
        reason = status === 429 ? 'free limit reached' : (error ?? `request failed, ${status}`);
      }
    } catch (error) {
      reason = error instanceof SyntaxError ? 'unreadable answer' : 'network problem or timeout';
    }
    failure ||= `${PROVIDERS[attempt.service].name} unavailable (${reason.replace(/\.$/, '')}).`;
  }
  return { failure };
}
