using System.Globalization;
using Syncfusion.AI.Contract;

namespace AiSdkSampleBrowser.Samples.ModelsFallback;

/// <summary>One row of "Attempt outcomes": what happened on one provider, read from the run record.</summary>
/// <param name="Tone">`failed`, `ok` or `skipped`.</param>
/// <param name="Status">`Failed (Upstream5xx, simulated 503)`, `Succeeded`, `Not used`.</param>
/// <param name="Detail">`after 452 ms · retry 1`, `Completed in 320 ms`; empty when the record holds no figure.</param>
/// <param name="Reason">Why the attempt failed or was skipped, in plain words; null on success.</param>
public sealed record AttemptRow(int Index, string Name, string Tone, string Status, string Detail, string? Reason);

public sealed record Served(string ProviderId, string Name);

public sealed record Outcome(IReadOnlyList<AttemptRow> Rows, Served? Served, bool Failed);

/// <summary>What <see cref="FallbackOutcome.Build"/> needs besides the record: the chain's names and the settings the run used.</summary>
public sealed record OutcomeContext(
    IReadOnlyList<string> Ids,
    IReadOnlyList<string> Names,
    IReadOnlyDictionary<string, string> Simulated,
    string Mode,
    string? Stop,
    int MaxAttempts,
    int InitialDelayMs,
    int MaxDelayMs,
    int ThresholdMs);

/// <summary>Reads a run record into the rows of the "Attempt outcomes" list.</summary>
public static class FallbackOutcome
{
    private static bool IsModel(RunSpan s) =>
        s.Kind == RunSpanKind.Model && s.Attributes?.GetValueOrDefault("sf.ai.purpose") != "follow_up_suggestions";

    private static double SpanEnd(RunSpan s) => (s.StartMs ?? 0) + (s.DurationMs ?? 0);

    private static double Attr(RunSpan? s, string key) =>
        s?.Attributes is { } a && a.TryGetValue(key, out var v) && double.TryParse(v, NumberStyles.Float, CultureInfo.InvariantCulture, out var d) ? d : 0;

    /// <summary>The failure class the SDK recorded, as a sentence a person understands. `ms` is how long the call ran, when the record says.</summary>
    public static string ReasonText(string errorClass, double? ms = null) => errorClass switch
    {
        "Timeout" => ms is { } t ? $"Timeout after {Math.Round(t)}ms" : "Timeout",
        "RateLimited" => "Rate limit exceeded",
        "Upstream5xx" => "Service unavailable",
        "AuthFailed" or "Auth" or "Unauthorized" or "Forbidden" or "AuthenticationFailed" => "Authentication failed",
        "CircuitOpen" => "Circuit breaker opened",
        _ => System.Text.RegularExpressions.Regex.Replace(errorClass, "([a-z])([A-Z])", "$1 $2") is { Length: > 0 } s ? char.ToUpperInvariant(s[0]) + s[1..] : errorClass
    };

    /// <summary>The error class the SDK gives the simulated failures: a class, never an HTTP code.</summary>
    private static string SimulatedClass(string mode) => mode switch
    {
        "slow" => "Timeout",
        "fail429" or "recover429" => "RateLimited",
        _ => "Upstream5xx"
    };

    private static string SimulatedNote(string mode) => mode switch
    {
        "slow" => "simulated slow response",
        "fail429" or "recover429" => "simulated 429",
        _ => "simulated 503"
    };

