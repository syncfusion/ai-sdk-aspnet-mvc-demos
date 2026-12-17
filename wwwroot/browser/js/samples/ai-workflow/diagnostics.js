import { DropDownList } from '../../ej2.js';
import { AGENT_LABEL } from './settings.js';
import { h, seconds } from './dom.js';

const MAX_RUNS = 100;
const SHOWN = 20;
const time = (d) => new Date(d).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const ORIGIN = {
  model: 'AI model asked, SDK runner ran it, sample tool handler did the work',
  approval: 'SDK governance paused it, AI Assist View card asked the customer',
  guardrails: 'Sample code called SDK guardrails (no model)',
  routerModel: 'Sample orchestrator called the router model',
  routerFast: 'Sample code answered (no model)'
};
const n = (v) => (v === null || v === undefined ? '–' : String(v));
const usd = (v) => (v === null || v === undefined ? 'n/a' : `$${v.toFixed(4)}`);
const chip = (text, tone = '') => h('span', `bk-diag__chip ${tone}`.trim(), text);
const stat = (label, value) => {
  const e = h('div', 'bk-diag__stat');
  e.append(h('strong', '', value), h('span', '', label));
  return e;
};
const line = (...parts) => {
  const e = h('div', 'bk-diag__line');
  e.style.cssText = 'display:flex;gap:8px;align-items:baseline;flex-wrap:wrap';
  e.append(...parts.map((p) => (typeof p === 'string' ? h('span', '', p) : p)));
  return e;
};

function section(title, rows, empty, note) {
  const box = h('section', 'bk-diag__section');
  if (title) box.append(h('h3', '', title));
  if (note) box.append(h('p', 'bk-diag__muted', note));
  if (rows.length) {
    const ul = h('ul', 'bk-diag__list');
    ul.style.cssText = 'list-style:none;margin:0;padding:0;display:grid;gap:8px';
    rows.forEach((r) => {
      const li = h('li', 'bk-diag__row');
      li.append(r);
      ul.append(li);
    });
    box.append(ul);
  } else box.append(h('p', 'bk-diag__muted', empty));
  return box;
}

/**
 * Diagnostics: the last 20 runs (100 kept) with agent, tools, duration, tokens, cost and guardrail findings, the router spans,
 * the audit trail from the server's hash chain and the ai-contract facts of each run. Every value is metadata: no message text,
 * names, amounts or account digits.
 */
