using System.Text.Json.Nodes;
using AiSdkSampleBrowser.Services;

namespace AiSdkSampleBrowser.Samples.AiWorkflow;

/// <summary>What the page posts to send a prompt: the text and the Settings tab values.</summary>
public sealed record WorkflowRunRequest(string? Prompt, double? Temperature, int? MaxOutputTokens);

/// <summary>The customer's answer to a review card. `EditedArguments` holds only what the card lets them change.</summary>
public sealed record WorkflowDecision(string? ToolCallId, string? Result, JsonObject? EditedArguments);

/// <summary>An account number typed on a review card, on its way to the vault.</summary>
public sealed record VaultRequest(string? AccountNumber);

/// <summary>`Fresh` starts the whole visit again (a new bank); otherwise only the conversation is cleared.</summary>
public sealed record ResetRequest(bool? Fresh);

/// <summary>
/// All functionalities: a banking assistant. One prompt goes through the scope gate, the input guardrails and an intent router,
/// then to one of four specialist agents with their tools. A tool that changes money or contacts pauses the run for a review card.
/// The run, its review pause and its resume all stay on one NDJSON response; see <see cref="WorkflowOrchestrator"/>.
/// </summary>
public sealed class AiWorkflowModule : ISampleModule
{
    public string Id => "ai-workflow";

    private const string SessionKey = "ai-workflow.session";

    public void Map(RouteGroupBuilder group)
    {
        BankEndpoints.Map(group);

        group.MapPost("/reset", (ResetRequest? body, BrowserSessions sessions) =>
        {
            if (body?.Fresh == true) sessions.Replace(SessionKey, new WorkflowSession());
            else sessions.Get(SessionKey, () => new WorkflowSession()).Clear();
            return Results.NoContent();
        });

        group.MapPost("/vault", (VaultRequest body, BrowserSessions sessions) =>
        {
            var digits = ContactRules.StripSeparators(body.AccountNumber ?? "");
            // The number goes into the vault; the page, the transcript and the model only ever see the reference.
            return ContactRules.IsValidAccount(digits)
                ? Results.Json(new { reference = sessions.Get(SessionKey, () => new WorkflowSession()).Vault.Put(digits) })
                : Results.Json(new { error = ContactRules.InvalidAccountMessage }, statusCode: StatusCodes.Status400BadRequest);
        });

        group.MapPost("/decide", (WorkflowDecision body, BrowserSessions sessions) =>
        {
            var session = sessions.Get(SessionKey, () => new WorkflowSession());
            var answer = new ReviewAnswer(body.Result == "approved" ? "approved" : "denied", body.EditedArguments);
            // A decision for a card that is not open (answered already, expired, or never shown) never approves anything.
            return body.ToolCallId is { } id && session.Waiting.TryRemove(id, out var waiting) && waiting.TrySetResult(answer)
                ? Results.Json(new { status = "ok" })
                : Results.Json(new { status = "stale" }, statusCode: StatusCodes.Status409Conflict);
        });

        group.MapGet("/audit", async (BrowserSessions sessions) =>
        {
            var session = sessions.Get(SessionKey, () => new WorkflowSession());
            var tenant = WorkflowGovernance.Identity.TenantId;
            var (routerCost, spans) = session.Spans.Snapshot();
            return Results.Json(new
            {
                intact = await session.Audit.VerifyHashChainIntegrityAsync(tenant),
                records = session.Audit.GetRecords(tenant).TakeLast(100).Select(r => new
                {
                    timestampUtc = r.TimestampUtc, eventType = r.EventType, toolName = r.ToolName, isApproved = r.IsApproved, runId = r.RunId
                }),
                routerCostUsd = routerCost, spans
            }, Ndjson.Options);
        });

        group.MapPost("/run", async (WorkflowRunRequest body, ProviderSession provider, BrowserSessions sessions, HttpContext http, CancellationToken cancellationToken) =>
        {
            if (string.IsNullOrWhiteSpace(body.Prompt))
                await Results.Json(new { error = "Enter a prompt first." }, statusCode: StatusCodes.Status400BadRequest).ExecuteAsync(http);
            else if (provider.Current is not { } access)
                await Results.Json(new { error = "Connect an AI provider to run this sample." }, statusCode: StatusCodes.Status409Conflict).ExecuteAsync(http);
            else
            {
                var session = sessions.Get(SessionKey, () => new WorkflowSession());
                var settings = WorkflowSettings.From(body.Temperature, body.MaxOutputTokens);
                await Ndjson.WriteAsync(http.Response, new WorkflowOrchestrator(session, access, settings).Send(body.Prompt, cancellationToken), cancellationToken);
            }
        });
    }
}
