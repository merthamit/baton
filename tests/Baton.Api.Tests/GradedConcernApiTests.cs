using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Baton.Api.Handover;
using Baton.Core.Escalation;
using Baton.Core.News2;
using Microsoft.AspNetCore.Mvc.Testing;

namespace Baton.Api.Tests;

// WP1: the concern's grade in the handover and through the Try and Shift entry.
public class GradedConcernSbarTests
{
    private static readonly TimeSpan Ward = TimeSpan.FromHours(3);
    private const string Nurse = "Practitioner/synthetic-nurse";

    private static DateTimeOffset T(int day, int hour, int minute = 0) => new(2026, 11, day, hour, minute, 0, Ward);

    private static IReadOnlyList<string> Texts(Sbar sbar, SbarPart part) => sbar.Sections.Single(s => s.Part == part).Sentences.Select(s => s.Text).ToList();

    private static Sbar Build(EscalationRecord[] records, string? lang = null) =>
        SbarBuilder.Build(SbarBuilderTests.Input([SbarBuilderTests.Point(T(24, 7), 3, RiskLevel.Low)], records, nextDue: T(24, 11)), lang);

    [Fact]
    public void The_background_names_the_grade()
    {
        var sbar = Build([new ConcernRaised(T(23, 20, 15), Nurse, "Pale and sweaty", 3)]);

        Assert.Contains("Nurse concern at 20:15 (serious): Pale and sweaty.", Texts(sbar, SbarPart.Background));
        Assert.Contains("Concern from 20:15 (serious) still open.", Texts(sbar, SbarPart.Recommendation));
    }

    [Fact]
    public void A_zero_reads_as_no_longer_worried_and_closes_the_open_concern()
    {
        var sbar = Build([new ConcernRaised(T(23, 20, 15), Nurse, "Restless", 2), new ConcernRaised(T(23, 23, 0), Nurse, "Settled after analgesia", 0)]);

        Assert.Contains("No longer worried at 23:00: Settled after analgesia.", Texts(sbar, SbarPart.Background));
        Assert.DoesNotContain(Texts(sbar, SbarPart.Recommendation), t => t.Contains("still open", StringComparison.Ordinal));
    }

    [Fact]
    public void A_zero_is_labelled_as_no_longer_worried_in_its_source()
    {
        var sbar = Build([new ConcernRaised(T(23, 20, 15), Nurse, "Restless", 2), new ConcernRaised(T(23, 23, 0), Nurse, "Settled", 0)]);

        var labels = sbar.Sections.SelectMany(s => s.Sentences).SelectMany(s => s.Sources).Select(r => r.Label).ToList();
        Assert.Contains("No longer worried 23:00", labels);
        Assert.DoesNotContain("Nurse concern 23:00", labels);
    }

    [Fact]
    public void Only_the_latest_open_concern_is_recommended()
    {
        var sbar = Build([new ConcernRaised(T(23, 20, 15), Nurse, "Restless", 1), new ConcernRaised(T(23, 23, 0), Nurse, "Worse", 3)]);

        var open = Texts(sbar, SbarPart.Recommendation).Where(t => t.Contains("still open", StringComparison.Ordinal)).ToList();
        Assert.Equal(["Concern from 23:00 (serious) still open."], open);
    }

    [Fact]
    public void In_Turkish_the_grade_is_a_Turkish_word()
    {
        var sbar = Build([new ConcernRaised(T(23, 20, 15), Nurse, "Solgun", 1)], "tr");

        Assert.Contains("Hemşire endişesi (hafif), 20:15: Solgun.", Texts(sbar, SbarPart.Background));
    }
}

public class GradedConcernEntryTests(WebApplicationFactory<Program> factory) : IClassFixture<WebApplicationFactory<Program>>
{
    private static readonly DateTimeOffset Start = new(2026, 11, 23, 8, 0, 0, TimeSpan.FromHours(3));

    private HttpClient Client() => factory.WithWebHostBuilder(b =>
    {
        b.UseSetting("Baton:Source", "InMemory");
        b.UseSetting("Baton:Seed", "42");
        b.UseSetting("Baton:StudyDataPath", StudySamples.TempFolder());
    }).CreateClient();

    private static async Task<JsonElement> Json(HttpResponseMessage response)
    {
        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return doc.RootElement.Clone();
    }

    [Fact]
    public async Task A_graded_concern_in_Try_shows_on_the_bed_and_in_the_timeline()
    {
        var client = Client();
        var at = Start.AddHours(10);
        var started = await Json(await client.PostAsJsonAsync("/api/try", new { patientId = "synthetic-01", at }));
        var id = started.GetProperty("sessionId").GetString();

        var saved = await client.PostAsJsonAsync($"/api/try/{id}/actions", new { kind = "Concern", at = at.AddMinutes(5), text = "Pale", level = 3 });
        Assert.Equal(HttpStatusCode.OK, saved.StatusCode);

        var patient = await Json(await client.GetAsync($"/api/patients/synthetic-01?at={Uri.EscapeDataString(at.AddMinutes(10).ToString("o"))}&try={id}"));
        Assert.Equal(3, patient.GetProperty("escalation").GetProperty("concernLevel").GetInt32());
        var record = patient.GetProperty("escalationRecords").EnumerateArray().Last(r => r.GetProperty("kind").GetString() == "ConcernRaised");
        Assert.Equal(3, record.GetProperty("level").GetInt32());
    }

    [Fact]
    public async Task A_grade_outside_0_to_3_is_refused()
    {
        var client = Client();
        var at = Start.AddHours(10);
        var id = (await Json(await client.PostAsJsonAsync("/api/try", new { patientId = "synthetic-01", at }))).GetProperty("sessionId").GetString();

        var refused = await client.PostAsJsonAsync($"/api/try/{id}/actions", new { kind = "Concern", at = at.AddMinutes(5), level = 7 });

        Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);
        Assert.Equal("urn:baton:try:bad-level", (await Json(refused)).GetProperty("type").GetString());
    }

    [Fact]
    public async Task A_zero_in_a_shift_closes_the_concern_on_the_card()
    {
        var client = Client();
        var started = await Json(await client.PostAsJsonAsync("/api/shift", new { at = Start.AddHours(14), speed = 10 }));
        var shift = started.GetProperty("shiftId").GetString();

        await client.PostAsJsonAsync($"/api/shift/{shift}/actions", new { patientId = "synthetic-01", kind = "Concern", text = "Restless", level = 2 });
        var open = await Bed(client, shift!);
        Assert.Equal(2, open.GetProperty("escalation").GetProperty("concernLevel").GetInt32());
        Assert.NotEqual(JsonValueKind.Null, open.GetProperty("escalation").GetProperty("concernRaisedAt").ValueKind);

        var closed = await client.PostAsJsonAsync($"/api/shift/{shift}/actions", new { patientId = "synthetic-01", kind = "Concern", text = "Settled", level = 0 });
        Assert.Equal(HttpStatusCode.OK, closed.StatusCode);
        var bed = await Bed(client, shift!);
        Assert.Equal(0, bed.GetProperty("escalation").GetProperty("concernLevel").GetInt32());
        Assert.Equal(JsonValueKind.Null, bed.GetProperty("escalation").GetProperty("concernRaisedAt").ValueKind);
    }

    private static async Task<JsonElement> Bed(HttpClient client, string shift)
    {
        var ward = await Json(await client.GetAsync($"/api/ward?shift={shift}"));
        return ward.GetProperty("beds").EnumerateArray().Single(b => b.GetProperty("patientId").GetString() == "synthetic-01");
    }
}