export function createDiagnostics(fetchAudit) {
  const root = h('section', 'wf-diag', null, { 'aria-label': 'Diagnostics' });
  root.append(h('h2', 'wf-summary__title', 'Diagnostics'));
  const pickerHost = h('div', 'bk-diag__picker');
  const pickerInput = h('input', '', null, { id: 'wf-diag-run', 'aria-label': 'Show diagnostics for' });
  pickerHost.append(h('label', 'bk-diag__muted', 'Show diagnostics for', { for: 'wf-diag-run' }), pickerInput);
  const content = h('div', 'bk-diag__content');
  root.append(pickerHost, content);

  const runs = [];
  /** Router, guardrail and review moments of the event stream. One turn is one prompt; runs and moments carry it. */
  const moments = [];
  const turnOf = new Map();
  let turn = 0;
  let selected = 'latest';
  let syncing = false;
  const open = new Set();
  const picker = new DropDownList({
    dataSource: [],
    fields: { text: 'text', value: 'value' },
    value: 'latest',
    popupHeight: '260px',
    cssClass: 'e-outline',
    change: (e) => {
      if (syncing || e.value === null || e.value === undefined) return;
      selected = String(e.value);
      void render();
    }
  });
  picker.appendTo(pickerInput);

  const fold = (id, title, body) => {
    const d = h('details', 'bk-diag__fold', null, open.has(id) ? { open: '' } : {});
    d.addEventListener('toggle', () => (d.open ? open.add(id) : open.delete(id)));
    d.append(h('summary', '', title), body);
    return d;
  };

  let renderToken = 0;
  async function render() {
    const token = ++renderToken;
    const audit = await fetchAudit().catch(() => undefined);
    if (token !== renderToken) return;
    const all = selected === 'all';
    const view = all ? runs : selected === 'latest' ? runs.slice(-1) : runs.filter((r) => r.runId === selected);
    const seq = new Map(runs.map((r, i) => [r.runId, i + 1]));
    syncing = true;
    picker.dataSource = [
      { value: 'latest', text: 'Latest run' },
      { value: 'all', text: `All runs (${runs.length})` },
      ...runs.slice().reverse().slice(0, SHOWN).map((r) => ({ value: r.runId, text: `Run ${seq.get(r.runId)} · ${AGENT_LABEL[r.agent] ?? 'No specialist'} · ${time(r.at)}` }))
    ];
    picker.value = selected;
    picker.dataBind();
    syncing = false;

    const priced = view.some((r) => r.costUsd !== null && r.costUsd !== undefined);
    const routerCost = all ? (audit?.routerCostUsd ?? 0) : 0;
    const total = view.reduce((s, r) => s + (r.costUsd ?? 0), 0) + routerCost;
    const stats = h('div', 'bk-diag__stats');
    stats.append(stat('runs', String(runs.length)), stat('estimated cost', usd(priced || routerCost ? total : null)), stat('audit chain', audit ? (audit.intact ? 'intact' : 'BROKEN') : 'n/a'));

    const runRows = view.slice().reverse().map((r) => {
      const box = h('div');
      box.append(line(h('strong', '', AGENT_LABEL[r.agent] ?? 'No specialist'), h('span', 'bk-diag__muted', time(r.at)), h('span', 'bk-diag__muted', seconds(r.durationMs))));
      const chips = h('div', 'bk-diag__chips');
      chips.append(
        chip(r.inputTokens === null || r.inputTokens === undefined ? 'no token counts' : `${r.inputTokens} in · ${r.outputTokens ?? 0} out`),
        chip(r.costUsd === null || r.costUsd === undefined ? 'no price' : usd(r.costUsd)),
        chip(r.status, r.status === 'completed' ? '' : 'is-warn')
      );
      if (r.usedApproval) chips.append(chip('approval'));
      r.guardrailFindings.forEach((f) => chips.append(chip(f, 'is-warn')));
      box.append(chips);
      if (r.dateRange) box.append(h('div', 'bk-diag__muted', `Period: ${r.dateRange}`));
      if (r.toolNames.length) box.append(h('div', 'bk-diag__muted', r.toolNames.join(', ')));
      return box;
    });
    const toolRows = view.flatMap((r) =>
      r.toolCalls.map((t) => {
        const box = h('div');
        box.append(line(h('strong', '', t.name), h('span', 'bk-diag__muted', AGENT_LABEL[r.agent] ?? ''), h('span', 'bk-diag__muted', t.durationMs === null || t.durationMs === undefined ? '' : seconds(t.durationMs))));
        const chips = h('div', 'bk-diag__chips');
        chips.append(chip(t.state, t.state === 'ok' || t.state === 'completed' ? '' : 'is-warn'), chip('model-requested'));
        if (t.approval) chips.append(chip(`SDK governance: ${t.approval}`, t.approval === 'denied' ? 'is-warn' : ''));
        box.append(chips);
        return box;
      })
    );
    const viewTurns = new Set(view.map((r) => turnOf.get(r.runId)));
    const inView = (m) => all || viewTurns.has(m.turn);
    const tagged = (tag) => moments.filter((m) => inView(m) && m.tag === tag).length;
    const toolCalls = view.flatMap((r) => r.toolCalls);
    const approvals = toolCalls.filter((t) => t.approval).length;
    const originRows = [
      line(h('strong', '', `${toolCalls.length} model tool calls`), h('span', 'bk-diag__muted', ORIGIN.model)),
      line(h('strong', '', `${approvals} approval pauses`), h('span', 'bk-diag__muted', ORIGIN.approval)),
      line(h('strong', '', `${tagged('guard')} guardrail checks`), h('span', 'bk-diag__muted', ORIGIN.guardrails)),
      line(h('strong', '', `${tagged('routerModel')} router model calls`), h('span', 'bk-diag__muted', ORIGIN.routerModel)),
      line(h('strong', '', `${tagged('routerFast')} fast-path replies`), h('span', 'bk-diag__muted', ORIGIN.routerFast))
    ];
    const momentRows = (layer) =>
      moments.filter((m) => m.layer === layer && inView(m)).slice(-15).reverse()
        .map((m) => line(h('span', 'bk-diag__muted', time(m.at)), h('strong', '', m.title), h('span', 'bk-diag__muted', m.detail)));
    const coreRows = view.slice().reverse().map((r) => {
      const calls = r.modelCalls.map((c) => `${c.modelId ?? 'model'} ${seconds(c.durationMs ?? 0)} ${n(c.inputTokens)}/${n(c.outputTokens)}`).join(' · ');
      const box = h('div');
      box.append(line(h('strong', '', AGENT_LABEL[r.agent] ?? 'No specialist'), h('span', 'bk-diag__muted', `run ${r.runId.slice(-8)}`), h('span', 'bk-diag__muted', seconds(r.durationMs))), h('div', 'bk-diag__muted', calls || 'no model calls'));
      return box;
    });
    const allCalls = view.flatMap((r) => r.modelCalls);
    const costRows = [...new Set(allCalls.map((c) => c.modelId ?? 'unknown'))].map((id) => {
      const calls = allCalls.filter((c) => (c.modelId ?? 'unknown') === id);
      const inTok = calls.reduce((x, c) => x + (c.inputTokens ?? 0), 0);
      const outTok = calls.reduce((x, c) => x + (c.outputTokens ?? 0), 0);
      return line(h('strong', '', id), h('span', 'bk-diag__muted', `${calls.length} call${calls.length === 1 ? '' : 's'} · ${inTok} in · ${outTok} out`));
    });
    const runIds = new Set(view.map((r) => r.runId));
    const auditRows = (audit?.records ?? []).filter((r) => all || runIds.has(r.runId)).map((r) =>
      line(h('span', 'bk-diag__muted', time(r.timestampUtc)), h('strong', '', r.eventType), h('span', 'bk-diag__muted', [r.toolName, r.isApproved === null || r.isApproved === undefined ? '' : r.isApproved ? 'approved' : 'denied'].filter(Boolean).join(' · ')))
    );
    const routerRows = (audit?.spans ?? []).slice(all ? -SHOWN : -1).map((s) => {
      const a = s.attributes;
      const box = h('div');
      box.append(line(h('strong', '', s.name), h('span', 'bk-diag__muted', `${a['banking.router.reply']} · ${a['banking.router.intents'] || 'no intent'}`), h('span', 'bk-diag__muted', seconds(s.durationMs))));
      const chips = h('div', 'bk-diag__chips');
      chips.append(chip(`confidence ${a['banking.router.confidence']}`), chip(a['banking.router.input_tokens'] === undefined ? 'no token counts' : `${a['banking.router.input_tokens']} in · ${a['banking.router.output_tokens'] ?? 0} out`));
      box.append(chips);
      return box;
    });
    const perAgent = new Map();
    for (const r of view) {
      if (!r.agent || r.inputTokens === null || r.inputTokens === undefined) continue;
      const a = perAgent.get(r.agent) ?? { runs: 0, input: 0, output: 0 };
      a.runs++;
      a.input += r.inputTokens;
      a.output += r.outputTokens ?? 0;
      perAgent.set(r.agent, a);
    }
    const averages = [...perAgent].map(([agent, a]) => line(h('strong', '', AGENT_LABEL[agent]), h('span', 'bk-diag__muted', `${a.runs} run${a.runs === 1 ? '' : 's'}`), h('span', 'bk-diag__muted', `${Math.round(a.input / a.runs)} in · ${Math.round(a.output / a.runs)} out`)));
    const contractRows = view.map((r) => {
      const c = r.contract;
      const box = h('div');
      box.append(line(h('strong', '', c.runnerId), h('span', 'bk-diag__muted', Object.entries(c.spanKinds).map(([k, n]) => `${n} ${k}`).join(' · '))));
      const chips = h('div', 'bk-diag__chips');
      [`schema ${c.schemaVersion}`, `scope ${c.scope}`, c.maskedCount ? `${c.maskedCount} masked` : '', c.failureReason ? `failure ${c.failureReason}` : '']
        .filter(Boolean)
        .forEach((f) => chips.append(chip(f, f.startsWith('failure') ? 'is-warn' : '')));
      box.append(chips);
      return box;
    });
    content.replaceChildren(
      stats,
      section('Where each call comes from', originRows, '', 'The model decides which tool to call. The SDK runner executes it. Sample code only wraps the run (guardrails, router) and supplies the tool handlers. AI Assist View renders the cards and answers.'),
      section('Runs', runRows, 'No runs yet. Send a prompt that reaches an agent.', `The last ${SHOWN} runs.`),
      fold('tools', `Tool calls · ${toolRows.length}`, section('', toolRows, 'No tool calls yet.')),
      fold('governance', `Governance · ${auditRows.length} audit records`, section('Decisions', momentRows('Governance'), 'No review or refusal yet.', 'ai-governance: guardrails, tool authorization, the audit chain.')),
      fold('orchestration', 'Orchestration', section('Router and flow', momentRows('Orchestration'), 'No routed requests yet.', 'Sample orchestrator on top of ai-core runners: guardrails, router, then agents.')),
      fold('core', 'Core · runs and model calls', section('', coreRows, 'No runs yet.', 'ai-core runner: each model call with its time and tokens.')),
      fold('cost', 'Estimated cost by model', section('', costRows, 'No model calls yet.', priced ? 'SfOtelExporter prices each call with sample prices (USD per million tokens).' : 'n/a: none of the models used has a sample price.')),
      fold('router', 'Router spans', section('', routerRows, 'No router spans yet.', 'Only the router, with no message text.')),
      fold('audit', 'Audit trail', section('', auditRows, 'No audit records yet.')),
      fold('avg', 'Average tokens per agent', section('', averages, 'No token counts yet.')),
      fold('contract', 'Run records (ai-contract)', section('', contractRows, 'No runs yet.', 'RunRecord facts for each run. No message text.'))
    );
  }
  void render();
  return {
    element: root,
    /** Router, guardrail and review moments from the assistant's event stream. Metadata only. */
    event(e) {
      const add = (layer, title, detail = '', tag) => {
        moments.push({ at: new Date(), turn, layer, title, detail, tag });
        if (moments.length > 400) moments.shift();
      };
      switch (e.kind) {
        case 'routed':
          turn++;
          add('Governance', 'Input guardrails', `${e.guardMs} ms${e.findings.length ? ` · ${e.findings.join(', ')}` : ' · no findings'}`, 'guard');
          add(
            'Orchestration',
            e.decision.intents.length ? e.decision.intents.map((a) => AGENT_LABEL[a] ?? a).join(' + ') : `reply ${e.decision.reply}`,
            `${e.source === 'fast' ? 'fast path' : 'router model'} · ${e.ms} ms${e.inputTokens == null ? '' : ` · ${e.inputTokens} in · ${e.outputTokens ?? 0} out`}`,
            e.source === 'fast' ? 'routerFast' : 'routerModel'
          );
          break;
        case 'refusal':
          turn++;
          add('Governance', 'Refused', String(e.reason ?? ''));
          break;
        case 'reviewOpened':
          add('Governance', 'Approval card opened', e.review.toolName);
          break;
        case 'reviewClosed':
          add('Governance', `Card ${e.outcome}`);
          break;
        case 'precheckDenied':
          add('Governance', 'Bank rule blocked it', e.toolName);
          break;
        default:
          return;
      }
      void render();
    },
    add(insights) {
      turnOf.set(insights.runId, turn);
      runs.push(insights);
      if (runs.length > MAX_RUNS) runs.shift();
      void render();
    },
    refresh: () => void render(),
    reset() {
      runs.length = 0;
      moments.length = 0;
      turnOf.clear();
      turn = 0;
      selected = 'latest';
      void render();
    },
    destroy() {
      renderToken++;
      picker.destroy();
      root.remove();
    }
  };
}
