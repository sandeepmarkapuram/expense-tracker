// Direct browser calls with the user's own API key. No server of ours is involved.

// Google reroutes this name to a newer model since its December 2026 retirement.
// The fallback is used if it stops being served altogether.
const MODELS = ['gemini-2.5-flash', 'gemini-3.8-flash'];

export interface InlineImage {
  mimeType: string;
  /** Base64 without the data: prefix */
  data: string;
}

/** Returns the parsed JSON object matching `schema`. */
export async function geminiJson(
  apiKey: string,
  prompt: string,
  schema: object,
  image?: InlineImage,
): Promise<Record<string, unknown>> {
  const parts: object[] = [{ text: prompt }];
  if (image) parts.push({ inlineData: image });
  const body = JSON.stringify({
    contents: [{ parts }],
    generationConfig: { responseMimeType: 'application/json', responseSchema: schema },
  });

  for (const [i, model] of MODELS.entries()) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      // A header, so the key never appears in a URL.
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body,
      signal: AbortSignal.timeout(30_000),
    });
    if (res.status === 404 && i < MODELS.length - 1) continue;
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.error?.message ?? `Gemini request failed (${res.status}).`);
    const answer = data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? '').join('');
    return JSON.parse(answer || '{}') as Record<string, unknown>;
  }
  throw new Error('No Gemini model is available.');
}
