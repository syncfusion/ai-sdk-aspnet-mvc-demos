using System.Text.Json;

namespace AiSdkSampleBrowser.Services;

/// <summary>
/// The provider connection routes the connection dialog calls: `/api/ai/{providers,models,connection,connect,disconnect}`.
/// Same contract as the TypeScript sample's `/api/ai` proxy; model calls themselves run server side in the sample modules.
/// </summary>
public static class AiEndpoints
{
    private const string FixedProvider = "The AI provider is fixed for this demo.";

    public static void MapAiEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/ai");

        group.MapGet("/providers", (ProviderSession session) =>
            session.IsOnline ? [] : session.Catalog().Select(p => new { id = p.Id, label = p.Label, configured = p.Configured }));

        group.MapGet("/models", (ProviderSession session) =>
            session.IsOnline ? [] : session.ServerProviders().Select(p => new { id = p.Id, name = p.Model, description = p.Label }));

        group.MapGet("/connection", (ProviderSession session) =>
            session.Current is { } access
                ? Results.Json(new { connected = true, online = session.IsOnline, provider = access.Info.Provider, kind = access.Info.Kind, model = access.Info.Model, keyHint = access.Info.KeyHint })
                : Results.Json(new { connected = false }));

        group.MapPost("/disconnect", (ProviderSession session) =>
        {
            if (session.IsOnline) return Results.Json(new { error = FixedProvider }, statusCode: 403);
            session.Disconnect();
            return Results.Json(new { connected = false });
        });

        // The body holds a key: it is never logged, echoed or kept beyond the session registry.
        group.MapPost("/connect", async (ConnectBody body, ProviderSession session, CancellationToken cancellationToken) =>
        {
            if (session.IsOnline) return Results.Json(new { error = FixedProvider }, statusCode: 403);
            try
            {
                var outcome = await session.ConnectAsync(body, cancellationToken);
                if (outcome.Info is { } info)
                    return Results.Json(new { provider = info.Provider, kind = info.Kind, model = info.Model, keyHint = info.KeyHint });
                return Results.Json(new { errors = outcome.Errors.Select(e => new { field = e.Field, message = e.Message }) }, statusCode: outcome.Status);
            }
            catch (Exception)
            {
                // Never echo the request: report only that the check could not run.
                return Results.Json(new { error = "The connection check could not run." }, statusCode: 502);
            }
        });
    }

    /// <summary>Same-origin only: a cross-site page must not be able to spend the server's provider credentials.</summary>
    public static IApplicationBuilder UseSameOriginApi(this IApplicationBuilder app) => app.Use(async (context, next) =>
    {
        if (context.Request.Path.StartsWithSegments("/api") &&
            context.Request.Headers.Origin.ToString() is { Length: > 0 } origin &&
            (!Uri.TryCreate(origin, UriKind.Absolute, out var uri) || !string.Equals(uri.Authority, context.Request.Host.Value, StringComparison.OrdinalIgnoreCase)))
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            await context.Response.WriteAsJsonAsync(new { error = "Cross-origin requests are not allowed." });
            return;
        }
        await next();
    });
}