    /// <summary>
    /// One row per attempt, built from the record. A retried attempt has its own failed model span; the last attempt on a
    /// provider the router left has no span of its own, so the router span's hop error stands for it; the serving model is the
    /// last ok model span; a primary that was never called (open circuit breaker) is shown as not used.
    /// </summary>
    public static Outcome Build(RunRecord record, OutcomeContext ctx)
    {
        var spans = record.Spans.Where(IsModel).ToList();
        var router = record.Spans.LastOrDefault(s => s.Kind == RunSpanKind.Router);
        var hopCount = (int)Attr(router, "sf.ai.router.fallback_hops");
        var hops = Enumerable.Range(0, hopCount)
            .Select(i => (Provider: router?.Attributes?.GetValueOrDefault($"sf.ai.router.hop.{i}.provider") ?? "",
                          Error: router?.Attributes?.GetValueOrDefault($"sf.ai.router.hop.{i}.error")))
            .ToList();
        var completed = record.Status == RunStatus.Completed;
        var ok = completed ? spans.LastOrDefault(s => s.State == RunSpanState.Ok) : null;
        string NameOf(string? id)
        {
            var i = ctx.Ids.ToList().IndexOf(id ?? "");
            return i >= 0 ? ctx.Names[i] : id ?? "model";
        }
        var servedId = ok?.Provider ?? (completed ? router?.Provider : null);
        // A failed span can come without a provider (the last call of the run): it belongs to the provider the router last chose.
        var lastRouted = router?.Provider ?? ctx.Ids[0];
        string OwnerOf(RunSpan s) => s.Provider ?? lastRouted;
        bool StoppedHere(string id) => ctx.Stop is not null && !completed && id == lastRouted && !hops.Any(h => h.Provider == id);

        string FailedStatus(string id, string? cls)
        {
            if (StoppedHere(id)) return $"Failed ({(ctx.Stop == "text" ? "after text started" : "after a tool call started")})";
            ctx.Simulated.TryGetValue(id, out var simulated);
            var c = cls ?? (simulated is not null ? SimulatedClass(simulated) : "ModelError");
            return $"Failed ({c}{(simulated is not null ? $", {SimulatedNote(simulated)}" : "")})";
        }
        string? FailedReason(string id, string? cls, double? ms)
        {
            if (StoppedHere(id)) return null;
            ctx.Simulated.TryGetValue(id, out var simulated);
            return ReasonText(cls ?? (simulated is not null ? SimulatedClass(simulated) : "ModelError"), ms);
        }

        var rows = new List<(string Name, string Tone, string Status, string Detail, string? Reason)>();
        foreach (var (id, position) in ctx.Ids.Select((id, i) => (id, i)))
        {
            var own = spans.Where(s => s.State == RunSpanState.Error && OwnerOf(s) == id).ToList();
            var hop = hops.Cast<(string Provider, string? Error)?>().FirstOrDefault(h => h!.Value.Provider == id);
            foreach (var s in own)
            {
                var attempt = Attr(s, "sf.ai.attempt") is var a and > 0 ? (int)a : 1;
                var wait = (int)Attr(s, "sf.ai.retry_delay_ms");
                var detail = string.Join(" \u00b7 ", new[]
                {
                    s.DurationMs is { } d ? $"after {Math.Round(d)} ms{(wait > 0 ? $" (incl. {wait} ms backoff)" : "")}" : "",
                    attempt > 1 ? $"retry {attempt - 1}" : ""
                }.Where(x => x.Length > 0));
                var reason = FailedReason(id, hop?.Error, ctx.Mode == "slow" ? ctx.ThresholdMs : s.DurationMs);
                rows.Add((NameOf(id), "failed", FailedStatus(id, hop?.Error), detail, reason));
            }
            if (hop is { } h)
            {
                var reason = FailedReason(id, h.Error, ctx.ThresholdMs);
                rows.Add((NameOf(id), "failed", FailedStatus(id, h.Error),
                    h.Error == "Timeout" ? $"exceeded the {ctx.ThresholdMs} ms switch threshold" : "", reason));
            }
            if (ok is not null && id == servedId)
            {
                var previous = Math.Max(0, spans.Where(s => s.State == RunSpanState.Error).Select(SpanEnd).DefaultIfEmpty(0).Max());
                // The last attempt on a provider the router left has no span, but its backoff happened: SDK rule initial * 2^retryIndex, capped.
                var unspanned = hops.Count > 0 && ctx.MaxAttempts > 1
                    ? Math.Min(ctx.MaxDelayMs, ctx.InitialDelayMs * Math.Pow(2, ctx.MaxAttempts - 2))
                    : 0;
                // A timed-out last attempt waited the whole threshold.
                var timedOut = hops.Any(x => x.Error == "Timeout") ? ctx.ThresholdMs : 0;
                double? ms = ok.StartMs is { } start
                    ? Math.Max(0, Math.Round(start - previous - Attr(ok, "sf.ai.retry_delay_ms") - unspanned - timedOut))
                    : ok.DurationMs;
                rows.Add((NameOf(id), "ok", "Succeeded", ms is { } m ? $"Completed in {Math.Round(m)} ms" : "", null));
            }
            else if (servedId is not null && position < ctx.Ids.ToList().IndexOf(servedId) && own.Count == 0 && hop is null)
                rows.Add((NameOf(id), "skipped", "Not used", "circuit breaker open", ReasonText("CircuitOpen")));
            else if (ctx.Stop is not null && !completed && position > ctx.Ids.ToList().IndexOf(lastRouted) && own.Count == 0)
                rows.Add((NameOf(id), "skipped", "Not used", "fallback blocked by the stop condition", null));
        }
        Served? served = servedId is not null && completed ? new Served(servedId, NameOf(servedId)) : null;
        return new Outcome(rows.Select((r, i) => new AttemptRow(i + 1, r.Name, r.Tone, r.Status, r.Detail, r.Reason)).ToList(), served, !completed);
    }
}
