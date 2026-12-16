import { Button } from '../../ej2.js';
import { icon } from '../../components/icons.js';
import { createPromptChips } from '../../components/prompt-chips.js';
import { createRunActions } from '../../components/run-actions.js';
import { createElement } from '../../dom.js';
import { onConnectionChange } from '../../sdk/model-mode.js';
import { streamRun } from '../../sdk/run-stream.js';
import { renderAnswer } from './answer-render.js';
import { STARTER_PROMPTS } from './generation-settings.js';
import { estimateTokens, metricsText, tokensPerSecond } from './stream-metrics.js';

const BADGE = {
  idle: { text: '', tone: 'neutral' },
  running: { text: '', tone: 'active' },
  completed: { text: 'Completed', tone: 'success' },
  stopped: { text: 'Stopped', tone: 'warning' },
  failed: { text: 'Failed', tone: 'error' }
};

/** Screen readers hear the stream status at most once a second, not once per chunk. */
const ANNOUNCE_MS = 1000;

/** A Syncfusion Button. The icon and label are built as DOM nodes first; `appendTo` keeps them. */
const syncButton = (b, cssClass = '') => {
  new Button({ cssClass }).appendTo(b);
  return b;
};
const button = (className, label, iconName, cssClass = '') => {
  const b = createElement('button', { className, attrs: { type: 'button' } });
  b.append(icon(iconName, 18), createElement('span', { text: label }));
  return syncButton(b, cssClass);
};

/**
 * The Demo tab of Generation and streaming (no AI Assist View): a status strip, one prompt and one answer, and a row of
 * prompt chips. Choosing a chip streams its prompt at once; each run replaces the previous answer.
 * Stop aborts the fetch; the server sees the closed connection and cancels the run.
 */
