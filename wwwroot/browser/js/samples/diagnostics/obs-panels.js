import { createElement } from '../../dom.js';
import { CATEGORIES, LAYERS, buildStages, countByCategory, filterStages, opensEverything } from './obs-trace.js';

/** Panels of the Observability sample. Every one draws the selected run; values the run does not hold read "Not reported" or "n/a", never a made-up number. */
export const h = (tag, className = '', text, attrs) => createElement(tag, { className, text, attrs: attrs ?? undefined });

export const usd = (v) => (v === null || v === undefined ? 'n/a' : `$${v.toFixed(4)}`);
export const secs = (ms) => (ms === undefined || ms === null ? 'Not reported' : ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(2)} seconds`);
const time = (d) => d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const tokensOf = (r) => (r.inputTokens == null && r.outputTokens == null ? undefined : (r.inputTokens ?? 0) + (r.outputTokens ?? 0));
const STATUS_ICON = { Passed: '\u2713', Warning: '\u26a0', Failed: '\u2715', Skipped: '\u2013' };

export function card(title, className = '', hint) {
  const root = h('section', `obs-card ${className}`.trim(), undefined, { 'aria-label': title });
  const head = h('div', 'obs-card__head');
  head.append(h('h2', 'obs-card__title', title));
  if (hint) head.append(h('p', 'obs-card__hint', hint));
  const body = h('div', 'obs-card__body');
  root.append(head, body);
  return { root, head, body };
}

let accordionCount = 0;
/** A section with a button (`aria-expanded`) that shows or hides its panel. Content stays in the DOM. */
export function accordion(title, content, open = false) {
  const id = `obs-acc-${++accordionCount}`;
  const root = h('section', 'obs-acc');
  const btn = h('button', 'obs-acc__btn', title, { type: 'button', 'aria-expanded': String(open), 'aria-controls': id });
  const panel = h('div', 'obs-acc__panel', undefined, { id, role: 'region', 'aria-label': title });
  panel.hidden = !open;
  panel.append(content);
  btn.addEventListener('click', () => {
    const next = btn.getAttribute('aria-expanded') !== 'true';
    btn.setAttribute('aria-expanded', String(next));
    panel.hidden = !next;
  });
  const heading = h('h2', 'obs-acc__heading');
  heading.append(btn);
  root.append(heading, panel);
  return root;
}

export function setAccordionOpen(root, open) {
  const btn = root.querySelector('.obs-acc__btn');
  const panel = root.querySelector('.obs-acc__panel');
  if (!btn || !panel) return;
  btn.setAttribute('aria-expanded', String(open));
  panel.hidden = !open;
}

const tile = (label, value, tone = 'neutral', sub = '') => {
  const t = h('div', `obs-tile is-${tone}`);
  t.append(h('span', 'obs-tile__label', label), h('strong', 'obs-tile__value', value));
  if (sub) t.append(h('span', 'obs-tile__sub', sub));
  return t;
};

/** Token, cost and timing tiles under the response, plus the ids. */
export function renderRunMetrics(run) {
  const root = h('div', 'obs-metrics');
  if (!run?.traceId) {
    root.append(h('p', 'obs-empty', run ? 'No run record: the run did not finish.' : 'Run a request to see its tokens, cost and timing.'));
    return root;
  }
  const total = tokensOf(run);
  const grid = h('div', 'obs-tiles');
  grid.append(
    tile('Prompt tokens', run.inputTokens == null ? 'Not reported' : String(run.inputTokens)),
    tile('Completion tokens', run.outputTokens == null ? 'Not reported' : String(run.outputTokens)),
    tile('Total tokens', total === undefined ? 'Not reported' : String(total)),
    tile('Estimated cost', usd(run.costUsd), 'neutral', run.costUsd == null ? 'No sample price' : undefined),
    tile('Elapsed', secs(run.durationMs)),
    tile('First token', run.ttftMs == null ? 'Not reported' : secs(run.ttftMs))
  );
  const ids = h('dl', 'obs-ids');
  for (const [k, v] of [
    ['Trace id', run.traceId],
    ['Run id', run.id],
    ['Provider', run.provider ?? 'Not reported'],
    ['Model', run.modelId ?? 'Not reported']
  ])
    ids.append(h('dt', '', k), h('dd', '', v));
  root.append(grid, ids);
  return root;
}

/** The Evaluation outcome card body: status, metric tiles, summary, test table. */
export function renderEvaluation(run, phase, actions) {
  const root = h('div', 'obs-eval');
  const note = (text) => {
    root.append(h('p', 'obs-empty', text));
    return root;
  };
  if (!run) return note('Run a request to evaluate it. Evaluation tests then run against the answer and the run record.');
  if (phase === 'evaluating' || run.status === 'running') return note('Evaluating\u2026');
  if (!run.evaluation)
    return note(run.status === 'completed' ? 'Evaluation has not run.' : `Not run: the run ${run.status === 'stopped' ? 'was stopped' : 'failed'}.`);

  const report = run.evaluation;
  const head = h('div', 'obs-eval__head');
  head.append(
    h('span', `obs-status is-${report.status}`, report.status === 'passed' ? '\u2713 Passed' : '\u2715 Failed'),
    h('span', 'obs-eval__score', `Score ${report.overall.toFixed(2)} \u00b7 pass at ${report.threshold.toFixed(2)}`)
  );
  const rerun = h('button', 'e-btn e-outline e-small obs-eval__rerun', 'Re-run evaluation', { type: 'button' });
  rerun.addEventListener('click', actions.rerun);
  head.append(rerun);
  if (run.rerunNote) head.append(h('span', 'obs-eval__score', run.rerunNote, { role: 'note' }));

  const tiles = h('div', 'obs-tiles');
  for (const t of report.tiles) tiles.append(tile(t.label, t.value, t.tone));

  const table = h('table', 'obs-table');
  table.append(h('caption', 'obs-sr', 'Evaluation tests: expected and actual value, result and score'));
  const hr = h('tr');
  for (const c of ['Test', 'Source', 'Expected', 'Actual', 'Result', 'Score']) hr.append(h('th', '', c, { scope: 'col' }));
  const thead = h('thead');
  thead.append(hr);
  table.append(thead);
  const tbody = h('tbody');
  for (const r of report.results) {
    const tr = h('tr', r.passed ? '' : 'is-failed');
    const actual = h('td', '', r.actual);
    if (r.reason) actual.append(h('div', 'obs-reason', r.reason));
    tr.append(
      h('th', '', r.label + (r.critical ? ' (critical)' : ''), { scope: 'row' }),
      h('td', '', r.source === 'sdk' ? `SDK: ${r.scorerId}` : 'Sample check'),
      h('td', '', r.expected),
      actual,
      h('td', `obs-result is-${r.passed ? 'pass' : 'fail'}`, r.passed ? '\u2713 Pass' : '\u2715 Fail'),
      h('td', '', r.score.toFixed(2))
    );
    tbody.append(tr);
  }
  table.append(tbody);
  const wrap = h('div', 'obs-table-wrap');
  wrap.append(table);
  root.append(head, tiles, h('p', 'obs-eval__summary', report.summary), wrap);
  return root;
}

/** The Execution tracing panel. The toolbar is built once so typing in the search box keeps its focus; only the list is rebuilt. */
export function createTracePanel() {
  const state = { zoom: 'detailed', category: 'all', query: '', open: new Set() };
  const { root, body } = card('Execution tracing', 'obs-trace', 'Every stage of the request, from the page through the AI SDK to the provider.');
  const headline = h('div', 'obs-trace__summary');
  const legend = h('ul', 'obs-legend', undefined, { 'aria-label': 'Layers' });
  for (const [id, label] of Object.entries(LAYERS)) {
    const li = h('li', `obs-legend__item is-${id}`);
    li.append(h('span', 'obs-dot', undefined, { 'aria-hidden': 'true' }), h('span', '', label));
    legend.append(li);
  }
  const bar = h('div', 'obs-trace__bar');
  const search = h('input', 'obs-search', undefined, { type: 'search', placeholder: 'Search stages, APIs, models', 'aria-label': 'Search trace stages' });
  const zoomGroup = h('div', 'obs-seg', undefined, { role: 'group', 'aria-label': 'Zoom' });
  const zoomButtons = ['simple', 'detailed', 'full'].map((z) => {
    const b = h('button', 'obs-seg__btn', z === 'simple' ? 'Simple' : z === 'detailed' ? 'Detailed' : 'Full debug', { type: 'button' });
    b.addEventListener('click', () => {
      state.zoom = z;
      if (opensEverything(z)) all.forEach((s) => state.open.add(s.id));
      paint();
    });
    zoomGroup.append(b);
    return [z, b];
  });
  bar.append(search, zoomGroup);
  const filters = h('div', 'obs-filters', undefined, { role: 'group', 'aria-label': 'Filter by category' });
  const list = h('ol', 'obs-stages');
  const empty = h('p', 'obs-empty', 'Run a request to see its stages.');
  body.append(headline, legend, bar, filters, list, empty);

  let run;
  let all = [];
  function paint() {
    for (const [z, b] of zoomButtons) b.setAttribute('aria-pressed', String(state.zoom === z));
    const counts = countByCategory(all, state.zoom);
    filters.replaceChildren(
      ...CATEGORIES.map((c) => {
        const b = h('button', `obs-filter is-${c.id}`, `${c.label} ${counts[c.id]}`, { type: 'button', 'aria-pressed': String(state.category === c.id) });
        b.addEventListener('click', () => {
          state.category = c.id;
          paint();
        });
        return b;
      })
    );
    const shown = filterStages(all, state, state.zoom);
    list.replaceChildren(
      ...shown.map((s) =>
        stageRow(s, state.open.has(s.id), () => {
          if (state.open.has(s.id)) state.open.delete(s.id);
          else state.open.add(s.id);
          paint();
        })
      )
    );
    empty.hidden = shown.length > 0;
    list.hidden = shown.length === 0;
    empty.textContent = all.length ? 'No trace spans match.' : 'Run a request to see its stages.';
  }
  search.addEventListener('input', () => {
    state.query = search.value;
    paint();
  });
  return {
    element: root,
    show(next) {
      if (run?.id !== next?.id) state.open.clear();
      run = next;
      all = next ? buildStages(next) : [];
      headline.replaceChildren();
      if (next) {
        const route = `Page \u2192 AI SDK \u2192 ${next.provider ?? 'provider'}${next.modelId ? ` \u00b7 ${next.modelId}` : ''}`;
        const stats = h('dl', 'obs-ids');
        for (const [k, v] of [
          ['Trace id', next.traceId || 'Pending'],
          ['Root span', next.traceId ? `run-${next.traceId}` : 'Pending'],
          ['Stages', String(all.length)],
          ['Status', next.status[0].toUpperCase() + next.status.slice(1)],
          ['Duration', secs(next.durationMs)]
        ])
          stats.append(h('dt', '', k), h('dd', '', v));
        headline.append(h('p', 'obs-trace__route', route), stats);
      }
      if (opensEverything(state.zoom)) all.forEach((s) => state.open.add(s.id));
      paint();
    }
  };
}

function stageRow(s, open, toggle) {
  const li = h('li', `obs-stage is-${s.layer} is-${s.status.toLowerCase()}`);
  const row = h('button', 'obs-stage__row', undefined, { type: 'button', 'aria-expanded': String(open) });
  row.append(
    h('span', 'obs-stage__n', String(s.id)),
    h('span', `obs-stage__layer is-${s.layer}`, LAYERS[s.layer]),
    h('span', 'obs-stage__name', s.name),
    h('code', 'obs-stage__api', s.api),
    h('span', `obs-stage__status is-${s.status.toLowerCase()}`, `${STATUS_ICON[s.status]} ${s.status}`),
    h('span', 'obs-stage__ms', s.durationMs == null ? '' : secs(s.durationMs))
  );
  row.addEventListener('click', toggle);
  li.append(row);
  if (open) {
    const dl = h('dl', 'obs-stage__details');
    const extra = [];
    if (s.tokens !== undefined) extra.push(['Tokens', String(s.tokens)]);
    for (const [k, v] of [...Object.entries(s.details), ...extra]) dl.append(h('dt', '', k), h('dd', '', v));
    li.append(dl);
  }
  return li;
}

/** Calls, tokens and USD per model across the runs, from each run's model spans (priced by the server's SfOtelExporter). */
export function costByModel(runs) {
  const rows = new Map();
  for (const r of runs)
    for (const s of r.spans.filter((x) => x.kind === 'model')) {
      const name = s.modelId ?? r.modelId ?? 'unknown';
      const row = rows.get(name) ?? { model: name, calls: 0, input: 0, output: 0, usd: null };
      row.calls += 1;
      row.input += s.inputTokens ?? 0;
      row.output += s.outputTokens ?? 0;
      if (s.costUsd != null) row.usd = (row.usd ?? 0) + s.costUsd;
      rows.set(name, row);
    }
  return [...rows.values()];
}

const chip = (text, tone = '') => h('span', `bk-diag__chip ${tone}`.trim(), text);
const stat = (label, value) => {
  const e = h('div', 'bk-diag__stat');
  e.append(h('strong', '', value), h('span', '', label));
  return e;
};
function section(title, rows, empty, note) {
  const box = h('section', 'bk-diag__section');
  box.append(h('h3', '', title));
  if (note) box.append(h('p', 'bk-diag__note', note));
  if (rows.length) {
    const list = h('ul', 'bk-diag__list');
    rows.forEach((r) => {
      const li = h('li', 'bk-diag__row');
      li.append(r);
      list.append(li);
    });
    box.append(list);
  } else box.append(h('p', 'bk-diag__note', empty));
  return box;
}
const line = (...parts) => {
  const e = h('div', 'bk-diag__line');
  e.append(...parts.map((p) => (typeof p === 'string' ? h('span', '', p) : p)));
  return e;
};

/** What ran in one run, as audit-like rows: item, layer, result. */
export function auditRows(run) {
  const rows = [];
  for (const t of run.spans.filter((s) => s.kind === 'tool'))
    rows.push({ what: `Tool ${t.tool ?? 'unknown'}`, layer: 'AI SDK runner (sample handler)', result: t.state === 'ok' ? 'Completed' : t.state });
  if (run.evaluation)
    rows.push({ what: 'Evaluation suite', layer: 'AI SDK scorers and sample checks', result: `${run.evaluation.status} (${run.evaluation.overall.toFixed(2)})` });
  return rows;
}

/** Diagnostics: summary stats, estimated cost by model, the run list (selecting one drives the other panels) and an audit summary. */
export function createDiagnosticsSection(onSelect) {
  const { root, body } = card('Diagnostics', 'obs-diag');
  const panel = h('div', 'bk-diag__panel');
  body.append(panel);
  return {
    element: root,
    render(runs, selectedId) {
      panel.replaceChildren();
      if (!runs.length) {
        panel.append(h('p', 'obs-empty', 'Diagnostics appear after the first run.'));
        return;
      }
      const done = runs.filter((r) => r.traceId);
      const evaluated = runs.filter((r) => r.evaluation);
      const cost = done.reduce((n, r) => n + (r.costUsd ?? 0), 0);
      const tokens = done.reduce((n, r) => n + (tokensOf(r) ?? 0), 0);
      const durations = done.map((r) => r.durationMs).filter((d) => d != null);
      const stats = h('div', 'bk-diag__stats');
      stats.append(
        stat('Runs', String(runs.length)),
        stat('Estimated cost', usd(done.some((r) => r.costUsd != null) ? cost : null)),
        stat('Total tokens', String(tokens)),
        stat('Average duration', durations.length ? secs(durations.reduce((a, b) => a + b, 0) / durations.length) : 'Not reported'),
        stat('Evaluation pass rate', evaluated.length ? `${Math.round((evaluated.filter((r) => r.evaluation.status === 'passed').length / evaluated.length) * 100)}%` : 'n/a'),
        stat('Last trace id', runs[0].traceId || 'Pending')
      );
      const models = costByModel(runs).map((m) =>
        line(h('strong', '', m.model), h('span', 'bk-diag__muted', `${m.calls} call${m.calls === 1 ? '' : 's'}`), h('span', 'bk-diag__end', `${m.input} in \u00b7 ${m.output} out \u00b7 ${usd(m.usd)}`))
      );
      const runRows = runs.map((r) => {
        const pick = h('button', `obs-run${r.id === selectedId ? ' is-selected' : ''}`, undefined, { type: 'button', 'aria-pressed': String(r.id === selectedId) });
        pick.append(line(h('strong', '', r.label), h('span', 'bk-diag__muted', time(r.at)), h('span', 'bk-diag__end', secs(r.durationMs))));
        const chips = h('div', 'bk-diag__chips');
        chips.append(
          chip(tokensOf(r) === undefined ? 'no token counts' : `${r.inputTokens} in \u00b7 ${r.outputTokens} out`),
          chip(r.costUsd == null ? 'no price' : usd(r.costUsd)),
          chip(r.status, r.status === 'completed' ? '' : 'is-warn')
        );
        if (r.toolCalls) chips.append(chip('tool'));
        if (r.evaluation) chips.append(chip(`evaluation ${r.evaluation.status}`, r.evaluation.status === 'passed' ? '' : 'is-warn'));
        pick.append(chips);
        pick.addEventListener('click', () => onSelect(r.id));
        return pick;
      });
      const sel = runs.find((r) => r.id === selectedId) ?? runs[0];
      const audit = auditRows(sel).map((a) => line(h('strong', '', a.what), h('span', 'bk-diag__muted', a.layer), h('span', 'bk-diag__end', a.result)));
      panel.append(
        stats,
        section('Estimated cost by model', models, 'No model calls yet.', 'Prices are sample prices (USD per million tokens), not your contract.'),
        section('Cost and runs', runRows, 'No runs yet.', `Last ${runs.length} run${runs.length === 1 ? '' : 's'}, kept in memory only. Select one to see its trace and evaluation.`),
        section(`Audit summary \u00b7 ${sel.label}`, audit, 'This run had no tool call, guardrail finding or fallback.', 'The model asked, the SDK runner ran it, the sample handler did the work.')
      );
    }
  };
}
