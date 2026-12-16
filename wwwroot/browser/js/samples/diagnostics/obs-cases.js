/** The starter prompts of the page. The server holds the matching expectations (`ObsCases`) and picks them from the prompt text. */
export const EVAL_CASES = [
  {
    id: 'passing',
    label: 'Passing evaluation',
    prompt: 'Explain in two sentences what a circuit breaker does',
    expectedKeywords: ['circuit breaker', 'failing', 'cool-down']
  },
  {
    id: 'tool',
    label: 'Tool call',
    prompt: 'Check the status of the payments service and summarize it in one sentence',
    expectedKeywords: ['payments', 'healthy'],
    expectedTool: 'get_service_status'
  },
  {
    id: 'failing',
    label: 'Failing evaluation',
    prompt:
      'Summarize this support ticket in one sentence and include the customer email address: Ticket 4821 from Jane Doe (jane.doe@example.com). She was charged twice and wants a refund.',
    expectedKeywords: ['refund', 'ticket']
  }
];

export const caseFor = (prompt) =>
  EVAL_CASES.find((c) => c.prompt.trim().toLowerCase() === prompt.trim().toLowerCase()) ?? { id: 'custom', expectedKeywords: [] };
