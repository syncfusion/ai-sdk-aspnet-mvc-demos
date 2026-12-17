import { Button } from '../../ej2.js';
import { createChatView } from '../../chat/chat-view.js';
import { icon } from '../../components/icons.js';
import { visitorHeaders } from '../../sdk/model-mode.js';
import { postJson, streamRun } from '../../sdk/run-stream.js';
import { createDiagnostics } from './diagnostics.js';
import { h } from './dom.js';
import { buildResultCard } from './result-cards.js';
import { createReviewCard } from './review-card.js';
import { AGENT_LABEL, EXAMPLES, runBody } from './settings.js';
import { createSummary } from './summary.js';
import { createTimeline } from './timeline.js';

const API = '/api/run/ai-workflow';
const MAX_PROMPT_CHARS = 1000;
const FIRST_NAME = 'Alex';
const DISCLAIMER = 'Transfers are recorded in this sample app. No money leaves it.';
const OPEN_REVIEW_TEXT = 'Please confirm or cancel the open request first.';

/** The tool result envelope without its wrapper: readable data in the tool row, not an escaped string. */
function parseData(text) {
  try {
    const envelope = JSON.parse(text);
    return envelope?.data ?? envelope;
  } catch {
    return text;
  }
}

/**
 * The banking assistant page: the native EJ2 AI AssistView with the review and result cards in its response on the left;
 * execution summary and diagnostics on the right; the run timeline in its own tab. The server runs everything
 * (`AiWorkflowModule`); this page writes its NDJSON events into the AssistView response (`responseWriter`) and posts the
 * person's answer to a review card to `/decide`.
 */
