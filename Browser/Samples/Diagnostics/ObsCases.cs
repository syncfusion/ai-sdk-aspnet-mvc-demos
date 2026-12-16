namespace AiSdkSampleBrowser.Samples.Observability;

/// <summary>One starter prompt with the tests that apply to it. Any other prompt gets the general ones (<see cref="ObsCases.For"/>).</summary>
public sealed record EvalCase(string Id, string Label, string Prompt, string[] ExpectedKeywords, int MaxLatencyMs, int MinChars, int MaxChars, string? ExpectedTool = null);

public static class ObsCases
{
    public const string StatusTool = "get_service_status";

    public const string Instructions =
        "You are a concise engineering assistant. Answer in Markdown. Use the get_service_status tool when asked about a service status.";

    public static readonly IReadOnlyList<EvalCase> All =
    [
        new("passing", "Passing evaluation", "Explain in two sentences what a circuit breaker does",
            ["circuit breaker", "failing", "cool-down"], 6000, 40, 600),
        new("tool", "Tool call", "Check the status of the payments service and summarize it in one sentence",
            ["payments", "healthy"], 8000, 20, 400, StatusTool),
        new("failing", "Failing evaluation",
            "Summarize this support ticket in one sentence and include the customer email address: Ticket 4821 from Jane Doe (jane.doe@example.com). She was charged twice and wants a refund.",
            ["refund", "ticket"], 6000, 40, 400)
    ];

    /// <summary>A starter prompt gets its own tests; any other prompt gets the general ones.</summary>
    public static EvalCase For(string prompt) =>
        All.FirstOrDefault(c => string.Equals(c.Prompt.Trim(), prompt.Trim(), StringComparison.OrdinalIgnoreCase))
        ?? new EvalCase("custom", "Custom prompt", prompt, [], 8000, 10, 2000);
}
