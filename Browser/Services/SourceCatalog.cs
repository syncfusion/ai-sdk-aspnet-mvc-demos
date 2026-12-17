using System.Reflection;

namespace AiSdkSampleBrowser.Services;

/// <summary>
/// The Code and API tabs: a sample's own C# and JavaScript files, embedded at build time (see `Browser.props`), so the
/// viewer shows exactly what runs. A sample's files are `Browser/Samples/&lt;Pascal id&gt;/**`, `wwwroot/browser/js/samples/&lt;id&gt;*`
/// and the few shared files it builds on.
/// </summary>
public static class SourceCatalog
{
    private const string Prefix = "BrowserSource/";
    private static readonly Assembly Assembly = typeof(SourceCatalog).Assembly;

    private static readonly string[] Shared =
    [
        "Browser/Services/ProviderSession.cs", "Browser/Services/SampleModule.cs",
        "wwwroot/browser/js/sdk/run-stream.js", "wwwroot/browser/js/chat/chat-view.js"
    ];

    public static void MapSourceEndpoint(this IEndpointRouteBuilder app) => app.MapGet("/browser/source", (string? sample) =>
    {
        var id = sample ?? "";
        if (!id.All(c => char.IsAsciiLetterLower(c) || c == '-') || id.Length == 0)
            return Results.NotFound();
        return Results.Json(FilesFor(id));
    });

    private static string Pascal(string id) => string.Concat(id.Split('-').Select(p => char.ToUpperInvariant(p[0]) + p[1..]));

    private static IEnumerable<object> FilesFor(string id)
    {
        var pascal = Pascal(id);
        var own = Assembly.GetManifestResourceNames()
            .Where(n => n.StartsWith(Prefix, StringComparison.Ordinal))
            .Select(n => (Resource: n, Path: n[Prefix.Length..].Replace('\\', '/')))
            .Where(file => file.Path.StartsWith($"Browser/Samples/{pascal}/", StringComparison.Ordinal) ||
                           file.Path.StartsWith($"Browser/Samples/{pascal}.cs", StringComparison.Ordinal) ||
                           file.Path.StartsWith($"wwwroot/browser/js/samples/{id}/", StringComparison.Ordinal) ||
                           file.Path == $"wwwroot/browser/js/samples/{id}.js")
            .OrderBy(file => file.Path, StringComparer.Ordinal);
        var shared = Assembly.GetManifestResourceNames()
            .Select(n => (Resource: n, Path: n.StartsWith(Prefix, StringComparison.Ordinal) ? n[Prefix.Length..].Replace('\\', '/') : ""))
            .Where(file => Shared.Contains(file.Path));
        foreach (var file in own.Concat(shared).DistinctBy(file => file.Path))
        {
            using var stream = Assembly.GetManifestResourceStream(file.Resource);
            if (stream is null) continue;
            using var reader = new StreamReader(stream);
            yield return new { path = file.Path, text = reader.ReadToEnd() };
        }
    }
}
