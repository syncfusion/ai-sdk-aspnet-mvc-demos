import { modelOptionFields } from '../../components/options.js';
import { getModelOptions } from '../../sdk/model-mode.js';
import { streamRun } from '../../sdk/run-stream.js';

/**
 * The state of one structured run. The run itself is the server's (`StructuredOutputModule`, `SfRunner.Stream` with `Output.Object`);
 * its updates arrive as NDJSON lines and are folded into this state, which the view only draws.
 */

export const DESIGN_PROMPT =
  'Extract vendor, invoice number, due date, and line-item total from: Northwind Traders INV-2026-409 due Dec 18, $1,420.00.';

export const EXAMPLES = [
  { id: 'invoice', label: 'Invoice extraction', schemaId: 'invoice-extraction', prompt: DESIGN_PROMPT },
  {
    id: 'ticket',
    label: 'Support ticket from an outage',
    schemaId: 'ticket',
    prompt:
      'Create a support ticket for Priya at priya@example.com. Checkout is failing for all customers since this morning. This is urgent.'
  },
  {
    id: 'booking',
    label: 'Booking from an itinerary',
    schemaId: 'booking',
    prompt:
      'Extract the booking details from this itinerary: Maria Lopez and one colleague (2 travelers) arrive in Lisbon on 2026-03-14 and leave on 2026-03-18. They are staying at Hotel Avenida Palace.'
  },
  {
    id: 'invoice-lines',
    label: 'Invoice line items',
    schemaId: 'invoice-lines',
    prompt:
      'Parse this invoice: Invoice INV-2041 from Northwind Supplies, currency USD. 3 x USB-C cable at 12.50 each, 1 x Docking station at 149.00, 2 x Laptop stand at 35.00 each. Total 256.50.'
  }
];

/** The prompt chips of the Demo tab, in order. Each one points at an example; choosing it runs that example. */
export const SUGGESTIONS = [
  { title: 'Extract vendor, number, due date and total from an invoice', exampleId: 'invoice' },
  { title: 'List the line items of an invoice', exampleId: 'invoice-lines' },
  { title: 'Pull booking details from an itinerary', exampleId: 'booking' }
];

export const findExample = (id) => EXAMPLES.find((e) => e.id === id);

export const optionFields = () => [...modelOptionFields()];

export const initialState = () => ({ phase: 'idle', partial: {}, completePaths: [], attempt: 1, violations: [] });

const REASONS = {
  schema_invalid: 'The answer did not match the schema.',
  timeout: 'The model took too long to answer.'
};

/** Folds one update of the server stream into the state. `partial` is untrusted and only drawn; `value` is set by `complete` alone. */
export function applyUpdate(state, update) {
  switch (update.type) {
    case 'partial':
      // The snapshots of a repair turn restart from empty, so each one replaces the last.
      return {
        ...state,
        phase: 'running',
        partial: update.value,
        completePaths: update.completePaths,
        attempt: Math.max(state.attempt, update.attempt)
      };
    case 'element':
      return { ...state, attempt: Math.max(state.attempt, update.attempt) };
    case 'complete':
      return { ...state, phase: 'complete', value: update.value, partial: update.value, violations: [] };
    case 'failed':
      if (update.failureReason === 'cancelled') return { ...state, phase: 'stopped' };
      if (update.violations?.length) return { ...state, phase: 'failed', violations: update.violations };
      return {
        ...state,
        phase: 'error',
        message:
          update.message ||
          (update.failureReason && REASONS[update.failureReason]) ||
          (update.failureReason ? `The run failed (${update.failureReason}).` : 'The run failed.')
      };
    default:
      return state;
  }
}

/** `$1,420.00 USD`. An unknown currency code falls back to the plain number and the code. */
export function formatMoney(amount, currency) {
  try {
    return `${new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount)} ${currency}`;
  } catch {
    return `${amount} ${currency}`;
  }
}

/** The status chip above the result: driven by the `complete` and `failed` updates, with the retry note when attempt 2 ran. */
export function statusChip(state) {
  const retry = state.attempt >= 2 ? ' after 1 retry' : '';
  switch (state.phase) {
    case 'running':
      return { tone: 'info', text: state.attempt >= 2 ? 'Retrying\u2026' : 'Generating\u2026' };
    case 'complete':
      return { tone: 'success', text: `Matches schema${retry}` };
    case 'failed':
      return {
        tone: 'error',
        text: `Doesn\u2019t match schema (${state.violations.length} ${state.violations.length === 1 ? 'issue' : 'issues'})${retry}`
      };
    case 'stopped':
      return { tone: 'neutral', text: 'Stopped' };
    case 'error':
      return { tone: 'error', text: 'Error' };
    default:
      return undefined;
  }
}

/** Temperature and the token limit start from the provider connection dialog. */
export const defaultSettings = () => ({ schemaId: EXAMPLES[0].schemaId, ...getModelOptions() });

export function createStructured(onChange) {
  let state = initialState();
  let settings = defaultSettings();
  let abort;
  let lastRun;

  const set = (next) => {
    state = next;
    onChange();
  };

  async function generate(prompt) {
    if (state.phase === 'running' || !prompt.trim()) return;
    lastRun = { prompt };
    const controller = new AbortController();
    abort = controller;
    const started = performance.now();
    set({ ...initialState(), phase: 'running' });
    try {
      await streamRun(
        'structured-output',
        'run',
        {
          prompt,
          schemaId: settings.schemaId,
          temperature: settings.temperature,
          maxOutputTokens: settings.maxOutputTokens
        },
        (update) => {
          if (!controller.signal.aborted) set(applyUpdate(state, update));
        },
        controller.signal
      );
      if (state.phase === 'running') set({ ...state, phase: 'error', message: 'The run ended without a result.' });
    } catch (error) {
      const text = error instanceof Error && error.message ? error.message : 'The request failed. Please try again.';
      set(
        controller.signal.aborted
          ? { ...state, phase: 'stopped' }
          : { ...state, phase: 'error', message: /capab|support/i.test(text) ? `This model does not support structured output: ${text}` : text }
      );
    } finally {
      abort = undefined;
      set({ ...state, durationMs: Math.round(performance.now() - started) });
    }
  }

  return {
    get state() {
      return state;
    },
    get settings() {
      return settings;
    },
    get running() {
      return state.phase === 'running';
    },
    generate,
    retry: () => (lastRun ? generate(lastRun.prompt) : Promise.resolve()),
    /** Aborts the request; the server cancels the run, which ends with a `cancelled` failure. */
    stop: () => abort?.abort(),
    apply(next) {
      settings = { ...settings, ...next };
      onChange();
    },
    reset() {
      abort?.abort();
      state = initialState();
      onChange();
    },
    destroy: () => abort?.abort()
  };
}
