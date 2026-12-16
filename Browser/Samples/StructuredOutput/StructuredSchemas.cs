
namespace AiSdkSampleBrowser.Samples.StructuredOutput;

/// <summary>One schema the sample can ask for: the JSON schema the model and the SDK validator use, and the instructions that go with it.</summary>
public sealed record SchemaDef(string Id, string Title, string Schema, string Instructions);

/// <summary>The four schemas of the sample. The page picks one by id with its example prompt.</summary>
public static class StructuredSchemas
{
    private const string JsonOnly =
        "Reply with one JSON object and nothing else: no prose, no code fence. Use only facts in the text; never invent values or leave a key out with a guess. ";

    public static readonly IReadOnlyList<SchemaDef> All =
    [
        new("invoice-extraction", "InvoiceExtractionSchema",
            """
            { "type": "object", "additionalProperties": false,
              "required": ["vendor", "invoiceNumber", "dueDate", "currency", "totalAmount"],
              "properties": {
                "vendor": { "type": "string", "minLength": 1, "title": "Vendor" },
                "invoiceNumber": { "type": "string", "pattern": "^INV-\\d{4}-\\d{3,}$", "title": "Invoice number" },
                "dueDate": { "type": "string", "format": "date", "title": "Due date" },
                "currency": { "type": "string", "pattern": "^[A-Z]{3}$", "title": "Currency" },
                "totalAmount": { "type": "number", "minimum": 0, "title": "Total amount" } } }
            """,
            JsonOnly + "Keys: vendor, invoiceNumber (INV-YYYY-NNN), dueDate (ISO date, YYYY-MM-DD), currency (three-letter ISO 4217 code such as USD), totalAmount (a number with no currency symbol or thousands separator)."),
        new("ticket", "SupportTicket",
            """
            { "type": "object", "additionalProperties": false,
              "required": ["customerName", "email", "requestType", "priority", "summary"],
              "properties": {
                "customerName": { "type": "string", "minLength": 1 },
                "email": { "type": "string", "pattern": "^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$" },
                "requestType": { "type": "string", "enum": ["billing", "bug", "feature", "access", "other"] },
                "priority": { "type": "string", "enum": ["low", "medium", "high", "urgent"] },
                "summary": { "type": "string", "minLength": 1 } } }
            """,
            JsonOnly + "Keys: customerName, email, requestType (one of billing, bug, feature, access, other), priority (one of low, medium, high, urgent), summary."),
        new("booking", "Booking",
            """
            { "type": "object", "additionalProperties": false,
              "required": ["guestName", "destination", "checkIn", "checkOut", "travelers"],
              "properties": {
                "guestName": { "type": "string", "minLength": 1 },
                "destination": { "type": "string", "minLength": 1 },
                "checkIn": { "type": "string", "format": "date" },
                "checkOut": { "type": "string", "format": "date" },
                "travelers": { "type": "number", "minimum": 1 },
                "hotel": { "type": "string" } } }
            """,
            JsonOnly + "Keys: guestName, destination, checkIn (YYYY-MM-DD), checkOut (YYYY-MM-DD), travelers (number), hotel (optional)."),
        new("invoice-lines", "InvoiceLines",
            """
            { "type": "object", "additionalProperties": false,
              "required": ["invoiceNumber", "vendor", "currency", "lineItems", "total"],
              "properties": {
                "invoiceNumber": { "type": "string", "minLength": 1 },
                "vendor": { "type": "string", "minLength": 1 },
                "currency": { "type": "string", "pattern": "^[A-Z]{3}$" },
                "lineItems": { "type": "array", "minItems": 1, "items": {
                  "type": "object", "additionalProperties": false,
                  "required": ["description", "quantity", "unitPrice"],
                  "properties": {
                    "description": { "type": "string", "minLength": 1 },
                    "quantity": { "type": "number", "minimum": 1 },
                    "unitPrice": { "type": "number", "minimum": 0 } } } },
                "total": { "type": "number", "minimum": 0 } } }
            """,
            JsonOnly + "Keys: invoiceNumber, vendor, currency (three-letter code), lineItems (array of {description, quantity, unitPrice}), total (number: sum of quantity x unitPrice).")
    ];

    public static SchemaDef Find(string? id) => All.FirstOrDefault(s => s.Id == id) ?? All[0];
}
