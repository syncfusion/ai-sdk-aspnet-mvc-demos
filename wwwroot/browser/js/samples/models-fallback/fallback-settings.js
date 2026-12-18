import { modelOptionFields } from '../../components/options.js';
import { PROVIDER_KINDS, getModelOptions } from '../../sdk/model-mode.js';

/** The request every test sends. It is fixed text, not a chat box. The server runs exactly this prompt. */
export const PROMPT = 'Draft a polite reply to a customer whose order arrived late, and offer a refund or a replacement.';

/** Attempts per model call, the first included. 1 means no retry. Bounded: there is no unbounded retry. */
export const RETRY = { maxAttempts: 1, initialDelayMs: 450, maxDelayMs: 2000 };

/** `tag` follows a simulated provider's name in the primary select, for example `OpenAI (503)`. */
export const failureScenarios = [
  { mode: 'fail503', label: '503 (primary returns 503, simulated)', tag: '503' },
  { mode: 'fail429', label: '429 (primary is throttled, simulated)', tag: '429' },
  { mode: 'recover429', label: '429 then success (429 until the last attempt, simulated)', tag: '429, then recovers' },
  { mode: 'slow', label: 'Slow primary (exceeds the switch threshold, simulated)', tag: 'slow response' },
  { mode: 'midstream', label: 'Fails after partial text (no failover, simulated)', tag: 'fails after text' },
  { mode: 'toolStarted', label: 'Fails after a tool call (no failover, simulated)', tag: 'fails after a tool call' },
  { mode: 'localCloud', label: 'Local primary fails; cloud fallback needs permission (simulated)', tag: '503, local' }
];

/** What follows a simulated primary's name for the chosen failure. A simulated fallback always shows `503`. */
export const scenarioTag = (mode) => failureScenarios.find((s) => s.mode === mode)?.tag ?? '503';
export const FALLBACK_TAG = '503';

/** Why the SDK did not fail over, shown instead of an answer for the two stop conditions. */
export const STOP_EXPLANATION = {
  text: 'Visible text had already started, so fallback was not allowed. Switching models now would repeat text the user has already seen.',
  tool: 'A tool call had already started, so fallback was not allowed. Switching models now would repeat tool work.'
};

/** `Azure OpenAI · my-deployment` for the connected provider; just the provider's name for a simulated one. */
export const choiceName = (c) => (c.simulate || !c.modelId ? c.providerLabel : `${c.providerLabel} \u00b7 ${c.modelId}`);
export const choiceLabel = (c, tag) => (c.simulate ? `${choiceName(c)} (${tag})` : choiceName(c));

/** The id of the connected provider's entry. */
export const CONNECTED_ID = 'session';

/**
 * The entries both selects list: the connected provider first, then every other provider of the connection dialog as a
 * simulated 503. Empty until a provider is connected.
 */
export function modelChoices(connection) {
  if (!connection.connected || !connection.provider) return [];
  const connected = {
    id: CONNECTED_ID,
    baseId: CONNECTED_ID,
    providerLabel: connection.provider,
    modelId: connection.model ?? 'model',
    simulate: false
  };
  const others = PROVIDER_KINDS.filter((k) => k.kind !== connection.kind).map((k) => ({
    id: `${k.kind}#503`,
    baseId: k.kind,
    providerLabel: k.label,
    modelId: '503',
    simulate: true
  }));
  return [connected, ...others];
}

/** The default primary: the first simulated provider. The default fallback is the connected provider. */
export const defaultPrimary = (all) => all.find((c) => c.simulate) ?? all[0];
export const defaultFallback = (all) => all.find((c) => !c.simulate) ?? all[0];

/** Shown in the selects when no provider is connected. */
export const NO_FALLBACK_TEXT = 'Connect a provider';

export const DEFAULTS = {
  retry: RETRY.maxAttempts,
  backoffMs: RETRY.initialDelayMs,
  scenario: 'fail503'
};

export const defaultSettings = () => ({ ...DEFAULTS, ...getModelOptions() });

export const optionFields = () => [
  ...modelOptionFields(),
  {
    id: 'retry',
    type: 'number',
    label: 'Retry attempts per provider',
    default: DEFAULTS.retry,
    min: 1,
    max: 5,
    step: 1,
    help: 'Attempts on one provider before the router moves on, the first one included. 1 means no retry.'
  },
  {
    id: 'backoff',
    type: 'number',
    label: 'Backoff',
    default: DEFAULTS.backoffMs,
    min: 0,
    max: 5000,
    step: 50,
    unit: 'milliseconds',
    help: 'Wait before the first retry. The wait doubles for each further retry.'
  },
  {
    id: 'scenario',
    type: 'select',
    label: 'Failure to simulate',
    default: DEFAULTS.scenario,
    choices: failureScenarios.map((s) => ({ value: s.mode, label: s.label })),
    note: 'Applies to a simulated primary, such as "OpenAI (503)". The two "no failover" options show that the SDK does not fail over once output has started.'
  }
];

export const settingsFrom = (v) => ({
  retry: Math.max(1, Math.round(Number(v.retry))),
  backoffMs: Number(v.backoff),
  scenario: String(v.scenario),
  temperature: Number(v.temperature),
  maxOutputTokens: Number(v.maxOutputTokens)
});
