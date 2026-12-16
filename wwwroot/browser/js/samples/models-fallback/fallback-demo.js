import { ModelSelectorPrimitive } from '../../ej2.js';
import { openAiSettings } from '../../components/ai-settings.js';
import { icon } from '../../components/icons.js';
import { createElement } from '../../dom.js';
import { getConnection, isOnline, isProxyReachable, onConnectionChange } from '../../sdk/model-mode.js';
import { streamRun } from '../../sdk/run-stream.js';
import {
  FALLBACK_TAG,
  NO_FALLBACK_TEXT,
  PROMPT,
  STOP_EXPLANATION,
  choiceLabel,
  choiceName,
  defaultFallback,
  defaultPrimary,
  modelChoices,
  scenarioTag
} from './fallback-settings.js';

const el = createElement;

function field(id, label, control) {
  const wrap = el('div', { className: 'fb-field' });
  wrap.append(el('label', { className: 'fb-label', text: label, attrs: { for: id } }), control);
  return wrap;
}

/** The ModelSelector primitive as a picker that lists the choices as `Provider (tag)`. `value` is '' when nothing is chosen. */
function modelSelect(id) {
  const holder = el('div', { className: 'fb-select' });
  const host = el('div', { attrs: { id } });
  holder.append(host);
  let listeners = [];
  const picker = new ModelSelectorPrimitive({
    models: [],
    value: '',
    searchable: false,
    groupByProvider: false,
    showProviderFilter: false,
    showDescription: false,
    showMeta: false,
    showCapabilities: false,
    showThinking: false,
    popupWidth: '420px',
    placeholder: 'Choose a model',
    change: (e) => {
      if (e.isInteracted) listeners.forEach((fn) => fn());
    }
  });
  picker.appendTo(host);
  return {
    holder,
    get value() {
      return String(picker.value ?? '');
    },
    set enabled(on) {
      picker.disabled = !on;
    },
    fill(choices, tag, selectedId) {
      picker.models = choices.map((c) => ({ id: c.id, name: choiceLabel(c, tag), provider: c.providerLabel }));
      picker.value = selectedId && choices.some((c) => c.id === selectedId) ? selectedId : (choices[0]?.id ?? '');
    },
    /** Shows one disabled row (for example "No fallback available") instead of the choices. */
    empty(text) {
      picker.models = [{ id: '', name: text, lockedReason: text }];
      picker.value = '';
    },
    describedBy(target) {
      const trigger = host.querySelector('button');
      if (!trigger) return;
      if (target) trigger.setAttribute('aria-describedby', target);
      else trigger.removeAttribute('aria-describedby');
    },
    onChange(handler) {
      listeners = [...listeners, handler];
    },
    destroy: () => picker.destroy()
  };
}

/**
 * The Demo tab of Providers, model switching, and fallback. The page holds the two selects and the result cards; the run
 * itself (router, retry, failover, the simulated outage and the attempt rows read from the run record) happens on the
 * server (`ModelsFallbackModule`) and arrives as NDJSON events.
 */
