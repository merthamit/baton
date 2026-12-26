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

    private HttpClient Client(string? password = Password, bool ask = false) => factory.WithWebHostBuilder(b =>
    {
        b.UseSetting("Baton:Source", "InMemory");
        b.UseSetting("Baton:StudyDataPath", StudySamples.TempFolder());
        b.UseSetting("Baton:Password", password);
        b.UseSetting("Baton:AskPassword", ask ? "true" : "false");
    }).CreateClient(new() { AllowAutoRedirect = false, HandleCookies = false });

    private static async Task<string> SignIn(HttpClient client, string? name = null, string password = Password)
    {
        var answer = await client.PostAsJsonAsync("/api/study/sign-in", new { name, password });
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
    [InlineData("GET", "/api/study/cases/S01")]
    [InlineData("GET", "/api/study/sessions/x/answers")]
    [InlineData("POST", "/api/study/sessions/x/answers/0")]
    [InlineData("GET", "/api/study/experts/form.html")]
    [InlineData("DELETE", "/api/study/experts/U1")]
    [InlineData("POST", "/api/study/experts/apply")]
    [InlineData("POST", "/api/study/analysis")]
    [InlineData("GET", "/api/study/analysis/progress")]
    [InlineData("GET", "/api/study/analysis/tables.zip")]
    [InlineData("GET", "/api/study/members")]
    [InlineData("GET", "/api/study/visits")]
    [InlineData("POST", "/api/study/me/password")]
    [InlineData("POST", "/api/study/me/name")]
    [InlineData("POST", "/api/study/me/place")]
    [InlineData("DELETE", "/api/study/members/x")]
    [InlineData("POST", "/api/study/sessions")]
    [InlineData("POST", "/api/study/sessions/x/edit")]
    [InlineData("GET", "/api/study/sessions/x/export.csv")]
    [InlineData("POST", "/api/study/sessions/many")]
    public async Task The_researchers_side_asks_for_the_password(string method, string path)
    {
        using var request = new HttpRequestMessage(new(method), path) { Content = method == "POST" ? JsonContent.Create(new { }) : null };
        if (path == "/api/study/backup")
        {
            request.Content!.Headers.ContentType = new("application/zip");
        }

        var answer = await Client().SendAsync(request);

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
        Assert.Equal("http://localhost/study", overview.GetProperty("joinAddresses")[0].GetString()); // no https on the computer itself

        client.DefaultRequestHeaders.Host = "baton.example.org";
        overview = await client.GetFromJsonAsync<JsonElement>("/api/study");
        Assert.Equal("https://baton.example.org/study", overview.GetProperty("joinAddresses")[0].GetString());
        client.DefaultRequestHeaders.Host = null;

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

    private static async Task<HttpStatusCode> Ask(HttpClient client, string cookie, string path, HttpMethod? method = null, object? body = null)
    {
        using var request = new HttpRequestMessage(method ?? HttpMethod.Get, path) { Content = body is null ? null : JsonContent.Create(body) };
        request.Headers.Add("Cookie", cookie);
        return (await client.SendAsync(request)).StatusCode;
    }

    [Fact]
    public async Task Somebody_new_sees_nothing_until_the_admin_gives_a_role()
    {
        const string Own = "my-own-password";
        var client = Client();
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync("/api/study/register", new { name = "Xe", password = Own })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync("/api/study/register", new { name = "Some One", password = "short" })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await client.PostAsJsonAsync("/api/study/register", new { name = "Some  One", password = Own })).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await client.PostAsJsonAsync("/api/study/register", new { name = "some one", password = Own })).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await client.PostAsJsonAsync("/api/study/register", new { name = "Admin", password = Own })).StatusCode);

        var waiting = await client.PostAsJsonAsync("/api/study/sign-in", new { name = "Some One", password = Own });
        Assert.Equal(HttpStatusCode.Conflict, waiting.StatusCode);
        Assert.False(waiting.Headers.Contains("Set-Cookie"));
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.PostAsJsonAsync("/api/study/sign-in", new { name = "Some One", password = Password })).StatusCode);

        var admin = await SignIn(client, "admin");
        using var list = new HttpRequestMessage(HttpMethod.Get, "/api/study/members");
        list.Headers.Add("Cookie", admin);
        var text = await (await client.SendAsync(list)).Content.ReadAsStringAsync();
        Assert.DoesNotContain("hash", text, StringComparison.OrdinalIgnoreCase);
        var member = JsonDocument.Parse(text).RootElement[0];
        Assert.Equal("Waiting", member.GetProperty("role").GetString());
        var path = $"/api/study/members/{member.GetProperty("id").GetString()}";
        await Ask(client, admin, "/api/study/sessions/many", HttpMethod.Post, new { count = 2, conditions = new[] { "A", "B", "C" } });

        // Only the report.
        Assert.Equal(HttpStatusCode.NoContent, await Ask(client, admin, path, HttpMethod.Post, new { role = "Viewer" }));
        var own = await SignIn(client, "SOME ONE", Own);
        Assert.Equal(HttpStatusCode.OK, await Ask(client, own, "/api/study/report"));
        foreach (var closed in new[] { "/api/study/export.csv", "/api/study/backup.zip", "/api/study/experts", "/api/study/experts/form.html", "/api/study/members", "/api/study/visits" })
        {
            Assert.Equal(HttpStatusCode.Forbidden, await Ask(client, own, closed));
        }

        using var look = new HttpRequestMessage(HttpMethod.Get, "/api/study");
        look.Headers.Add("Cookie", own);
        var seen = await (await client.SendAsync(look)).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Viewer", seen.GetProperty("role").GetString());
        Assert.Equal(0, seen.GetProperty("sessions").GetArrayLength()); // the entry codes would open the nurses' sessions

        // A researcher: everything except the members. The ticket follows the role without a new sign-in.
        await Ask(client, admin, path, HttpMethod.Post, new { role = "Researcher" });
        Assert.Equal(HttpStatusCode.OK, await Ask(client, own, "/api/study/export.csv"));
        Assert.Equal(HttpStatusCode.Forbidden, await Ask(client, own, path, HttpMethod.Delete));
        Assert.Equal(HttpStatusCode.Forbidden, await Ask(client, own, path, HttpMethod.Post, new { role = "Researcher" }));

        Assert.Equal(HttpStatusCode.NoContent, await Ask(client, admin, path, HttpMethod.Delete));
        Assert.Equal(HttpStatusCode.Unauthorized, await Ask(client, own, "/api/study/report")); // removed: closed at once
    }

    [Fact]
    public async Task A_desk_asks_for_the_password_chosen_at_the_first_start()
    {
        var client = Client(password: null, ask: true);
        Assert.Contains("choose-password", await (await client.GetAsync("/api/study")).Content.ReadAsStringAsync(), StringComparison.Ordinal);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync("/api/study/password", new { password = "short" })).StatusCode);

        var chosen = await client.PostAsJsonAsync("/api/study/password", new { password = "desk-password" });
        Assert.Equal(HttpStatusCode.NoContent, chosen.StatusCode);
        var cookie = Assert.Single(chosen.Headers.GetValues("Set-Cookie")).Split(';')[0];
        Assert.Equal(HttpStatusCode.OK, await Ask(client, cookie, "/api/study"));

        var locked = await client.GetAsync("/api/study/export.csv"); // the nurse at the same computer
        Assert.Equal(HttpStatusCode.Unauthorized, locked.StatusCode);
        Assert.Contains("desk-sign-in", await locked.Content.ReadAsStringAsync(), StringComparison.Ordinal);
        Assert.Equal(HttpStatusCode.Conflict, (await client.PostAsJsonAsync("/api/study/password", new { password = "somebody-elses" })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.PostAsJsonAsync("/api/study/sign-in", new { password = "somebody-elses" })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await client.PostAsJsonAsync("/api/study/sign-in", new { password = "desk-password" })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.PostAsJsonAsync("/api/study/register", new { name = "Some One", password = "desk-password" })).StatusCode);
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
    public async Task A_page_is_asked_for_each_time_and_its_files_are_kept()
    {
        var site = StudySamples.TempFolder();
        Directory.CreateDirectory(Path.Combine(site, "assets"));
        await File.WriteAllTextAsync(Path.Combine(site, "index.html"), "<p>page</p>");
        await File.WriteAllTextAsync(Path.Combine(site, "assets", "index-abc.js"), "1");
        using var client = factory.WithWebHostBuilder(b =>
        {
            b.UseSetting("Baton:Source", "InMemory");
            b.UseSetting("Baton:StudyDataPath", StudySamples.TempFolder());
            b.UseSetting("webroot", site);
        }).CreateClient();

        foreach (var page in new[] { "/study", "/study/anything", "/index.html" })
        {
            Assert.Equal("no-cache", (await client.GetAsync(page)).EnsureSuccessStatusCode().Headers.CacheControl?.ToString());
        }

        Assert.Contains("immutable", (await client.GetAsync("/assets/index-abc.js")).Headers.CacheControl?.ToString(), StringComparison.Ordinal);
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

    private static async Task<(HttpStatusCode Status, string? Cookie)> Change(HttpClient client, string cookie, string current, string next)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/study/me/password") { Content = JsonContent.Create(new { current, next }) };
        request.Headers.Add("Cookie", cookie);
        var answer = await client.SendAsync(request);
        return (answer.StatusCode, answer.Headers.TryGetValues("Set-Cookie", out var set) ? set.Single().Split(';')[0] : null);
    }

    [Fact]
    public async Task A_member_changes_their_own_password_and_name()
    {
        const string Own = "my-own-password";
        const string New = "my-new-password";
        var client = Client();
        foreach (var name in new[] { "Some One", "Other One" })
        {
            await client.PostAsJsonAsync("/api/study/register", new { name, password = Own });
        }

        var admin = await SignIn(client);
        using var list = new HttpRequestMessage(HttpMethod.Get, "/api/study/members");
        list.Headers.Add("Cookie", admin);
        foreach (var member in JsonDocument.Parse(await (await client.SendAsync(list)).Content.ReadAsStringAsync()).RootElement.EnumerateArray())
        {
            await Ask(client, admin, $"/api/study/members/{member.GetProperty("id").GetString()}", HttpMethod.Post, new { role = "Viewer" });
        }

        var here = await SignIn(client, "Some One", Own);
        var elsewhere = await SignIn(client, "Some One", Own);
        var other = await SignIn(client, "Other One", Own);
        Assert.Equal(HttpStatusCode.BadRequest, (await Change(client, here, "wrong-password", New)).Status);
        Assert.Equal(HttpStatusCode.BadRequest, (await Change(client, here, Own, "short")).Status);
        var (status, cookie) = await Change(client, here, Own, New);
        Assert.Equal(HttpStatusCode.NoContent, status);
        Assert.Equal(HttpStatusCode.OK, await Ask(client, cookie!, "/api/study"));
        Assert.Equal(HttpStatusCode.Unauthorized, await Ask(client, elsewhere, "/api/study"));
        Assert.Equal(HttpStatusCode.OK, await Ask(client, other, "/api/study"));
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.PostAsJsonAsync("/api/study/sign-in", new { name = "Some One", password = Own })).StatusCode);

        Assert.Equal(HttpStatusCode.Conflict, await Ask(client, cookie!, "/api/study/me/name", HttpMethod.Post, new { name = "other one" }));
        Assert.Equal(HttpStatusCode.BadRequest, await Ask(client, admin, "/api/study/me/name", HttpMethod.Post, new { name = "Somebody" }));
        Assert.Equal(HttpStatusCode.NoContent, await Ask(client, cookie!, "/api/study/me/name", HttpMethod.Post, new { name = "New Name" }));
        Assert.Equal(HttpStatusCode.OK, await Ask(client, await SignIn(client, "New Name", New), "/api/study"));
    }

    [Fact]
    public async Task The_admin_changes_the_password_until_the_server_is_given_another_one()
    {
        const string New = "the-admins-new-password";
        var time = new Clock();
        var folder = StudySamples.TempFolder();
        StudyDoor Door(string? password, bool ask = false) => new(password, ask, folder, new StudyAccounts(Path.Combine(folder, "members.json"), time), Visits(folder, time), time);
        async Task<StudySignIn> Try(StudyDoor at, string password) => await at.SignIn("admin", password, new DefaultHttpContext(), CancellationToken.None);
        using (var door = Door(Password))
        {
            var signed = new DefaultHttpContext();
            await door.SignIn("admin", Password, signed, CancellationToken.None);
            var before = signed.Response.Headers.SetCookie.ToString().Split(';')[0];
            Assert.Equal("bad-password", (await door.ChangePassword(new(Password, "11-letters!"), With(before), CancellationToken.None))?.Code);
            var inside = With(before);
            Assert.Null(await door.ChangePassword(new(Password, New), inside, CancellationToken.None));
            Assert.Equal(StudyVisitor.Nobody, door.Who(With(before)));
            Assert.Equal(StudyVisitor.Admin, door.Who(With(inside.Response.Headers.SetCookie.ToString().Split(';')[0])));
        }

        Assert.DoesNotContain(New, File.ReadAllText(Path.Combine(folder, "admin.json")), StringComparison.Ordinal);
        using (var restarted = Door(Password))
        {
            Assert.Equal(StudySignIn.Wrong, await Try(restarted, Password));
            Assert.Equal(StudySignIn.Done, await Try(restarted, New));
        }

        using (var forgotten = Door("another-long-password"))
        {
            Assert.Equal(StudySignIn.Wrong, await Try(forgotten, New));
            Assert.Equal(StudySignIn.Done, await Try(forgotten, "another-long-password"));
        }

        using var desk = Door(null, ask: true);
        Assert.True(desk.NeedsPassword);
        Assert.Null(await desk.Choose("desk-password", CancellationToken.None));
        Assert.Equal(StudySignIn.Done, await Try(desk, "desk-password"));
    }

    private static StudyVisits Visits(string folder, TimeProvider time) =>
        new(Path.Combine(folder, "visits.json"), time, Microsoft.Extensions.Logging.Abstractions.NullLogger<StudyVisits>.Instance);

    [Fact]
    public async Task The_admin_sees_who_was_here_and_what_they_took()
    {
        const string Own = "my-own-password";
        var client = Client();
        await client.PostAsJsonAsync("/api/study/register", new { name = "Some One", password = Own });
        await client.PostAsJsonAsync("/api/study/sign-in", new { name = "Some One", password = Own }); // no role yet
        await client.PostAsJsonAsync("/api/study/sign-in", new { name = "my-secret-typed-here", password = "x" });
        var admin = await SignIn(client, "admin");
        async Task<JsonElement> Get(string path, string cookie)
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, path);
            request.Headers.Add("Cookie", cookie);
            return JsonDocument.Parse(await (await client.SendAsync(request)).Content.ReadAsStringAsync()).RootElement;
        }

        var id = (await Get("/api/study/members", admin))[0].GetProperty("id").GetString();
        await Ask(client, admin, $"/api/study/members/{id}", HttpMethod.Post, new { role = "Researcher" });
        var own = await SignIn(client, "Some One", Own);
        await Ask(client, own, "/api/study");
        await Ask(client, own, "/api/study/export.csv");
        Assert.Equal(HttpStatusCode.Forbidden, await Ask(client, own, "/api/study/visits"));

        var visits = await Get("/api/study/visits", admin);
        Assert.Equal(
            ["DownloadedCsv Some One", "SignedIn Some One", "SignedIn ", "WrongPassword ", "Waiting Some One", "Registered Some One"],
            visits.GetProperty("all").EnumerateArray().Select(v => $"{v.GetProperty("kind").GetString()} {v.GetProperty("name").GetString()}"));
        Assert.Equal("Some One", visits.GetProperty("last")[0].GetProperty("name").GetString());
        Assert.DoesNotContain("my-secret-typed-here", visits.GetRawText(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task Signing_out_and_the_places_opened_are_written_down()
    {
        const string Own = "my-own-password";
        var client = Client();
        await client.PostAsJsonAsync("/api/study/register", new { name = "Some One", password = Own });
        var admin = await SignIn(client, "admin");
        using (var members = new HttpRequestMessage(HttpMethod.Get, "/api/study/members"))
        {
            members.Headers.Add("Cookie", admin);
            var id = JsonDocument.Parse(await (await client.SendAsync(members)).Content.ReadAsStringAsync()).RootElement[0].GetProperty("id").GetString();
            await Ask(client, admin, $"/api/study/members/{id}", HttpMethod.Post, new { role = "Researcher" });
        }

        var own = await SignIn(client, "Some One", Own);
        Assert.Equal(HttpStatusCode.NoContent, await Ask(client, own, "/api/study/me/place", HttpMethod.Post, new { place = "report" }));
        Assert.Equal(HttpStatusCode.NoContent, await Ask(client, own, "/api/study/me/place", HttpMethod.Post, new { place = "report" }));
        Assert.Equal(HttpStatusCode.BadRequest, await Ask(client, own, "/api/study/me/place", HttpMethod.Post, new { place = "<script>" }));
        Assert.Equal(HttpStatusCode.NoContent, await Ask(client, own, "/api/study/sign-out", HttpMethod.Post, new { }));
        await client.PostAsJsonAsync("/api/study/sign-out", new { }); // nobody inside: nothing to write

        using var request = new HttpRequestMessage(HttpMethod.Get, "/api/study/visits");
        request.Headers.Add("Cookie", admin);
        var visits = JsonDocument.Parse(await (await client.SendAsync(request)).Content.ReadAsStringAsync()).RootElement;
        Assert.Equal(
            ["SignedOut Some One ", "Opened Some One report", "SignedIn Some One "],
            visits.GetProperty("all").EnumerateArray().Where(v => v.GetProperty("name").GetString() == "Some One" && v.GetProperty("kind").GetString() != "Registered")
                .Select(v => $"{v.GetProperty("kind").GetString()} {v.GetProperty("name").GetString()} {(v.GetProperty("detail").ValueKind == JsonValueKind.String ? v.GetProperty("detail").GetString() : string.Empty)}"));
    }

    [Fact]
    public async Task What_somebody_looked_at_is_added_up_for_the_admin_only()
    {
        const string Own = "my-own-password";
        var client = Client();
        await client.PostAsJsonAsync("/api/study/register", new { name = "Some One", password = Own });
        var admin = await SignIn(client, "admin");
        async Task<JsonElement> Get(string path)
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, path);
            request.Headers.Add("Cookie", admin);
            return JsonDocument.Parse(await (await client.SendAsync(request)).Content.ReadAsStringAsync()).RootElement;
        }

        var id = (await Get("/api/study/members"))[0].GetProperty("id").GetString()!;
        await Ask(client, admin, $"/api/study/members/{id}", HttpMethod.Post, new { role = "Viewer" });
        var own = await SignIn(client, "Some One", Own);
        const string Path = "/api/study/me/attention";
        var note = new { place = "report", seconds = 15, rested = new[] { new { name = "Analysis", seconds = 6, times = 2 } } };
        Assert.Equal(HttpStatusCode.NoContent, await Ask(client, own, Path, HttpMethod.Post, note));
        Assert.Equal(HttpStatusCode.NoContent, await Ask(client, own, Path, HttpMethod.Post, note));
        Assert.Equal(HttpStatusCode.NoContent, await Ask(client, own, Path, HttpMethod.Post, new { place = "about", seconds = 9999 }));
        Assert.Equal(HttpStatusCode.BadRequest, await Ask(client, own, Path, HttpMethod.Post, new { place = "elsewhere", seconds = 1 }));
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.PostAsJsonAsync(Path, note)).StatusCode);

        var places = (await Get("/api/study/visits")).GetProperty("attention").GetProperty(id);
        Assert.Equal(["about 60", "report 30"], places.EnumerateArray().Select(p => $"{p.GetProperty("place").GetString()} {p.GetProperty("seconds").GetInt32()}"));
        var rested = Assert.Single(places[1].GetProperty("rested").EnumerateArray());
        Assert.Equal(("Analysis", 12, 4), (rested.GetProperty("name").GetString(), rested.GetProperty("seconds").GetInt32(), rested.GetProperty("times").GetInt32()));
    }

    [Fact]
    public void What_somebody_looked_at_stays_after_a_restart_and_stays_small()
    {
        var file = Path.Combine(StudySamples.TempFolder(), "attention.json");
        StudyAttention Open() => new(file, Microsoft.Extensions.Logging.Abstractions.NullLogger<StudyAttention>.Instance);
        var attention = Open();
        for (var i = 0; i < 150; i++)
        {
            attention.Add("a", "report", 1, [new(new string('x', 200) + i, 1, 1), new($"Button {i}", i < 10 ? 5 : 1, 1), new(" ", 5, 1)]);
        }

        var place = Assert.Single(Open().All["a"]);
        Assert.Equal(150, place.Seconds);
        Assert.Equal(StudyAttention.MostThings, place.Rested.Count);
        Assert.Equal((new string('x', StudyAttention.LongestName), 150), (place.Rested[0].Name, place.Rested[0].Seconds));

        File.WriteAllText(file, "broken");
        Assert.Empty(Open().All);
    }

    [Fact]
    public void Names_match_whatever_way_the_Turkish_letters_and_spaces_are_typed()
    {
        var accounts = new StudyAccounts(Path.Combine(StudySamples.TempFolder(), "members.json"), new Clock());
        Assert.Null(accounts.Register("İlknur Işık", "a-long-password"));
        Assert.NotNull(accounts.Find("ilknur  ışık", "a-long-password"));
        Assert.NotNull(accounts.Find("ILKNUR\u00A0IŞIK", "a-long-password"));
        Assert.Equal("name-taken", accounts.Register("ilknur ışık", "another-password")?.Code);

        foreach (var admin in new[] { "ADMİN", "Yönetici", "admin\u200B", "ad\u200Bmin" })
        {
            Assert.True(StudyAccounts.IsAdmin(admin), admin);
            Assert.NotNull(accounts.Register(admin, "a-long-password"));
        }
    }

    [Fact]
    public void A_role_nobody_knows_is_refused()
    {
        var accounts = new StudyAccounts(Path.Combine(StudySamples.TempFolder(), "members.json"), new Clock());
        accounts.Register("Some One", "a-long-password");
        var id = accounts.Named("Some One")!.Id;
        Assert.False(accounts.Give(id, (MemberRole)7));
        Assert.True(accounts.Give(id, MemberRole.Viewer));
    }

    [Fact]
    public void Somebody_waiting_who_tries_again_and_again_is_one_line()
    {
        var visits = Visits(StudySamples.TempFolder(), new Clock());
        for (var i = 0; i < 2000; i++)
        {
            visits.Add(StudyVisitKind.Waiting, "w", "Waiting One");
        }

        Assert.Equal(2000, Assert.Single(visits.List.All).Times);
    }

    [Fact]
    public void A_stay_keeps_how_long_it_lasted_and_where_they_went()
    {
        var time = new Clock();
        var start = time.Now;
        var folder = StudySamples.TempFolder();
        var visits = Visits(folder, time);
        visits.Add(StudyVisitKind.SignedIn, "a", "Some One");
        for (var i = 0; i < 4; i++)
        {
            time.Now += TimeSpan.FromMinutes(5);
            visits.Seen("a", "Some One");
        }

        Assert.Equal(start + TimeSpan.FromMinutes(20), Assert.Single(visits.List.All).Until);
        Assert.Equal(20, Assert.Single(visits.List.Last).Minutes);

        visits.Went("a", "Some One", "report");
        visits.Went("a", "Some One", "report"); // the same place again is not a new line
        visits.Went("a", "Some One", "people");
        time.Now += TimeSpan.FromMinutes(5);
        visits.Left("a", "Some One");
        Assert.Equal([StudyVisitKind.SignedOut, StudyVisitKind.Opened, StudyVisitKind.Opened, StudyVisitKind.SignedIn], visits.List.All.Select(v => v.Kind));
        Assert.Equal(25, visits.List.Last[0].Minutes);

        var again = Visits(folder, time); // after a restart the time stays
        Assert.Equal(start + TimeSpan.FromMinutes(25), again.List.Last[0].At);
        Assert.Equal(25, again.List.Last[0].Minutes);

        time.Now += TimeSpan.FromHours(1);
        again.Seen("a", "Some One");
        time.Now += TimeSpan.FromMinutes(10);
        again.Seen("a", "Some One");
        Assert.Equal(StudyVisitKind.CameBack, again.List.All[0].Kind);
        Assert.Equal(35, again.List.Last[0].Minutes);
    }

    [Fact]
    public void A_visit_is_written_once_until_there_was_a_pause()
    {
        var time = new Clock();
        var folder = StudySamples.TempFolder();
        var visits = Visits(folder, time);
        visits.Add(StudyVisitKind.SignedIn, "a", "Some One");
        for (var i = 0; i < 20; i++)
        {
            time.Now += TimeSpan.FromMinutes(5);
            visits.Seen("a", "Some One");
        }

        Assert.Single(visits.List.All);
        Assert.Equal(time.Now, Assert.Single(visits.List.Last).At);

        time.Now += TimeSpan.FromMinutes(31);
        visits.Seen("a", "Some One");
        Assert.Equal(StudyVisitKind.CameBack, visits.List.All[0].Kind);

        for (var i = 0; i < 300; i++)
        {
            visits.Add(StudyVisitKind.WrongPassword, null, null); // somebody guessing does not push the others out
        }

        Assert.Equal(3, visits.List.All.Count);
        Assert.Equal(300, visits.List.All[0].Times);

        var again = Visits(folder, time); // after a restart
        Assert.Equal(3, again.List.All.Count);
        Assert.Equal("Some One", Assert.Single(again.List.Last).Name);
        File.WriteAllText(Path.Combine(folder, "visits.json"), "broken");
        Assert.Empty(Visits(folder, time).List.All);
    }

    [Fact]
    public async Task A_ticket_ends_after_12_hours_and_cannot_be_made_up_or_stretched()
    {
        var time = new Clock();
        var folder = StudySamples.TempFolder();
        StudyDoor Door(string password) => new(password, false, folder, new StudyAccounts(Path.Combine(folder, "members.json"), time), Visits(folder, time), time);
        using var door = Door(Password);
        var signed = new DefaultHttpContext();
        Assert.Equal(StudySignIn.Done, await door.SignIn(null, Password, signed, CancellationToken.None));
        var cookie = signed.Response.Headers.SetCookie.ToString().Split(';')[0];
        Assert.Equal(StudyVisitor.Admin, door.Who(With(cookie)));
        using (var restarted = Door(Password))
        {
            Assert.Equal(StudyVisitor.Admin, restarted.Who(With(cookie))); // a restart does not sign anybody out
        }

        using (var changed = Door("another-long-password"))
        {
            Assert.Equal(StudyVisitor.Nobody, changed.Who(With(cookie)));
        }

        var parts = cookie.Split('=')[1].Split('.');
        var earlier = (long.Parse(parts[0], System.Globalization.CultureInfo.InvariantCulture) - 60).ToString(System.Globalization.CultureInfo.InvariantCulture);
        foreach (var forged in new[] { $"{earlier}..{parts[2]}", $"{parts[0]}..", parts[0], $"{parts[0]}.x.{parts[2]}", "..", "a.b.c" })
        {
            Assert.Equal(StudyVisitor.Nobody, door.Who(With($"{StudyDoor.Cookie}={forged}")));
        }

        Assert.Equal(StudyVisitor.Nobody, door.Who(new DefaultHttpContext())); // behind a proxy every visitor looks local

        time.Now += TimeSpan.FromHours(12);
        Assert.Equal(StudyVisitor.Nobody, door.Who(With(cookie)));
        Assert.Throws<InvalidOperationException>(() => Door("short"));
    }
}
