import { modelOptionFields } from '../../components/options.js';
import { getModelOptions } from '../../sdk/model-mode.js';

export const defaultSettings = () => ({ ...getModelOptions() });

export const optionFields = () => [...modelOptionFields()];

export const settingsFrom = (values) => ({
  temperature: Number(values.temperature),
  maxOutputTokens: Number(values.maxOutputTokens)
});

export const EXAMPLES = [
  {
    id: 'refund',
    label: 'Refund $45 on ORD-88421 \u2013 asks for approval',
    prompt: 'Issue a $45.00 refund for order #ORD-88421 and notify the billing channel.'
  },
  {
    id: 'address',
    label: 'Change address for #84920 \u2013 asks for approval',
    prompt: 'Change the delivery address for order #84920 to 742 Evergreen Terrace, Portland, OR 97201'
  },
  { id: 'lookup', label: 'Look up order #84920 \u2013 runs without approval', prompt: 'Look up order #84920' }
];

/** The request as the user would say it, shown as their message. */
export const requestText = (prompt) => {
  const chip = EXAMPLES.find((e) => e.prompt === prompt);
  return chip ? chip.label.replace(/ \u2013 .*$/, '') : prompt;
};