export function createStreamPanel(deps) {
  const root = createElement('section', { className: 'gen', attrs: { 'aria-label': 'Streaming demo' } });

  /* ---- Status: result badge and live numbers, shown once a run has started ---- */
  const badge = createElement('span', { className: 'gen-badge' });
  const metrics = createElement('span', { className: 'gen-metrics', attrs: { 'aria-hidden': 'true' } });
  const live = createElement('span', { className: 'wf-sr-only', attrs: { role: 'status', 'aria-live': 'polite' } });
  const status = createElement('div', { className: 'gen-status-row' });
  status.append(badge, metrics, live);

  /* ---- Actions: Stop while running, then Run again, Clear and Copy ---- */
  const { element: actions, stop: stopButton, again: againButton, clear, copy } = createRunActions('gen', { copy: true });

  /* ---- Thread: prompt echo, answer, error ---- */
  const thread = createElement('div', { className: 'gen-thread' });

  /* ---- Prompt chips: the only way to start a run ---- */
  const chips = createPromptChips({
    label: 'Example prompts',
    chips: STARTER_PROMPTS,
    className: 'gen-chips',
    onSelect: (chip) => void stream(chip.prompt)
  });
  const composer = createElement('div', { className: 'gen-composer' });
  const composerHead = createElement('div', { className: 'gen-composer__head' });
  composerHead.append(createElement('p', { className: 'gen-composer__label', text: 'Select a request' }), actions);
  composer.append(composerHead, chips.element, status);

  // The prompts come first: they are the one obvious action, so they sit above the conversation.
  root.append(composer, thread);

  /* ---- State ---- */
  let state = 'idle';
  let controller;
  let lastPrompt = '';
  let runBuffered = false;
  let chunks = 0;
  let chars = 0;
  let started = 0;
  let answerText = '';
  let metricsLine = '';
  let announceAt = 0;
  let announceTimer;
  let ticker;
  let destroyed = false;
  let answerCard;
  let answerLabel;
  let answerBody;

  const isRunning = () => state === 'running';
  /** The selected response mode; a run in progress keeps the mode it started with. */
  const isBuffered = () => (isRunning() ? runBuffered : deps.settings().mode === 'buffered');

  /* ---- Announcements ---- */
  const announceNow = (text) => {
    if (announceTimer) clearTimeout(announceTimer);
    announceTimer = undefined;
    announceAt = Date.now();
    live.textContent = text;
  };
  const announce = (text) => {
    const wait = announceAt + ANNOUNCE_MS - Date.now();
    if (wait <= 0) return announceNow(text);
    if (announceTimer) clearTimeout(announceTimer);
    announceTimer = setTimeout(() => announceNow(text), wait);
  };

  /* ---- Strip ---- */
  const modeText = () => `${isBuffered() ? 'Buffered' : 'Streaming'} mode active`;
  const statusText = () => {
    switch (state) {
      case 'idle':
        return modeText();
      case 'running':
        return isBuffered() ? 'Buffered: waiting for the full answer' : `Streaming active \u00b7 ${metricsLine}`;
      case 'stopped':
        return `Stopped${metricsLine ? ` ${metricsLine}` : ''}`;
      default:
        return `${BADGE[state].text}${metricsLine ? ` \u00b7 ${metricsLine}` : ''}`;
    }
  };

  const paintStrip = () => {
    const b = BADGE[state];
    badge.textContent = b.text;
    badge.hidden = state === 'idle' || state === 'running';
    badge.dataset.tone = b.tone;
    badge.dataset.state = state;
    metrics.textContent =
      state === 'idle' ? '' : state === 'running' && isBuffered() ? 'Waiting for the full answer' : metricsLine;
    status.hidden = state === 'idle';
    stopButton.hidden = !isRunning();
    againButton.hidden = state === 'idle' || isRunning();
    againButton.disabled = !lastPrompt;
    clear.hidden = state === 'idle' || isRunning();
    copy.hidden = state === 'idle' || isRunning();
    copy.disabled = !answerText;
    chips.setEnabled(!isRunning());
    root.dataset.state = state;
  };

  const setState = (next) => {
    const hadFocus = document.activeElement === stopButton;
    state = next;
    paintStrip();
    if (hadFocus && !isRunning() && !againButton.disabled) againButton.focus();
    if (isRunning()) {
      ticker ??= setInterval(() => announce(statusText()), ANNOUNCE_MS);
    } else if (ticker) {
      clearInterval(ticker);
      ticker = undefined;
    }
    announceNow(statusText());
  };

  /* ---- Thread ---- */
  const startThread = (prompt) => {
    const userBubble = createElement('div', { className: 'gen-user' });
    userBubble.append(createElement('p', { className: 'gen-user__text', text: prompt }));
    answerCard = createElement('div', { className: 'gen-assistant', attrs: { 'aria-busy': 'true' } });
    answerLabel = createElement('div', { className: 'gen-assistant__label' });
    answerBody = createElement('div', { className: 'gen-answer' });
    answerCard.append(answerLabel, answerBody);
    thread.replaceChildren(userBubble, answerCard);
    paintLabel();
    showThinking();
  };

  const paintLabel = () => {
    if (!answerLabel) return;
    // Only the chunk count, and it stays after the stream ends; a buffered answer has no chunks to count.
    const show = !isBuffered() && chunks > 0;
    answerLabel.hidden = !show;
    answerLabel.replaceChildren(...(show ? [createElement('span', { text: `Chunks: ${chunks}` })] : []));
  };

  /** Typing dots while a streamed run waits for its first piece; skeleton lines while a buffered run waits for the whole answer. */
  const showThinking = () => {
    if (!answerBody) return;
    if (isBuffered()) {
      const lines = createElement('div', { className: 'gen-skeleton', attrs: { 'aria-hidden': 'true' } });
      lines.append(
        ...[92, 100, 64].map((w) => {
          const l = createElement('span', { className: 'gen-skeleton__line' });
          l.style.width = `${w}%`;
          return l;
        })
      );
      answerBody.replaceChildren(lines);
    } else {
      const dots = createElement('span', { className: 'gen-typing', attrs: { 'aria-hidden': 'true' } });
      dots.append(createElement('span'), createElement('span'), createElement('span'));
      answerBody.replaceChildren(dots);
    }
  };

  const paintAnswer = (withCaret) => {
    if (!answerBody) return;
    const stick = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 48;
    renderAnswer(answerBody, answerText);
    if (withCaret) {
      const caret = createElement('span', { className: 'gen-caret', attrs: { 'aria-hidden': 'true' } });
      (answerBody.lastElementChild?.matches('p, li, pre') ? answerBody.lastElementChild : answerBody).append(caret);
    }
    if (stick) thread.scrollTop = thread.scrollHeight;
  };

  const showError = (message) => {
    const card = createElement('div', { className: 'gen-error', attrs: { role: 'alert' } });
    const head = createElement('div', { className: 'gen-error__head' });
    head.append(icon('error', 18), createElement('span', { text: message.replace(/^\u26a0\s*/, '') }));
    const errorActions = createElement('div', { className: 'gen-error__actions' });
    const retry = button('gen-btn', 'Retry', 'refresh', 'e-primary');
    retry.addEventListener('click', () => void stream(lastPrompt));
    errorActions.append(retry);
    if (/Authentication failed|currently unavailable|Connect an AI provider/i.test(message)) {
      const connect = syncButton(
        createElement('button', { className: 'gen-btn', text: 'Connect AI provider', attrs: { type: 'button' } })
      );
      connect.addEventListener('click', deps.openSettings);
      errorActions.append(connect);
    }
    card.append(head, errorActions);
    answerCard?.append(card);
    answerCard?.classList.add('is-error');
    if (!answerText && answerBody) answerBody.replaceChildren();
  };

  /* ---- Run ---- */
  async function stream(prompt) {
    const text = prompt.trim();
    if (isRunning() || !text) return;
    const run = new AbortController();
    controller = run;
    lastPrompt = text;
    const settings = deps.settings();
    runBuffered = settings.mode === 'buffered';
    answerText = '';
    metricsLine = '';
    chunks = 0;
    chars = 0;
    started = performance.now();
    startThread(text);
    chips.select(STARTER_PROMPTS.find((c) => c.prompt === text)?.id);
    setState('running');
    if (!isBuffered()) {
      metricsLine = '0 tokens/sec \u00b7 \u22480 tokens';
      paintStrip();
    }

    let ended = 'completed';
    let failure = '';
    try {
      let done;
      await streamRun(
        'generation',
        'stream',
        {
          prompt: text,
          mode: settings.mode,
          temperature: settings.temperature,
          maxOutputTokens: settings.maxOutputTokens
        },
        (event) => {
          if (event.type === 'text') {
            if (run.signal.aborted || destroyed) return;
            chunks += 1;
            chars += event.text.length;
            answerText += event.text;
            const tokens = estimateTokens(chars);
            metricsLine = `${tokensPerSecond(tokens, performance.now() - started)} tokens/sec \u00b7 \u2248${tokens} tokens`;
            paintAnswer(true);
            paintLabel();
            metrics.textContent = metricsLine;
          } else if (event.type === 'done') done = event;
        },
        run.signal
      );
      if (destroyed) return;
      if (run.signal.aborted || done?.status === 'cancelled') {
        ended = 'stopped';
        metricsLine = isBuffered() ? '' : `after chunk ${chunks}`;
      } else if (done?.status === 'completed') {
        if (isBuffered()) answerText = done.text ?? '';
        metricsLine = metricsText(done);
      } else {
        ended = 'failed';
        failure = done?.message ?? 'The request failed. Please try again.';
        metricsLine = '';
      }
    } catch (error) {
      if (destroyed) return;
      ended = run.signal.aborted ? 'stopped' : 'failed';
      if (ended === 'failed') failure = error instanceof Error && error.message ? error.message : 'The request failed. Please try again.';
      else metricsLine = isBuffered() ? '' : `after chunk ${chunks}`;
    } finally {
      if (controller === run) controller = undefined;
    }
    if (destroyed) return;
    if (failure) showError(failure);
    answerCard?.removeAttribute('aria-busy');
    if (answerText) paintAnswer(false);
    else if (ended === 'stopped')
      answerBody?.replaceChildren(
        createElement('p', { className: 'gen-answer__empty', text: 'Stopped before any text arrived.' })
      );
    setState(ended);
    paintLabel();
  }

  /* ---- Events ---- */
  const stop = () => controller?.abort();
  stopButton.addEventListener('click', stop);
  againButton.addEventListener('click', () => void stream(lastPrompt));
  clear.addEventListener('click', () => {
    if (isRunning()) return;
    answerText = '';
    metricsLine = '';
    chunks = 0;
    thread.replaceChildren();
    answerCard = answerLabel = answerBody = undefined;
    chips.select(undefined);
    state = 'idle';
    paintStrip();
    announceNow('Conversation cleared.');
  });
  copy.addEventListener('click', () => {
    if (!answerText) return;
    void navigator.clipboard?.writeText(answerText).then(() => announceNow('Response copied.'));
  });
  // Escape stops a run in progress.
  root.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && isRunning()) stop();
  });

  // A new provider (or Disconnect) changes the model behind the run: end the run; the next one uses the new one.
  const unsubscribe = onConnectionChange(() => {
    if (isRunning()) stop();
    paintStrip();
  });

  paintStrip();

  return {
    element: root,
    refresh: paintStrip,
    destroy: () => {
      destroyed = true;
      controller?.abort();
      unsubscribe();
      chips.destroy();
      if (ticker) clearInterval(ticker);
      if (announceTimer) clearTimeout(announceTimer);
      root.remove();
    }
  };
}
