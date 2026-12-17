import { AIAssistView } from '../ej2.js';
import { createElement } from '../dom.js';
import { onThemeChange, resolvedTheme } from '../theme.js';

const schemeOf = () => (resolvedTheme() === 'dark' ? 'Dark' : 'Light');

export const MAX_PROMPT_CHARS = 4000;

/** Guards shared by every sample: empty, oversized and overlapping prompts get a readable message instead of a broken run. */
export function checkPrompt(prompt, busy) {
  if (!prompt || !prompt.trim()) return 'Enter a prompt first. An empty request was not sent.';
  if (prompt.length > MAX_PROMPT_CHARS)
    return `The prompt is ${prompt.length} characters; the limit is ${MAX_PROMPT_CHARS}. Shorten it and send again.`;
  if (busy) return 'A response is still being generated. Wait for it to finish or press Stop, then send again.';
  return undefined;
}

/**
 * Keeps the thumbs buttons in step with the reaction state. While the thumbs-down feedback form is open the component has
 * not stored the rating yet, so the button would look unselected; this marks it selected and clears thumbs-up.
 */
export function syncReactionState(root) {
  root.querySelectorAll('.e-assist-message[data-role="assistant"]').forEach((message) => {
    const up = message.querySelector('[data-assist-action="feedback-positive"]');
    const down = message.querySelector('[data-assist-action="feedback-negative"]');
    if (!up || !down) return;
    const formOpen = !!message.querySelector('.e-assist-feedback');
    const downOn = formOpen || down.getAttribute('aria-pressed') === 'true';
    const upOn = !downOn && up.getAttribute('aria-pressed') === 'true';
    if (down.getAttribute('aria-pressed') !== String(downOn)) down.setAttribute('aria-pressed', String(downOn));
    if (up.getAttribute('aria-pressed') !== String(upOn)) up.setAttribute('aria-pressed', String(upOn));
    down.classList.toggle('is-reaction-selected', downOn);
    up.classList.toggle('is-reaction-selected', upOn);
  });
}

/**
 * Mounts one native AIAssistView inside `host`; the sample's `respond(args)` decides every reply through `args.responseWriter`.
 * options: `{ placeholder, suggestions, suggestionsHeader, respond(args), onMount(view), onStop(messageId), componentOptions }`.
 */
export function createChatView(host, options) {
  const frame = createElement('div', { className: 'sample-chat-frame' });
  const container = createElement('div', { className: 'sample-chat' });
  frame.append(container);
  host.append(frame);

  let inFlight = false;
  const assistView = new AIAssistView({
    layout: 'Embedded',
    colorScheme: schemeOf(),
    showHeader: false,
    showConversationHistory: false,
    showClearButton: false,
    showDisclaimer: false,
    prompts: [],
    promptPlaceholder: options.placeholder ?? '',
    promptSuggestions: options.suggestions ? options.suggestions.map((s) => (typeof s === 'string' ? s : { label: s.label, prompt: s.prompt })) : [],
    promptSuggestionsHeader: options.suggestionsHeader ?? '',
    ...options.componentOptions,
    attachmentSettings: { allowedFileTypes: '.csv,.txt,.md,.json' },
    stopRespondingClick: (args) => options.onStop?.(args.messageId),
    promptRequest: (args) => {
      const problem = checkPrompt(args.prompt, inFlight);
      if (problem) {
        args.responseWriter?.failResponse(problem);
        return;
      }
      inFlight = true;
      Promise.resolve(options.respond(args))
        .catch((error) => args.responseWriter?.failResponse(error instanceof Error ? error.message : String(error)))
        .finally(() => {
          inFlight = false;
        });
    }
  });
  assistView.appendTo(container);
  const observer = new MutationObserver(() => syncReactionState(container));
  observer.observe(container, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-pressed'] });
  // The component reads its colour scheme from this property, not from the page's theme class, so follow the theme.
  const offTheme = onThemeChange(() => {
    assistView.colorScheme = schemeOf();
  });
  options.onMount?.(assistView);

  let mounted = true;
  return {
    assistView,
    element: frame,
    destroy: () => {
      if (mounted) {
        mounted = false;
        observer.disconnect();
        offTheme();
        assistView.destroy();
      }
      frame.remove();
    }
  };
}
