using System.Text.Json;
using System.Collections.Concurrent;

namespace AiSdkSampleBrowser.Services;

/// <summary>
/// One sample's server side. A module maps its own routes under `/api/run/{Id}` and is found by reflection, so adding a
/// sample means adding one class; nothing else registers it.
/// </summary>
public interface ISampleModule
{
    /// <summary>The route segment of the sample, for example `generation`.</summary>
    string Id { get; }

    /// <summary>Maps the sample's endpoints on `/api/run/{Id}`.</summary>
    void Map(RouteGroupBuilder group);
}

public static class SampleModules
{
    public static IServiceCollection AddSampleModules(this IServiceCollection services)
    {
        foreach (var type in typeof(ISampleModule).Assembly.GetTypes()
                     .Where(t => t is { IsAbstract: false, IsInterface: false } && typeof(ISampleModule).IsAssignableFrom(t)))
            services.AddSingleton(typeof(ISampleModule), type);
        return services;
    }

    public static void MapSampleModules(this IEndpointRouteBuilder app)
    {
        foreach (var module in app.ServiceProvider.GetServices<ISampleModule>())
            module.Map(app.MapGroup($"/api/run/{module.Id}"));
    }
}

/// <summary>Writes an event stream as NDJSON (one JSON object per line), flushed per event so the page updates live.</summary>
public static class Ndjson
{
    public static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web);

    public static async Task WriteAsync(HttpResponse response, IAsyncEnumerable<object> events, CancellationToken cancellationToken)
    {
        response.ContentType = "application/x-ndjson";
        response.Headers.CacheControl = "no-store";
        response.HttpContext.Features.Get<Microsoft.AspNetCore.Http.Features.IHttpResponseBodyFeature>()?.DisableBuffering();
        try
        {
            await foreach (var item in events.WithCancellation(cancellationToken))
            {
                await response.WriteAsync(JsonSerializer.Serialize(item, Options) + "\n", cancellationToken);
                await response.Body.FlushAsync(cancellationToken);
            }
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            // The browser closed the stream (Stop or navigation): the run was cancelled with the request token.
        }
    }
}

/// <summary>
/// Per-browser state, keyed by a cookie: a bank, pending approvals, a conversation. The first request of a browser
/// creates it; it expires 30 minutes after the last use.
/// </summary>
public sealed class BrowserSessions(IHttpContextAccessor accessor)
{
    private const string CookieName = "AiSdkBrowserSession";
    private static readonly ConcurrentDictionary<string, (Dictionary<string, object> Items, DateTime Used)> Store = new();

    /// <summary>Stores `value` under `key` for this browser, replacing what was there (a sample starting from a clean state).</summary>
    public void Replace<T>(string key, T value) where T : class
    {
        Get<T>(key, () => value);
        var context = accessor.HttpContext!;
        if (context.Request.Cookies.TryGetValue(CookieName, out var cookie) && Store.TryGetValue(cookie, out var entry))
            lock (entry.Items) entry.Items[key] = value;
    }

    /// <summary>The value stored under `key` for this browser, created on first use.</summary>
    public T Get<T>(string key, Func<T> create) where T : class
    {
        var context = accessor.HttpContext ?? throw new InvalidOperationException("No request.");
        var id = context.Request.Cookies.TryGetValue(CookieName, out var cookie) && Guid.TryParseExact(cookie, "N", out _) ? cookie : null;
        if (id is null)
        {
            id = Guid.NewGuid().ToString("N");
            context.Response.Cookies.Append(CookieName, id, new CookieOptions
            {
                HttpOnly = true, SameSite = SameSiteMode.Strict, Secure = context.Request.IsHttps, IsEssential = true
            });
        }
        foreach (var stale in Store.Where(p => p.Value.Used < DateTime.UtcNow.AddMinutes(-30)).Select(p => p.Key).ToArray())
            Store.TryRemove(stale, out _);
        var entry = Store.AddOrUpdate(id, _ => (new Dictionary<string, object>(), DateTime.UtcNow), (_, old) => (old.Items, DateTime.UtcNow));
        lock (entry.Items)
        {
            if (!entry.Items.TryGetValue(key, out var value))
                entry.Items[key] = value = create();
            return (T)value;
        }
    }
}
