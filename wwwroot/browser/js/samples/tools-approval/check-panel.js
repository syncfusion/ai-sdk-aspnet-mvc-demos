import { Button, createSpinner, showSpinner } from '../../ej2.js';
import { icon } from '../../components/icons.js';
import { createPromptChips } from '../../components/prompt-chips.js';
import { createRunActions } from '../../components/run-actions.js';
import { createElement } from '../../dom.js';
import { writeRoute } from '../../router.js';
import { postJson, streamRun } from '../../sdk/run-stream.js';
import { EXAMPLES, requestText } from './tools-settings.js';

const NOT_DONE = {
  process_order_refund: 'No refund was issued.',
  update_shipping_address: 'The address was not changed.'
};

const OUTCOME_VIEW = {
  ran: { badge: 'Approved & Executed', tone: 'success', icon: 'check', title: 'Tool executed successfully' },
  declined: { badge: 'Declined', tone: 'error', icon: 'close', title: 'Execution halted' },
  cancelled: { badge: 'Cancelled', tone: 'error', icon: 'stop', title: 'Run stopped' },
  blocked: { badge: 'Blocked by policy', tone: 'error', icon: 'warning', title: 'Not authorized' },
  invalid: { badge: 'Rejected: arguments invalid', tone: 'error', icon: 'warning', title: 'Rejected before the policy check' },
  failed: { badge: 'Tool failed', tone: 'error', icon: 'warning', title: 'The tool reported a failure' }
};

const CHIP_STATE = { approved: 'Approved', declined: 'Declined', cancelled: 'Cancelled' };

/** A Syncfusion Button on an element whose icon and label are already in place. */
const syncButton = (b, cssClass = '') => {
  new Button({ cssClass }).appendTo(b);
  return b;
};

const pretty = (text) => {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
};

/**
 * Prompt chips, approval card and result of the Tool calling sample. The run happens on the server (`ToolsApprovalModule`);
 * this panel renders its NDJSON events and posts the person's choice to `/decide`. Built with `textContent` only.
 */
