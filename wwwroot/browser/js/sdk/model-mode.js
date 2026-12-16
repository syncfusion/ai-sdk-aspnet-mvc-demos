/**
 * The connection to the AI provider and the generation options every sample shares.
 *
 * The page never holds a provider key. The connection dialog posts it once to `/api/ai/connect`; the ASP.NET Core
 * server checks it with a test call through `Syncfusion.AI.Providers` and keeps it in server memory only. Each run is
 * an NDJSON stream from `/api/run/<sample>` (see `run-stream.js`) that the server executes with `SfRunner`.
 */
const API = '/api/ai';

export async function readError(res) {
  let message = `The server returned HTTP ${res.status}. Check the provider connection and try again.`;
  try {
    const body = await res.json();
    if (body.error) message = body.error;
  } catch {
    /* keep the default message */
  }
  return Object.assign(new Error(message), { status: res.status });
}

/** The providers the server can be configured with, each with a configured flag (never the credentials). */
export async function fetchProviderCatalog() {
  const res = await fetch(`${API}/providers`);
  if (!res.ok) throw await readError(res);
  return await res.json();
}

/* ---------- Provider connection ---------- */

let connection = { connected: false };
/** False when `/api/ai` does not answer: no provider can be connected, so no sample can run. */
let proxyReachable = true;
/** False until the first `GET /api/ai/connection` has answered, so the page does not flash a "not connected" notice. */
let connectionChecked = false;
const listeners = new Set();
const notify = () => listeners.forEach((l) => l());

export const getConnection = () => connection;
export const isProxyReachable = () => proxyReachable;
export const isConnectionChecked = () => connectionChecked;
/**
 * Online demo (the server has `OnlineDemo:AiServiceUrl` set): the server's provider is fixed and every model call is
 * charged to a daily token budget per visitor. The visitor id is the one the EJ2 AI AssistView demos send (a SHA-256 of a
 * fixed canvas drawing), so one visitor has one allowance across the demos. A random id is the fallback.
 */
export const isOnline = () => connection.online === true;
async function canvasFingerprint() {
  const canvas = document.createElement('canvas');
  canvas.width = 600;
  canvas.height = 300;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas context not available');
  const size = 24;
  const gap = 4;
  const startX = 30;
  const startY = 30;
  const blue = '#1A3276';
  const orange = '#F28C00';
  const map = [
    ['blue', 'blue', 'diamond'],
    ['blue', 'orange', 'blue'],
    ['blue', 'blue', 'blue']
  ];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      const x = startX + col * (size + gap);
      const y = startY + row * (size + gap);
      if (map[row][col] === 'diamond') {
        const cx = x + size / 2;
        const cy = y + size / 2;
        ctx.fillStyle = orange;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 14);
        ctx.lineTo(cx + 14, cy);
        ctx.lineTo(cx, cy + 14);
        ctx.lineTo(cx - 14, cy);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillStyle = map[row][col] === 'blue' ? blue : orange;
        ctx.fillRect(x, y, size, size);
      }
    }
  }
  ctx.font = '20px Arial';
  ctx.fillStyle = blue;
  ctx.textBaseline = 'middle';
  ctx.fillText('Syncfusion', startX + 3 * (size + gap) + 20, startY + size + gap);
  ctx.globalCompositeOperation = 'multiply';
  for (const [color, cx, cy] of [['rgb(255,0,255)', 50, 200], ['rgb(0,255,255)', 100, 200], ['rgb(255,255,0)', 75, 250]]) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(cx, cy, 50, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = 'rgb(255,0,255)';
  ctx.beginPath();
  ctx.arc(200, 200, 75, 0, Math.PI * 2, true);
  ctx.arc(200, 200, 25, 0, Math.PI * 2, true);
  ctx.fill('evenodd');
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canvas.toDataURL()));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}
let visitor;
/** The header every run request carries online; nothing locally. */
export async function visitorHeaders() {
  if (!isOnline()) return {};
  visitor ??= canvasFingerprint().catch(() => crypto.randomUUID());
  return { 'x-visitor-id': await visitor };
}

