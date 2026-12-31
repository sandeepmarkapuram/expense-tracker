// The Gemini request. Model choice and fallback live in aiProvider.ts.
import type { InlineImage } from './aiProvider';

/** Returns the model's answer text, asked to match `schema`. */
export async function geminiText(
  apiKey: string,
  model: string,
  prompt: string,
  schema: object,
  signal: AbortSignal,
  image?: InlineImage,
): Promise<{ status: number; text: string; error?: string }> {
  const parts: object[] = [{ text: prompt }];
  if (image) parts.push({ inlineData: image });
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    // A header, so the key never appears in a URL.
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({
      contents: [{ parts }],
      generationConfig: { responseMimeType: 'application/json', responseSchema: schema },
    }),
    signal,
  });
  const data = await res.json().catch(() => null);
  const text = data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? '').join('') ?? '';
  return { status: res.status, text, error: data?.error?.message };
}
