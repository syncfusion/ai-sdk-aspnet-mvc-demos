/**
 * Syncfusion .NET AI SDK APIs a sample may use, with their user-guide pages.
 *
 * A sample's API tab lists the entries whose `match` is found in that sample's own source (its C# and JavaScript
 * files), so the list follows the code instead of being kept by hand.
 */
const UG = 'https://sf-ai-sdk-ug-docs.pages.dev/dotnet';
const page = (assembly, symbol) => `${UG}/api/${assembly}/${symbol}/`;
const CORE = 'Syncfusion.AI.Core';
const CONTRACT = 'Syncfusion.AI.Contract';
const PROVIDERS = 'Syncfusion.AI.Providers';
const GOVERNANCE = 'Syncfusion.AI.Governance';
const DIAGNOSTICS = 'Syncfusion.AI.Diagnostics';

const entry = (name, type, assembly, match, description, symbol = name) => ({
  name,
  type,
  assembly,
  url: page(assembly, symbol),
  match,
  description
});

export const API_CATALOG = [
  entry('SfRunner', 'Class', CORE, /new SfRunner\(/, 'Runs one agent turn: calls the model, runs tools, pauses for approval and records every step.'),
  entry('RunStreamingAsync', 'Method (SfRunner)', CORE, /\.RunStreamingAsync\(/, 'Starts a run and yields RunUpdate events (text.delta, tool.call, approval.requested, run.completed).', 'SfRunner'),
  entry('RunAsync', 'Method (SfRunner)', CORE, /\.RunAsync\(/, 'Runs a prompt to completion and returns the RunRecord.', 'SfRunner'),
  entry('ResumeStreamingAsync', 'Method (SfRunner)', CORE, /\.ResumeStreamingAsync\(/, 'Continues a run that paused for approval, with the user’s decision.', 'SfRunner'),
  entry('ResumeStream', 'Method (SfRunner)', CORE, /\.ResumeStream\(/, 'Continues a paused run from a ResumeRequest and returns a RunStreamResult.', 'SfRunner'),
  entry('Stream', 'Method (SfRunner)', CORE, /\.Stream\(/, 'Starts a run and returns a RunStreamResult: the updates, the text, the partial output and the final result of one run.', 'SfRunner'),
  entry('RunStreamResult', 'Class', CORE, /\bRunStreamResult\b|\.FullStream\b|\.PartialOutput\b/, 'The views of one streaming run: updates, typed events, text, partial output and the final result.'),
  entry('RunOptions', 'Record', CORE, /new RunOptions\b/, 'Per-run settings: run id, thread, schema, tools and call settings. Set with an object initializer.'),
  entry('OutputSchema', 'Class', CORE, /\bOutput\.(Object|Array|Json|Choice|Text)\b|\bOutputSchema\b/, 'The shape a run must answer in. The runner validates it and repairs it once.'),
  entry('PartialOutputEvent', 'Record', CONTRACT, /\b(PartialOutput|Element)Event\b/, 'A snapshot of the structured answer so far, or one finished array item.'),
  entry('ResumeRequest', 'Record', CORE, /\bResumeRequest\b/, 'The decision on a paused tool call: approved or denied, who decided and an edited input.'),
  entry('RunUpdate', 'Record', CORE, /\bRunUpdate\b|\bRunUpdateEventKinds\b/, 'One event of a streaming run, with its event kind and payload.'),
  entry('ContractTool', 'Class', CONTRACT, /\bContractTool\.Create\b|\bToolDeclaration\b/, 'Declares a tool: name, description, JSON input schema and whether it needs approval.'),
  entry('ModelCallSettings', 'Record', CONTRACT, /\bModelCallSettings\b/, 'Temperature and maximum output tokens for the model calls of a run.'),
  entry('ModelRetryOptions', 'Record', CORE, /\bModelRetryOptions\b/, 'How many times and how long a failing model call is retried before the run fails.'),
  entry('RouteInProcessEngine', 'Class', CORE, /new RouteInProcessEngine\(/, 'Picks a provider for each call and falls back to the next one when it fails.'),
  entry('RouteProvider', 'Record', CORE, /\bRouteProvider\b/, 'One provider and model the router may choose.'),
  entry('RunTelemetry', 'Class', CORE, /\bRunTelemetry\b/, 'Receives the spans and metrics of a run.'),
  entry('RunRecord', 'Record', CONTRACT, /\bRunRecord\b/, 'The record of one run: messages, spans, status, tokens and failure reason.'),
  entry('RunSpan', 'Record', CONTRACT, /\bRunSpan\b/, 'One step of a run: a model call, a tool call or a router hop, with timing and tokens.'),
  entry('ModelTurn', 'Record', CONTRACT, /\bModelTurn\b|\bModelChunk\b/, 'What one model call returns: text, tool calls and token counts.'),
  entry('IAIProvider', 'Interface', CONTRACT, /\bIAIProvider\b/, 'A model the runner can call: one provider class, or your own implementation.'),
  entry('OpenAIProvider', 'Class', PROVIDERS, /new OpenAIProvider\b/, 'Talks to OpenAI, or any server that speaks its chat-completions format. Settings are init properties.'),
  entry('AzureOpenAIProvider', 'Class', PROVIDERS, /new AzureOpenAIProvider\b/, 'Talks to Azure OpenAI. Settings are init properties.'),
  entry('AnthropicProvider', 'Class', PROVIDERS, /new AnthropicProvider\b/, 'Talks to Anthropic. Settings are init properties.'),
  entry('GeminiProvider', 'Class', PROVIDERS, /new GeminiProvider\b/, 'Talks to Google Gemini. Settings are init properties.'),
  entry('BedrockProvider', 'Class', PROVIDERS, /new BedrockProvider\b/, 'Talks to Amazon Bedrock. Settings are init properties.'),
  entry('OllamaProvider', 'Class', PROVIDERS, /new OllamaProvider\b/, 'Talks to an Ollama server. Settings are init properties.'),
  entry('DelegateProvider', 'Class', CORE, /new DelegateProvider\b/, 'A provider made from two functions, for simulated or wrapped models.'),
  entry('SfGuardrails', 'Class', GOVERNANCE, /new SfGuardrails\(/, 'Masks personal data and blocks prompt injection before and after the model.'),
  entry('SfToolAuthorization', 'Class', GOVERNANCE, /new SfToolAuthorization\(|\bIToolAuthorizationEnforcer\b/, 'App policy that allows, denies or requires approval for each tool call.'),
  entry('ComplianceAuditInMemorySink', 'Class', GOVERNANCE, /\bComplianceAuditInMemorySink\b/, 'Keeps the compliance audit events of a run in memory.'),
  entry('TenantIdentityContext', 'Record', CONTRACT, /\bTenantIdentityContext\b/, 'Tenant, user, roles and claims that guardrails and authorization read.'),
  entry('RunnerIdentity', 'Record', CONTRACT, /\bRunnerIdentity\b/, 'The signed-in tenant and user a run acts for. Set by the app, never by the model.'),
  entry('SfOtelExporter', 'Class', DIAGNOSTICS, /\bSfOtelExporter\b/, 'Exports runs as OpenTelemetry spans and estimates their cost.'),
  entry('ModelPricingTable', 'Record', CONTRACT, /\bModelPricingTable\b/, 'Price per million input and output tokens for a model.'),
  entry('RunStatusSpanScorer', 'Class', DIAGNOSTICS, /new RunStatusSpanScorer\(/, 'Scores a run by whether it and its spans completed.'),
  entry('GroundednessScorer', 'Class', DIAGNOSTICS, /new GroundednessScorer\(/, 'Scores whether the answer is supported by the tool results.'),
  entry('PiiLeakAbsenceScorer', 'Class', DIAGNOSTICS, /new PiiLeakAbsenceScorer\(/, 'Scores that no personal data appears in the answer.'),
  entry('ToolCallEquivalenceScorer', 'Class', DIAGNOSTICS, /new ToolCallEquivalenceScorer\(/, 'Scores whether the run called the expected tools.')
];

/** Catalog entries found in `source`, in catalog order. */
export const apisUsedIn = (source) => API_CATALOG.filter((api) => api.match.test(source));
