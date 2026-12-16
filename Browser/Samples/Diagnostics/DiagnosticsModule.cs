using System.Collections.Concurrent;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.CompilerServices;
using System.Text.Json;
using AiSdkSampleBrowser.Services;
using Syncfusion.AI.Contract;
using Syncfusion.AI.Core;

namespace AiSdkSampleBrowser.Samples.Observability;

/// <summary>What the page posts to start a run: one prompt and the Settings tab values.</summary>
public sealed record ObsRunRequest(string? Prompt, double? Temperature, int? MaxOutputTokens);

/// <summary>What the page posts to score a finished run again: the run.</summary>
public sealed record ObsEvaluateRequest(string? RunId);

/// <summary>A run kept for "Re-run evaluation", which scores the same answer without a model call.</summary>
public sealed record StoredRun(RunRecord Record, string Answer, double DurationMs, EvalCase Case, decimal? CostUsd);

/// <summary>
/// Observability and evaluation. One prompt runs through <see cref="SfRunner"/>; the text streams to the page, then the run
/// record is read for metrics, trace spans and cost, and the evaluation suite scores it. Nothing here is invented: every number
/// comes from the record or from a scorer.
/// </summary>
public sealed class DiagnosticsModule : ISampleModule
{
    public string Id => "diagnostics";

    private const string RunsKey = "diagnostics.runs";
    private const int MaxRuns = 20;

    public void Map(RouteGroupBuilder group)
    {
        group.MapPost("/run", async (ObsRunRequest body, ProviderSession session, BrowserSessions sessions, HttpContext http, CancellationToken cancellationToken) =>
        {
            if (string.IsNullOrWhiteSpace(body.Prompt))
                await Results.Json(new { error = "Choose a request." }, statusCode: StatusCodes.Status400BadRequest).ExecuteAsync(http);
            else if (session.Current is not { } access)
                await Results.Json(new { error = "Connect an AI provider to run this sample." }, statusCode: StatusCodes.Status409Conflict).ExecuteAsync(http);
            else
                await Ndjson.WriteAsync(http.Response, Run(access, sessions.Get(RunsKey, () => new ConcurrentDictionary<string, StoredRun>()), body, cancellationToken), cancellationToken);
        });

        group.MapPost("/evaluate", (ObsEvaluateRequest body, BrowserSessions sessions) =>
        {
            var runs = sessions.Get(RunsKey, () => new ConcurrentDictionary<string, StoredRun>());
            return body.RunId is { } id && runs.TryGetValue(id, out var run)
                ? Results.Json(Evaluate(run), Ndjson.Options)
                : Results.Json(new { error = "That run is no longer available." }, statusCode: StatusCodes.Status404NotFound);
        });
    }

    private static EvalReport Evaluate(StoredRun run) =>
        ObsEval.Run(run.Case, new EvalInput(run.Record, run.Answer, run.DurationMs), run.CostUsd);

    private static async IAsyncEnumerable<object> Run(ModelAccess access, ConcurrentDictionary<string, StoredRun> runs, ObsRunRequest body,
        [EnumeratorCancellation] CancellationToken cancellationToken)
    {
        var prompt = body.Prompt!;
        var model = access.Info.Model;
        var tool = new RunnerTool(
            new ToolDeclaration(ObsCases.StatusTool, "Report the status of a named service.",
                """{ "type": "object", "properties": { "service": { "type": "string" } }, "required": ["service"] }"""),
            (input, _) =>
            {
                using var doc = JsonDocument.Parse(input);
                var service = doc.RootElement.TryGetProperty("service", out var s) ? s.ToString() : "unknown";
                return Task.FromResult(JsonSerializer.Serialize(new { service, status = "healthy" }, Ndjson.Options));
            });
        var runner = new SfRunner(access.Provider)
        {
            Tools = [tool],
            Instructions = ObsCases.Instructions,
            IsSpanTimingEnabled = true,
            DefaultCallSettings = access.CallSettings(body.Temperature, body.MaxOutputTokens)
        };

        var watch = Stopwatch.StartNew();
        double? firstText = null;
        var answer = new System.Text.StringBuilder();
        RunRecord? record = null;
        string? error = null;
        await using var updates = runner.RunStreamingAsync(prompt, new RunOptions { IsEphemeral = true }, cancellationToken).GetAsyncEnumerator(cancellationToken);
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
            switch (update.EventKind)
            {
                case RunUpdateEventKinds.TextDelta when update.Payload.TryGetProperty("text", out var text) && text.GetString() is { Length: > 0 } delta:
                    firstText ??= watch.Elapsed.TotalMilliseconds;
                    answer.Append(delta);
                    yield return new { type = "text", text = delta };
                    break;
                case RunUpdateEventKinds.RunCompleted or RunUpdateEventKinds.RunFailed or RunUpdateEventKinds.RunCancelled:
                    record = JsonSerializer.Deserialize<RunRecord>(update.Payload.GetProperty("record").GetRawText(), JsonWireFormat.Options);
                    break;
            }
        }

