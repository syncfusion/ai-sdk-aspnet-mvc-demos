using System.Runtime.CompilerServices;
using System.Text.Json;
using AiSdkSampleBrowser.Services;
using Syncfusion.AI.Contract;
using Syncfusion.AI.Core;

namespace AiSdkSampleBrowser.Samples.ModelsFallback;

/// <summary>One entry of a model select. `BaseId` is the provider id the router uses; a simulated entry is a provider that is not connected.</summary>
public sealed record ModelChoice(string? Id, string? BaseId, string? ProviderLabel, string? ModelId, bool Simulate);

/// <summary>What the page posts for one Start: both selects and the Settings tab values.</summary>
public sealed record FallbackRequest(
    ModelChoice? Primary, ModelChoice? Fallback, string? Mode, int? Retry, int? BackoffMs,
    double? Temperature, int? MaxOutputTokens);

/// <summary>
/// Providers, model switching, and fallback. One fixed request goes through <see cref="RouteInProcessEngine"/> with a primary and
/// a fallback model; <see cref="SfRunner"/> retries, backs off and fails over. The page gets the streamed answer and, last, the
/// "attempt outcomes" rows read from the run record.
/// </summary>
public sealed class ModelsFallbackModule : ISampleModule
{
    public string Id => "models-fallback";

    /// <summary>The request every test sends: fixed text, not a chat box.</summary>
    public const string Prompt = "Draft a polite reply to a customer whose order arrived late, and offer a refund or a replacement.";

    public const string Instructions = "You are a helpful assistant. Answer in two short sentences, in plain words.";

    private const int MaxDelayMs = 2000;
    private const int ThresholdMs = 15000;

    public void Map(RouteGroupBuilder group)
    {
        group.MapPost("/run", async (FallbackRequest body, ProviderSession session, HttpContext http, CancellationToken cancellationToken) =>
        {
            if (body.Primary is null || string.IsNullOrEmpty(body.Primary.BaseId))
                await Results.Json(new { error = "Choose a primary model." }, statusCode: StatusCodes.Status400BadRequest).ExecuteAsync(http);
            else if (session.Current is not { } access)
                await Results.Json(new { error = "Connect an AI provider to run this sample." }, statusCode: StatusCodes.Status409Conflict).ExecuteAsync(http);
            else
                await Ndjson.WriteAsync(http.Response, Run(access, body, cancellationToken), cancellationToken);
        });
    }

    private static string ChoiceName(ModelChoice c) =>
        c.Simulate || string.IsNullOrEmpty(c.ModelId) ? c.ProviderLabel ?? c.BaseId ?? "model" : $"{c.ProviderLabel} \u00b7 {c.ModelId}";

