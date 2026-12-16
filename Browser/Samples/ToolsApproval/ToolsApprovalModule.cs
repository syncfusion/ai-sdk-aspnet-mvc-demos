using System.Collections.Concurrent;
using System.Runtime.CompilerServices;
using System.Text.Json;
using AiSdkSampleBrowser.Services;
using Syncfusion.AI.Contract;
using Syncfusion.AI.Core;

namespace AiSdkSampleBrowser.Samples.ToolsApproval;

/// <summary>What the page posts to start a check: one prompt and the Settings tab values.</summary>
public sealed record ToolsRunRequest(string? Prompt, double? Temperature, int? MaxOutputTokens);

/// <summary>The person's choice on an approval card: `approved`, `declined` or `cancelled`.</summary>
public sealed record DecisionRequest(string? RunId, string? ToolCallId, string? Decision);

/// <summary>
/// Tool calling, authorization and approval. One prompt runs through <see cref="SfRunner"/> with a trusted identity
/// (tenant and scopes fixed here, never set by the model). The SDK checks the arguments, then asks <see cref="ToolsAuthorization"/>
/// for a decision, then pauses a gated call for approval. The run stays open on this response: the page gets an `approval`
/// event, posts the person's choice to `/decide`, and the run resumes and keeps streaming.
/// </summary>
public sealed class ToolsApprovalModule : ISampleModule
{
    public string Id => "tools-approval";

    /// <summary>The identity holds both scopes the sample's gated tools need.</summary>
    private static readonly string[] DefaultScopes = ["billing.refund", "orders.write"];

    private static readonly Dictionary<string, string> NotDone = new()
    {
        ["process_order_refund"] = "No refund was issued.",
        ["update_shipping_address"] = "The address was not changed."
    };

    /// <summary>Approval cards waiting for the person, by run and tool call.</summary>
    private static readonly ConcurrentDictionary<string, TaskCompletionSource<string>> Waiting = new();

    private const string DataKey = "tools-approval.data";

    public void Map(RouteGroupBuilder group)
    {
        group.MapPost("/reset", (BrowserSessions sessions) =>
        {
            sessions.Replace(DataKey, new ToolsData());
            return Results.NoContent();
        });

        group.MapPost("/decide", (DecisionRequest body) =>
        {
            var decision = body.Decision is "approved" or "declined" or "cancelled" ? body.Decision : "declined";
            return Waiting.TryRemove($"{body.RunId}:{body.ToolCallId}", out var waiting) && waiting.TrySetResult(decision)
                ? Results.Json(new { status = "ok" })
                // Settled already, or never opened: a replayed decision never approves.
                : Results.Json(new { status = "stale" }, statusCode: StatusCodes.Status409Conflict);
        });

        group.MapPost("/run", async (ToolsRunRequest body, ProviderSession session, BrowserSessions sessions, HttpContext http, CancellationToken cancellationToken) =>
        {
            if (string.IsNullOrWhiteSpace(body.Prompt))
                await Results.Json(new { error = "Choose a request." }, statusCode: StatusCodes.Status400BadRequest).ExecuteAsync(http);
            else if (session.Current is not { } access)
                await Results.Json(new { error = "Connect an AI provider to run this sample." }, statusCode: StatusCodes.Status409Conflict).ExecuteAsync(http);
            else
                await Ndjson.WriteAsync(http.Response, Run(access, sessions.Get(DataKey, () => new ToolsData()), body, cancellationToken), cancellationToken);
        });
    }

