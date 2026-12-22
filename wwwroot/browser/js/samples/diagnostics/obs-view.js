import { createPromptChips } from '../../components/prompt-chips.js';
import { createRunActions } from '../../components/run-actions.js';
import { postJson, streamRun } from '../../sdk/run-stream.js';
import { getConnection, getModelOptions } from '../../sdk/model-mode.js';
import { createChatView } from '../../chat/chat-view.js';
import { EVAL_CASES, caseFor } from './obs-cases.js';
import { accordion, card, createDiagnosticsSection, createTracePanel, h, renderEvaluation, renderRunMetrics, setAccordionOpen } from './obs-panels.js';

/**
 * Observability and evaluation. One run is one object the server sends; every panel (response metrics, evaluation
 * outcome, execution tracing, diagnostics) draws the selected run, so selecting a run in the list updates them all.
 */
const MAX_RUNS = 20;

export function createObservability() {
  const requestOptions = { ...getModelOptions() };
  const runs = [];
  let counter = 0;

  return {
    apply(v) {
      requestOptions.temperature = Number(v.temperature);
      requestOptions.maxOutputTokens = Number(v.maxOutputTokens);
    },
    mount(host) {
      let current;
      let selectedId;
      let selectedPrompt = EVAL_CASES[0].prompt;
      let phase = 'idle';
      let busy = false;
      let abort;
      let chat;
      let view;

      const layout = h('div', 'obs');
      const grid = h('div', 'obs-grid');
      const left = h('div', 'obs-col');
      const right = h('div', 'obs-col');

      const prompt = card('Select a request', 'obs-prompt');
      const chips = createPromptChips({
        label: 'Example prompts',
        chips: EVAL_CASES.map((c) => ({ id: c.id, label: c.label, prompt: c.prompt })),
        className: 'obs-chips',
        onSelect: (chip) => start(chip.prompt)
      });
      const { element: actions, stop: stopBtn, again: againBtn, clear: clearBtn } = createRunActions('obs-act');
      prompt.head.append(actions);
      prompt.body.append(chips.element);

      const response = h('section', 'obs-response', undefined, { 'aria-label': 'AI response' });
      const live = h('p', 'obs-live', '', { role: 'status', 'aria-live': 'polite' });
      const stream = h('p', 'obs-stream');
      const chatHost = h('div', 'obs-chat');
      response.append(stream, chatHost, live);
      prompt.body.append(response);

      const metrics = h('div', 'obs-metrics-host');
      const config = h('dl', 'obs-ids obs-config');
      const evaluation = card('Evaluation outcome', 'obs-evaluation', 'Evaluation tests run against the answer and the run record.');
      const trace = createTracePanel();
      const diagnostics = createDiagnosticsSection((id) => {
        selectedId = id;
        renderAll();
      });
      const sections = [
        accordion('Response metrics', metrics, true),
        accordion('Evaluation outcome', evaluation.root, true),
        accordion('Execution tracing', trace.element, true),
        accordion('Configuration', config, true),
        accordion('Diagnostics and cost', diagnostics.element, true)
      ];
      left.append(prompt.root);
      right.append(...sections);
      grid.append(left, right);
      layout.append(grid);
      host.append(layout);

      const announce = (text) => {
        live.textContent = text;
      };
      const shown = () => runs.find((r) => r.id === selectedId) ?? (current?.id === selectedId ? current : undefined) ?? current ?? runs[0];

      function renderConfig() {
        const conn = getConnection();
        const c = caseFor(selectedPrompt);
        // Three SDK scorers always run; the tool scorer and the keywords check depend on the case, latency and length always run.
        const count = 3 + (c.expectedTool ? 1 : 0) + (c.expectedKeywords.length ? 1 : 0) + 2;
        config.replaceChildren();
        for (const [k, v] of [
          ['Provider and model', conn.connected ? `${conn.provider ?? 'Provider'} \u00b7 ${conn.model ?? 'model'}` : 'Not connected'],
          ['Fallback', 'Not configured in this sample'],
          ['Guardrails', 'None in this sample'],
          ['Tools', 'get_service_status'],
          ['Evaluators', `${count} tests, pass at 0.80`],
          ['Streaming', 'On']
        ])
          config.append(h('dt', '', k), h('dd', '', v));
      }
      function sync() {
        chips.select(busy ? EVAL_CASES.find((c) => c.prompt === selectedPrompt)?.id : undefined);
        stopBtn.hidden = !busy;
        againBtn.hidden = busy || !current;
        clearBtn.hidden = busy || !current;
        renderConfig();
      }
      function renderAll() {
        const run = shown();
        metrics.replaceChildren(renderRunMetrics(run));
        evaluation.body.replaceChildren(renderEvaluation(run, phase, { rerun }));
        trace.show(run);
        diagnostics.render(runs, run?.id);
        stream.hidden = !run;
        stream.textContent = run ? (run.status === 'running' ? 'Streaming\u2026' : run.status === 'completed' ? 'Stream complete' : run.status === 'stopped' ? 'Stopped' : 'Failed') : '';
      }

      async function rerun() {
        const run = shown();
        if (!run?.evaluation || run.status === 'running') return;
        try {
          run.evaluation = await postJson('/api/run/diagnostics/evaluate', {
            runId: run.serverId
          });
          run.evaluation.ranAt = new Date(run.evaluation.ranAt);
          // The same answer scores the same, so each re-run is numbered and timed to show that it ran.
          run.reruns = (run.reruns ?? 0) + 1;
          run.rerunNote = `Re-run #${run.reruns} at ${new Date().toLocaleTimeString()}.`;
          renderAll();
          announce(`${run.rerunNote} Evaluation ${run.evaluation.status}, score ${run.evaluation.overall.toFixed(2)}. ${run.evaluation.summary}`);
        } catch (error) {
          announce(error instanceof Error ? error.message : 'The evaluation could not run.');
        }
      }

      /** One response per run: a clean conversation, then the chip's prompt goes through the AssistView and `respond`. */
      function start(text) {
        if (busy || !view || view.isDestroyed) return;
        selectedPrompt = text;
        if (view.prompts?.length) view.createConversation();
        view.executePrompt(text);
      }

      async function respond(args) {
        const writer = args.responseWriter;
        if (!writer) return;
        const text = args.prompt ?? '';
        busy = true;
        phase = 'idle';
        const controller = new AbortController();
        abort = controller;
        const t0 = performance.now();
        const id = `run-${(counter += 1)}`;
        const run = {
          id,
          label: id,
          prompt: text,
          answer: '',
          status: 'running',
          at: new Date(),
          spans: [],
          assistStages: [
            { name: 'Prompt submitted', api: 'Chip click', durationMs: 0, details: { 'Prompt characters': String(text.length) } },
            { name: 'Request sent', api: 'POST /api/run/diagnostics/run', durationMs: 0, details: { Handler: 'DiagnosticsModule' } }
          ]
        };
        current = run;
        selectedId = id;
        sync();
        renderAll();
        announce('Streaming\u2026');
        let ended = false;
        try {
          await streamRun(
            'diagnostics',
            'run',
            { prompt: text, ...requestOptions },
            (event) => {
              if (event.type === 'text') {
                run.answer += event.text;
                writer.appendResponseText(event.text);
                renderAll();
              } else if (event.type === 'run') {
                const { id: serverId, ...rest } = event;
                Object.assign(run, rest, { serverId, id, label: id });
                if (run.evaluation) run.evaluation.ranAt = new Date(run.evaluation.ranAt);
                ended = true;
              } else if (event.type === 'failed') {
                run.status = 'failed';
                run.message = event.message;
                ended = true;
              }
            },
            controller.signal
          );
          if (!ended) run.status = 'failed';
        } catch (error) {
          run.status = controller.signal.aborted ? 'stopped' : 'failed';
          if (!controller.signal.aborted) run.message = error instanceof Error ? error.message : 'The request failed. Please try again.';
        }
        const wall = Math.round(performance.now() - t0);
        run.durationMs ??= wall;
        run.assistStages.push({ name: 'Response rendered', api: 'AIAssistView responseWriter', durationMs: 0, details: { 'Answer characters': String(run.answer.length) } });
        if (run.status === 'failed' && run.message) writer.failResponse(run.message);
        else writer.completeResponse({});
        phase = 'idle';
        runs.unshift(run);
        if (runs.length > MAX_RUNS) runs.length = MAX_RUNS;
        busy = false;
        abort = undefined;
        sync();
        renderAll();
        for (const section of sections) setAccordionOpen(section, true);
        announce(
          run.evaluation
            ? `Stream complete. Evaluation ${run.evaluation.status}, score ${run.evaluation.overall.toFixed(2)}. ${run.evaluation.summary}`
            : run.status === 'stopped'
              ? 'Run stopped. Evaluation not run.'
              : 'The run failed. Evaluation not run.'
        );
      }

      const stop = () => abort?.abort();
      chat = createChatView(chatHost, {
        placeholder: '',
        respond,
        onStop: stop,
        onMount: (mounted) => {
          view = mounted;
        },
        componentOptions: {
          bannerTemplate: '<span class="obs-no-banner"></span>',
          showResponseMetrics: false,
          showDisclaimer: false,
          enableAttachments: false,
          speechToTextSettings: { enable: false },
          conversationStorage: 'Memory',
          allowConversationBranching: false
        }
      });
      stopBtn.addEventListener('click', stop);
      againBtn.addEventListener('click', () => start(selectedPrompt));
      clearBtn.addEventListener('click', () => {
        if (busy) return;
        runs.length = 0;
        current = undefined;
        selectedId = undefined;
        if (view && !view.isDestroyed && view.prompts?.length) view.createConversation();
        sync();
        renderAll();
        announce('Runs cleared.');
      });
      sync();
      renderAll();
      return {
        stop,
        refresh: sync,
        destroy() {
          stop();
          chat?.destroy();
          chips.destroy();
          layout.remove();
        }
      };
    }
  };
}
