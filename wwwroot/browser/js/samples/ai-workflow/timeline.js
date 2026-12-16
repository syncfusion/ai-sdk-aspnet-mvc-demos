import { AgentTracePrimitive } from '../../ej2.js';
import { h } from './dom.js';
import { createRunTrace } from './run-trace.js';

const HOW = [
  ['Scope gate', 'Sample code decides empty, off-topic, too long, rate-limited or history-changing messages without a model call.', 'SfGuardrails (input)'],
  ['Input guardrails', 'The SDK masks account numbers and blocks prompt injection before any model sees the text.', 'SfGuardrails.InspectInputAsync'],
  ['Router', 'A structured-output SfRunner picks the agents (or a fixed reply). Greetings and thanks skip the model.', 'SfRunner · outputSchemaJson'],
  ['Agent', 'One SfRunner per agent with its own tools, authorization policy and step limits.', 'SfRunner.RunStreamingAsync'],
  ['Approval', 'A tool that needs approval pauses the run; the card answers it and the run resumes or ends.', 'SfRunner.ResumeStream'],
  ['Audit', 'The audit sink records prompts, authorizations, approvals and tool runs in a hash chain.', 'ComplianceAuditInMemorySink']
];

/**
 * The run timeline: one prompt's path as a waterfall, from the prompt guard and the router to each specialist's model calls,
 * tool calls and approval waits. It is the EJ2 AgentTrace primitive fed by `createRunTrace` from the run's NDJSON events.
 * Metadata only: names, times and token counts, never message text.
 */
export function createTimeline() {
  const trace = createRunTrace();
  const root = h('section', 'wf-trace', null, { 'aria-label': 'Run timeline' });
  const head = h('div', 'wf-trace__head');
  head.append(h('h2', 'wf-trace__title', 'Run timeline'), h('p', 'wf-trace__hint', 'Each step the SDK took for your latest prompt, in order. Click a row for its details.'));
  const empty = h('p', 'wf-trace__empty', 'Send a prompt to see its timeline.');
  const host = h('div', 'wf-trace__body');
  const primitive = new AgentTracePrimitive({ showHeader: false, showToolbar: false, showTimeline: true, showTokens: true, showCost: true, expanded: true, spans: [] });
  primitive.appendTo(host);
  host.hidden = true;
  const how = h('details', 'wf-how');
  how.append(h('summary', '', 'How it works'));
  const list = h('ol', 'wf-how__list');
  for (const [title, text, api] of HOW) {
    const li = h('li', 'wf-how__stage');
    li.append(h('strong', '', title), h('p', '', text), h('code', 'wf-how__file', api));
    list.append(li);
  }
  how.append(list);
  root.append(head, empty, host, how);

  let frame = 0;
  const paint = () => {
    frame = 0;
    const spans = trace.spans();
    host.hidden = spans.length === 0;
    empty.hidden = spans.length > 0;
    primitive.spans = spans;
  };
  // Events arrive in bursts (text deltas); one repaint per frame is enough.
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(paint);
  };

  return {
    element: root,
    begin() {
      trace.begin();
      schedule();
    },
    event(e) {
      trace.add(e);
      schedule();
    },
    finish(status) {
      trace.finish(status);
      schedule();
    },
    reset() {
      trace.reset();
      schedule();
    },
    destroy() {
      cancelAnimationFrame(frame);
      primitive.destroy();
      root.remove();
    }
  };
}
