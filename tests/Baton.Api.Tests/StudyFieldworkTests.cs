using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using Baton.Api.Study;
using Microsoft.AspNetCore.Mvc.Testing;

namespace Baton.Api.Tests;

// Running the study with real people: codes, tablets, backups, a case file that changes, and experts who set the answer key.
public class StudyFieldworkTests(WebApplicationFactory<Program> factory) : IClassFixture<WebApplicationFactory<Program>>
{
    private static readonly StudyCondition[] Abc = [StudyCondition.A, StudyCondition.B, StudyCondition.C];

    private static StudyStore Store(string? folder = null, StudyDefinition? study = null, string? backup = null) =>
        new(folder ?? StudySamples.TempFolder(), study ?? StudySamples.Sample, TimeProvider.System, backup);

    private HttpClient Client(Action<Microsoft.AspNetCore.Hosting.IWebHostBuilder>? more = null) => factory.WithWebHostBuilder(b =>
    {
        b.UseSetting("Baton:Source", "InMemory");
        b.UseSetting("Baton:StudyDataPath", StudySamples.TempFolder());
        more?.Invoke(b);
    }).CreateClient();

    [Fact]
    public void An_event_after_a_line_cut_by_a_crash_is_not_lost_with_it()
    {
        var folder = StudySamples.TempFolder();
        var session = Store(folder).Start("H01", Abc).Session!;
        File.AppendAllText(Path.Combine(folder, $"{session.Id}.jsonl"), "{\"type\":\"consent\",\"at\":\"2027-");

        Assert.Null(Store(folder).Consent(session.Id, agreed: true));

        Assert.NotNull(Store(folder).Get(session.Id)!.ConsentAt);
    }

    [Fact]
    public void Sessions_from_another_version_of_the_cases_stay_out_of_the_results()
    {
        var folder = StudySamples.TempFolder();
        var pilot = Store(folder);
        Begin(pilot, pilot.Start("PILOT", Abc).Session!, answers: 1);
        var changed = StudySamples.Sample with { Version = "next" };

        var store = Store(folder, changed);
        store.Start("H01", Abc);

        Assert.Equal(2, store.Sessions.Count);
        Assert.Equal("H01", Assert.Single(store.Current).Code);
        Assert.Equal("H01", Assert.Single(Store(folder, changed).Current).Code); // read back from disk too
    }

    [Fact]
    public void A_wrong_code_or_first_answer_is_corrected_without_touching_the_decisions()
    {
        var folder = StudySamples.TempFolder();
        var store = Store(folder);
        var session = store.Start("H01", Abc).Session!;
        var waiting = store.Start("H02", Abc).Session!;
        Begin(store, session, answers: 1);
        var trials = session.Trials.ToList();
        var right = StudySamples.Profile with { AiTrust = 7 };

        Assert.Equal("code-taken", store.Edit(session.Id, new("h02", null, right))?.Code);
        Assert.Equal("bad-code", store.Edit(session.Id, new("H 1", null, right))?.Code);
        Assert.NotNull(store.Edit(session.Id, new("H09", null, right with { AiTrust = 8 })));
        Assert.Null(store.Edit(session.Id, new("H09", " tablet ran out ", right)));
        Assert.Null(store.Edit(waiting.Id, new("H02", null, right))); // the person has not answered these yet

        foreach (var read in new[] { store, Store(folder) })
        {
            var edited = read.Get(session.Id)!;
            Assert.Equal(("H09", "tablet ran out", 7), (edited.Code, edited.Note, edited.Profile!.AiTrust));
            Assert.Equal(trials, edited.Trials);
            Assert.Single(edited.Answers);
            Assert.Null(read.Get(waiting.Id)!.Profile);
        }

        Assert.Contains("H01", File.ReadAllText(Path.Combine(folder, $"{session.Id}.jsonl")), StringComparison.Ordinal); // what was there before
    }

    [Fact]
    public void A_person_who_regrets_an_answer_gets_it_changed_and_the_first_one_is_kept()
    {
        var folder = StudySamples.TempFolder();
        var store = Store(folder);
        var session = store.Start("H01", Abc).Session!;
        Begin(store, session, answers: 2);
        var given = session.Answers[1];
        var other = Enum.GetValues<StudyDecision>().First(d => d != given.Decision);

        Assert.Equal("unknown-trial", store.ChangeAnswer(session.Id, 5, new(other, 3, 3))?.Code);
        Assert.Equal("bad-answer", store.ChangeAnswer(session.Id, 1, new(other, 11, 3))?.Code);
        Assert.Null(StudyReport.Of(StudySamples.Sample, store.Sessions.ToList()).AnswersChangedAt);
        Assert.Null(store.ChangeAnswer(session.Id, 1, new(other, 9, 2)));

        foreach (var read in new[] { store, Store(folder) })
        {
            var changed = read.Get(session.Id)!.Answers[1];
            Assert.Equal((other, 9, 2, given.Decision), (changed.Decision, changed.Worry, changed.Confidence, changed.ChangedFrom));
            Assert.Equal((given.RtMs, given.FirstDecision), (changed.RtMs, changed.FirstDecision)); // the screen's times stay
            Assert.Null(read.Get(session.Id)!.Answers[0].ChangedFrom);
            Assert.NotNull(changed.ChangedAt);
        }

        Assert.Null(store.ChangeAnswer(session.Id, 1, new(given.Decision, given.Worry, given.Confidence)));
        Assert.Null(Store(folder).Get(session.Id)!.Answers[1].ChangedFrom); // back to what was given: nothing changed
    }

