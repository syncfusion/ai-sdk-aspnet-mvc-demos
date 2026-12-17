using System.Runtime.CompilerServices;
using AiSdkSampleBrowser.Services;
using Syncfusion.AI.Contract;
using Syncfusion.AI.Core;

namespace AiSdkSampleBrowser.Samples.ModelsFallback;

public delegate Task<ModelTurn> CompleteFn(IReadOnlyList<RunMessage> messages, IReadOnlyList<ToolDeclaration> tools, CancellationToken cancellationToken);

public delegate IAsyncEnumerable<ModelChunk> StreamFn(IReadOnlyList<RunMessage> messages, IReadOnlyList<ToolDeclaration> tools, CancellationToken cancellationToken);

/// <summary>One provider's two model functions. <see cref="ToProvider"/> hands them to the runner as a provider of its own.</summary>
public sealed record Adapter(CompleteFn Complete, StreamFn Stream)
{
    public IAIProvider ToProvider(string name, string modelId, bool isLocalOrOnPrem) => new DelegateProvider
    {
        Name = name,
        ModelId = modelId,
        IsLocalOrOnPrem = isLocalOrOnPrem,
        Complete = (messages, tools, ct) => Complete(messages, tools, ct),
        Stream = (messages, tools, ct) => Stream(messages, tools, ct)
    };
}

/// <summary>Per-run state the simulated failures and the stop-condition guard share with the model adapters.</summary>
public sealed class RunState
{
    private int primaryCalls;

    /// <summary>Model calls the wrapped primary has received during this run.</summary>
    public int PrimaryCalls => primaryCalls;
    public void CountPrimaryCall() => Interlocked.Increment(ref primaryCalls);

    /// <summary>`text` or `tool`, set when visible text or a tool call started: from then on no fallback is allowed.</summary>
    public volatile string? Stop;
}

/// <summary>
/// The simulated outage lives in the primary's wrapper only; the router, the retries and the failover are the real SDK.
/// A simulated provider has no credentials of its own: the connected provider stands behind it where a call must succeed.
/// </summary>
public static class SimulatedFailures
{
    public const string StatusTool = "check_service_status";

    private static int StatusOf(string mode) => mode is "fail429" or "recover429" ? 429 : 503;

    /// <summary>An error the runner classifies by its HTTP status (Upstream5xx, RateLimited), like a provider's.</summary>
    public static Exception Fail(string mode)
    {
        var status = StatusOf(mode);
        var exception = new HttpRequestException($"HTTP {status} {(status == 429 ? "Too Many Requests" : "Service Unavailable")} (simulated)");
        exception.Data["StatusCode"] = status;
        return exception;
    }

    private static ModelTurn StatusToolTurn() =>
        new(ToolCalls: [new ToolCall("status-1", StatusTool, """{"service":"edge-proxy"}""")], Text: "");

    private static bool HasToolMessage(IReadOnlyList<RunMessage> messages) => messages.Any(m => m.Role == RunMessageKind.Tool);

    /// <summary>The connected provider's model, with a stream that falls back to one complete call when it has no streaming model.</summary>
    public static Adapter Live(ModelAccess access) => new(
        access.Provider.CompleteAsync,
        access.Provider is IStreamingAIProvider streaming
            ? streaming.StreamAsync
            : CompleteAsStream(access.Provider.CompleteAsync));

    private static StreamFn CompleteAsStream(CompleteFn complete) => (messages, tools, ct) => Once(complete, messages, tools, ct);

    private static async IAsyncEnumerable<ModelChunk> Once(CompleteFn complete, IReadOnlyList<RunMessage> messages, IReadOnlyList<ToolDeclaration> tools, [EnumeratorCancellation] CancellationToken ct)
    {
        var turn = await complete(messages, tools, ct);
        if (!string.IsNullOrEmpty(turn.Text)) yield return new ModelChunk(Text: turn.Text);
        yield return new ModelChunk(Turn: turn);
    }

    /// <summary>Wraps the primary so the chosen scenario makes it fail. `maxAttempts` lets "429 then success" recover on the last attempt.</summary>
    public static Adapter FailingPrimary(Adapter inner, string mode, RunState state, int maxAttempts, int thresholdMs)
    {
        bool Broken() => mode == "recover429" ? state.PrimaryCalls < maxAttempts : mode is "fail503" or "fail429" or "localCloud";

        async Task<ModelTurn> Complete(IReadOnlyList<RunMessage> messages, IReadOnlyList<ToolDeclaration> tools, CancellationToken ct)
        {
            state.CountPrimaryCall();
            if (mode == "toolStarted" && !HasToolMessage(messages)) return StatusToolTurn();
            if (Broken() || mode is "toolStarted" or "midstream") throw Fail(mode);
            return await inner.Complete(messages, tools, ct);
        }

        async IAsyncEnumerable<ModelChunk> Stream(IReadOnlyList<RunMessage> messages, IReadOnlyList<ToolDeclaration> tools, [EnumeratorCancellation] CancellationToken ct)
        {
            state.CountPrimaryCall();
            if (mode == "toolStarted" && !HasToolMessage(messages))
            {
                yield return new ModelChunk(Turn: StatusToolTurn());
                yield break;
            }
            if (mode == "toolStarted") throw Fail(mode); // the tool already ran: this call fails after it
            if (Broken()) throw Fail(mode); // before any chunk, so the runner may retry and fail over
            if (mode == "midstream")
            {
                yield return new ModelChunk(Text: "Cloud computing means ");
                throw Fail(mode); // after visible text: the runner must not fail over
            }
            if (mode == "slow") await Task.Delay(thresholdMs + 500, ct);
            await foreach (var chunk in inner.Stream(messages, tools, ct).WithCancellation(ct))
                yield return chunk;
        }

        return new Adapter(Complete, Stream);
    }

    /// <summary>Wraps a fallback so it refuses to run once text or a tool call has started (the two stop conditions).</summary>
    public static Adapter GuardedFallback(Adapter inner, RunState state) => new(
        (messages, tools, ct) => state.Stop is null ? inner.Complete(messages, tools, ct) : throw new InvalidOperationException("Fallback blocked by a stop condition."),
        (messages, tools, ct) => state.Stop is null ? inner.Stream(messages, tools, ct) : throw new InvalidOperationException("Fallback blocked by a stop condition."));

    /// <summary>A provider that is not connected: every call fails with 503, so the router moves past it.</summary>
    public static Adapter Unavailable() => new(
        (_, _, _) => throw Fail("fail503"),
        (_, _, _) => throw Fail("fail503"));
}