        var wall = watch.Elapsed.TotalMilliseconds;
        if (record is null)
        {
            yield return new { type = "failed", message = ErrorText.Describe(error ?? "failed") };
            yield break;
        }

        var id = $"run-{runs.Count + 1}-{record.Id}";
        var cost = ObsCost.OfRun(record, model);
        var stored = new StoredRun(record, answer.ToString(), wall, ObsCases.For(prompt), cost);
        runs[id] = stored;
        yield return Describe(id, prompt, stored, firstText, model, body);
    }

    private static object Describe(string id, string prompt, StoredRun run, double? ttft, string fallbackModel, ObsRunRequest body)
    {
        var record = run.Record;
        var models = record.Spans.Where(s => s.Kind == RunSpanKind.Model).ToList();
        var ok = models.LastOrDefault(s => s.State == RunSpanState.Ok);
        var counted = models.Where(s => s.TokenCounts is not null).ToList();
        var detail = string.Join(' ', record.Spans.Select(s => s.Attributes?.GetValueOrDefault("sf.ai.error.message")).Where(m => m is not null));
        var durations = record.Spans.Where(s => s.DurationMs is not null).Select(s => (s.StartMs ?? 0) + s.DurationMs!.Value).ToList();
        var retries = models.Count(s => s.State == RunSpanState.Error);
        return new
        {
            type = "run",
            id,
            traceId = record.Id,
            prompt,
            answer = run.Answer,
            status = record.Status == RunStatus.Cancelled ? "stopped" : record.Status == RunStatus.Completed ? "completed" : "failed",
            outcome = record.Status == RunStatus.Completed ? (retries > 0 ? "recovered" : "success") : record.Status == RunStatus.Cancelled ? "stopped" : "failed",
            message = record.Status == RunStatus.Failed ? ErrorText.Describe($"{record.FailureReason} {detail}") : null,
            @case = new { run.Case.Id, run.Case.Label },
            provider = ok?.Provider,
            modelId = string.IsNullOrEmpty(ok?.ModelId) ? fallbackModel : ok.ModelId,
            durationMs = durations.Count > 0 ? Math.Round(durations.Max()) : Math.Round(run.DurationMs),
            ttftMs = ttft is { } t ? Math.Round(t) : (double?)null,
            inputTokens = counted.Count > 0 ? counted.Sum(s => s.TokenCounts!.Input) : (int?)null,
            outputTokens = counted.Count > 0 ? counted.Sum(s => s.TokenCounts!.Output) : (int?)null,
            costUsd = run.CostUsd,
            retries,
            toolCalls = record.Spans.Count(s => s.Kind == RunSpanKind.Tool),
            errorCode = record.FailureReason?.ToString(),
            spans = record.Spans.Select(s => new
            {
                kind = s.Kind.ToString().ToLowerInvariant(),
                state = s.State.ToString().ToLowerInvariant(),
                startMs = s.StartMs,
                durationMs = s.DurationMs,
                tool = s.ToolName,
                provider = s.Provider,
                modelId = s.ModelId,
                costUsd = s.Kind == RunSpanKind.Model ? ObsCost.Estimate(string.IsNullOrEmpty(s.ModelId) ? fallbackModel : s.ModelId, s.TokenCounts) : null,
                inputTokens = s.TokenCounts?.Input,
                outputTokens = s.TokenCounts?.Output,
                ttftMs = s.Attributes is { } a && a.TryGetValue("sf.ai.time_to_first_token_ms", out var raw)
                    && double.TryParse(raw, NumberStyles.Float, CultureInfo.InvariantCulture, out var ms) ? ms : (double?)null,
                error = s.Attributes?.GetValueOrDefault("sf.ai.error.message")
            }),
            evaluation = record.Status == RunStatus.Cancelled ? null : Evaluate(run)
        };
    }
}