    private static async IAsyncEnumerable<object> Run(ModelAccess access, FallbackRequest body, [EnumeratorCancellation] CancellationToken cancellationToken)
    {
        var mode = body.Mode ?? "fail503";
        var maxAttempts = Math.Clamp(body.Retry ?? 1, 1, 5);
        var backoffMs = Math.Clamp(body.BackoffMs ?? 450, 0, 5000);
        const int thresholdMs = ThresholdMs;
        var primary = body.Primary!;
        // A local primary has the primary only in its chain: the cloud is asked for permission afterwards.
        var local = mode == "localCloud" && primary.Simulate;
        var entries = local || body.Fallback is null ? [primary] : new[] { primary, body.Fallback };
        var state = new RunState();
        var live = SimulatedFailures.Live(access);
        var chain = entries.Select((c, i) => new RouteProvider(c.BaseId!, c.ModelId ?? "model", IsLocalOrOnPrem: local && i == 0)).ToList();
        var adapters = new Dictionary<string, Adapter>();
        for (var i = 0; i < entries.Length; i++)
        {
            var c = entries[i];
            adapters[c.BaseId!] = i == 0
                ? c.Simulate ? SimulatedFailures.FailingPrimary(live, mode, state, maxAttempts, thresholdMs) : live
                : SimulatedFailures.GuardedFallback(c.Simulate ? SimulatedFailures.Unavailable() : live, state);
        }
        var names = entries.Select(ChoiceName).ToList();
        var simulated = new Dictionary<string, string>();
        if (primary.Simulate) simulated[primary.BaseId!] = mode;
        if (body.Fallback is { Simulate: true } f && !local && entries.Length > 1) simulated[f.BaseId!] = "fail503";

        var providers = entries
            .Select((c, i) => adapters[c.BaseId!].ToProvider(c.BaseId!, c.ModelId ?? "model", local && i == 0))
            .ToList();
        var runner = new SfRunner(providers)
        {
            Tools = [new RunnerTool(
                new ToolDeclaration(SimulatedFailures.StatusTool, "Report the status of a named service.",
                    """{ "type": "object", "properties": { "service": { "type": "string" } }, "required": ["service"] }"""),
                (input, _) =>
                {
                    using var doc = JsonDocument.Parse(input);
                    var service = doc.RootElement.TryGetProperty("service", out var s) ? s.ToString() : "unknown";
                    return Task.FromResult(JsonSerializer.Serialize(new { service, status = "healthy" }, Ndjson.Options));
                })],
            Router = new RouteInProcessEngine(chain),
            Retry = new ModelRetryOptions(maxAttempts, backoffMs, Math.Max(MaxDelayMs, backoffMs), "none"),
            ModelCallTimeoutMs = thresholdMs,
            Instructions = Instructions,
            IsSpanTimingEnabled = true,
            DefaultCallSettings = access.CallSettings(body.Temperature, body.MaxOutputTokens)
        };

        RunRecord? record = null;
        string? error = null;
        await using var updates = runner.RunStreamingAsync(Prompt, new RunOptions { IsEphemeral = true }, cancellationToken).GetAsyncEnumerator(cancellationToken);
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
            var payload = updates.Current.Payload;
            switch (updates.Current.EventKind)
            {
                case RunUpdateEventKinds.TextDelta when payload.TryGetProperty("text", out var text) && text.GetString() is { Length: > 0 } delta:
                    state.Stop ??= "text";
                    yield return new { type = "text", text = delta };
                    break;
                case RunUpdateEventKinds.ToolCall:
                    state.Stop = "tool";
                    break;
                case RunUpdateEventKinds.SpanRecorded when payload.TryGetProperty("span", out var span) && Progress(span, names) is { } progress:
                    yield return new { type = "status", text = progress };
                    break;
                case RunUpdateEventKinds.RunCompleted or RunUpdateEventKinds.RunFailed or RunUpdateEventKinds.RunCancelled:
                    record = JsonSerializer.Deserialize<RunRecord>(payload.GetProperty("record").GetRawText(), JsonWireFormat.Options);
                    break;
            }
        }

        if (record is null)
        {
            yield return new { type = "done", status = "failed", stop = state.Stop, message = ErrorText.Describe(error ?? "failed") };
            yield break;
        }
        var outcome = FallbackOutcome.Build(record, new OutcomeContext(
            chain.Select(c => c.ProviderId).ToList(), names, simulated, mode, state.Stop, maxAttempts, backoffMs, Math.Max(MaxDelayMs, backoffMs), thresholdMs));
        var detail = string.Join(' ', record.Spans.Select(s => s.Attributes?.GetValueOrDefault("sf.ai.error.message")).Where(m => m is not null));
        yield return new
        {
            type = "done",
            status = record.Status.ToString().ToLowerInvariant(),
            stop = state.Stop,
            rows = outcome.Rows,
            served = outcome.Served,
            failed = outcome.Failed,
            message = outcome.Failed ? ErrorText.Describe($"{record.FailureReason} {detail}") : null
        };
    }

    /// <summary>A progress line when a span says the primary failed or the router is switching provider.</summary>
    private static string? Progress(JsonElement span, IReadOnlyList<string> names)
    {
        var kind = span.TryGetProperty("kind", out var k) ? k.GetString() : null;
        var state = span.TryGetProperty("state", out var s) ? s.GetString() : null;
        if (kind == "router" && span.TryGetProperty("attributes", out var attributes)
            && attributes.TryGetProperty("sf.ai.router.fallback_hops", out var hops) && int.TryParse(hops.GetString(), out var count) && count > 0)
            return $"{names[0]} failed. Attempting {(names.Count > 1 ? names[1] : "the fallback")}…";
        return kind == "model" && state == "error" ? $"{names[0]} failed. Retrying or switching…" : null;
    }
}