export function createCheckPanel(deps) {
  const root = createElement('div', { className: 'ta' });
  const live = createElement('p', { className: 'wf-sr-only', attrs: { role: 'status', 'aria-live': 'polite' } });
  const announce = (text) => {
    live.textContent = text;
  };

  /* ---- Prompt chips: the only way to start a check. Stop shows only while one is running. ---- */
  const chips = createPromptChips({
    label: 'Example prompts',
    chips: EXAMPLES,
    className: 'ta-chips',
    onSelect: (chip) => start(chip.prompt)
  });
  const { element: actions, stop: runButton, again, clear } = createRunActions('ta');
  const head = createElement('div', { className: 'ta-prompt' });
  const headRow = createElement('div', { className: 'ta-prompt__head' });
  headRow.append(createElement('p', { className: 'ta-label', text: 'Select a request' }), actions);
  head.append(headRow, chips.element);

  /* ---- The conversation: the request on the right, the assistant on the left ---- */
  const thread = createElement('div', { className: 'ta-thread', attrs: { hidden: '', 'aria-label': 'Conversation' } });
  const progress = createElement('p', { className: 'ta-progress', attrs: { hidden: '' } });
  const cardHost = createElement('div', { className: 'ta-card-host' });
  const resultHost = createElement('section', { className: 'ta-result', attrs: { hidden: '', 'aria-label': 'Result' } });
  root.append(live, head, thread);

  let approvalShown = false;
  let ranText = '';
  let lastPrompt = '';
  let controller;
  let answerEl;
  let answer = '';

  /* ---- Approval card: the SDK paused before the handler; Approve and Decline decide ---- */
  const ask = (request, signal) =>
    new Promise((resolve) => {
      cardHost.replaceChildren();
      // The card joins the results where it was asked: what already ran stays above it, what follows goes below.
      resultHost.hidden = false;
      resultHost.append(cardHost);
      answerEl = undefined;
      approvalShown = true;
      const card = createElement('div', { className: 'ta-card', attrs: { 'data-state': 'pending', role: 'group', 'aria-label': `Approval for ${request.toolName}` } });
      const chip = createElement('span', { className: 'ta-chip', text: 'Awaiting approval', attrs: { 'data-state': 'pending' } });
      const title = createElement('h3', { className: 'ta-card__title' });
      title.append('Tool: ', createElement('code', { text: request.toolName }));
      const policy = createElement('p', { className: 'ta-card__policy' });
      policy.append(
        'Permission policy: ',
        createElement('strong', { text: request.policy.label }),
        request.policy.scope ? ` (${request.policy.scope} scope)` : ''
      );
      const lead = createElement('div', { className: 'ta-card__lead' });
      const iconHost = createElement('span', { className: 'ta-card__icon' });
      iconHost.append(icon('warning', 22));
      const heading = createElement('div');
      heading.append(title, policy);
      lead.append(iconHost, heading);
      const top = createElement('div', { className: 'ta-card__head' });
      top.append(lead, chip);
      const args = createElement('div', { className: 'ta-card__args' });
      args.append(
        createElement('span', { className: 'ta-label', text: 'Arguments' }),
        createElement('pre', { className: 'ta-code', text: JSON.stringify(request.args, null, 2) })
      );
      const approve = createElement('button', { className: 'ta-approve', attrs: { type: 'button' } });
      approve.append(icon('check', 18), createElement('span', { text: 'Approve' }));
      const decline = createElement('button', { className: 'ta-decline', attrs: { type: 'button' } });
      decline.append(icon('close', 18), createElement('span', { text: 'Decline' }));
      syncButton(approve, 'e-primary');
      syncButton(decline, 'e-outline');
      const buttons = createElement('div', { className: 'ta-card__buttons' });
      buttons.append(decline, approve);
      const foot = createElement('div', { className: 'ta-card__foot' });
      foot.append(createElement('span', { className: 'ta-card__note', text: 'SDK paused execution before invoking tool handler.' }), buttons);
      card.append(top, args, foot);
      cardHost.append(card);

      let done = false;
      const settle = (decision) => {
        if (done) return;
        done = true;
        signal.removeEventListener('abort', onAbort);
        card.dataset.state = decision;
        chip.dataset.state = decision;
        chip.textContent = CHIP_STATE[decision];
        approve.disabled = decline.disabled = true;
        foot.hidden = true;
        announce(`${request.toolName}: ${CHIP_STATE[decision]}.`);
        if (decision === 'cancelled')
          showOutcome({ kind: 'cancelled', toolName: request.toolName, text: `Stopped. ${NOT_DONE[request.toolName] ?? 'The tool did not run.'}` });
        resolve(decision);
      };
      const onAbort = () => settle('cancelled');
      signal.addEventListener('abort', onAbort);
      approve.addEventListener('click', () => settle('approved'));
      decline.addEventListener('click', () => settle('declined'));
      approve.focus({ preventScroll: true });
      announce(`Approval needed for ${request.toolName}. ${request.policy.label}.`);
    });

  /* ---- Result ---- */
  const clearResult = () => {
    resultHost.replaceChildren();
    resultHost.hidden = true;
    answerEl = undefined;
    answer = '';
  };
  const addBlock = (node) => {
    resultHost.hidden = false;
    resultHost.insertBefore(node, answerEl ?? null);
    node.scrollIntoView?.({ block: 'nearest' });
  };
  const rerunButton = () => {
    const button = syncButton(createElement('button', { text: 'Run check again', attrs: { type: 'button' } }));
    button.addEventListener('click', () => start(lastPrompt));
    return button;
  };
  const showMessage = (text) => addBlock(createElement('p', { className: 'ta-message', text }));

  const showOutcome = (o) => {
    const view = OUTCOME_VIEW[o.kind];
    // The approval card already shows Approved, Declined or Cancelled: no second card. The result is told in plain text.
    if (approvalShown && (o.kind === 'ran' || o.kind === 'declined' || o.kind === 'cancelled')) {
      if (o.kind === 'ran') ranText = o.text;
      else showMessage(o.text);
      announce(`${view.badge}.`);
      return;
    }
    const block = createElement('div', { className: 'ta-outcome', attrs: { 'data-tone': view.tone } });
    const badge = createElement('span', { className: 'ta-badge', attrs: { 'data-tone': view.tone } });
    badge.append(icon(view.icon, 16), view.badge);
    const outcomeHead = createElement('div', { className: 'ta-outcome__head' });
    outcomeHead.append(badge, createElement('h3', { className: 'ta-outcome__title', text: `${view.title}: ${o.toolName}` }));
    const text = o.kind === 'blocked' ? `Blocked by policy: ${o.text}` : o.kind === 'invalid' ? `Rejected: invalid arguments. ${o.text}` : o.text;
    const body = createElement('p', { className: 'ta-outcome__text' });
    body.append(createElement('code', { text: o.toolName }), ' \u2013 ', text);
    block.append(outcomeHead, body);
    if (o.kind === 'ran') block.append(createElement('pre', { className: 'ta-code', text: pretty(o.text) }));
    else {
      const outcomeActions = createElement('div', { className: 'ta-outcome__actions' });
      if (o.kind === 'blocked') {
        const options = syncButton(createElement('button', { text: 'Open Settings', attrs: { type: 'button' } }));
        options.addEventListener('click', () => writeRoute('tools-approval', 'options'));
        outcomeActions.append(options);
      }
      outcomeActions.append(rerunButton());
      block.append(outcomeActions);
    }
    addBlock(block);
    announce(`${view.badge}. ${o.kind === 'ran' ? 'The tool ran.' : o.text}`);
  };

  const showAnswer = (delta) => {
    if (!answerEl) {
      answerEl = createElement('p', { className: 'ta-answer' });
      resultHost.hidden = false;
      resultHost.append(answerEl);
    }
    answer += delta;
    answerEl.textContent += delta;
  };

  const showFailure = (message) => {
    const block = createElement('div', { className: 'ta-outcome', attrs: { 'data-tone': 'error', role: 'alert' } });
    const badge = createElement('span', { className: 'ta-badge', attrs: { 'data-tone': 'error' } });
    badge.append(icon('warning', 16), 'Run failed');
    block.append(badge, createElement('p', { className: 'ta-outcome__text', text: message }));
    const failureActions = createElement('div', { className: 'ta-outcome__actions' });
    if (/Connect an AI provider|Authentication failed/i.test(message)) {
      const connect = syncButton(createElement('button', { text: 'Connect AI provider', attrs: { type: 'button' } }));
      connect.addEventListener('click', deps.openSettings);
      failureActions.append(connect);
    }
    failureActions.append(rerunButton());
    block.append(failureActions);
    addBlock(block);
  };

  /* ---- Run control ---- */
  const setRunning = (running) => {
    runButton.setAttribute('aria-busy', String(running));
    runButton.hidden = !running;
    chips.setEnabled(!running);
    again.hidden = running || !lastPrompt;
    clear.hidden = running || !lastPrompt;
    progress.hidden = !running;
    if (!running) progress.textContent = '';
  };
  const setProgress = (text) => {
    const spinner = createElement('span', { className: 'ta-spinner', attrs: { 'aria-hidden': 'true' } });
    progress.replaceChildren(spinner, text);
    createSpinner({ target: spinner, width: 16 });
    showSpinner(spinner);
    announce(text);
  };

  function start(text) {
    if (controller || !text) return;
    lastPrompt = text;
    const run = (controller = new AbortController());
    cardHost.replaceChildren();
    clearResult();
    approvalShown = false;
    ranText = '';
    const user = createElement('div', { className: 'ta-user' });
    user.append(createElement('p', { className: 'ta-user__text', text: requestText(text) }));
    const assistant = createElement('div', { className: 'ta-assistant' });
    assistant.append(progress, cardHost, resultHost);
    thread.replaceChildren(user, assistant);
    thread.hidden = false;
    chips.select(EXAMPLES.find((e) => e.prompt === text)?.id);
    setRunning(true);

    const settings = deps.settings();
    let failure = '';
    let reported = 0;
    streamRun(
      'tools-approval',
      'run',
      { prompt: text, temperature: settings.temperature, maxOutputTokens: settings.maxOutputTokens },
      async (event) => {
        if (run.signal.aborted) return;
        if (event.type === 'status') setProgress(event.text);
        else if (event.type === 'text') showAnswer(event.text);
        else if (event.type === 'outcome') {
          reported += 1;
          showOutcome(event);
        } else if (event.type === 'approval') {
          const decision = await ask({ toolName: event.toolName, policy: event.policy, args: event.input }, run.signal);
          if (decision === 'cancelled') return;
          try {
            await postJson('/api/run/tools-approval/decide', { runId: event.runId, toolCallId: event.toolCallId, decision });
          } catch (error) {
            failure = error instanceof Error ? error.message : 'The decision could not be sent.';
            run.abort();
          }
        } else if (event.type === 'done' && event.status === 'failed') failure = event.message ?? 'The request failed. Please try again.';
      },
      run.signal
    )
      .catch((error) => {
        if (!run.signal.aborted) failure = error instanceof Error && error.message ? error.message : 'The request failed. Please try again.';
      })
      .then(() => {
        // Stop while a card is open: the card shows Cancelled and the result says nothing was changed.
        if (failure) showFailure(failure);
        else if (run.signal.aborted) {
          if (!reported && !approvalShown) announce('Run stopped.');
        }
        else if (ranText && !answer) showMessage(ranText);
      })
      .finally(() => {
        controller = undefined;
        setRunning(false);
      });
  }

  const stop = () => controller?.abort();
  runButton.addEventListener('click', stop);
  again.addEventListener('click', () => start(lastPrompt));
  clear.addEventListener('click', () => {
    if (controller) return;
    thread.replaceChildren();
    thread.hidden = true;
    lastPrompt = '';
    chips.select(undefined);
    again.hidden = true;
    clear.hidden = true;
    announce('Conversation cleared.');
  });
  setRunning(false);

  return {
    element: root,
    stop,
    destroy: () => {
      stop();
      chips.destroy();
      root.remove();
    }
  };
}
