using AiSdkSampleBrowser.Services;

namespace AiSdkSampleBrowser.Samples.AiWorkflow;

public sealed record BankCheckRequest(string? ContactId, long? Amount);
public sealed record BankTransferRequest(string? ContactId, long? Amount, string? Note, string? IdempotencyKey);
public sealed record BankContactRequest(string? Name, string? AccountNumber);

/// <summary>
/// The banking app's side of All functionalities: the pages read and change the same <see cref="Bank"/> the assistant uses.
/// Every rule stays in <see cref="Bank"/>; these routes only translate. A refused change answers 400 with `{ error }`.
/// </summary>
public static class BankEndpoints
{
    private const string SessionKey = "ai-workflow.session";
    private const int MaxNote = 60, MaxKey = 64;

    public static void Map(RouteGroupBuilder group)
    {
        var bank = group.MapGroup("/bank");

        bank.MapGet("/", (BrowserSessions sessions) =>
        {
            var b = Of(sessions);
            b.RefreshHistory();
            return Results.Json(new
            {
                account = b.Account,
                contacts = b.Contacts.Select(ContactView),
                transactions = b.Transactions.ToArray(),
                dailyLimit = b.DailyLimit()
            });
        });

        bank.MapPost("/check", (BankCheckRequest? body, BrowserSessions sessions) =>
        {
            if (body?.ContactId is not { Length: > 0 } id || body.Amount is not { } amount) return Invalid();
            var check = Of(sessions).CheckTransfer(id, amount);
            return check.Allowed
                ? Results.Json(new { allowed = true, dailyLimit = check.Limit })
                : Refused(check.ErrorCode, check.Message);
        });

        bank.MapPost("/transfer", async (BankTransferRequest? body, BrowserSessions sessions, HttpContext http) =>
        {
            if (body?.ContactId is not { Length: > 0 } id || body.Amount is not { } amount
                || body.IdempotencyKey is not { Length: > 0 and <= MaxKey } key || body.Note is { Length: > MaxNote }) return Invalid();
            var b = Of(sessions);
            var contact = b.FindContact(id);
            if (contact is null) return Refused(ErrorCodes.NotFound, ContactRules.NotFoundMessage);
            var result = await b.Transfer(new(contact.Id, contact.Name, contact.AccountNumber, amount, body.Note, key), http.RequestAborted);
            return result.Ok
                ? Results.Json(new { ok = true, balanceAfter = result.BalanceAfter, transactionId = result.TransactionId, dailyLimit = result.Limit })
                : Refused(result.ErrorCode, result.Message);
        });

        bank.MapPost("/contacts", (BankContactRequest? body, BrowserSessions sessions) =>
            Changed(Of(sessions).AddContact(body?.Name ?? "", body?.AccountNumber ?? "")));

        bank.MapPut("/contacts/{id}", (string id, BankContactRequest? body, BrowserSessions sessions) =>
            Changed(Of(sessions).UpdateContact(id, body?.Name, body?.AccountNumber)));

        bank.MapDelete("/contacts/{id}", (string id, BrowserSessions sessions) => Changed(Of(sessions).DeleteContact(id)));
    }

    private static Bank Of(BrowserSessions sessions) => sessions.Get(SessionKey, () => new WorkflowSession()).Bank;

    /// <summary>A saved contact as the pages see it: the account number is never sent, only its last four.</summary>
    private static object ContactView(Contact c) => new { c.Id, c.Name, Masked = Money.Last4(c.AccountNumber), c.Status, c.AddedAt };

    private static IResult Changed(ContactChange change) =>
        change.Ok ? Results.Json(new { ok = true, contact = ContactView(change.Contact!) }) : Refused(change.ErrorCode, change.Message);

    private static IResult Refused(string? code, string? message) =>
        Results.Json(new { error = message ?? "The request was not allowed.", errorCode = code }, statusCode: StatusCodes.Status400BadRequest);

    private static IResult Invalid() => Refused(ErrorCodes.InvalidInput, "The request is not valid.");
}
