/**
 * The stages of one run, from the run the server sent: the page's own steps (AI Assist View layer), the SDK steps and
 * model calls read from the record's spans, and the evaluation. A stage the run did not use is listed as Skipped with its reason.
 */
export const LAYERS = { assist: 'Page', sdk: 'AI SDK', provider: 'Provider / LLM' };

export const CATEGORIES = [
  { id: 'all', label: 'All' },
  { id: 'assist', label: 'Page' },
  { id: 'sdk', label: 'SDK' },
  { id: 'tool', label: 'Tools' },
  { id: 'llm', label: 'LLM' },
  { id: 'warning', label: 'Warnings' },
  { id: 'error', label: 'Errors' }
];

const ms = (n) => (n === undefined || n === null ? 'Not reported' : `${Math.round(n)} ms`);

export function buildStages(run) {
  const stages = [];
  const add = (s) => stages.push({ ...s, id: stages.length + 1 });
  const spans = run.spans ?? [];
  const evaluation = run.evaluation;
  const assist = (name) => run.assistStages?.find((a) => a.name === name);

  for (const name of ['Prompt submitted', 'Request sent']) {
    const a = assist(name);
    if (a)
      add({ name, api: a.api, layer: 'assist', category: 'assist', status: 'Passed', durationMs: a.durationMs, simple: name === 'Prompt submitted', details: a.details });
  }

  add({
    name: 'Guardrails', api: 'SfGuardrails', layer: 'sdk', category: 'sdk', status: 'Skipped', simple: false,
    details: { Reason: 'No guardrails are configured in this sample' }
  });
  add({
    name: 'Fallback decision', api: 'RouteInProcessEngine', layer: 'sdk', category: 'sdk', status: 'Skipped', simple: false,
    details: { Reason: 'The first model answered, so no fallback was needed' }
  });

  const models = spans.filter((s) => s.kind === 'model');
  const toolBefore = (span) => spans.some((s) => s.kind === 'tool' && (s.startMs ?? 0) < (span.startMs ?? 0));
  models.forEach((s, i) => {
    const failed = s.state === 'error';
    add({
      name: models.length > 1 ? `Model call ${i + 1}${toolBefore(s) ? ' (after tool)' : ''}` : 'Model call',
      api: 'SfRunner.RunStreamingAsync', layer: 'provider', category: failed ? 'error' : 'llm', status: failed ? 'Failed' : 'Passed',
      durationMs: s.durationMs, tokens: s.inputTokens === null ? undefined : (s.inputTokens ?? 0) + (s.outputTokens ?? 0),
      provider: s.provider ?? undefined, model: s.modelId ?? undefined, simple: true,
      details: {
        Provider: s.provider ?? 'Not reported',
        Model: s.modelId ?? 'Not reported',
        'Input tokens': String(s.inputTokens ?? 'Not reported'),
        'Output tokens': String(s.outputTokens ?? 'Not reported'),
        'First token': ms(s.ttftMs),
        Duration: ms(s.durationMs),
        ...(s.error ? { Error: s.error } : {})
      }
    });
  });
  if (!models.length)
    add({
      name: 'Model call', api: 'SfRunner.RunStreamingAsync', layer: 'provider', category: 'error', status: 'Failed', simple: true,
      details: { Reason: run.errorCode ?? 'No model span was recorded' }
    });

  const tools = spans.filter((s) => s.kind === 'tool');
  if (tools.length)
    for (const s of tools) {
      const failed = s.state === 'error';
      add({
        name: `Tool: ${s.tool ?? 'unknown'}`, api: 'RunnerTool handler', layer: 'sdk', category: failed ? 'error' : 'tool',
        status: failed ? 'Failed' : 'Passed', durationMs: s.durationMs, simple: true,
        details: { Tool: s.tool ?? 'unknown', State: s.state, Duration: ms(s.durationMs), Origin: 'The model asked, the SDK runner ran it, the sample handler did the work' }
      });
    }
  else
    add({
      name: 'Tool execution', api: 'RunnerTool handler', layer: 'sdk', category: 'tool', status: 'Skipped', simple: false,
      details: { Reason: 'The model did not ask for a tool' }
    });

  if (run.status !== 'completed')
    add({
      name: run.status === 'stopped' ? 'Run stopped' : 'Run failed', api: 'RunRecord.Status', layer: 'sdk', category: 'error',
      status: 'Failed', simple: true, details: { Status: run.status, ...(run.errorCode ? { 'Failure reason': run.errorCode } : {}) }
    });

  const rendered = assist('Response rendered');
  if (rendered)
    add({ name: 'Response rendered', api: rendered.api, layer: 'assist', category: 'assist', status: 'Passed', simple: true, details: rendered.details });

  if (evaluation) {
    const passed = evaluation.status === 'passed';
    add({
      name: 'Evaluation suite', api: 'EvalScoreResult', layer: 'sdk', category: passed ? 'sdk' : 'warning', status: passed ? 'Passed' : 'Warning',
      durationMs: evaluation.durationMs, simple: true,
      details: { Tests: String(evaluation.results.length), Score: evaluation.overall.toFixed(2), Threshold: evaluation.threshold.toFixed(2), Verdict: evaluation.status }
    });
    for (const r of evaluation.results)
      add({
        name: `Test: ${r.label}`, api: r.source === 'sdk' ? r.scorerId : 'sample check', layer: 'sdk', category: r.passed ? 'sdk' : 'warning',
        status: r.passed ? 'Passed' : 'Warning', simple: false, details: { Source: r.source === 'sdk' ? 'SDK scorer' : 'Sample check', Score: r.score.toFixed(2) }
      });
  } else
    add({
      name: 'Evaluation suite', api: 'EvalScoreResult', layer: 'sdk', category: 'sdk', status: 'Skipped', simple: false,
      details: { Reason: 'Not run: the run did not complete' }
    });
  return stages;
}

export function filterStages(stages, filter, zoom) {
  const q = filter.query.trim().toLowerCase();
  return stages.filter((s) => {
    if (zoom === 'simple' && !s.simple) return false;
    if (filter.category !== 'all' && s.category !== filter.category) return false;
    if (!q) return true;
    return [s.name, s.api, s.status, s.provider ?? '', s.model ?? '', ...Object.values(s.details)].some((v) => v.toLowerCase().includes(q));
  });
}

/** Counts per category for the filter chips, over the stages the zoom level shows. */
export function countByCategory(stages, zoom) {
  const shown = zoom === 'simple' ? stages.filter((s) => s.simple) : stages;
  const counts = { all: shown.length, assist: 0, sdk: 0, tool: 0, llm: 0, warning: 0, error: 0 };
  for (const s of shown) counts[s.category] += 1;
  return counts;
}

/** The Full debug level opens every stage. */
export const opensEverything = (zoom) => zoom === 'full';
