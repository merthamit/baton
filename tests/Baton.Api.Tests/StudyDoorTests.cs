using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Baton.Api.Study;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Testing;

namespace Baton.Api.Tests;

/// <summary>Baton on the web: the researcher's side asks for the password, a nurse needs only the code.</summary>
public sealed class StudyDoorTests(WebApplicationFactory<Program> factory) : IClassFixture<WebApplicationFactory<Program>>
{
    private const string Password = "a-long-test-password";

    private HttpClient Client(string? password = Password) => factory.WithWebHostBuilder(b =>
    {
        b.UseSetting("Baton:Source", "InMemory");
        b.UseSetting("Baton:StudyDataPath", StudySamples.TempFolder());
        b.UseSetting("Baton:Password", password);
    }).CreateClient(new() { AllowAutoRedirect = false, HandleCookies = false });

    private static async Task<string> SignIn(HttpClient client)
    {
        var answer = await client.PostAsJsonAsync("/api/study/sign-in", new { password = Password });
        Assert.Equal(HttpStatusCode.NoContent, answer.StatusCode);
        var cookie = Assert.Single(answer.Headers.GetValues("Set-Cookie"));
        Assert.Contains("httponly", cookie, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("secure", cookie, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("samesite=strict", cookie, StringComparison.OrdinalIgnoreCase);
        return cookie.Split(';')[0];
    }

    [Theory]
    [InlineData("GET", "/api/study")]
    [InlineData("GET", "/api/study/report")]
    [InlineData("GET", "/api/study/export.csv")]
    [InlineData("GET", "/api/study/backup.zip")]
    [InlineData("POST", "/api/study/backup")]
    [InlineData("GET", "/api/study/experts")]
    [InlineData("GET", "/api/study/experts/form.html")]
    [InlineData("DELETE", "/api/study/experts/U1")]
    [InlineData("POST", "/api/study/experts/apply")]
    [InlineData("POST", "/api/study/analysis")]
    [InlineData("GET", "/api/study/analysis/progress")]
    [InlineData("GET", "/api/study/analysis/tables.zip")]
    public async Task The_researchers_side_asks_for_the_password(string method, string path)
    {
        var answer = await Client().SendAsync(new HttpRequestMessage(new(method), path));

        Assert.Equal(HttpStatusCode.Unauthorized, answer.StatusCode);
        Assert.Contains("sign-in", await answer.Content.ReadAsStringAsync(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task The_password_opens_it_and_signing_out_closes_it()
    {
        var client = Client();
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.PostAsJsonAsync("/api/study/sign-in", new { password = "wrong" })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.PostAsJsonAsync("/api/study/sign-in", new { })).StatusCode);

        client.DefaultRequestHeaders.Add("Cookie", await SignIn(client));
        var overview = await client.GetFromJsonAsync<JsonElement>("/api/study");
        Assert.True(overview.GetProperty("online").GetBoolean());
        Assert.Equal("https://localhost/study", overview.GetProperty("joinAddresses")[0].GetString());

        var cleared = Assert.Single((await client.PostAsync("/api/study/sign-out", null)).Headers.GetValues("Set-Cookie"));
        Assert.StartsWith($"{StudyDoor.Cookie}=;", cleared, StringComparison.Ordinal);
    }

    [Fact]
    public async Task A_nurse_needs_only_the_code()
    {
        var client = Client();
        client.DefaultRequestHeaders.Add("Cookie", await SignIn(client));
        (await client.PostAsJsonAsync("/api/study/sessions/many", new { count = 1, conditions = new[] { "A", "B", "C" } })).EnsureSuccessStatusCode();
        var code = (await client.GetFromJsonAsync<JsonElement>("/api/study")).GetProperty("sessions")[0].GetProperty("joinCode").GetString();
        client.DefaultRequestHeaders.Remove("Cookie");

        var id = (await client.GetFromJsonAsync<JsonElement>($"/api/study/join/{code}")).GetProperty("sessionId").GetString();
        (await client.PostAsJsonAsync($"/api/study/sessions/{id}/consent", new { agreed = true })).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/api/study/join/ZZZZZZ")).StatusCode);
    }

    [Fact]
    public async Task The_address_itself_leads_to_the_study_and_the_guide_stays_with_the_researcher()
    {
        var client = Client();
        foreach (var path in new[] { "/", "/arastirmaci-kilavuzu.html" })
        {
            var answer = await client.GetAsync(path);
            Assert.Equal(HttpStatusCode.Redirect, answer.StatusCode);
            Assert.Equal("/study", answer.Headers.Location!.ToString());
        }
    }

    [Fact]
    public async Task Without_a_password_there_is_nothing_to_sign_in_to()
    {
        var client = Client(password: null);
        Assert.Equal(HttpStatusCode.NotFound, (await client.PostAsJsonAsync("/api/study/sign-in", new { password = Password })).StatusCode);
        Assert.False((await client.GetFromJsonAsync<JsonElement>("/api/study")).GetProperty("online").GetBoolean());
    }

    private sealed class Clock : TimeProvider
    {
        public DateTimeOffset Now { get; set; } = new(2026, 12, 14, 9, 0, 0, TimeSpan.Zero);

        public override DateTimeOffset GetUtcNow() => Now;
    }

    private static DefaultHttpContext With(string cookie)
    {
        var context = new DefaultHttpContext();
        context.Request.Headers.Cookie = cookie;
        return context;
    }

    [Fact]
    public async Task A_ticket_ends_after_12_hours_and_cannot_be_made_up_or_stretched()
    {
        var time = new Clock();
        using var door = new StudyDoor(Password, time);
        var signed = new DefaultHttpContext();
        Assert.True(await door.SignIn(Password, signed, CancellationToken.None));
        var cookie = signed.Response.Headers.SetCookie.ToString().Split(';')[0];
        Assert.True(door.Opens(With(cookie)));
        using (var restarted = new StudyDoor(Password, time))
        {
            Assert.True(restarted.Opens(With(cookie))); // a restart does not sign anybody out
        }

        using (var changed = new StudyDoor("another-long-password", time))
        {
            Assert.False(changed.Opens(With(cookie)));
        }

        var parts = cookie.Split('=')[1].Split('.');
        Assert.False(door.Opens(With($"{StudyDoor.Cookie}={long.Parse(parts[0], System.Globalization.CultureInfo.InvariantCulture) - 60}.{parts[1]}")));
        Assert.False(door.Opens(With($"{StudyDoor.Cookie}={parts[0]}.")));
        Assert.False(door.Opens(With($"{StudyDoor.Cookie}={parts[0]}")));
        Assert.False(door.Opens(new DefaultHttpContext())); // behind a proxy every visitor looks local

        time.Now += TimeSpan.FromHours(12);
        Assert.False(door.Opens(With(cookie)));
        Assert.Throws<InvalidOperationException>(() => new StudyDoor("short", time));
    }
}