export function createFallbackDemo(deps) {
  const settings = () => deps.settings();
  let repaintModels = () => undefined;
  let abort;

  const mount = (host) => {
    host.classList.add('fb-host');
    host.closest('.sample-page__content')?.classList.add('is-plain');

    /* ---------- Layout ---------- */
    const layout = el('div', { className: 'fb' });
    const main = el('section', { className: 'fb-card fb-main', attrs: { 'aria-label': 'Provider controls' } });
    const aside = el('aside', { className: 'fb-card fb-outcomes', attrs: { 'aria-labelledby': 'fb-outcomes-title' } });
    const primarySelect = modelSelect('fb-primary');
    const fallbackSelect = modelSelect('fb-fallback');
    const selects = el('div', { className: 'fb-selects' });
    selects.append(
      field('fb-primary', 'Primary provider and model', primarySelect.holder),
      field('fb-fallback', 'Fallback provider and model', fallbackSelect.holder)
    );
    const hint = el('div', { className: 'fb-hint', attrs: { id: 'fb-hint' } });
    hint.hidden = true;
    const settingsButton = el('button', { className: 'e-btn e-flat fb-hint__button', text: 'Connect AI provider', attrs: { type: 'button' } });
    settingsButton.addEventListener('click', () => void openAiSettings());
    const action = el('div', { className: 'fb-action' });
    const prompt = el('p', { className: 'fb-prompt' });
    prompt.append('Request: ', el('q', { text: PROMPT }));
    // One icon-only button: Start, then Stop while the request runs, then Rerun.
    const run = el('button', { className: 'e-btn e-primary run-action run-action--icon fb-run', attrs: { type: 'button' } });
    action.append(prompt, run);
    const response = el('section', { className: 'fb-response', attrs: { 'aria-labelledby': 'fb-response-title' } });
    const responseHead = el('div', { className: 'fb-response__head' });
    const chip = el('span', { className: 'fb-chip' });
    chip.hidden = true;
    responseHead.append(el('h2', { className: 'fb-response__title', id: 'fb-response-title', text: 'Returned response' }), chip);
    const responseBody = el('div', { className: 'fb-response__body', attrs: { 'aria-live': 'polite' } });
    const consent = el('div', { className: 'fb-consent' });
    consent.hidden = true;
    response.append(responseHead, responseBody, consent);
    response.hidden = true;
    main.append(selects, hint, action, response);
    const outcomesTitle = el('h2', { className: 'fb-outcomes__title', id: 'fb-outcomes-title', text: 'Attempt outcomes' });
    const outcomesBody = el('div', { className: 'fb-outcomes__body', attrs: { 'aria-live': 'polite' } });
    aside.append(outcomesTitle, outcomesBody);
    layout.append(main, aside);
    host.append(layout);

    /* ---------- Models ---------- */
    let choices = [];
    let busy = false;
    let ran = false;
    let epoch = 0;
    let stoppedByUser = false;
    let disposed = false;
    let picked = false; // the person chose a primary: keep it when the lists reload
    const primary = () => choices.find((c) => c.id === primarySelect.value);
    const fallback = () => choices.find((c) => c.id === fallbackSelect.value);
    /** The same provider in both selects means there is nothing to switch to: the run uses the primary only. */
    const sameProvider = (p, f) => p.baseId === f.baseId;

    const paintFallback = () => {
      if (choices.length) {
        const keep = choices.some((c) => c.id === fallbackSelect.value) ? fallbackSelect.value : defaultFallback(choices)?.id;
        fallbackSelect.fill(choices, FALLBACK_TAG, keep);
      } else fallbackSelect.empty(NO_FALLBACK_TEXT);
      fallbackSelect.enabled = !(busy || !choices.length);
      hint.hidden = !!choices.length;
      hint.replaceChildren(el('p', { text: 'Connect a provider to test fallback.' }));
      if (isProxyReachable() && !isOnline()) hint.append(settingsButton);
      fallbackSelect.describedBy(choices.length ? null : 'fb-hint');
      paintRun();
    };
    const paintPrimary = () => {
      if (choices.length) {
        const keep = picked && choices.some((c) => c.id === primarySelect.value) ? primarySelect.value : defaultPrimary(choices)?.id;
        primarySelect.fill(choices, scenarioTag(settings().scenario), keep);
      } else primarySelect.empty(NO_FALLBACK_TEXT);
      primarySelect.enabled = !(busy || !choices.length);
      paintFallback();
    };
    repaintModels = paintPrimary;
    const paintRun = () => {
      const label = busy ? 'Stop' : ran ? 'Rerun' : 'Start';
      run.disabled = !busy && (!primary() || !fallback());
      run.setAttribute('aria-busy', String(busy));
      run.setAttribute('aria-label', label);
      run.title = label;
      run.classList.toggle('e-danger', busy);
      run.classList.toggle('e-primary', !busy);
      run.replaceChildren(icon(busy ? 'stop' : ran ? 'refresh' : 'play', 20));
    };
    /** Lists the connected provider and the other providers of the connection dialog, then picks the defaults. */
    const loadModels = () => {
      choices = modelChoices(getConnection());
      paintPrimary();
    };

    /* ---------- Result cards ---------- */
    const showEmpty = () => {
      chip.hidden = true;
      consent.hidden = true;
      response.hidden = true;
      responseBody.replaceChildren();
      outcomesBody.replaceChildren(el('p', { className: 'fb-empty', text: 'Run a test to see model routing results.' }));
    };
    const rowNode = (r) => {
      const li = el('li', { className: `fb-attempt is-${r.tone}` });
      const head = el('div', { className: 'fb-attempt__head' });
      head.append(el('span', { className: 'fb-attempt__name', text: `${r.index}. ${r.name}` }), el('span', { className: 'fb-attempt__status', text: r.status }));
      li.append(head);
      if (r.reason) li.append(el('div', { className: 'fb-attempt__reason', text: `Reason: ${r.reason}` }));
      if (r.detail) li.append(el('div', { className: 'fb-attempt__detail', text: r.detail }));
      return li;
    };
    const showRows = (rows) => {
      const list = el('ol', { className: 'fb-attempts', attrs: { 'aria-label': 'Attempt outcomes' } });
      list.append(...rows.map(rowNode));
      outcomesBody.replaceChildren(list);
    };
    const showProgress = (text) => {
      const line = el('p', { className: 'fb-progress', attrs: { role: 'status' } });
      line.append(el('span', { className: 'fb-spinner', attrs: { 'aria-hidden': 'true' } }), text);
      outcomesBody.replaceChildren(line);
    };

    /* ---------- Run ---------- */
    const toChoice = (c) => ({ id: c.id, baseId: c.baseId, providerLabel: c.providerLabel, modelId: c.modelId, simulate: c.simulate });

    /** One run on the server. Streams the answer into the response card and returns what the run record says. */
    const runOnce = async (p, f, signal, progress) => {
      const s = settings();
      const answer = el('span');
      responseBody.replaceChildren(answer);
      responseBody.className = 'fb-response__body';
      response.hidden = false;
      let done;
      await streamRun(
        'models-fallback',
        'run',
        {
          primary: toChoice(p),
          fallback: f ? toChoice(f) : null,
          mode: s.scenario,
          retry: s.retry,
          backoffMs: s.backoffMs,
          temperature: s.temperature,
          maxOutputTokens: s.maxOutputTokens
        },
        (event) => {
          if (event.type === 'text') answer.append(event.text);
          else if (event.type === 'status') progress(event.text);
          else if (event.type === 'done') done = event;
        },
        signal
      );
      return done ?? { status: 'failed', rows: [], failed: true };
    };
    const showServed = (name) => {
      chip.hidden = false;
      chip.textContent = `Served by ${name}`;
    };
    const showFailure = (message) => {
      chip.hidden = true;
      response.hidden = false;
      const error = el('p', { className: 'fb-error', text: message, attrs: { role: 'alert' } });
      const partial = responseBody.textContent ?? '';
      responseBody.className = 'fb-response__body is-error';
      responseBody.replaceChildren(...(partial ? [el('p', { className: 'fb-partial', text: partial })] : []), error);
    };
    const failureMessage = (done, p, f) => {
      if (done.stop) return STOP_EXPLANATION[done.stop];
      const reason = done.message ? `${done.message} ` : '';
      return `${reason}The request failed on ${f ? `${choiceName(p)} and ${choiceName(f)}` : choiceName(p)}, so there is no answer.`;
    };
    /** The local model failed: ask before the request leaves the device for a cloud provider. */
    const askConsent = (local, cloud) =>
      new Promise((resolve) => {
        consent.hidden = false;
        const allow = el('button', { className: 'e-btn e-primary', text: 'Allow', attrs: { type: 'button' } });
        const cancel = el('button', { className: 'e-btn', text: 'Cancel', attrs: { type: 'button' } });
        const decide = (answer) => {
          consent.hidden = true;
          consent.replaceChildren();
          resolve(answer);
        };
        allow.addEventListener('click', () => decide(true));
        cancel.addEventListener('click', () => decide(false));
        consent.replaceChildren(
          el('p', {
            className: 'fb-consent__text',
            text: `${choiceName(local)} (local) could not answer. Cloud fallback is available but has not been used. Allow sending this request to ${choiceName(cloud)}? Your prompt will leave this device.`
          }),
          el('div', { className: 'fb-consent__actions' })
        );
        consent.lastElementChild?.append(allow, cancel);
        allow.focus();
      });

    const test = async () => {
      const p = primary();
      const f = fallback();
      if (busy || !p || !f) return;
      busy = true;
      stoppedByUser = false;
      const myEpoch = epoch;
      abort = new AbortController();
      const { signal } = abort;
      paintPrimary();
      chip.hidden = true;
      consent.hidden = true;
      response.hidden = true;
      responseBody.replaceChildren();
      showProgress(`Attempting ${choiceName(p)}…`);
      try {
        const first = await runOnce(p, sameProvider(p, f) ? undefined : f, signal, showProgress);
        if (signal.aborted || disposed) return;
        let rows = first.rows ?? [];
        let served = first.served?.name;
        let failedRun = first.failed ?? true;
        let last = first;
        const local = settings().scenario === 'localCloud' && p.simulate && !sameProvider(p, f);
        if (local && failedRun) {
          showRows(rows);
          showFailure(`${choiceName(p)} (local) could not answer.`);
          const allowed = await askConsent(p, f);
          if (signal.aborted || disposed) return;
          if (allowed) {
            showProgress(`Attempting ${choiceName(f)}…`);
            const second = await runOnce(f, undefined, signal, showProgress);
            if (signal.aborted || disposed) return;
            rows = [...rows, ...(second.rows ?? []).map((r, i) => ({ ...r, index: rows.length + i + 1 }))];
            served = second.served?.name;
            failedRun = second.failed ?? true;
            last = second;
          } else {
            rows = [...rows, { index: rows.length + 1, name: choiceName(f), tone: 'skipped', status: 'Not used', detail: 'cloud fallback was not allowed' }];
            showRows(rows);
            showFailure('Cloud fallback was cancelled. The local model is unavailable.');
            return;
          }
        }
        showRows(rows);
        if (!failedRun && served) {
          responseBody.className = 'fb-response__body';
          showServed(served);
        } else showFailure(failureMessage(last, p, local || sameProvider(p, f) ? undefined : f));
      } catch (error) {
        if (signal.aborted || disposed) return;
        showRows([]);
        showFailure(error instanceof Error ? error.message : 'The test could not run.');
      } finally {
        busy = false;
        if (!disposed && myEpoch !== epoch) paintPrimary();
        else if (!disposed) {
          ran = true;
          if (stoppedByUser) {
            response.hidden = true;
            consent.hidden = true;
            outcomesBody.replaceChildren(el('p', { className: 'fb-empty', text: 'Stopped before an answer came back.' }));
          }
          paintPrimary();
          run.focus();
        }
      }
    };

    primarySelect.onChange(() => {
      picked = true;
      paintRun();
    });
    fallbackSelect.onChange(paintRun);
    run.addEventListener('click', () => {
      if (busy) {
        stoppedByUser = true;
        abort?.abort();
      } else void test();
    });
    showEmpty();
    loadModels();
    // The provider changed: stop any run, then reload the model lists and clear the results.
    const unsubscribe = onConnectionChange(() => {
      if (busy) abort?.abort();
      epoch += 1;
      busy = false;
      ran = false;
      picked = false;
      showEmpty();
      loadModels();
    });
    return () => {
      disposed = true;
      abort?.abort();
      unsubscribe();
      repaintModels = () => undefined;
      primarySelect.destroy();
      fallbackSelect.destroy();
      host.classList.remove('fb-host');
      host.closest('.sample-page__content')?.classList.remove('is-plain');
      layout.remove();
    };
  };

  return { mount, repaint: () => repaintModels(), stop: () => abort?.abort() };
}
