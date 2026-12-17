using System.Runtime.CompilerServices;
using System.Text.Json;
using AiSdkSampleBrowser.Services;
using Syncfusion.AI.Contract;
using Syncfusion.AI.Core;

namespace AiSdkSampleBrowser.Samples.Generation;

/// <summary>What the page posts to start a run: one prompt and the Settings tab values.</summary>
public sealed record GenerationRequest(string? Prompt, string? Mode, double? Temperature, int? MaxOutputTokens);

/// <summary>
/// Generation and streaming. One prompt goes to <see cref="SfRunner"/>; in Stream mode every text delta is written to the
/// page as one NDJSON line, in Buffered mode the finished answer arrives in the last line. Closing the connection
/// (the page's Stop) cancels the request token, which cancels the run.
/// </summary>
public sealed class GenerationModule : ISampleModule
{
    /// <summary>System instructions: they shape every answer. Sent with every request.</summary>
    public const string Instructions = "You are a concise assistant. Always answer in Markdown, using short bullet points.";

    public string Id => "generation";

    public void Map(RouteGroupBuilder group) =>
        group.MapPost("/stream", async (GenerationRequest body, ProviderSession session, HttpContext http, CancellationToken cancellationToken) =>
        {
            if (string.IsNullOrWhiteSpace(body.Prompt))
                await Results.Json(new { error = "Choose a request." }, statusCode: StatusCodes.Status400BadRequest).ExecuteAsync(http);
            else if (session.Current is not { } access)
                await Results.Json(new { error = "Connect an AI provider to run this sample." }, statusCode: StatusCodes.Status409Conflict).ExecuteAsync(http);
            else
                await Ndjson.WriteAsync(http.Response, Run(access, body, cancellationToken), cancellationToken);
        });

    private static async IAsyncEnumerable<object> Run(ModelAccess access, GenerationRequest body, [EnumeratorCancellation] CancellationToken cancellationToken)
    {
        var buffered = body.Mode == "buffered";
        for (var attempt = 0; ; attempt++)
        {
            // Temperature and the output cap reach every model request through the runner's call settings; the shared
            // settings leave the temperature out once the connection is known to reject it.
            var sentTemperature = !access.RejectsTemperature;
            var runner = new SfRunner(access.Provider)
            {
                Instructions = Instructions,
                IsSpanTimingEnabled = true,
                DefaultCallSettings = access.CallSettings(body.Temperature, body.MaxOutputTokens)
            };

            RunRecord? record = null;
            string? error = null;
            var emitted = false;
            if (buffered)
            {
                try { record = await runner.RunAsync(body.Prompt!, new RunOptions { IsEphemeral = true }, cancellationToken); }
                catch (Exception exception) when (exception is not OperationCanceledException) { error = exception.Message; }
            }
            else
            {
                await using var updates = runner.RunStreamingAsync(body.Prompt!, new RunOptions { IsEphemeral = true }, cancellationToken)
                    .GetAsyncEnumerator(cancellationToken);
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
                            emitted = true;
                            yield return new { type = "text", text = delta };
                            break;
                        case RunUpdateEventKinds.RunCompleted or RunUpdateEventKinds.RunFailed or RunUpdateEventKinds.RunCancelled:
                            record = JsonSerializer.Deserialize<RunRecord>(update.Payload.GetProperty("record").GetRawText(), JsonWireFormat.Options);
                            break;
                    }
                }
            }
            // A model that rejects the temperature fails before any text: run once more without it, as the TypeScript proxy does.
            var failure = error ?? (record?.Status == RunStatus.Failed ? FailureText(record) : null);
            if (attempt == 0 && sentTemperature && !emitted && failure is not null && ErrorText.RejectsTemperature(failure))
            {
                access.MarkRejectsTemperature();
                continue;
            }
            yield return Done(record, error);
            yield break;
        }
    }

    private static string FailureText(RunRecord record) =>
        $"{record.FailureReason} {string.Join(' ', record.Spans.Select(s => s.Attributes?.GetValueOrDefault("sf.ai.error.message")).Where(m => m is not null))}";

    /// <summary>The last event: the run's outcome with the real numbers of its last model call.</summary>
    private static object Done(RunRecord? record, string? exceptionMessage)
    {
        if (record is null)
            return new { type = "done", status = "failed", message = Describe(exceptionMessage ?? "failed") };
        var span = record.Spans.LastOrDefault(s => s.Kind == RunSpanKind.Model && s.State != RunSpanState.Error);
        double? ttft = span?.Attributes is { } attributes
            && attributes.TryGetValue("sf.ai.time_to_first_token_ms", out var raw)
            && double.TryParse(raw, System.Globalization.CultureInfo.InvariantCulture, out var ms) ? ms : null;
        var text = record.Messages.LastOrDefault(m => m.Role == RunMessageKind.Assistant)?.Text ?? "";
        var detail = string.Join(' ', record.Spans.Select(s => s.Attributes?.GetValueOrDefault("sf.ai.error.message")).Where(m => m is not null));
        return new
        {
            type = "done",
            status = record.Status.ToString().ToLowerInvariant(),
            text,
            tokens = span?.TokenCounts?.Output,
            ttftMs = ttft,
            durationMs = span?.DurationMs,
            message = record.Status == RunStatus.Failed ? Describe($"{record.FailureReason} {detail}") : null
        };
    }

    private static string Describe(string raw) => ErrorText.Describe(raw);
}
