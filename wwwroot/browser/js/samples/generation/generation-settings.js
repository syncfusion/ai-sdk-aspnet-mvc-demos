import { modelOptionFields } from '../../components/options.js';
import { getModelOptions } from '../../sdk/model-mode.js';

/**
 * Starter prompts: one chip each. Choosing a chip sends its prompt at once; there is no free-form input. Each prompt
 * asks for a different answer format. Edit the list to change the chips.
 */
export const STARTER_PROMPTS = [
  {
    id: 'summary-code',
    label: 'Summarize streaming, with a code example',
    prompt:
      'Generate a concise technical summary of streaming in the Syncfusion AI SDK and include a relevant code example.'
  },
  {
    id: 'flow-diagram',
    label: 'Show how a streamed run ends, as a diagram',
    prompt: 'Generate a process summary of how a streamed run ends and represent it as a Mermaid flow diagram.'
  },
  {
    id: 'table-summary',
    label: 'Compare run and runStreaming in a table',
    prompt: 'Generate a content summary comparing run and runStreaming, represented in table format.'
  }
];

/** The shared temperature and token limit from the provider connection dialog, with this sample's mode. */
export const defaultSettings = () => ({ mode: 'stream', ...getModelOptions() });

export const optionFields = () => [
  ...modelOptionFields(),
  {
    id: 'mode',
    type: 'select',
    label: 'Response mode',
    default: 'stream',
    choices: [
      { value: 'stream', label: 'Stream (runStreaming)' },
      { value: 'buffered', label: 'Buffered (run)' }
    ]
  }
];

export function settingsFrom(values) {
  return {
    mode: values.mode === 'buffered' ? 'buffered' : 'stream',
    temperature: Number(values.temperature),
    maxOutputTokens: Number(values.maxOutputTokens)
  };
}