export function onConnectionChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export function setConnection(next) {
  connection = next;
  notify();
}

export async function refreshConnection() {
  try {
    const res = await fetch(`${API}/connection`);
    if (!res.ok) throw new Error(String(res.status));
    proxyReachable = true;
    connection = await res.json();
  } catch {
    proxyReachable = false;
    connection = { connected: false };
  }
  connectionChecked = true;
  notify();
}

/** The five providers the connection dialog offers, in the order it lists them. */
export const PROVIDER_KINDS = [
  { kind: 'azure', label: 'Azure OpenAI' },
  { kind: 'openai', label: 'OpenAI' },
  { kind: 'anthropic', label: 'Anthropic' },
  { kind: 'gemini', label: 'Google Gemini' },
  { kind: 'bedrock', label: 'AWS Bedrock' }
];

/* ---------- Generation options shared by the whole app ---------- */

export const DEFAULT_MODEL_OPTIONS = { temperature: 0.2, maxOutputTokens: 2048 };
export const MODEL_OPTION_LIMITS = {
  temperature: { min: 0, max: 2, step: 0.1 },
  maxOutputTokens: { min: 64, max: 16384, step: 64 }
};

const OPTIONS_KEY = 'sb-model-options';
const optionListeners = new Set();

function loadModelOptions() {
  try {
    const saved = JSON.parse(localStorage.getItem(OPTIONS_KEY) ?? '{}');
    const { temperature, maxOutputTokens } = MODEL_OPTION_LIMITS;
    return {
      temperature:
        typeof saved.temperature === 'number' && saved.temperature >= temperature.min && saved.temperature <= temperature.max
          ? saved.temperature
          : DEFAULT_MODEL_OPTIONS.temperature,
      maxOutputTokens:
        typeof saved.maxOutputTokens === 'number' &&
        saved.maxOutputTokens >= maxOutputTokens.min &&
        saved.maxOutputTokens <= maxOutputTokens.max
          ? saved.maxOutputTokens
          : DEFAULT_MODEL_OPTIONS.maxOutputTokens
    };
  } catch {
    return { ...DEFAULT_MODEL_OPTIONS };
  }
}
let modelOptions = loadModelOptions();

export const getModelOptions = () => modelOptions;
export function onModelOptionsChange(listener) {
  optionListeners.add(listener);
  return () => optionListeners.delete(listener);
}
export function setModelOptions(next) {
  if (next.temperature === modelOptions.temperature && next.maxOutputTokens === modelOptions.maxOutputTokens) return;
  modelOptions = { ...next };
  try {
    localStorage.setItem(OPTIONS_KEY, JSON.stringify(modelOptions));
  } catch {
    /* storage is unavailable: the values still apply for this visit */
  }
  optionListeners.forEach((l) => l());
}

/* ---------- Session connect / disconnect ---------- */

export async function connectProvider(body) {
  let res;
  try {
    res = await fetch(`${API}/connect`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    });
  } catch {
    return {
      ok: false,
      errors: [{ field: 'banner', message: 'Could not reach this app’s server. Start the ASP.NET Core app and try again.' }]
    };
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok)
    return {
      ok: false,
      errors: json.errors?.length
        ? json.errors
        : [
            {
              field: 'banner',
              message: json.error ?? `The server returned HTTP ${res.status}. Check the provider connection and try again.`
            }
          ]
    };
  setConnection({ connected: true, provider: json.provider, kind: json.kind, model: json.model, keyHint: json.keyHint });
  return { ok: true, state: connection };
}

export async function disconnectProvider() {
  try {
    await fetch(`${API}/disconnect`, { method: 'POST' });
  } catch {
    /* the server was already gone */
  }
  setConnection({ connected: false });
}
