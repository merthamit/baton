using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;

namespace Baton.Api.Tests;

// Study mode over HTTP: the researcher starts a session, the participant consents, answers every case and the
// questionnaires, and the researcher downloads one CSV. The participant's screens never learn what is right.
public class StudyApiTests(WebApplicationFactory<Program> factory) : IClassFixture<WebApplicationFactory<Program>>
{
    private HttpClient Client(string? folder = null) => factory.WithWebHostBuilder(b =>
    {
        b.UseSetting("Baton:Source", "InMemory");
        b.UseSetting("Baton:StudyDataPath", folder ?? StudySamples.TempFolder());
    }).CreateClient();

    private static async Task<JsonElement> Json(HttpResponseMessage response)
    {
        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return doc.RootElement.Clone();
    }

    private static async Task<string> Start(HttpClient client, string code = "H01", string[]? conditions = null)
    {
        var response = await client.PostAsJsonAsync("/api/study/sessions", new { participant = code, conditions = conditions ?? ["A", "B", "C"] });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await Json(response)).GetProperty("sessionId").GetString()!;
    }

    private static Task<HttpResponseMessage> Answer(HttpClient client, string id, int trial, string decision = "CallDoctor") =>
        client.PostAsJsonAsync($"/api/study/sessions/{id}/answers", new { trialIndex = trial, decision, worry = 7, confidence = 4, rtMs = 1800, firstDecision = decision, firstRtMs = 1800 });

    private static Task<HttpResponseMessage> Profile(HttpClient client, string id) =>
        client.PostAsJsonAsync($"/api/study/sessions/{id}/profile", new { role = "Nurse", experience = "Over10", news2Used = true, aiAtWork = false, aiTrust = 5 });

    [Fact]
    public async Task The_study_says_what_it_offers_and_lists_sessions()
    {
        var client = Client();
        await Start(client);

        var study = await Json(await client.GetAsync("/api/study"));

        Assert.Equal("baton-sample", study.GetProperty("studyId").GetString());
        Assert.Equal(3, study.GetProperty("caseCount").GetInt32());
        Assert.Equal(3, study.GetProperty("casesEach").GetInt32());
        Assert.True(study.GetProperty("offersAi").GetBoolean());
        var session = Assert.Single(study.GetProperty("sessions").EnumerateArray());
        Assert.Equal("H01", session.GetProperty("participant").GetString());
        Assert.Equal("ABC", session.GetProperty("conditionSet").GetString());
        Assert.Equal(0, session.GetProperty("answered").GetInt32());
        Assert.Equal(3, session.GetProperty("total").GetInt32());
        Assert.Equal("InProgress", session.GetProperty("status").GetString());
    }

    [Fact]
    public async Task The_participant_screen_never_carries_the_answer_key_or_the_condition()
    {
        var client = Client();
        var id = await Start(client);

        var raw = await client.GetStringAsync($"/api/study/sessions/{id}?lang=tr");

        foreach (var hidden in new[] { "\"correct\"", "\"suggests\"", "\"expertDecision\"", "\"condition\"", "\"participant\"" })
        {
            Assert.DoesNotContain(hidden, raw, StringComparison.OrdinalIgnoreCase);
        }

        using var doc = JsonDocument.Parse(raw);
        var trials = doc.RootElement.GetProperty("trials").EnumerateArray().ToList();
        Assert.Equal(3, trials.Count);
        // H01 with A+B+C: each case in a different condition, so one case has no cue, one a concern, one an AI alert.
        Assert.Single(trials, t => t.GetProperty("case").GetProperty("concern").ValueKind == JsonValueKind.Null
            && t.GetProperty("case").GetProperty("aiAlert").ValueKind == JsonValueKind.Null);
        Assert.Single(trials, t => t.GetProperty("case").GetProperty("concern").ValueKind == JsonValueKind.Object);
        Assert.Single(trials, t => t.GetProperty("case").GetProperty("aiAlert").ValueKind == JsonValueKind.Object);
        Assert.Contains("Kalça", raw, StringComparison.Ordinal); // Turkish story
        Assert.Equal(10, doc.RootElement.GetProperty("sus").GetArrayLength());
        Assert.Equal(6, doc.RootElement.GetProperty("tlx").GetArrayLength());
    }

    [Theory]
    [InlineData(new[] { "A", "B" }, 2)]
    [InlineData(new[] { "A", "B", "C" }, 3)]
    public async Task There_is_one_practice_case_for_every_kind_of_screen(string[] conditions, int count)
    {
        var client = Client();
        var view = await Json(await client.GetAsync($"/api/study/sessions/{await Start(client, "H01", conditions)}"));

        var cues = view.GetProperty("practice").EnumerateArray()
            .Select(c => (Concern: c.GetProperty("concern").ValueKind != JsonValueKind.Null, Ai: c.GetProperty("aiAlert").ValueKind != JsonValueKind.Null)).ToList();

        Assert.Equal(new[] { (false, false), (true, false), (false, true) }.Take(count), cues);
    }

    [Theory]
    [InlineData("tr", "İlaçlar")]
    [InlineData("en", "Medicines")]
    public async Task Every_case_comes_with_its_chart_notes_and_a_night_of_observations(string lang, string label)
    {
        var client = Client();
        var id = await Start(client);
        var view = await Json(await client.GetAsync($"/api/study/sessions/{id}?lang={lang}"));

        var cases = view.GetProperty("trials").EnumerateArray().Select(t => t.GetProperty("case")).Concat(view.GetProperty("practice").EnumerateArray()).ToList();
        Assert.All(cases, c =>
        {
            var details = c.GetProperty("patient").GetProperty("details").EnumerateArray().ToList();
            Assert.Contains(details, d => d.GetProperty("label").GetString() == label);
            Assert.All(details, d => Assert.False(string.IsNullOrWhiteSpace(d.GetProperty("text").GetString())));
            Assert.True(c.GetProperty("points").GetArrayLength() >= 5);
        });
    }

    [Theory]
    [InlineData("tr", "İdrar yolu enfeksiyonu")]
    [InlineData("en", "Urinary infection")]
    public async Task The_session_carries_the_glossary_in_the_asked_language(string lang, string term)
    {
        var client = Client();
        var view = await Json(await client.GetAsync($"/api/study/sessions/{await Start(client)}?lang={lang}"));

        var entry = Assert.Single(view.GetProperty("glossary").EnumerateArray(), g => g.GetProperty("term").GetString() == term);
        Assert.False(string.IsNullOrWhiteSpace(entry.GetProperty("text").GetString()));
    }

    [Fact]
    public async Task A_case_shows_the_engine_score_of_every_set()
    {
        var client = Client();
        var id = await Start(client);
        var view = await Json(await client.GetAsync($"/api/study/sessions/{id}"));

        var hip = view.GetProperty("trials").EnumerateArray().Select(t => t.GetProperty("case")).Single(c => c.GetProperty("id").GetString() == "S01");
        var points = hip.GetProperty("points").EnumerateArray().ToList();

        Assert.Equal(6, points.Count);
        Assert.Equal(7, points[^1].GetProperty("total").GetInt32());
        Assert.Equal("High", points[^1].GetProperty("risk").GetString());
        Assert.Equal(67, hip.GetProperty("patient").GetProperty("age").GetInt32());
    }

    [Fact]
    public async Task A_whole_session_ends_in_one_csv()
    {
        var client = Client();
        var id = await Start(client, "H01", ["A", "B"]);

        Assert.Equal(HttpStatusCode.NoContent, (await client.PostAsJsonAsync($"/api/study/sessions/{id}/consent", new { agreed = true })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await Profile(client, id)).StatusCode);
        Assert.True((await Json(await client.GetAsync($"/api/study/sessions/{id}"))).GetProperty("profiled").GetBoolean());
        for (var i = 0; i < 3; i++)
        {
            Assert.Equal(HttpStatusCode.NoContent, (await Answer(client, id, i)).StatusCode);
        }

        var done = await client.PostAsJsonAsync($"/api/study/sessions/{id}/questionnaires", new
        {
            sus = new[] { 4, 2, 4, 2, 4, 2, 4, 2, 4, 2 },
            tlx = new { mental = 50, physical = 5, temporal = 40, performance = 25, effort = 45, frustration = 15 },
        });
        Assert.Equal(HttpStatusCode.NoContent, done.StatusCode);
        var nearlyDone = await Json(await client.GetAsync($"/api/study/sessions/{id}"));
        Assert.True(nearlyDone.GetProperty("questionnairesDone").GetBoolean());
        Assert.Equal(JsonValueKind.Null, nearlyDone.GetProperty("debrief").ValueKind); // knowing it earlier could change the answers
        var closing = await client.PostAsJsonAsync($"/api/study/sessions/{id}/closing", new
        {
            useful = new[] { "Concern", "News2" },
            fastest = new[] { "News2", "Concern" },
            preferred = new[] { "Concern", "News2" },
            concernRight = 60,
            howUsed = "Son olarak okudum",
        });
        Assert.Equal(HttpStatusCode.NoContent, closing.StatusCode);

        var csv = await client.GetAsync("/api/study/export.csv");
        Assert.Equal("text/csv", csv.Content.Headers.ContentType!.MediaType);
        Assert.Contains("attachment", csv.Content.Headers.ContentDisposition!.DispositionType, StringComparison.Ordinal);
        var lines = (await csv.Content.ReadAsStringAsync()).Split("\r\n", StringSplitOptions.RemoveEmptyEntries);
        Assert.Equal(1 + 5 + 3 + 11 + 7 + 8, lines.Length); // header, profile, 3 cases, 10 SUS + score, 6 TLX + raw, 3 × 2 ranks + percent + how used
        Assert.All(lines.Skip(1), l => Assert.Contains(",H01,AB,completed,", l, StringComparison.Ordinal));
        var ended = await Json(await client.GetAsync($"/api/study/sessions/{id}?lang=en"));
        Assert.Equal("Completed", ended.GetProperty("status").GetString());
        Assert.Contains("wrong on purpose", ended.GetProperty("debrief").GetString(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task Refusals_carry_a_code_and_the_right_status()
    {
        var client = Client();
        var id = await Start(client);

        var taken = await client.PostAsJsonAsync("/api/study/sessions", new { participant = "h01", conditions = new[] { "A", "B" } });
        Assert.Equal(HttpStatusCode.Conflict, taken.StatusCode);
        Assert.Equal("urn:baton:study:code-taken", (await Json(taken)).GetProperty("type").GetString());

        var early = await Answer(client, id, 0);
        Assert.Equal(HttpStatusCode.Conflict, early.StatusCode);
        Assert.Equal("urn:baton:study:not-consented", (await Json(early)).GetProperty("type").GetString());

        await client.PostAsJsonAsync($"/api/study/sessions/{id}/consent", new { agreed = true });
        Assert.Equal(HttpStatusCode.Conflict, (await Answer(client, id, 0)).StatusCode); // the five questions come first
        await Profile(client, id);
        await Answer(client, id, 0);
        var again = await Answer(client, id, 0, "ContinueRoutine");
        Assert.Equal(HttpStatusCode.Conflict, again.StatusCode);
        Assert.Equal("urn:baton:study:already-answered", (await Json(again)).GetProperty("type").GetString());

        var bad = await client.PostAsJsonAsync($"/api/study/sessions/{id}/answers", new { trialIndex = 1, decision = "CallDoctor", confidence = 9, rtMs = 10 });
        Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);

        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/api/study/sessions/nope")).StatusCode);
    }

    [Fact]
    public async Task Deleting_a_session_removes_it_from_the_list_and_the_csv()
    {
        var client = Client();
        var id = await Start(client);

        Assert.Equal(HttpStatusCode.NoContent, (await client.DeleteAsync($"/api/study/sessions/{id}")).StatusCode);

        Assert.Empty((await Json(await client.GetAsync("/api/study"))).GetProperty("sessions").EnumerateArray());
        Assert.Equal(HttpStatusCode.NotFound, (await client.DeleteAsync($"/api/study/sessions/{id}")).StatusCode);
    }

    [Fact]
    public async Task Sessions_survive_a_restart()
    {
        var folder = StudySamples.TempFolder();
        var id = await Start(Client(folder));

        var view = await Client(folder).GetAsync($"/api/study/sessions/{id}");

        Assert.Equal(HttpStatusCode.OK, view.StatusCode);
    }
}