    private static async IAsyncEnumerable<object> Run(ModelAccess access, ToolsData data, ToolsRunRequest body, [EnumeratorCancellation] CancellationToken cancellationToken)
    {
        var identity = new TenantIdentityContext(ToolsData.Tenants[0].Id, ToolsCatalog.UserId, DefaultScopes.ToHashSet(), new Dictionary<string, string>());
        var log = new ToolLog();
        var authorization = new ToolsAuthorization(data);
        var ledger = new ApprovalLedger(identity);
        var runner = new SfRunner(access.Provider)
        {
            Tools = ToolsCatalog.Create(data, log),
            Identity = identity,
            Authorization = authorization,
            Instructions = ToolsCatalog.Instructions,
            StopWhen = [StopConditions.IsStepCount(ToolsCatalog.MaxToolRounds + 1)],
            IsSpanTimingEnabled = true,
            DefaultCallSettings = access.CallSettings(body.Temperature, body.MaxOutputTokens)
        };

        var seen = new Dictionary<string, string>();
        var decisions = new Dictionary<string, string>();
        var reported = new HashSet<string>();
        var handlersSeen = 0;
        RunRecord? record = null;
        string? error = null;

        yield return new { type = "status", text = "Checking permissions…" };
        IAsyncEnumerable<RunUpdate>? stream = runner.RunStreamingAsync(body.Prompt!, new RunOptions { IsEphemeral = true }, cancellationToken);
        while (stream is not null)
        {
            IAsyncEnumerable<RunUpdate>? next = null;
            await using var updates = stream.GetAsyncEnumerator(cancellationToken);
            while (true)
            {
                try
                {
                    if (!await updates.MoveNextAsync()) break;
                }
                catch (Exception exception) when (exception is not OperationCanceledException)
                {
                    error = exception.Message;
                    break;
                }
                var update = updates.Current;
                var payload = update.Payload;
                switch (update.EventKind)
                {
                    case RunUpdateEventKinds.TextDelta when payload.TryGetProperty("text", out var text) && text.GetString() is { Length: > 0 } delta:
                        yield return new { type = "text", text = delta };
                        break;
                    case RunUpdateEventKinds.ToolCall:
                        seen[Str(payload, "toolCallId")] = Str(payload, "toolName");
                        yield return new { type = "status", text = "Evaluating scopes…" };
                        break;
                    case RunUpdateEventKinds.ToolResult:
                    {
                        var id = Str(payload, "toolCallId");
                        var handlerRan = log.Count > handlersSeen;
                        handlersSeen = log.Count;
                        var failed = payload.TryGetProperty("failed", out var f) && f.ValueKind == JsonValueKind.True;
                        if (Outcome(id, Str(payload, "toolName"), Str(payload, "text"), failed, handlerRan, authorization, decisions, reported) is { } outcome)
                            yield return outcome;
                        break;
                    }
                    case RunUpdateEventKinds.ApprovalRequested:
                    {
                        var toolCallId = Str(payload, "toolCallId");
                        var toolName = Str(payload, "toolName");
                        var input = payload.TryGetProperty("input", out var i) ? i.Clone() : JsonDocument.Parse("{}").RootElement;
                        var inputJson = input.GetRawText();
                        ledger.Open(update.RunId, toolCallId, inputJson);
                        yield return new { type = "status", text = "Awaiting approval…" };
                        ToolsAuthorization.ToolScopes.TryGetValue(toolName, out var scope);
                        yield return new
                        {
                            type = "approval", runId = update.RunId, toolCallId, toolName, input,
                            policy = new { label = "Requires explicit user approval", scope }
                        };
                        var key = $"{update.RunId}:{toolCallId}";
                        var waiting = Waiting[key] = new TaskCompletionSource<string>(TaskCreationOptions.RunContinuationsAsynchronously);
                        string decision;
                        try { decision = await waiting.Task.WaitAsync(cancellationToken); }
                        finally { Waiting.TryRemove(key, out _); }
                        // One decision per pause: the ledger refuses a second settle of the same pause.
                        var settled = ledger.Settle(update.RunId, toolCallId, inputJson, identity, decision == "approved");
                        decisions[toolCallId] = settled.Approved ? "approved" : decision == "approved" ? "declined" : decision;
                        yield return new { type = "status", text = settled.Approved ? "Running the tool…" : "Stopping, nothing was changed…" };
                        var reason = settled.Approved ? null : decision == "cancelled" ? "Stopped by the reviewer." : "Declined by the reviewer.";
                        next = runner.ResumeStream(
                            new ResumeRequest(update.RunId, toolCallId, settled.Approved, reason, identity), cancellationToken: cancellationToken).Updates;
                        break;
                    }
                    case RunUpdateEventKinds.RunCompleted or RunUpdateEventKinds.RunFailed or RunUpdateEventKinds.RunCancelled:
                        record = JsonSerializer.Deserialize<RunRecord>(payload.GetProperty("record").GetRawText(), JsonWireFormat.Options);
                        break;
                }
            }
            stream = error is null ? next : null;
        }

        // The SDK may skip the result event of a call it did not run; the decision and the reason are still known.
        foreach (var (id, toolName) in seen)
            if (Outcome(id, toolName, "", true, false, authorization, decisions, reported, onlyKnown: true) is { } late)
                yield return late;

        if (record is null || record.Status == RunStatus.Failed)
        {
            var detail = record is null ? error ?? "failed" : $"{record.FailureReason} {string.Join(' ', record.Spans.Select(s => s.Attributes?.GetValueOrDefault("sf.ai.error.message")).Where(m => m is not null))}";
            yield return new { type = "done", status = "failed", message = ErrorText.Describe(detail) };
        }
        else
            yield return new { type = "done", status = record.Status.ToString().ToLowerInvariant() };
    }

    /// <summary>
    /// What happened to one tool call, told once: blocked by the policy (with its reason), declined or cancelled by the
    /// person, ran, rejected before the policy because its arguments were invalid, or failed in its handler.
    /// </summary>
    private static object? Outcome(string id, string toolName, string text, bool failed, bool handlerRan, ToolsAuthorization authorization,
        Dictionary<string, string> decisions, HashSet<string> reported, bool onlyKnown = false)
    {
        if (reported.Contains(id)) return null;
        decisions.TryGetValue(id, out var decision);
        string kind, outcomeText;
        if (authorization.Reasons.TryGetValue(id, out var reason)) (kind, outcomeText) = ("blocked", reason);
        else if (decision is "declined" or "cancelled")
            (kind, outcomeText) = (decision, $"{(decision == "declined" ? "Declined" : "Stopped")}. {NotDone.GetValueOrDefault(toolName, "The tool did not run.")}");
        else if (onlyKnown) return null;
        else if (!failed) (kind, outcomeText) = ("ran", text);
        else (kind, outcomeText) = (handlerRan ? "failed" : "invalid", text);
        reported.Add(id);
        return new { type = "outcome", kind, toolName, text = outcomeText };
    }

    private static string Str(JsonElement payload, string name) =>
        payload.TryGetProperty(name, out var value) && value.ValueKind != JsonValueKind.Null ? value.ToString() : "";
}
