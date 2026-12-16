# Syncfusion AI SDK Demos for ASP.NET MVC

An ASP.NET Core MVC application with six interactive demos of the Syncfusion AI SDK. Each demo runs against a real AI provider that you connect. Everything runs inside one server process, and nothing else needs to be started.

> **Upcoming release:** the `Syncfusion.AI.*` NuGet packages used here come with the upcoming public release of the AI SDK. Until they are published on nuget.org, `dotnet restore` fails with a "package not found" (404) error. Packages are referenced with the floating version `*`, so the latest public release is used once available.

## Demos

| Demo | What it shows |
| --- | --- |
| All functionalities | A banking app (Home, Send, Receive, Contacts, History) and an AI assistant with guardrails, an intent router, agents, tools, approval cards, result cards, a run timeline and diagnostics. The app tab works without a provider. |
| Generation and streaming | Streaming a response, stopping it, run versus streamed run |
| Tool calling, authorization, and approval | Tool authorization by the signed-in identity, and human approval before a tool runs |
| Providers, model switching, and fallback | Primary and fallback providers, retry and routing |
| Structured output | Schema-validated results streamed as partial, element and complete updates |
| Observability and evaluation | Run timeline, tokens, cost and evaluation scorers |

Each demo has tabs for the live demo, its source code, the API used and its settings.

## Prerequisites

- [.NET 8 SDK](https://dotnet.microsoft.com/download) or later.
- An API key for one AI provider: Azure OpenAI, OpenAI, Anthropic, Google Gemini, AWS Bedrock, Mistral, or a local Ollama endpoint.
- Optional: a Syncfusion license key. Without one, a license notice may appear in the browser.

## Run the demos

```sh
dotnet restore
dotnet build
dotnet run --project EJ2MVCSampleBrowser.csproj
```

Open the address printed in the console. To publish a release build:

```sh
dotnet publish EJ2MVCSampleBrowser.csproj --configuration Release --output publish
```

You can also open `EJ2MVCSampleBrowser.sln` in Visual Studio and press F5.

## Provider keys

Either:

1. Press **Connect AI provider** in the app, choose a provider, enter its credentials and press **Connect**. The server checks them with a test call and keeps them in memory only. They are never written to disk, logged or sent back to the browser.
2. Or set environment variables before starting the server. [.env.example](.env.example) lists every variable. ASP.NET Core does not read `.env` files by itself, so export the variables in your shell or use `dotnet user-secrets`. Providers found this way appear in the dialog as "(this server)".

Keys stay on the server. Running the demos can incur charges from your AI provider.

## License

Paste your Syncfusion license key into the empty `SyncfusionLicense.txt` in the project root. The app registers it on startup. Do not commit a populated file. Syncfusion components require a valid license for use; see the [Syncfusion licensing documentation](https://help.syncfusion.com/common/essential-studio/licensing/overview) and the license terms that come with the packages.
