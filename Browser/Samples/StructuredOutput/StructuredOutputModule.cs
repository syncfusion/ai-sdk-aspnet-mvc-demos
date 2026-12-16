using System.Runtime.CompilerServices;
using System.Text.Json;
using AiSdkSampleBrowser.Services;
using Syncfusion.AI.Contract;
using Syncfusion.AI.Core;

namespace AiSdkSampleBrowser.Samples.StructuredOutput;

/// <summary>What the page posts to start a run: the prompt, the schema it picked and the Settings tab values.</summary>
public sealed record StructuredRequest(string? Prompt, string? SchemaId, double? Temperature, int? MaxOutputTokens);

/// <summary>
/// Structured output. One prompt runs through <see cref="SfRunner.Stream"/> with <c>RunOptions.OutputSchema = Output.Object(...)</c>.
/// Every event of the <see cref="RunStreamResult"/> is one NDJSON line: `partial` snapshots with the paths already complete,
/// `element` for arrays, then exactly one `complete` (validated) or `failed` update.
/// </summary>
public sealed class StructuredOutputModule : ISampleModule
{
    public string Id => "structured-output";

    public void Map(RouteGroupBuilder group)
    {
        group.MapPost("/run", async (StructuredRequest body, ProviderSession session, HttpContext http, CancellationToken cancellationToken) =>
        {
            if (string.IsNullOrWhiteSpace(body.Prompt))
                await Results.Json(new { error = "Choose a request." }, statusCode: StatusCodes.Status400BadRequest).ExecuteAsync(http);
            else if (session.Current is not { } access)
                await Results.Json(new { error = "Connect an AI provider to run this sample." }, statusCode: StatusCodes.Status409Conflict).ExecuteAsync(http);
            else
                await Ndjson.WriteAsync(http.Response, Run(access, body, cancellationToken), cancellationToken);
        });
    }

    private static async IAsyncEnumerable<object> Run(ModelAccess access, StructuredRequest body, [EnumeratorCancellation] CancellationToken cancellationToken)
    {
        var def = StructuredSchemas.Find(body.SchemaId);
        // A fresh runner per run, so no history is carried between runs. The schema belongs to the run, not to the runner.
        var runner = new SfRunner(access.Provider)
        {
            Instructions = def.Instructions,
            IsSpanTimingEnabled = true,
            DefaultCallSettings = access.CallSettings(body.Temperature, body.MaxOutputTokens)
        };
        var stream = runner.Stream(
            body.Prompt!, new RunOptions { IsEphemeral = true, OutputSchema = Output.Object(def.Schema) }, cancellationToken);

        string? error = null;
        await using var events = stream.FullStream.GetAsyncEnumerator(cancellationToken);
        while (true)
        {
            RunEvent? runEvent = null;
            try
            {
                if (!await events.MoveNextAsync()) break;
                runEvent = events.Current;
            }
            catch (Exception exception) when (exception is not OperationCanceledException)
            {
                error = exception.Message;
            }
            if (runEvent is null) break;
            switch (runEvent)
            {
                case PartialOutputEvent partial:
                    yield return new { type = "partial", attempt = partial.Attempt, value = partial.Value, completePaths = partial.CompletePaths };
                    break;
                case ElementEvent element:
                    yield return new { type = "element", attempt = element.Attempt, path = element.Path, index = element.Index };
                    break;
            }
        }

        // The result settles after the events: a provider failure throws here, an invalid answer comes back as a failed result.
        RunResult? result = null;
        if (error is null)
        {
            try { result = await stream.Result; }
            catch (Exception exception) when (exception is not OperationCanceledException) { error = exception.Message; }
        }
        if (result is { Error: null, Output: { } output })
            yield return new { type = "complete", value = output };
        else if (result is null)
            yield return new { type = "failed", violations = Array.Empty<string>(), failureReason = "error", message = ErrorText.Describe(error ?? "failed") };
        else
        {
            // The runner reduces a provider error to a failure reason; its spans keep the text the page's message is chosen from.
            var detail = result.Record.Spans.Select(s => s.Attributes?.GetValueOrDefault("sf.ai.error.message")).Where(m => m is not null).ToList();
            yield return new
            {
                type = "failed",
                violations = Array.Empty<string>(),
                failureReason = result.Record.FailureReason is { } kind ? JsonNamingPolicy.SnakeCaseLower.ConvertName(kind.ToString()) : "error",
                message = detail.Count > 0 ? ErrorText.Describe(string.Join(' ', detail)) : null
            };
        }
    }
}
