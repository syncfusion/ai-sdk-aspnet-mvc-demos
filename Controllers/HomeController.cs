using Microsoft.AspNetCore.Mvc;

namespace EJ2MVCSampleBrowser.Controllers;

/// <summary>Serves the single page of the Sample Browser. Everything else is a minimal API endpoint (see Program.cs).</summary>
public sealed class HomeController : Controller
{
    public IActionResult Index()
    {
        var licensePath = Path.Combine(Directory.GetCurrentDirectory(), "SyncfusionLicense.txt");
        ViewData["SyncfusionLicense"] = Environment.GetEnvironmentVariable("SYNCFUSION_LICENSE_KEY")
            ?? (System.IO.File.Exists(licensePath) ? System.IO.File.ReadAllText(licensePath).Trim() : null);
        return View();
    }
}
