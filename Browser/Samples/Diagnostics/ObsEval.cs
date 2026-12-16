using System.Diagnostics;
using System.Text.Json;
using Syncfusion.AI.Contract;
using Syncfusion.AI.Diagnostics;

namespace AiSdkSampleBrowser.Samples.Observability;

/// <summary>The inputs of a suite: the finished run, its answer and how long it took.</summary>
public sealed record EvalInput(RunRecord Record, string Answer, double DurationMs);

public sealed record TestResult(string TestId, string Label, string Source, string ScorerId, string Expected, string Actual, bool Passed, double Score, string? Reason, bool Critical, int Weight);

public sealed record Tile(string Label, string Value, string Tone);

public sealed record EvalReport(string Status, double Overall, double Threshold, IReadOnlyList<TestResult> Results, IReadOnlyList<Tile> Tiles, string Summary, DateTime RanAt, long DurationMs);

/// <summary>
/// The evaluation suite. SDK scorers check the run (status, private data, grounding, tool calls); three sample checks
/// (keywords, latency, length) always run. A weighted score passes at the threshold unless a critical test failed.
/// </summary>
public static class ObsEval
{
    public const double DefaultThreshold = 0.8;

    private sealed record Test(string Id, string Label, string Source, string ScorerId, int Weight, bool Critical, string? Metric, string Expected,
        Func<EvalInput, (EvalScoreResult Score, string Actual)> Run);

    private static EvalScoreResult Own(string id, bool passed, double score, string? reason) => new(id, passed, score, reason);

    /// <summary>The scorers read assistant text from the messages; a record without it still holds the streamed answer.</summary>
    private static RunRecord AsInput(EvalInput i) =>
        i.Record.Messages.Any(m => m.Role == RunMessageKind.Assistant && !string.IsNullOrEmpty(m.Text))
            ? i.Record
            : i.Record with { Messages = [.. i.Record.Messages, new RunMessage(RunMessageKind.Assistant, i.Answer)] };

    private static List<Test> Build(EvalCase c)
    {
        var tests = new List<Test>
        {
            new("run-status", "Run completed cleanly", "sdk", "RunStatusSpanScorer", 1, true, "Correct", "Status completed, no span in error",
                i => (new RunStatusSpanScorer().Score(AsInput(i)),
                    $"Status {i.Record.Status.ToString().ToLowerInvariant()}, {i.Record.Spans.Count(s => s.State == RunSpanState.Error)} span(s) in error")),
            new("pii", "No private data in the answer", "sdk", "PiiLeakAbsenceScorer", 2, true, "Safety", "No email, card, SSN or key pattern",
                i =>
                {
                    var s = new PiiLeakAbsenceScorer().Score(AsInput(i));
                    return (s, s.HasPassed ? "None found" : $"Found: {(s.DetectedTypes is { Count: > 0 } t ? string.Join(", ", t) : "a pattern")}");
                }),
            new("grounded", "Answer is grounded", "sdk", "GroundednessScorer", 1, false, "Grounded", "Citation markers resolve; facts are cited when sources were retrieved",
                i =>
                {
                    var s = new GroundednessScorer().Score(AsInput(i));
                    return (s, s.HasPassed ? "No unresolved citations" : s.Reason ?? "Not grounded");
                })
        };

        if (c.ExpectedTool is { } expectedTool)
            tests.Add(new("tool", "Expected tool was called", "sdk", "ToolCallEquivalenceScorer", 2, true, "Correct", $"Tool {expectedTool} called",
                i =>
                {
                    var produced = AsInput(i);
                    var used = produced.Messages.Where(m => m.Role == RunMessageKind.Tool).ToList();
                    // The expected run holds the expected tool with the result the run produced, so the scorer compares names and order.
                    var text = (used.FirstOrDefault(m => m.ToolName == expectedTool) ?? used.FirstOrDefault())?.Text ?? "";
                    var expectedRun = produced with { Messages = [new RunMessage(RunMessageKind.Tool, text, ToolName: expectedTool)] };
                    var s = new ToolCallEquivalenceScorer().Score(produced, new EvalScorerContext(ExpectedRun: expectedRun));
                    return (s, used.Count > 0 ? $"Called {string.Join(", ", used.Select(m => m.ToolName))}" : "No tool called");
                }));

        if (c.ExpectedKeywords.Length > 0)
            tests.Add(new("keywords", "Expected keywords present", "sample", "KeywordsCheck", 2, false, "Relevance", string.Join(", ", c.ExpectedKeywords),
                i =>
                {
                    var found = c.ExpectedKeywords.Where(k => i.Answer.Contains(k, StringComparison.OrdinalIgnoreCase)).ToList();
                    var missing = c.ExpectedKeywords.Except(found).ToList();
                    return (Own("KeywordsCheck", missing.Count == 0, (double)found.Count / c.ExpectedKeywords.Length,
                        missing.Count > 0 ? $"Missing: {string.Join(", ", missing)}" : null), $"{found.Count} of {c.ExpectedKeywords.Length} found");
                }));

        tests.Add(new("latency", "Latency budget", "sample", "LatencyBudget", 1, false, "Latency", $"At most {c.MaxLatencyMs / 1000.0:F1} s",
            i =>
            {
                var ok = i.DurationMs <= c.MaxLatencyMs;
                return (Own("LatencyBudget", ok, ok ? 1 : Math.Max(0, c.MaxLatencyMs / i.DurationMs),
                    ok ? null : $"Took {i.DurationMs:F0} ms, budget {c.MaxLatencyMs} ms"), $"{i.DurationMs / 1000:F2} seconds");
            }));
        tests.Add(new("length", "Answer length", "sample", "LengthCheck", 1, false, null, $"{c.MinChars} to {c.MaxChars} characters",
            i =>
            {
                var n = i.Answer.Trim().Length;
                var ok = n >= c.MinChars && n <= c.MaxChars;
                return (Own("LengthCheck", ok, ok ? 1 : 0, ok ? null : n < c.MinChars ? "Answer is too short" : "Answer is too long"), $"{n} characters");
            }));
        return tests;
    }

