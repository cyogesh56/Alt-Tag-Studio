import Anthropic from '@anthropic-ai/sdk';
import { GoogleGenAI } from '@google/genai';

export type AIProviderId = 'gemini' | 'openai' | 'anthropic';

export const PROVIDER_ORDER: AIProviderId[] = ['gemini', 'openai', 'anthropic'];

export const MODELS: Record<AIProviderId, string> = {
  gemini: 'gemini-3-flash-preview',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-haiku-5-5',
};

const PROMPT = 'Generate a short, concise, WCAG compliant alt text for this image. Output only the alt text.';

/** Thrown when a provider reports quota or rate-limit exhaustion (used for auto-switching). */
export class QuotaError extends Error {}

type SupportedMime = 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';
const SUPPORTED_MIME = new Set<string>(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);

// Keep images well inside every provider's limits (Anthropic: 5 MB, ~1568 px long edge works best).
const MAX_BYTES = 3.5 * 1024 * 1024;
const MAX_EDGE = 1568;

export interface PreparedImage {
  data: string; // base64, no data: prefix
  mimeType: SupportedMime;
}

const blobToBase64 = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',', 2)[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

const loadImageElement = (blob: Blob): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('This image format could not be read.'));
    };
    img.src = url;
  });

/**
 * Convert an image into something every vision API accepts:
 * SVG/AVIF/BMP/etc. are rasterised, and large images are scaled down.
 */
export async function prepareImage(file: File): Promise<PreparedImage> {
  const mime = file.type.toLowerCase();
  if (SUPPORTED_MIME.has(mime) && file.size <= MAX_BYTES) {
    const img = await loadImageElement(file).catch(() => null);
    if (!img || Math.max(img.naturalWidth, img.naturalHeight) <= MAX_EDGE) {
      return { data: await blobToBase64(file), mimeType: mime as SupportedMime };
    }
  }

  const img = await loadImageElement(file);
  const w = img.naturalWidth || 1024;
  const h = img.naturalHeight || 1024;
  const scale = Math.min(1, MAX_EDGE / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not prepare the image.');
  // White background so transparent SVG/PNG content stays visible as JPEG.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob: Blob | null = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.88));
  if (!blob) throw new Error('Could not prepare the image.');
  return { data: await blobToBase64(blob), mimeType: 'image/jpeg' };
}

/** Strip wrapping quotes / "Alt text:" labels and collapse whitespace. */
const cleanModelOutput = (text: string) =>
  text
    .replace(/^\s*(?:alt(?:[- ]text)?|description)\s*:\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^["'“‘](.*)["'”’]$/s, '$1')
    .trim();

const isQuotaMessage = (msg: string) => /\b429\b|quota|rate.?limit|resource.?exhausted/i.test(msg);

async function callGemini(apiKey: string, image: PreparedImage): Promise<string> {
  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: MODELS.gemini,
      contents: [{ parts: [{ inlineData: { data: image.data, mimeType: image.mimeType } }, { text: PROMPT }] }],
    });
    const text = response.text;
    if (!text) throw new Error('Gemini returned no text for this image.');
    return text;
  } catch (e: any) {
    if (e?.status === 429 || isQuotaMessage(String(e?.message ?? ''))) throw new QuotaError(e?.message ?? 'Quota exceeded');
    throw e;
  }
}

async function callOpenAI(apiKey: string, image: PreparedImage): Promise<string> {
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: MODELS.openai,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: PROMPT },
            { type: 'image_url', image_url: { url: `data:${image.mimeType};base64,${image.data}` } },
          ],
        },
      ],
      max_tokens: 300,
    }),
  });
  const body = await response.json().catch(() => null);
  if (response.status === 429) throw new QuotaError(body?.error?.message ?? 'Quota exceeded');
  if (!response.ok || body?.error) throw new Error(body?.error?.message ?? `OpenAI request failed (${response.status}).`);
  const text = body?.choices?.[0]?.message?.content;
  if (typeof text !== 'string' || !text.trim()) throw new Error('OpenAI returned no text for this image.');
  return text;
}

async function callAnthropic(apiKey: string, image: PreparedImage): Promise<string> {
  // The key is the user's own, used from their own machine.
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 1 });
  try {
    const response = await client.messages.create({
      model: MODELS.anthropic,
      max_tokens: 1024,
      output_config: { effort: 'low' },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: image.mimeType, data: image.data } },
            { type: 'text', text: PROMPT },
          ],
        },
      ],
    });
    if (response.stop_reason === 'refusal') throw new Error('Claude declined to describe this image.');
    const text = response.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join(' ');
    if (!text.trim()) throw new Error('Claude returned no text for this image.');
    return text;
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) throw new QuotaError(e.message);
    if (e instanceof Anthropic.AuthenticationError) throw new Error('Your Anthropic API key was rejected. Check it in Settings.');
    throw e;
  }
}

export async function generateAltText(provider: AIProviderId, apiKey: string, image: PreparedImage): Promise<string> {
  const raw =
    provider === 'gemini'
      ? await callGemini(apiKey, image)
      : provider === 'openai'
        ? await callOpenAI(apiKey, image)
        : await callAnthropic(apiKey, image);
  const cleaned = cleanModelOutput(raw);
  if (!cleaned) throw new Error('The AI returned an empty description.');
  return cleaned;
}
