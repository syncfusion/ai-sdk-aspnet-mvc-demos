using System.Text.RegularExpressions;

namespace AiSdkSampleBrowser.Services;

/// <summary>
/// Online demo: when <c>OnlineDemo:AiServiceUrl</c> is set, every model call goes to the hosted ej2-ai-service, which holds the
/// provider key and a daily token budget per visitor. The browser sends its visitor id (the EJ2 AI AssistView canvas fingerprint)
/// in <c>X-Visitor-Id</c> on each run request; this handler passes it on to the service.
/// </summary>
public static partial class OnlineDemo
{
    public const string VisitorHeader = "X-Visitor-Id";
    public const string PlatformHeader = "X-Platform";
    /// <summary>The sample a call belongs to, for the usage dashboard. The hosted page adds it to its own requests; there is none when run locally.</summary>
    public const string SampleHeader = "X-Sample";

    /// <summary>The hosted path base without slashes (aspnetcore, aspnetmvc, blazor-server, blazor-wasm); the service uses it to label this app's usage. Empty when run locally.</summary>
    public static string Platform { get; } = (Environment.GetEnvironmentVariable("PathBase") ?? "").Trim('/').Replace('/', '-');

    [GeneratedRegex(@"^[\w-]{8,128}$")]
    public static partial Regex VisitorIdPattern();

    private static readonly HttpClient Quota = new() { Timeout = TimeSpan.FromSeconds(5) };

    /// <summary>
    /// A model run (any POST under /api/run except the bank's own calls) needs a well-formed visitor id, and the service must still have
    /// tokens for it. The SDK reports the service's 403 as an authentication failure, so the limit message is fetched here and shown as is.
    /// </summary>
    public static IApplicationBuilder UseOnlineVisitorGuard(this IApplicationBuilder app) => app.Use(async (context, next) =>
    {
        var path = context.Request.Path;
        if (HttpMethods.IsPost(context.Request.Method) && path.StartsWithSegments("/api/run") && !path.Value!.Contains("/bank") &&
            context.RequestServices.GetRequiredService<ProviderSession>() is { IsOnline: true } session)
        {
            var visitor = context.Request.Headers[VisitorHeader].ToString();
            if (!VisitorIdPattern().IsMatch(visitor))
            {
                context.Response.StatusCode = StatusCodes.Status400BadRequest;
                await context.Response.WriteAsJsonAsync(new { error = "Missing visitor id." });
                return;
            }
            if (await session.OnlineLimitAsync(Quota, visitor, context.RequestAborted) is { } limit)
            {
                context.Response.StatusCode = StatusCodes.Status403Forbidden;
                await context.Response.WriteAsJsonAsync(new { error = limit });
                return;
            }
        }
        await next();
    });
}

/// <summary>Adds the current request's visitor id and sample to the call the provider makes to the service.</summary>
public sealed class VisitorIdHandler(IHttpContextAccessor accessor) : DelegatingHandler(new HttpClientHandler())
{
    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        if (accessor.HttpContext?.Request.Headers[OnlineDemo.VisitorHeader].ToString() is { Length: > 0 } id)
            request.Headers.TryAddWithoutValidation(OnlineDemo.VisitorHeader, id);
        if (accessor.HttpContext?.Request.Headers[OnlineDemo.SampleHeader].ToString() is { Length: > 0 } sample)
            request.Headers.TryAddWithoutValidation(OnlineDemo.SampleHeader, sample);
        if (OnlineDemo.Platform.Length > 0)
            request.Headers.TryAddWithoutValidation(OnlineDemo.PlatformHeader, OnlineDemo.Platform);
        return base.SendAsync(request, cancellationToken);
    }
}
