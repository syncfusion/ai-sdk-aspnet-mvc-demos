import { AGENT_LABEL } from './settings.js';

/**
 * Turns one prompt's NDJSON events into spans for the EJ2 AgentTrace primitive: prompt guard, router hand-off, then per
 * specialist an agent span holding its model calls, tool calls and approval waits. Metadata only: names, times, counts and
 * tokens. It never keeps message text, tool arguments or tool results.
 */
const REPLY_LABEL = { greeting: 'Greeting', thanks: 'Thanks', outOfScope: 'Out of scope', historyReadOnly: 'History is read-only', clarify: 'Needs clarification' };

export function createRunTrace(now = () => performance.now()) {
  let list = [];
  let t0 = 0;
  let seq = 0;
  let agentSpan;
  let model;
  const at = () => now() - t0;
  const find = (id) => list.find((s) => s.id === id);
  const push = (span) => {
    list.push(span);
    return span;
  };
  const id = (prefix) => `${prefix}-${++seq}`;

  const closeModel = () => {
    if (model) {
      model.endTime = at();
      model.status = 'Completed';
      model = undefined;
    }
  };
  const openModel = () => {
    closeModel();
    if (!agentSpan) return;
    model = push({ id: id('model'), parentId: agentSpan.id, name: 'Model call', kind: 'Model', status: 'Running', startTime: at(), agentName: agentSpan.agentName, attributes: { api: 'SfRunner.RunStreamingAsync' } });
  };
  const stage = (name, status, note) => {
    const t = at();
    push({ id: id('stage'), name, kind: 'Custom', status, startTime: t, endTime: t, attributes: { note } });
  };
  const clear = () => {
    list = [];
    seq = 0;
    agentSpan = undefined;
    model = undefined;
  };

  return {
    begin() {
      clear();
      t0 = now();
    },
    reset: clear,
    finish(status) {
      closeModel();
      const t = at();
      for (const s of list) {
        if (s.endTime !== undefined) continue;
        s.endTime = t;
        s.status = status === 'completed' ? 'Completed' : status === 'failed' ? 'Failed' : 'Cancelled';
        if (s.approval === 'Pending') s.approval = 'Rejected';
      }
    },
    spans: () => list.map((s) => ({ ...s })),
    add(event) {
      switch (event.kind) {
        case 'refusal':
          stage('Prompt refused', 'Completed', 'Prompt guard stopped the request before any model ran');
          break;
        case 'fixedReply':
          stage('Fixed reply', 'Completed', 'Answered without a model call');
          break;
        case 'routerFailed':
          stage('Router failed', 'Failed', event.failure.code);
          break;
        case 'routed': {
          const start = Math.max(0, at() - event.ms - event.guardMs);
          const target = event.decision.intents.length ? event.decision.intents.map((a) => AGENT_LABEL[a] ?? a).join(' + ') : (REPLY_LABEL[event.decision.reply] ?? 'Reply');
          push({
            id: id('guard'), name: 'Prompt guard', kind: 'Custom', status: 'Completed', startTime: start, endTime: start + event.guardMs,
            attributes: { api: 'SfGuardrails.InspectInputAsync', findings: event.findings.length ? event.findings.join(', ') : 'none' }
          });
          push({
            id: id('router'), name: 'Router', kind: 'Handoff', status: 'Completed', startTime: start + event.guardMs, endTime: start + event.guardMs + event.ms,
            agentName: 'Router', targetAgentName: target, inputTokens: event.inputTokens ?? undefined, outputTokens: event.outputTokens ?? undefined,
            attributes: { api: 'SfRunner.RunAsync', decidedBy: event.source === 'fast' ? 'fast path (no model)' : 'model', confidence: event.decision.confidence }
          });
          break;
        }
        case 'agentStarted': {
          // Resuming after an approval keeps the same run id: continue its span, do not start another.
          const existing = find(`agent-${event.runId}`);
          if (existing) {
            agentSpan = existing;
            existing.status = 'Running';
            existing.endTime = undefined;
          } else {
            const label = AGENT_LABEL[event.agent] ?? event.agent;
            agentSpan = push({ id: `agent-${event.runId}`, name: label, kind: 'Agent', status: 'Running', startTime: at(), agentName: label, attributes: { api: 'SfRunner.RunStreamingAsync' } });
          }
          openModel();
          break;
        }
        case 'update': {
          const u = event.update;
          const p = u.payload;
          if (!agentSpan) break;
          if (u.eventKind === 'tool.call') {
            closeModel();
            push({ id: `tool-${p.toolCallId}`, parentId: agentSpan.id, name: String(p.toolName), kind: 'Tool', status: 'Running', startTime: at(), agentName: agentSpan.agentName, attributes: { api: 'tool handler' } });
          } else if (u.eventKind === 'tool.result') {
            // After an approval the tool continues as a second segment, so the customer's wait is not counted as tool time.
            const tool = find(`tool-${p.toolCallId}-after`) ?? find(`tool-${p.toolCallId}`);
            if (tool) {
              tool.endTime = at();
              tool.status = p.failed ? 'Failed' : 'Completed';
            }
            openModel();
          } else if (u.eventKind === 'approval.requested') {
            closeModel();
            const callId = String(p.toolCallId);
            const tool = find(`tool-${callId}`);
            if (tool) {
              tool.endTime = at();
              tool.status = 'Completed';
            }
            push({ id: `approval-${callId}`, parentId: agentSpan.id, name: `Approval: ${p.toolName}`, kind: 'Approval', status: 'Waiting', approval: 'Pending', startTime: at(), attributes: { api: 'SfRunner.ResumeStream' } });
          } else if (u.eventKind === 'run.completed' || u.eventKind === 'run.failed' || u.eventKind === 'run.cancelled') closeModel();
          break;
        }
        case 'reviewClosed': {
          const a = find(`approval-${event.toolCallId}`);
          if (a) {
            a.endTime = at();
            a.approval = event.outcome === 'approved' ? 'Approved' : 'Rejected';
            a.status = event.outcome === 'approved' ? 'Completed' : 'Cancelled';
            a.approvedBy = event.outcome === 'approved' ? 'Customer' : undefined;
            a.attributes = { api: 'SfRunner.ResumeStream', outcome: event.outcome };
            // Time on the card is the customer's: the agent span records it so its length can be read against the summary's duration.
            const parent = a.parentId ? find(a.parentId) : undefined;
            if (parent) parent.attributes = { ...parent.attributes, waitingForCustomerMs: Number(parent.attributes?.waitingForCustomerMs ?? 0) + (a.endTime - a.startTime) };
            const tool = find(`tool-${event.toolCallId}`);
            if (tool && event.outcome === 'approved')
              push({ id: `tool-${event.toolCallId}-after`, parentId: a.parentId, name: `${tool.name} (after approval)`, kind: 'Tool', status: 'Running', startTime: at(), agentName: tool.agentName, attributes: { api: 'tool handler' } });
            else if (tool) tool.status = 'Cancelled';
          }
          break;
        }
        case 'precheckDenied': {
          const a = [...list].reverse().find((s) => s.kind === 'Approval' && s.approval === 'Pending');
          if (a) {
            a.endTime = at();
            a.approval = 'Rejected';
            a.status = 'Cancelled';
            a.attributes = { outcome: "denied by the bank's own check before any card opened" };
          } else stage('Tool denied by pre-check', 'Completed', event.toolName);
          break;
        }
        case 'runFailed':
          closeModel();
          if (agentSpan) {
            agentSpan.status = 'Failed';
            agentSpan.endTime = at();
            agentSpan.errorText = event.failure.code;
          }
          break;
        case 'insights': {
          closeModel();
          const i = event.insights;
          const agent = find(`agent-${i.runId}`);
          if (agent) {
            agent.endTime = at();
            agent.status = i.status === 'completed' ? 'Completed' : agent.status === 'Failed' || i.status === 'failed' ? 'Failed' : i.status === 'cancelled' ? 'Cancelled' : 'Completed';
            agent.inputTokens = i.inputTokens ?? undefined;
            agent.outputTokens = i.outputTokens ?? undefined;
            if (i.costUsd !== null && i.costUsd !== undefined) agent.cost = i.costUsd;
            agent.model = i.modelDescription;
            // Model calls come back from the run record in order; they carry the provider, model id and token counts.
            const models = list.filter((s) => s.kind === 'Model' && s.parentId === agent.id);
            i.modelCalls.forEach((c, n) => {
              const span = models[n];
              if (!span) return;
              span.provider = c.provider;
              span.model = c.modelId;
              span.inputTokens = c.inputTokens ?? undefined;
              span.outputTokens = c.outputTokens ?? undefined;
            });
          }
          break;
        }
        default:
          break;
      }
    }
  };
}
