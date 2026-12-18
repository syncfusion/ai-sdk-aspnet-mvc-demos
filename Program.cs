using AiSdkSampleBrowser.Services;
using Syncfusion.Licensing;

var builder = WebApplication.CreateBuilder(args);
var licensePath = Path.Combine(Directory.GetCurrentDirectory(), "SyncfusionLicense.txt");
// SYNCFUSION_LICENSE_KEY (hosted) wins over SyncfusionLicense.txt (local), so the key never has to be baked into an image.
var licenseKey = Environment.GetEnvironmentVariable("SYNCFUSION_LICENSE_KEY") ?? (File.Exists(licensePath) ? File.ReadAllText(licensePath).Trim() : null);
if (!string.IsNullOrWhiteSpace(licenseKey))
    SyncfusionLicenseProvider.RegisterLicense(licenseKey);
// No request carries more than a prompt, a few options or a key: larger bodies get 413.
builder.WebHost.ConfigureKestrel(options => options.Limits.MaxRequestBodySize = 256 * 1024);
builder.Services.AddControllersWithViews();
builder.Services.AddHttpContextAccessor();
// The provider connection is one shared session per server process, held in memory only.
builder.Services.AddSingleton<ProviderSession>();
builder.Services.AddScoped<BrowserSessions>();
builder.Services.AddSingleton<Ej2Assets>();
builder.Services.AddSampleModules();
builder.Services.ConfigureHttpJsonOptions(options => options.SerializerOptions.PropertyNamingPolicy = System.Text.Json.JsonNamingPolicy.CamelCase);

var app = builder.Build();
app.Services.GetRequiredService<Ej2Assets>().Check(app.Logger);
// Hosted behind a reverse proxy under a sub-path (for example /aspnetmvc): PathBase env var, X-Forwarded-* from the proxy. Unset locally.
if (app.Configuration["PathBase"] is { Length: > 0 } pathBase) app.UsePathBase(pathBase);
app.UseForwardedHeaders(CreateForwardedHeaders());
// Revalidate (ETag) the Sample Browser files, so a branch switch shows the files of the branch on the next plain reload.
app.UseStaticFiles(new StaticFileOptions
{
    OnPrepareResponse = context =>
    {
        if (context.Context.Request.Path.StartsWithSegments("/browser"))
            context.Context.Response.Headers.CacheControl = "no-cache";
    }
});
app.UseRouting();
app.UseSameOriginApi();
app.UseOnlineVisitorGuard();
app.MapAiEndpoints();
app.MapSourceEndpoint();
app.MapSampleModules();
app.MapControllerRoute("default", "{controller=Home}/{action=Index}/{id?}");
app.Run();

// The reverse proxy (Cloudflare Worker) is the only way in, so its X-Forwarded-* headers are trusted.
static ForwardedHeadersOptions CreateForwardedHeaders()
{
    var options = new ForwardedHeadersOptions { ForwardedHeaders = Microsoft.AspNetCore.HttpOverrides.ForwardedHeaders.XForwardedHost | Microsoft.AspNetCore.HttpOverrides.ForwardedHeaders.XForwardedProto };
    options.KnownNetworks.Clear();
    options.KnownProxies.Clear();
    return options;
}