export function createWorkflow(deps) {
  // A new visit starts the bank from the seed; `ready` is when it has, so the App tab reads the new bank.
  const ready = postJson(`${API}/reset`, { fresh: true }).catch(() => undefined);

  const summary = createSummary({ stop: () => stop() });
  const timeline = createTimeline();
  const diagnostics = createDiagnostics(async () => (await fetch(`${API}/audit`, { headers: await visitorHeaders() })).json());

  const root = h('div', 'wf');
  const main = h('div', 'wf-main');
  const aside = h('div', 'wf-aside');
  const live = h('p', 'wf-sr-only', null, { role: 'status', 'aria-live': 'polite' });

  // New chat sits on the title row of the chat header: title on the left, the button on the right.
  const newChat = h('button', 'wf-example__new', null, { type: 'button' });
  newChat.append(icon('refresh', 18), h('span', '', 'New chat'));
  new Button({ cssClass: 'e-outline' }).appendTo(newChat);

  const chat = h('div', 'wf-chat wfx-chat');
  const header = h('div', 'wfx-header');
  header.append(h('span', 'wfx-title', 'Banking assistant'), newChat);
  chat.append(header);
  const chatHost = h('div', 'wfx-host');
  chat.append(chatHost);

  main.append(chat);
  aside.append(summary.element, diagnostics.element);
  root.append(live, main, aside);

  let controller;
  let view;
  /** Elements the `bank-card` template hands back, by id: a card keeps its state when the AssistView re-renders the thread. */
  let cards = new Map();
  let reviewCards = new Map();
  const openReviews = new Set();
  let nextId = 0;

  const setBusy = (next) => root.classList.toggle('is-busy', next);
  const syncHint = () => {
    if (view && !view.isDestroyed) view.disclaimerContent = openReviews.size ? OPEN_REVIEW_TEXT : DISCLAIMER;
  };

  const noticeElement = (tone, text, withConnect = false) => {
    const n = h('section', `bk-notice is-${tone}`, null, { role: tone === 'error' ? 'alert' : 'note' });
    n.append(h('span', `e-icons ${tone === 'error' ? 'e-warning' : 'e-circle-info'} bk-notice__icon`, null, { 'aria-hidden': 'true' }), h('p', 'bk-notice__text', text));
    if (withConnect) {
      const b = h('button', '', 'Connect AI provider', { type: 'button' });
      new Button({ cssClass: 'e-outline' }).appendTo(b);
      b.addEventListener('click', deps.openSettings);
      n.append(b);
    }
    return n;
  };
  const showCard = (writer, element) => {
    const id = `card-${++nextId}`;
    cards.set(id, element);
    void writer.showUi({ type: 'bank-card', data: { id } }, false);
  };

  async function respond(args) {
    const writer = args.responseWriter;
    if (!writer) return;
    const text = (args.prompt ?? '').trim();
    if (text.length > MAX_PROMPT_CHARS) {
      showCard(writer, noticeElement('refusal', `That message is ${text.length} characters; the limit is ${MAX_PROMPT_CHARS}. Shorten it and send again.`));
      writer.completeResponse({});
      return;
    }
    let answered = false;
    let failure;
    let agentRow;
    let agentLabel = '';
    let fallbackText = '';
    const toolStarted = new Map();
    controller = new AbortController();
    const { signal } = controller;
    setBusy(true);
    summary.begin();
    timeline.begin();
    try {
      await streamRun(
        'ai-workflow',
        'run',
        runBody(text, deps.settings()),
        (e) => {
          summary.event(e);
          timeline.event(e);
          diagnostics.event(e);
          switch (e.kind) {
            case 'update': {
              const { eventKind, payload } = e.update;
              if (eventKind === 'text.delta') {
                writer.appendResponseText(payload.text);
                answered = true;
              } else if (eventKind === 'tool.call') {
                toolStarted.set(payload.toolCallId, Date.now());
                void writer.addToolCall({ toolCallId: payload.toolCallId, server: agentLabel, tool: payload.toolName, args: payload.input }, false);
              } else if (eventKind === 'tool.result') {
                const durationMs = Date.now() - (toolStarted.get(payload.toolCallId) ?? Date.now());
                writer.updateToolCall(
                  payload.toolCallId,
                  payload.failed ? { status: 'error', error: String(payload.text ?? ''), durationMs } : { status: 'complete', result: parseData(payload.text), durationMs }
                );
              } else if (eventKind === 'run.completed' && !answered && fallbackText) {
                // A run whose only change was refused or cancelled ends without a model reply: say why.
                writer.appendResponseText(fallbackText);
                answered = true;
              }
              break;
            }
            case 'agentStarted':
              answered = false;
              fallbackText = '';
              agentLabel = AGENT_LABEL[e.agent] ?? e.agent;
              agentRow = `agent-${++nextId}`;
              void writer.addToolCall({ toolCallId: agentRow, server: 'Specialist', tool: agentLabel }, false);
              break;
            case 'card': {
              const card = buildResultCard(e.type, e.data);
              if (card) showCard(writer, card);
              break;
            }
            case 'reviewOpened': {
              const review = e.review;
              const card = createReviewCard(review, (decision) => {
                void postJson(`${API}/decide`, { toolCallId: review.toolCallId, ...decision }).catch(() => card.close('declined'));
              });
              reviewCards.set(review.toolCallId, card);
              openReviews.add(review.toolCallId);
              showCard(writer, card.element);
              syncHint();
              break;
            }
            case 'reviewClosed':
              reviewCards.get(e.toolCallId)?.close(e.outcome);
              openReviews.delete(e.toolCallId);
              if (e.outcome !== 'approved') fallbackText = e.outcome === 'expired' ? 'This request expired. Nothing was changed.' : 'Cancelled. Nothing was changed.';
              deps.onBankChange?.();
              syncHint();
              break;
            case 'precheckDenied':
              fallbackText = e.message;
              break;
            case 'fixedReply':
              writer.appendResponseText(e.text);
              answered = true;
              break;
            case 'refusal':
              showCard(writer, noticeElement('refusal', e.text));
              answered = true;
              break;
            case 'routerFailed':
            case 'runFailed':
              failure = e.failure;
              break;
            case 'insights': {
              diagnostics.add(e.insights);
              if (agentRow) {
                const i = e.insights;
                writer.updateToolCall(agentRow, {
                  status: 'complete',
                  durationMs: Math.round(i.durationMs),
                  result: {
                    tools: i.toolNames,
                    tokens: i.inputTokens == null ? undefined : `${i.inputTokens} in / ${i.outputTokens ?? 0} out`,
                    cost: i.costUsd == null ? undefined : `$${i.costUsd.toFixed(4)}`,
                    model: i.modelDescription,
                    approval: i.usedApproval || undefined,
                    guardrails: i.guardrailFindings?.length ? i.guardrailFindings : 'no findings'
                  }
                });
                agentRow = undefined;
              }
              break;
            }
            default:
          }
        },
        signal
      );
    } catch (error) {
      if (!signal.aborted) failure = { text: error instanceof Error ? error.message : String(error), openSettings: error?.status === 409 };
    }
    const stopped = signal.aborted;
    deps.onBankChange?.();
    if (agentRow) writer.updateToolCall(agentRow, { status: failure ? 'error' : 'cancelled', error: failure?.text });
    if (stopped) reviewCards.forEach((c) => c.close('declined'));
    openReviews.clear();
    const result = stopped ? 'stopped' : failure ? 'failed' : 'completed';
    summary.finish(result, answered);
    timeline.finish(result);
    setBusy(false);
    controller = undefined;
    syncHint();
    live.textContent = `Run ${result}`;
    if (failure && !stopped) {
      if (failure.openSettings) showCard(writer, noticeElement('error', failure.text, true));
      writer.failResponse(failure.text);
      return;
    }
    writer.completeResponse({});
  }

  const mounted = createChatView(chatHost, {
    placeholder: 'Ask a follow-up or run a new workflow…',
    respond,
    onStop: () => stop(),
    onMount: (v) => {
      view = v;
    },
    componentOptions: {
      promptSuggestions: [...EXAMPLES],
      promptSuggestionsHeader: '',
      conversationStorage: 'Memory',
      allowConversationBranching: false,
      bannerTemplate: `<div class="bk-banner"><h2>Hi ${FIRST_NAME}, what would you like to do?</h2><p>Check your balance, review spending, send money or manage contacts.</p></div>`,
      showResponseMetrics: false,
      showDisclaimer: true,
      disclaimerContent: DISCLAIMER,
      enableAttachments: false,
      speechToTextSettings: { enable: false },
      // The component copies what a template returns, and a copy has lost its listeners. The template returns an empty slot;
      // `fillSlots` moves the live card into it, and again after every re-render of the thread.
      uiTemplates: { 'bank-card': (ctx) => [h('div', 'wfx-slot', null, { 'data-card': ctx.data.id })] }
    }
  });
  const fillSlots = () => {
    chatHost.querySelectorAll('.wfx-slot[data-card]').forEach((slot) => {
      const card = cards.get(slot.dataset.card);
      if (card && card.parentElement !== slot) slot.replaceChildren(card);
    });
  };
  const slotObserver = new MutationObserver(fillSlots);
  slotObserver.observe(chatHost, { childList: true, subtree: true });

  function stop() {
    controller?.abort();
  }

  const reset = async () => {
    stop();
    cards = new Map();
    reviewCards.forEach((c) => c.destroy());
    reviewCards = new Map();
    openReviews.clear();
    summary.reset();
    timeline.reset();
    if (view && !view.isDestroyed) view.createConversation();
    syncHint();
    await postJson(`${API}/reset`, {}).catch(() => undefined);
    diagnostics.refresh();
  };
  newChat.addEventListener('click', () => void reset());

  return {
    element: root,
    ready,
    timeline,
    stop,
    destroy() {
      stop();
      reviewCards.forEach((c) => c.destroy());
      slotObserver.disconnect();
      mounted.destroy();
      summary.destroy();
      timeline.destroy();
      diagnostics.destroy();
      root.remove();
    }
  };
}
