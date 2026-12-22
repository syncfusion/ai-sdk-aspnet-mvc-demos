import { icon } from '../../components/icons.js';
import { AGENT_LABEL } from './settings.js';
import { h, seconds } from './dom.js';

const STATUS_TEXT = { idle: 'Ready', running: 'Running', awaiting: 'Awaiting approval', completed: 'Completed', failed: 'Failed', stopped: 'Stopped' };
const REPLY_LABEL = { greeting: 'Greeting', thanks: 'Thanks', outOfScope: 'Out of scope', historyReadOnly: 'History is read-only', clarify: 'Needs clarification' };
const STEPS = ['Prompt parsed & routed', 'Tool approved by user', 'Final response generated'];
const STEP_ICON = { pending: 'alert', active: 'warning', completed: 'check', failed: 'close', skipped: 'check' };

/**
 * Execution summary: status, duration (the time spent on a review card is the customer's and is left out), tool counts, tokens,
 * and the three steps of a run. EJ2 35.2.15 has no AgentActivity primitive, so the steps are drawn as a plain list that uses
 * the same class names the shell styles for it.
 */
export function createSummary(opts = {}) {
  const root = h('section', 'wf-summary', null, { 'aria-label': 'Execution summary' });
  root.append(h('h2', 'wf-summary__title', 'Execution summary'));
  const chip = h('span', 'wf-chip');
  const duration = h('span', 'wf-summary__value');
  const tools = h('span', 'wf-summary__value');
  const tokens = h('span', 'wf-summary__value');
  const rows = h('dl', 'wf-summary__rows');
  const row = (label, value) => {
    const dd = h('dd');
    dd.append(value);
    rows.append(h('dt', '', label), dd);
  };
  const statusValue = h('span', 'wf-summary__value');
  statusValue.append(chip);
  row('Status', statusValue);
  row('Duration', duration);
  row('Tool calls', tools);
  row('Tokens', tokens);
  const live = h('p', 'wf-sr-only', null, { 'aria-live': 'polite' });
  const activityLine = h('p', 'wf-summary__activity');
  const stepsHost = h('div', 'wf-steps');
  const card = h('div', 'e-agentactivity-card');
  const list = h('ol', 'e-agentactivity-steps');
  const footer = h('div', 'e-agentactivity-footer');
  const stopButton = h('button', 'e-btn e-outline e-small', 'Stop', { type: 'button' });
  stopButton.addEventListener('click', () => opts.stop?.());
  footer.append(stopButton);
  card.append(activityLine, list, footer);
  stepsHost.append(card);
  root.append(rows, stepsHost, live);

  let status = 'idle';
  let startedAt = 0;
  let endedAt = 0;
  let heldMs = 0;
  let reviewOpenAt = 0;
  let ticker;
  let counts;
  let tokenSum;
  let tokensIn = 0;
  let steps;
  let activity = 'Waiting for a prompt';

  const reset = () => {
    clearInterval(ticker);
    startedAt = endedAt = heldMs = reviewOpenAt = 0;
    counts = { run: 0, approved: 0, declined: 0, expired: 0 };
    tokenSum = undefined;
    tokensIn = 0;
    steps = STEPS.map((label) => ({ label, status: 'pending', detail: '', ms: undefined }));
    activity = 'Waiting for a prompt';
  };
  let stepStart = 0;
  const setStep = (i, state, detail = '') => {
    const ended = state === 'completed' || state === 'failed';
    const ms = ended && startedAt ? Math.max(0, Math.round(performance.now() - (stepStart || startedAt))) : undefined;
    if (ended && startedAt) stepStart = performance.now();
    steps[i] = { ...steps[i], status: state, detail, ms };
    paint();
  };
  const elapsed = () => {
    const now = status === 'running' || status === 'awaiting' ? performance.now() : endedAt;
    const waiting = reviewOpenAt && status === 'awaiting' ? performance.now() - reviewOpenAt : 0;
    return Math.max(0, now - startedAt - heldMs - waiting);
  };
  function paint() {
    chip.textContent = STATUS_TEXT[status];
    chip.dataset.status = status;
    duration.textContent = status === 'idle' ? '—' : seconds(elapsed());
    tools.textContent = status === 'idle' ? '—' : `${counts.run} run · ${counts.approved} approved · ${counts.declined} declined${counts.expired ? ` · ${counts.expired} expired` : ''}`;
    tokens.textContent = tokenSum === undefined ? '—' : `${tokenSum.toLocaleString('en-US')} total (${tokensIn.toLocaleString('en-US')} in · ${(tokenSum - tokensIn).toLocaleString('en-US')} out)`;
    activityLine.textContent = activity;
    stopButton.hidden = !(status === 'running' || status === 'awaiting');
    list.replaceChildren(
      ...steps.map((s) => {
        const li = h('li', 'e-agentactivity-step', null, { 'data-status': s.status });
        const body = h('div', 'e-agentactivity-step-body');
        body.append(h('span', 'e-agentactivity-step-label', s.label));
        if (s.detail) body.append(h('span', '', s.detail));
        if (s.ms !== undefined) body.append(h('span', '', seconds(s.ms)));
        li.append(icon(STEP_ICON[s.status], 24).firstElementChild, body);
        return li;
      })
    );
  }
  const setStatus = (next) => {
    status = next;
    live.textContent = STATUS_TEXT[next];
    paint();
  };
  const addTokens = (i, o) => {
    if (i === null || i === undefined) return;
    tokenSum = (tokenSum ?? 0) + i + (o ?? 0);
    tokensIn += i;
  };
  reset();
  setStatus('idle');
  let sawReview = false;
  return {
    element: root,
    begin() {
      reset();
      sawReview = false;
      stepStart = 0;
      startedAt = performance.now();
      activity = 'Checking your request';
      setStatus('running');
      ticker = setInterval(paint, 200);
    },
    event(e) {
      switch (e.kind) {
        case 'agentStarted':
          activity = `${AGENT_LABEL[e.agent]} agent is working`;
          paint();
          break;
        case 'routed': {
          const d = e.decision;
          activity = 'Routing the request';
          setStep(0, 'completed', d.intents.length ? d.intents.map((a) => AGENT_LABEL[a]).join(' + ') : (REPLY_LABEL[d.reply] ?? 'Routed'));
          addTokens(e.inputTokens, e.outputTokens);
          break;
        }
        case 'update':
          if (e.update.eventKind === 'tool.call') {
            activity = `Calling ${e.update.payload.toolName}`;
            paint();
          }
          if (e.update.eventKind === 'tool.result') {
            counts.run += 1;
            activity = 'Reading the tool result';
            paint();
          }
          break;
        case 'insights':
          addTokens(e.insights.inputTokens, e.insights.outputTokens);
          break;
        case 'reviewOpened':
          sawReview = true;
          reviewOpenAt = performance.now();
          activity = `Waiting for you to review ${e.review.toolName}`;
          setStep(1, 'active', 'Waiting for you');
          setStatus('awaiting');
          break;
        case 'reviewClosed':
          heldMs += reviewOpenAt ? performance.now() - reviewOpenAt : 0;
          reviewOpenAt = 0;
          if (e.outcome === 'approved') {
            counts.approved += 1;
            setStep(1, 'completed', 'Approved');
          } else {
            if (e.outcome === 'expired') counts.expired += 1;
            else counts.declined += 1;
            setStep(1, 'failed', e.outcome === 'expired' ? 'Expired' : 'Declined');
          }
          setStatus('running');
          break;
        default:
      }
    },
    finish(result, answered) {
      clearInterval(ticker);
      activity = result === 'completed' ? 'Done' : result === 'failed' ? 'Stopped by an error' : 'Stopped by you';
      if (reviewOpenAt) heldMs += performance.now() - reviewOpenAt;
      reviewOpenAt = 0;
      endedAt = performance.now();
      if (!sawReview) setStep(1, 'skipped', 'Not needed');
      else if (steps[1].status === 'active') setStep(1, 'failed', 'Stopped');
      setStep(2, result === 'completed' && answered ? 'completed' : result === 'failed' ? 'failed' : result === 'stopped' ? 'skipped' : 'pending', result === 'stopped' ? 'Stopped' : '');
      setStatus(result);
    },
    reset() {
      reset();
      setStatus('idle');
    },
    destroy() {
      clearInterval(ticker);
      root.remove();
    }
  };
}