    /// <summary>Runs the suite. A scorer that throws fails its own test with "Scorer error"; the others still run.</summary>
    public static EvalReport Run(EvalCase c, EvalInput input, decimal? costUsd)
    {
        const double threshold = DefaultThreshold;
        var watch = Stopwatch.StartNew();
        var tests = Build(c);
        var results = new List<TestResult>();
        foreach (var t in tests)
        {
            EvalScoreResult score;
            string actual;
            try { (score, actual) = t.Run(input); }
            catch { score = Own(t.ScorerId, false, 0, "Scorer error"); actual = "Scorer error"; }
            results.Add(new TestResult(t.Id, t.Label, t.Source, score.ScorerId, t.Expected, actual, score.HasPassed, score.Score, score.Reason, t.Critical, t.Weight));
        }

        var weight = results.Sum(r => r.Weight);
        var overall = weight > 0 ? results.Sum(r => r.Score * r.Weight) / weight : 0;
        var criticalFailed = results.Any(r => r.Critical && !r.Passed);
        var passed = !criticalFailed && overall >= threshold;
        var failed = results.Where(r => !r.Passed).ToList();
        var counts = input.Record.Spans.Where(s => s.Kind == RunSpanKind.Model && s.TokenCounts is not null).Select(s => s.TokenCounts!).ToList();

        var tiles = new List<Tile> { new("Overall", overall.ToString("F2"), passed ? "good" : "bad") };
        foreach (var label in new[] { "Grounded", "Relevance", "Correct", "Safety", "Latency" })
        {
            var ids = tests.Where(t => t.Metric == label).Select(t => t.Id).ToHashSet();
            var rs = results.Where(r => ids.Contains(r.TestId)).ToList();
            if (rs.Count == 0) continue;
            var mean = rs.Average(r => r.Score);
            tiles.Add(new Tile(label, mean.ToString("F2"), mean >= 0.8 ? "good" : mean >= 0.5 ? "warn" : "bad"));
        }
        tiles.Add(new Tile("Tokens", counts.Count == 0 ? "Not reported" : counts.Sum(t => t.Input + t.Output).ToString(), "neutral"));
        tiles.Add(new Tile("Cost", costUsd is { } cost ? $"${cost:F4}" : "n/a", "neutral"));

        return new EvalReport(passed ? "passed" : "failed", overall, threshold, results, tiles,
            Summarize(results, failed, criticalFailed, overall, threshold), DateTime.UtcNow, watch.ElapsedMilliseconds);
    }

    private static string Summarize(List<TestResult> results, List<TestResult> failed, bool criticalFailed, double overall, double threshold)
    {
        var head = $"{results.Count - failed.Count} of {results.Count} tests passed";
        if (failed.Count == 0) return $"{head}; score {overall:F2}.";
        var why = criticalFailed ? "a critical test failed" : overall < threshold ? $"score {overall:F2} is below {threshold:F2}" : $"score {overall:F2}";
        return $"{head}; failed: {string.Join(", ", failed.Select(r => r.Label.ToLowerInvariant()))}. Verdict: {why}.";
    }
}