    [Theory]
    [InlineData("401 Unauthorized", "{\"type\":\"urn:baton:study:desk-sign-in\"}", PortHolder.Baton)]
    [InlineData("200 OK", "{\"studyId\":\"x\"}", PortHolder.Baton)]
    [InlineData("200 OK", "<html>another program</html>", PortHolder.Other)]
    [InlineData(null, null, PortHolder.Other)]
    public async Task A_second_start_knows_who_is_already_there(string? status, string? body, PortHolder expected)
    {
        using var other = new System.Net.Sockets.TcpListener(IPAddress.Loopback, 0);
        other.Start();
        var port = ((IPEndPoint)other.LocalEndpoint).Port;
        using var stop = new CancellationTokenSource();
        var serving = Task.Run(async () =>
        {
            while (!stop.IsCancellationRequested)
            {
                using var client = await other.AcceptTcpClientAsync(stop.Token);
                if (status is not null)
                {
                    _ = await client.GetStream().ReadAtLeastAsync(new byte[4096], 1, cancellationToken: stop.Token);
                    await client.GetStream().WriteAsync(System.Text.Encoding.UTF8.GetBytes($"HTTP/1.1 {status}\r\nContent-Length: {body!.Length}\r\nConnection: close\r\n\r\n{body}"), stop.Token);
                }
            }
        });

        Assert.Equal(expected, await StudyNetwork.HolderAsync(port, tries: 2));

        await stop.CancelAsync();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => serving);
        other.Stop();
        Assert.Equal(PortHolder.Nobody, await StudyNetwork.HolderAsync(port));
    }

    [Fact]
    public void A_kind_of_case_without_a_spare_is_found()
    {
        var kinds = new[] { StudyDecision.CallDoctor, StudyDecision.IncreaseMonitoring, StudyDecision.ContinueRoutine };
        var one = StudySamples.Sample.Cases.First(c => c.Concern is not null);
        var all = kinds.SelectMany(d => kinds.Select(s => one with { Id = $"{d}-{s}", ExpertDecision = d, Concern = one.Concern! with { Suggests = s, Correct = s == d } })).ToList();
        var study = StudySamples.Sample with { Cases = all, Spares = all.Take(8).ToList() };

        Assert.Equal((StudyDecision.ContinueRoutine, StudyDecision.ContinueRoutine), Assert.Single(StudyExperts.WithoutSpare(study)));
        Assert.Empty(StudyExperts.WithoutSpare(study with { Spares = all }));
    }

    /// <summary>The real case file is not in this repository: name it in BATON_CHECK_STUDY to check it before it is handed over.</summary>
    [Fact]
    public void The_real_case_file_has_a_spare_for_every_kind_of_case()
    {
        if (Environment.GetEnvironmentVariable("BATON_CHECK_STUDY") is { Length: > 0 } path)
        {
            Assert.Empty(StudyExperts.WithoutSpare(StudyDefinition.Load(path)));
        }
    }

    [Fact]
    public async Task One_persons_csv_has_only_that_person()
    {
        var client = Client();
        async Task<string> Start(string code) => (await (await client.PostAsJsonAsync("/api/study/sessions", new { participant = code, conditions = new[] { "A", "B", "C" } }))
            .Content.ReadFromJsonAsync<JsonElement>()).GetProperty("sessionId").GetString()!;
        var id = await Start("H01");
        var other = await Start("H02");
        foreach (var person in new[] { id, other })
        {
            await client.PostAsJsonAsync($"/api/study/sessions/{person}/consent", new { agreed = true });
            await client.PostAsJsonAsync($"/api/study/sessions/{person}/profile", StudySamples.Profile);
        }

        var answer = await client.GetAsync($"/api/study/sessions/{id}/export.csv");
        Assert.Contains("H01", answer.Content.Headers.ContentDisposition!.ToString(), StringComparison.Ordinal);
        var rows = (await answer.Content.ReadAsStringAsync()).Split('\n', StringSplitOptions.RemoveEmptyEntries);
        Assert.True(rows.Length > 5);
        Assert.All(rows.Skip(1), row => Assert.Contains("H01", row, StringComparison.Ordinal));
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/api/study/sessions/nobody/export.csv")).StatusCode);
    }

    private static void Begin(StudyStore store, StudySession session, int answers)
    {
        Assert.Null(store.Consent(session.Id, agreed: true));
        Assert.Null(store.Profile(session.Id, StudySamples.Profile));
        for (var i = 0; i < answers; i++)
        {
            Assert.Null(store.Answer(session.Id, StudySamples.Answer(i, StudyDecision.CallDoctor, 4, 1000)));
        }
    }

    [Fact]
    public void Codes_handed_out_before_the_cases_changed_get_the_new_cases()
    {
        var folder = StudySamples.TempFolder();
        var before = Store(folder);
        var waiting = before.Start("H01", Abc).Session!;
        var begun = before.Start("H02", Abc).Session!;
        Assert.Null(before.Consent(waiting.Id, agreed: true)); // agreed, but no case answered yet
        Begin(before, begun, answers: 1);
        var sample = StudySamples.Sample;
        var changed = sample with { Version = "next", Cases = [sample.Cases[0] with { Id = "NEW" }, .. sample.Cases.Skip(1)] };

        var file = Path.Combine(folder, $"{waiting.Id}.jsonl");
        var untouched = File.ReadAllText(file);

        var store = Store(folder, changed);

        Assert.Equal(untouched, File.ReadAllText(file)); // looking at the sessions writes nothing
        var moved = Assert.Single(store.Current);
        Assert.Equal((waiting.Id, "H01"), (moved.Id, moved.Code)); // the printed code still opens it
        Assert.NotNull(moved.ConsentAt);
        Assert.Contains(moved.Trials, t => t.CaseId == "NEW");
        Assert.Null(store.Profile(waiting.Id, StudySamples.Profile));
        Assert.Equal(moved.Trials, Store(folder, changed).Get(waiting.Id)!.Trials);
        Assert.StartsWith(untouched, File.ReadAllText(file), StringComparison.Ordinal);

        // Somebody in the middle of the old cases cannot go on with the new ones under the old name.
        Assert.True(store.IsStopped(store.Get(begun.Id)!));
        Assert.Equal("other-version", store.Answer(begun.Id, StudySamples.Answer(1, StudyDecision.CallDoctor, 4, 1000))!.Code);
        Assert.Single(store.Get(begun.Id)!.Answers);
    }

    [Fact]
    public async Task After_the_answer_key_is_written_nothing_is_taken_until_a_restart()
    {
        var file = Path.Combine(StudySamples.TempFolder(), "cases.json");
        File.WriteAllText(file, StudySamples.SampleJson);
        var client = Client(b => b.UseSetting("Baton:StudyFile", file));
        var opened = await (await client.PostAsJsonAsync("/api/study/sessions", new { participant = "H01", conditions = new[] { "A", "B", "C" } })).Content.ReadFromJsonAsync<JsonElement>();
        var path = $"/api/study/sessions/{opened.GetProperty("sessionId").GetString()}";
        var study = StudySamples.Sample;
        foreach (var expert in new[] { "U1", "U2", "U3" })
        {
            await client.PostAsJsonAsync("/api/study/experts", new { studyId = study.StudyId, expert, years = 5, answers = study.Cases.Select(c => new { id = c.Id, print = StudyExperts.PrintOf(c), decision = c.ExpertDecision.ToString() }) });
        }

        Assert.False((await client.GetFromJsonAsync<JsonElement>(path)).GetProperty("stopped").GetBoolean());
        Assert.Equal(HttpStatusCode.OK, (await client.PostAsync("/api/study/experts/apply", null)).StatusCode);

        Assert.True((await client.GetFromJsonAsync<JsonElement>(path)).GetProperty("stopped").GetBoolean());
        var refused = await client.PostAsJsonAsync($"{path}/consent", new { agreed = true });
        Assert.Equal(HttpStatusCode.Conflict, refused.StatusCode);
        Assert.Contains("restart-needed", await refused.Content.ReadAsStringAsync(), StringComparison.Ordinal);
        Assert.Equal(HttpStatusCode.Conflict, (await client.PostAsync("/api/study/experts/apply", null)).StatusCode); // a second press writes nothing
    }

    [Fact]
    public void A_deleted_participant_stays_deleted_when_the_file_is_held_by_another_program()
    {
        var folder = StudySamples.TempFolder();
        var store = Store(folder);
        var session = store.Start("H01", Abc).Session!;
        var file = Path.Combine(folder, $"{session.Id}.jsonl");
        using (File.Open(file, FileMode.Open, FileAccess.Read, FileShare.Read)) // no sharing of delete: Windows refuses to remove it
        {
            Assert.True(store.Delete(session.Id));
            Assert.Null(store.Get(session.Id));
        }

        Assert.Empty(Store(folder).Sessions);
        Assert.False(File.Exists(file));
    }

    [Fact]
    public void The_experts_answers_are_in_the_backup_too()
    {
        var folder = StudySamples.TempFolder();
        var study = StudySamples.Sample;
        new StudyExperts(study, null, Path.Combine(folder, "experts")).Add(Says(study, "U1", (study.Cases[0].Id, StudyDecision.CallDoctor)));
        var backup = Store(folder).Backup();

        var other = StudySamples.TempFolder();
        Assert.NotNull(Store(other).Restore(new MemoryStream(backup)).Restore);

        Assert.Equal("U1", Assert.Single(new StudyExperts(study, null, Path.Combine(other, "experts")).Summary(false).People).Expert);
    }

    [Fact]
    public void The_next_code_fills_the_place_of_somebody_who_withdrew()
    {
        var store = Store(); // 3 screens, 1 booklet, 2 halves: 6 places
        for (var i = 1; i <= 6; i++)
        {
            Assert.Equal($"H{i:00}", store.NextCode(3));
            store.Start(store.NextCode(3), Abc);
        }

        Assert.Equal("H07", store.NextCode(3));
        store.Consent(store.Sessions.First(s => s.Code == "H04").Id, agreed: false);
        Assert.Equal("H10", store.NextCode(3)); // 10 and 4 get the same booklet, screens and half
    }

    [Fact]
    public void The_next_code_goes_on_to_the_same_place_when_its_second_person_withdraws_too()
    {
        var store = Store();
        for (var i = 1; i <= 12; i++)
        {
            store.Start($"H{i:00}", Abc);
        }

        foreach (var expected in new[] { "H16", "H22", "H28" })
        {
            var last = store.Sessions.Where(s => s.Status != StudyStatus.Withdrawn && int.Parse(s.Code[1..], System.Globalization.CultureInfo.InvariantCulture) % 6 == 4).MaxBy(s => s.Code)!;
            store.Consent(last.Id, agreed: false);
            Assert.Equal(expected, store.NextCode(3));
            store.Start(expected, Abc);
        }
    }

    [Fact]
    public void A_damaged_session_never_pushes_its_only_good_copy_out_of_the_backup()
    {
        var folder = StudySamples.TempFolder();
        var copies = StudySamples.TempFolder();
        var store = Store(folder, backup: copies);
        var ids = new[] { "H01", "H02", "H03" }.Select(c => store.Start(c, Abc).Session!.Id).ToList();
        foreach (var id in ids)
        {
            store.Consent(id, agreed: true);
        }

        store.KeepCopy();
        File.WriteAllText(Path.Combine(folder, $"{ids[0]}.jsonl"), "{\"type\":\"sta"); // the first line is gone: nothing can be read
        var cut = Path.Combine(folder, $"{ids[1]}.jsonl");
        File.WriteAllText(cut, File.ReadAllText(cut)[..(File.ReadAllText(cut).IndexOf('\n') + 1)]); // and this one lost its end

        var after = Store(folder, backup: copies);

        Assert.Equal(2, after.Sessions.Count);
        Assert.Equal((2, 0), (after.Lost!.Sessions, after.Lost.Experts));
        after.KeepCopy();
        var back = Store(folder, backup: copies); // told again after every start, until it is repaired
        var kept = Path.Combine(copies, back.Lost!.File);

        // Somebody whose answers are deleted leaves that copy as well.
        back.Delete(ids[2]);
        Assert.Equal(2, Store().Restore(new MemoryStream(File.ReadAllBytes(kept))).Restore!.Added);

        var restored = back.Restore(new MemoryStream(File.ReadAllBytes(kept))).Restore!;
        Assert.Equal((1, 1), (restored.Added, restored.Updated));
        Assert.NotNull(back.Get(ids[0])!.ConsentAt);
        Assert.NotNull(back.Get(ids[1])!.ConsentAt);
        Assert.Null(back.Lost);
        Assert.Single(Directory.GetFiles(copies)); // all of it is here again
    }

    [Fact]
    public void A_line_the_disk_damaged_is_taken_from_the_copy_and_later_answers_stay()
    {
        var folder = StudySamples.TempFolder();
        var copies = StudySamples.TempFolder();
        var store = Store(folder, backup: copies);
        var session = store.Start("H01", Abc).Session!;
        Begin(store, session, answers: 1);
        store.KeepCopy();
        var file = Path.Combine(folder, $"{session.Id}.jsonl");
        var good = File.ReadAllText(file);
        File.WriteAllText(file, good.Replace("{\"type\":\"answer\"", "#\"type\":\"answer\"", StringComparison.Ordinal)); // as long as before

        var after = Store(folder, backup: copies);

        Assert.Empty(after.Get(session.Id)!.Answers);
        Assert.Equal(1, after.Lost!.Sessions);
        Assert.Equal(1, after.Restore(new MemoryStream(File.ReadAllBytes(Path.Combine(copies, after.Lost.File)))).Restore!.Updated);
        Assert.Equal(good.ReplaceLineEndings(), File.ReadAllText(file).ReplaceLineEndings());
        Assert.Single(after.Get(session.Id)!.Answers);
        Assert.Null(after.Lost);
    }

    [Fact]
    public void One_damaged_record_in_the_copy_does_not_cost_the_others_and_a_zip_of_the_researcher_is_never_touched()
    {
        var copies = StudySamples.TempFolder();
        var store = Store(backup: copies);
        store.Start("H01", Abc);
        store.Start("H02", Abc);
        store.KeepCopy();
        var copy = Assert.Single(Directory.GetFiles(copies));
        var own = Path.Combine(copies, Path.GetFileName(copy).Replace("yedek", "yedek-20270101-1700", StringComparison.Ordinal)); // the name of a downloaded backup
        File.Copy(copy, own);
        var bytes = File.ReadAllBytes(copy);
        int at;
        using (var zip = System.IO.Compression.ZipFile.OpenRead(copy))
        {
            at = bytes.AsSpan().IndexOf(System.Text.Encoding.ASCII.GetBytes(zip.Entries[1].FullName)) + zip.Entries[1].FullName.Length + 20;
        }

        for (var i = at; i < at + 30; i++)
        {
            bytes[i] ^= 0xFF;
        }

        File.WriteAllBytes(copy, bytes);

        var empty = Store(backup: copies);
        empty.Start("H03", Abc);
        empty.KeepCopy();

        Assert.Equal(1, empty.Lost!.Sessions);
        Assert.Equal(1, empty.Restore(new MemoryStream(File.ReadAllBytes(Path.Combine(copies, empty.Lost.File)))).Restore!.Added);
        Assert.True(File.Exists(own));
    }

    [Fact]
    public void A_session_file_that_vanishes_stops_neither_the_copy_nor_a_restore()
    {
        var folder = StudySamples.TempFolder();
        var copies = StudySamples.TempFolder();
        var store = Store(folder, backup: copies);
        var session = store.Start("H01", Abc).Session!;
        store.Start("H02", Abc);
        store.KeepCopy();
        File.Delete(Path.Combine(folder, $"{session.Id}.jsonl"));

        store.KeepCopy();

        Assert.NotNull(store.BackedUpAt);
        Assert.Equal(1, store.Lost!.Sessions);
        Assert.Equal(1, store.Restore(new MemoryStream(File.ReadAllBytes(Path.Combine(copies, store.Lost.File)))).Restore!.Updated);
        Assert.True(File.Exists(Path.Combine(folder, $"{session.Id}.jsonl")));
        Assert.Null(store.Lost);
    }

    [Fact]
    public void Only_one_press_writes_the_answer_key()
    {
        var store = Store();

        Assert.True(store.Close());
        Assert.False(store.Close());
        store.Reopen();
        Assert.True(store.Close());
    }

    [Fact]
    public void An_expert_stays_in_the_copy_when_the_file_is_lost_and_leaves_it_when_removed()
    {
        var folder = StudySamples.TempFolder();
        var copies = StudySamples.TempFolder();
        var study = StudySamples.Sample;
        var experts = new StudyExperts(study, null, Path.Combine(folder, "experts"));
        experts.Add(Says(study, "U1", (study.Cases[0].Id, StudyDecision.CallDoctor)));
        experts.Add(Says(study, "U2", (study.Cases[0].Id, StudyDecision.CallDoctor)));
        Store(folder, backup: copies);
        File.Delete(Path.Combine(folder, "experts", "U1.json"));

        var store = Store(folder, backup: copies);
        Assert.Equal((0, 1), (store.Lost!.Sessions, store.Lost.Experts));
        store.Restore(new MemoryStream(File.ReadAllBytes(Path.Combine(copies, store.Lost.File))));
        Assert.Equal(["U1", "U2"], experts.Summary(false).People.Select(p => p.Expert));

        var before = store.Backup();
        Assert.True(experts.Remove("u1"));
        store.KeepCopy();

        Assert.Null(store.Lost);
        var elsewhere = StudySamples.TempFolder();
        Store(elsewhere).Restore(new MemoryStream(File.ReadAllBytes(Assert.Single(Directory.GetFiles(copies)))));
        Assert.Equal("U2", Assert.Single(new StudyExperts(study, null, Path.Combine(elsewhere, "experts")).Summary(false).People).Expert);

        // A backup made before that does not bring U1 back; U1's own file does.
        store.Restore(new MemoryStream(before));
        Assert.Equal(["U2"], experts.Summary(false).People.Select(p => p.Expert));
        experts.Add(Says(study, "U1", (study.Cases[0].Id, StudyDecision.CallDoctor)));
        File.Delete(Path.Combine(folder, "experts", "U2.json"));
        store.Restore(new MemoryStream(before));
        Assert.Equal(["U1", "U2"], experts.Summary(false).People.Select(p => p.Expert));
    }

    [Fact]
    public async Task Removing_an_expert_over_http_takes_them_out_of_the_copy_and_a_refused_key_stops_nobody()
    {
        var copies = StudySamples.TempFolder();
        var client = Client(b => b.UseSetting("Baton:StudyBackupPath", copies));
        var study = StudySamples.Sample;
        await client.PostAsJsonAsync("/api/study/experts", new { studyId = study.StudyId, expert = "U1", years = 5, answers = new[] { new { id = study.Cases[0].Id, print = StudyExperts.PrintOf(study.Cases[0]), decision = "CallDoctor" } } });

        Assert.Equal(HttpStatusCode.Conflict, (await client.PostAsync("/api/study/experts/apply", null)).StatusCode); // the bundled cases cannot be changed
        Assert.Equal(HttpStatusCode.Created, (await client.PostAsJsonAsync("/api/study/sessions", new { participant = "H01", conditions = new[] { "A", "B" } })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await client.DeleteAsync("/api/study/experts/U1")).StatusCode);

        using var zip = System.IO.Compression.ZipFile.OpenRead(Assert.Single(Directory.GetFiles(copies)));
        Assert.DoesNotContain(zip.Entries, e => e.FullName.StartsWith("experts/", StringComparison.Ordinal));
    }

    [Fact]
    public void Each_experts_form_keeps_its_answers_under_its_own_name()
    {
        static string PartOf(int? expert) => System.Text.RegularExpressions.Regex.Match(StudyExpertForm.Write(StudySamples.Sample, expert), "\"part\":\"([^\"]+)\"").Groups[1].Value;

        Assert.Equal(4, new[] { PartOf(1), PartOf(2), PartOf(3), PartOf(null) }.Distinct().Count());
    }

    [Fact]
    public void A_planned_set_of_screens_cannot_be_changed_by_mistake()
    {
        var store = Store(study: StudySamples.Sample with { Plan = new(72, null, "ABC") });

        Assert.Equal("bad-conditions", store.Start("H01", [StudyCondition.A, StudyCondition.B]).Refusal!.Code);
        Assert.NotNull(store.Start("H01", Abc).Session);
        Assert.Throws<InvalidDataException>(() => StudyDefinition.Parse(StudySamples.Edited(s => s["plan"] = new JsonObject { ["participants"] = 72, ["conditions"] = "AC" })));
    }

    [Fact]
    public void A_backup_restores_everything_and_never_overwrites_or_revives()
    {
        var folder = StudySamples.TempFolder();
        var copies = StudySamples.TempFolder();
        var store = Store(folder, backup: copies);
        var kept = store.Start("H01", Abc).Session!;
        var gone = store.Start("H02", Abc).Session!;
        var backup = store.Backup();
        store.Consent(kept.Id, agreed: true);
        store.Delete(gone.Id);

        // Here: one session has moved on since and one was deleted.
        var here = store.Restore(new MemoryStream(backup)).Restore!;
        Assert.Equal((0, 0, 1, 1), (here.Added, here.Updated, here.Unchanged, here.Deleted));
        Assert.NotNull(store.Get(kept.Id)!.ConsentAt);
        Assert.Null(store.Get(gone.Id));

        // On a new computer everything comes back; a newer backup then adds the answers given since.
        var other = Store();
        Assert.Equal(2, other.Restore(new MemoryStream(backup)).Restore!.Added);
        Assert.Equal(1, other.Restore(new MemoryStream(store.Backup())).Restore!.Updated);
        Assert.NotNull(other.Get(kept.Id)!.ConsentAt);

        // Two computers that both gave out H01: the second one is named, not mixed in.
        var third = Store();
        third.Start("H01", Abc);
        Assert.Equal(["H01"], third.Restore(new MemoryStream(backup)).Restore!.Conflicts);

        // The copy Baton keeps by itself no longer holds the deleted participant.
        var copy = Assert.Single(Directory.GetFiles(copies));
        Assert.Equal(1, Store().Restore(File.OpenRead(copy)).Restore!.Added);

        Assert.Equal("not-a-backup", store.Restore(new MemoryStream([1, 2, 3])).Refusal!.Code);
    }

    [Fact]
    public async Task A_tablet_opens_its_session_with_the_join_code()
    {
        var client = Client();
        var opened = await client.PostAsJsonAsync("/api/study/sessions/many", new { count = 3, conditions = new[] { "A", "B", "C" } });
        Assert.Equal(HttpStatusCode.OK, opened.StatusCode);
        var made = (await opened.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("codes").EnumerateArray().ToList();
        Assert.Equal(["H01", "H02", "H03"], made.Select(c => c.GetProperty("participant").GetString()));
        Assert.All(made, c => Assert.Equal(6, c.GetProperty("joinCode").GetString()!.Length));

        var study = await client.GetFromJsonAsync<JsonElement>("/api/study");
        var sessions = study.GetProperty("sessions").EnumerateArray().ToList();
        Assert.Equal(["H01", "H02", "H03"], sessions.Select(s => s.GetProperty("participant").GetString()));
        Assert.Equal(3, sessions.Select(s => s.GetProperty("joinCode").GetString()).Distinct().Count());
        Assert.False(sessions[0].GetProperty("begun").GetBoolean());
        Assert.Equal("H04", study.GetProperty("nextCodes").GetProperty("abc").GetString());

        var code = sessions[1].GetProperty("joinCode").GetString()!;
        var joined = await client.GetFromJsonAsync<JsonElement>($"/api/study/join/{code[..3].ToLowerInvariant()}-{code[3..]}");
        Assert.Equal(sessions[1].GetProperty("id").GetString(), joined.GetProperty("sessionId").GetString());
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/api/study/join/ZZZZZZ")).StatusCode);
    }

    [Theory]
    [InlineData("127.0.0.1", "127.0.0.1", true)]
    [InlineData("::1", "::1", true)]
    [InlineData("10.0.0.5", "10.0.0.5", true)]
    [InlineData("10.0.0.9", "10.0.0.5", false)]
    [InlineData("::ffff:127.0.0.1", "::ffff:127.0.0.1", true)] // listening on every address hands out IPv4 ones in this form
    [InlineData("::ffff:10.0.0.9", "::ffff:10.0.0.5", false)]
    public void Only_the_computer_that_runs_Baton_reaches_the_researchers_side(string remote, string local, bool allowed) =>
        Assert.Equal(allowed, StudyEndpoints.IsThisComputer(IPAddress.Parse(remote), IPAddress.Parse(local)));

    [Fact]
    public async Task A_backup_travels_over_http()
    {
        var first = Client();
        await first.PostAsJsonAsync("/api/study/sessions", new { participant = "H01", conditions = new[] { "A", "B", "C" } });
        var zip = new ByteArrayContent(await first.GetByteArrayAsync("/api/study/backup.zip"));
        zip.Headers.ContentType = new MediaTypeHeaderValue("application/zip");

        var restored = await Client().PostAsync("/api/study/backup", zip);

        Assert.Equal(1, (await restored.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("added").GetInt32());
    }

    // ---- the experts ------------------------------------------------------------------------------------------------

    private static StudyExpertFile Says(StudyDefinition study, string expert, params (string Id, StudyDecision Decision)[] answers) =>
        new(study.StudyId, expert, 10, answers.Select(a => new StudyExpertAnswer(a.Id, StudyExperts.PrintOf(study.Cases.Concat(study.Spares ?? []).First(c => c.Id == a.Id)), a.Decision, 4, true)).ToList());

    [Fact]
    public void Agreement_is_Fleiss_kappa()
    {
        const StudyDecision a = StudyDecision.CallDoctor, b = StudyDecision.ContinueRoutine;

        var found = StudyExperts.AgreementOf([[a, a], [a, a], [b, b], [a, b], [a]])!; // the last case has one answer and does not count

        Assert.Equal(4, found.Cases);
        Assert.Equal(0.75, found.Same, 6);
        Assert.Equal(0.21875 / 0.46875, found.Kappa!.Value, 6); // by hand: chance 0.625² + 0.375²
        Assert.Null(StudyExperts.AgreementOf([[a, a], [a, a]])!.Kappa); // one answer only: undefined, not 1
    }

    [Fact]
    public void Experts_settle_a_case_with_two_thirds_and_one_step_writes_it_into_the_file()
    {
        // Three cases and a spare that fits the third one's place.
        var file = Path.Combine(StudySamples.TempFolder(), "cases.json");
        File.WriteAllText(file, StudySamples.Edited(s =>
        {
            var spare = s["cases"]![2]!.DeepClone();
            spare["id"] = "SPARE";
            s["spares"] = new JsonArray(spare);
        }));
        var study = StudyDefinition.Load(file);
        var experts = new StudyExperts(study, file, StudySamples.TempFolder());
        var ids = study.Cases.Select(c => c.Id).ToList();
        var keys = study.Cases.Select(c => c.ExpertDecision).ToList();
        var other = Enum.GetValues<StudyDecision>().Where(d => d != keys[2]).ToList();

        Assert.Equal("nothing-agreed", experts.Apply(locked: false).Refusal!.Code);
        Assert.Null(experts.Add(Says(study, "u1", (ids[0], keys[0]), (ids[1], keys[1]), (ids[2], keys[2]), ("SPARE", keys[2]))));
        Assert.Null(experts.Add(Says(study, "U2", (ids[0], keys[0]), (ids[2], other[0]), ("SPARE", keys[2]))));
        Assert.Null(experts.Add(Says(study, "U3", (ids[0], Enum.GetValues<StudyDecision>().First(d => d != keys[0])), (ids[2], other[1]), ("SPARE", keys[2]))));

        var summary = experts.Summary(locked: false);
        Assert.Equal([StudyExpertStatus.Agreed, StudyExpertStatus.Waiting, StudyExpertStatus.Split, StudyExpertStatus.Agreed], summary.Cases.Select(c => c.Status));
        Assert.Equal("SPARE", summary.Cases[2].Replacement);
        Assert.Equal(["U1", "U2", "U3"], summary.People.Select(p => p.Expert));

        Assert.Equal("data-exists", experts.Apply(locked: true).Refusal!.Code);
        var applied = experts.Apply(locked: false).Applied!;

        var after = StudyDefinition.Load(file);
        Assert.Equal((1, 2), (applied.Replaced, applied.Approved));
        Assert.Equal([ids[0], ids[1], "SPARE"], after.Cases.Select(c => c.Id));
        Assert.Equal(new StudyExpertReview(3, 2), after.Cases[0].Experts);
        Assert.Null(after.Cases[1].Experts); // two answers missing: never called approved
        Assert.Equal(ids[2], Assert.Single(after.Spares!).Id);
        Assert.NotEqual(study.Version, after.Version);
        Assert.Equal(study.Version, StudyDefinition.Load(Path.Combine(Path.GetDirectoryName(file)!, applied.KeptAs)).Version);
    }

    [Fact]
    public void When_experts_change_the_answer_the_cue_is_marked_again()
    {
        var file = Path.Combine(StudySamples.TempFolder(), "cases.json");
        File.WriteAllText(file, StudySamples.SampleJson);
        var study = StudyDefinition.Load(file);
        var experts = new StudyExperts(study, file, StudySamples.TempFolder());
        var c = study.Cases.First(x => x.Concern!.Correct);
        var changed = Enum.GetValues<StudyDecision>().First(d => d != c.ExpertDecision);
        foreach (var expert in new[] { "U1", "U2", "U3" })
        {
            experts.Add(Says(study, expert, (c.Id, changed)));
        }

        Assert.True(experts.Summary(false).Cases.First(x => x.Id == c.Id).Open); // no spare: a person has to look
        experts.Apply(locked: false);

        var after = StudyDefinition.Load(file).Case(c.Id)!;
        Assert.Equal(changed, after.ExpertDecision);
        Assert.False(after.Concern!.Correct);

        // The booklet now has more wrong cues than right ones; that is still said after a restart, when the key itself fits.
        Assert.Empty(experts.Summary(false).Uneven); // this process still runs the old file
        var uneven = Assert.Single(new StudyExperts(StudyDefinition.Load(file), file, StudySamples.TempFolder()).Summary(false).Uneven);
        Assert.Equal((1, study.Cases.Count(x => x.Concern!.Correct) - 1), (uneven.Booklet, uneven.Right));
    }

    [Fact]
    public void Answers_to_a_case_that_was_rewritten_no_longer_count()
    {
        var study = StudySamples.Sample;
        var folder = StudySamples.TempFolder();
        new StudyExperts(study, null, folder).Add(Says(study, "U1", (study.Cases[0].Id, StudyDecision.CallDoctor), (study.Cases[1].Id, StudyDecision.CallDoctor)));
        var first = study.Cases[0];
        var rewritten = study with { Cases = [first with { Patient = first.Patient with { Age = first.Patient.Age + 1 } }, .. study.Cases.Skip(1)] };

        var summary = new StudyExperts(rewritten, null, folder).Summary(false);

        Assert.Equal([0, 1], summary.Cases.Take(2).Select(c => c.Answers));
        Assert.Equal(1, Assert.Single(summary.People).Outdated);
    }

    [Fact]
    public void Whether_the_cases_are_realistic_is_counted_and_an_empty_answer_is_not_a_no()
    {
        var study = StudySamples.Sample;
        var experts = new StudyExperts(study, null, StudySamples.TempFolder());
        StudyExpertFile Judges(string expert, bool? first, bool? second)
        {
            var file = Says(study, expert, (study.Cases[0].Id, StudyDecision.CallDoctor), (study.Cases[1].Id, StudyDecision.CallDoctor));
            return file with { Answers = [file.Answers[0] with { Realistic = first }, file.Answers[1] with { Realistic = second }] };
        }

        experts.Add(Judges("U1", true, true));
        experts.Add(Judges("U2", true, false));
        experts.Add(Judges("U3", null, false));

        var summary = experts.Summary(false);

        Assert.Equal(new StudyRealism(Answers: 5, Yes: 3, NotAnswered: 1, Cases: 2, AllYes: 1, MostlyNo: 1), summary.Realism);
        Assert.Equal([(2, 2), (1, 3), (0, 0)], summary.Cases.Take(3).Select(c => (c.Realistic, c.RealisticAnswers)));
    }

    [Fact]
    public async Task Where_a_case_comes_from_is_shown_to_the_researcher_only()
    {
        const string title = "A guideline that gives the answer away", url = "https://example.org/secret-guideline";
        var file = Path.Combine(StudySamples.TempFolder(), "cases.json");
        File.WriteAllText(file, StudySamples.Edited(s =>
        {
            foreach (var c in s["cases"]!.AsArray())
            {
                c!["sources"] = new JsonArray(new JsonObject { ["kind"] = "guideline", ["title"] = title, ["url"] = url, ["year"] = 2017 });
            }
        }));
        var client = Client(b => b.UseSetting("Baton:StudyFile", file));
        var opened = await (await client.PostAsJsonAsync("/api/study/sessions", new { participant = "H01", conditions = new[] { "A", "B", "C" } })).Content.ReadFromJsonAsync<JsonElement>();

        foreach (var page in new[] { $"/api/study/sessions/{opened.GetProperty("sessionId").GetString()}", "/api/study/experts/form.html", "/api/study/export.csv" })
        {
            var text = await client.GetStringAsync(page);
            Assert.DoesNotContain(title, text, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("example.org", text, StringComparison.OrdinalIgnoreCase);
        }

        Assert.Contains(title, await client.GetStringAsync("/api/study/experts"), StringComparison.Ordinal);
        Assert.Throws<InvalidDataException>(() => StudyDefinition.Parse(StudySamples.Edited(s => s["cases"]![0]!["sources"] = new JsonArray(new JsonObject { ["kind"] = "guideline", ["title"] = "x", ["url"] = "javascript:alert(1)" }))));
    }

    [Fact]
    public async Task The_research_team_looks_at_a_case_with_both_its_cues_and_its_answer()
    {
        var client = Client();
        var c = StudySamples.Sample.Cases[0];
        var look = JsonDocument.Parse(await client.GetStringAsync($"/api/study/cases/{c.Id}?lang=en")).RootElement;

        Assert.Equal(c.Id, look.GetProperty("case").GetProperty("id").GetString());
        Assert.Equal(c.Patient.Story.En, look.GetProperty("case").GetProperty("patient").GetProperty("story").GetString());
        Assert.Equal(JsonValueKind.Null, look.GetProperty("case").GetProperty("concern").ValueKind);
        Assert.Equal(c.Concern!.Reason.En, look.GetProperty("concern").GetProperty("reason").GetString());
        Assert.Equal(c.AiAlert!.Message.En, look.GetProperty("aiAlert").GetProperty("message").GetString());
        Assert.Equal(c.ExpertDecision.ToString(), look.GetProperty("answer").GetString());
        Assert.False(look.GetProperty("spare").GetBoolean());
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/api/study/cases/NOPE")).StatusCode);
    }

    [Fact]
    public async Task The_expert_form_shows_no_cue_no_score_and_no_draft_answer()
    {
        var client = Client();
        var form = await client.GetStringAsync("/api/study/experts/form.html");
        var study = StudySamples.Sample;

        foreach (var c in study.Cases)
        {
            Assert.Contains($"data-case=\"{c.Id}\"", form, StringComparison.Ordinal);
            Assert.DoesNotContain(WebUtility.HtmlEncode(c.Concern!.Reason.Tr), form, StringComparison.Ordinal);
            Assert.DoesNotContain(WebUtility.HtmlEncode(c.AiAlert!.Message.Tr), form, StringComparison.Ordinal);
        }

        Assert.DoesNotContain("expertDecision", form, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("NEWS2", form, StringComparison.Ordinal);
        Assert.DoesNotContain("src=\"http", form, StringComparison.Ordinal); // works without a network
        Assert.Equal(HttpStatusCode.BadRequest, (await client.GetAsync("/api/study/experts/form.html?expert=4&experts=3")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.GetAsync("/api/study/experts/form.html?expert=1&experts=2")).StatusCode);
    }

    [Theory]
    [InlineData(3)]
    [InlineData(4)]
    [InlineData(5)]
    [InlineData(6)]
    [InlineData(9)]
    [InlineData(30)]
    public void However_many_experts_share_the_cases_each_case_is_read_by_three_of_them(int experts)
    {
        var one = StudySamples.Sample.Cases[0];
        var study = StudySamples.Sample with { Cases = [.. Enumerable.Range(1, 72).Select(i => one with { Id = $"c{i:00}" })], Spares = [.. Enumerable.Range(1, 6).Select(i => one with { Id = $"s{i}" })] };

        var shares = Enumerable.Range(1, experts).Select(e => StudyExpertForm.CasesOf(study, e, experts)).ToList();

        var readers = shares.SelectMany(s => s).CountBy(c => c.Id).ToList();
        Assert.Equal(78, readers.Count);
        Assert.All(readers, r => Assert.Equal(3, r.Value));
        Assert.All(shares, s => Assert.Equal(s.Count, s.DistinctBy(c => c.Id).Count()));
        Assert.InRange(shares.Max(s => s.Count) - shares.Min(s => s.Count), 0, 3);
    }
}
