using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text.Json;

namespace AiSdkSampleBrowser.Services;

/// <summary>
/// Integrity of the vendored EJ2 files. The `integrity` attribute is computed from the bytes the server sends, so it never
/// depends on how the checkout converted line endings; the committed hashes in `ej2-hashes.json` are only compared at
/// startup, to warn that a file differs from what was vendored.
/// </summary>
public sealed class Ej2Assets(IWebHostEnvironment environment)
{
    public const string Remedy = "git rm --cached -r wwwroot/scripts wwwroot/styles && git checkout -- wwwroot/scripts wwwroot/styles "
        + "(or re-clone), delete the bin and obj folders, rebuild, then hard-reload the page.";

    private readonly ConcurrentDictionary<string, (DateTime Stamp, string Hash)> _cache = new();

    /// <summary>SHA-384 of the file as it is on disk (and so as it is served), recomputed when the file changes; empty when the file is missing.</summary>
    public string Integrity(string relativePath)
    {
        var path = Path.Combine(environment.WebRootPath, relativePath);
        if (!File.Exists(path)) return "";
        var stamp = File.GetLastWriteTimeUtc(path);
        if (_cache.TryGetValue(relativePath, out var hit) && hit.Stamp == stamp) return hit.Hash;
        var hash = "sha384-" + Convert.ToBase64String(SHA384.HashData(File.ReadAllBytes(path)));
        _cache[relativePath] = (stamp, hash);
        return hash;
    }

    /// <summary>The hashes recorded when the files were vendored; empty when the record is missing.</summary>
    public IReadOnlyDictionary<string, string> Expected()
    {
        var file = Path.Combine(environment.ContentRootPath, "ej2-hashes.json");
        return File.Exists(file)
            ? JsonSerializer.Deserialize<Dictionary<string, string>>(File.ReadAllText(file)) ?? []
            : new Dictionary<string, string>();
    }

    /// <summary>Logs a warning for every vendored file that is missing or differs from its recorded hash; returns the count.</summary>
    public int Check(ILogger logger)
    {
        var expected = Expected();
        if (expected.Count == 0)
        {
            logger.LogWarning("ej2-hashes.json is missing or empty; the vendored EJ2 files were not checked.");
            return 1;
        }
        var warnings = 0;
        foreach (var (relative, want) in expected)
        {
            var webRoot = environment.WebRootPath ?? Path.Combine(environment.ContentRootPath, "wwwroot");
            var path = Path.Combine(webRoot, relative);
            if (!File.Exists(path)) { logger.LogWarning("EJ2 file wwwroot/{File} is missing.", relative); warnings++; continue; }
            var actual = Integrity(relative);
            if (actual == want) continue;
            warnings++;
            var crlf = File.ReadAllBytes(path).AsSpan().IndexOf("\r\n"u8) >= 0;
            logger.LogWarning(
                "EJ2 file wwwroot/{File} differs from the vendored copy (expected {Expected}, found {Actual}){Cause}. Fix: {Remedy}",
                relative, want, actual, crlf ? "; it contains CRLF line endings, so git converted it" : "", Remedy);
        }
        return warnings;
    }
}
