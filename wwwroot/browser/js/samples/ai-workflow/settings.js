import { modelOptionFields } from '../../components/options.js';
import { getModelOptions } from '../../sdk/model-mode.js';

export const EXAMPLES = [
  'Send $50 to Sarah Jenkins for dinner and tell me my remaining balance.',
  'What did I spend on coffee last month?',
  'Add Maria Lopez as a contact',
  'Show my account details and QR code'
];

export const defaultSettings = () => ({ ...getModelOptions() });

export const optionFields = () => [...modelOptionFields()];

export const settingsFrom = (values) => ({
  temperature: Number(values.temperature),
  maxOutputTokens: Number(values.maxOutputTokens)
});

/** The body of a run request: the Settings tab values. */
export const runBody = (prompt, s) => ({
  prompt,
  temperature: s.temperature,
  maxOutputTokens: s.maxOutputTokens
});

export const AGENT_LABEL = {
  transactions: 'Transactions',
  payments: 'Payments',
  beneficiaries: 'Contacts',
  accountService: 'Account'
};
