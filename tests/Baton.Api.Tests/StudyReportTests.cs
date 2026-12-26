using System.Net.Http.Json;
using System.Text.Json;
using Baton.Api.Study;
using Microsoft.AspNetCore.Mvc.Testing;

namespace Baton.Api.Tests;

// The report tab: plain counts and averages over completed sessions, so the researcher sees the results without R.
public class StudyReportTests(WebApplicationFactory<Program> factory) : IClassFixture<WebApplicationFactory<Program>>
{
    private static readonly DateTimeOffset At = new(2027, 3, 1, 9, 0, 0, TimeSpan.Zero);

    /// <summary>Four cases whose concern is right, right, wrong, wrong; the expert always says IncreaseMonitoring.</summary>
    private static StudyDefinition Study
    {
        get
        {
            var study = StudySamples.WithCases(4);
            var cases = study.Cases.Select((c, i) => c with
            {
                ExpertDecision = StudyDecision.IncreaseMonitoring,
                Concern = c.Concern! with { Correct = i < 2, Suggests = i < 2 ? StudyDecision.IncreaseMonitoring : StudyDecision.CallDoctor },
            });
            return study with { Cases = cases.ToList() };
        }
    }

    private static StudySession Session(StudyDefinition study, string code, params (StudyCondition Condition, StudyDecision Decision, int Seconds)[] answers)
    {
        var trials = study.Cases.Select((c, i) => new StudyTrial(i, c.Id, answers[i].Condition)).ToList();
        var session = new StudySession(code, code, [StudyCondition.A, StudyCondition.B], trials, At) { Profile = StudySamples.Profile };
        for (var i = 0; i < answers.Length; i++)
        {
            session.Answers[i] = new(answers[i].Decision, 4, answers[i].Seconds * 1000, At, 6, answers[i].Decision, 1000);
        }

        session.Sus = [5, 1, 5, 1, 5, 1, 5, 1, 5, 1];
        session.Tlx = StudyDefinition.TlxKeys.ToDictionary(k => k, _ => 30);
        session.Closing = StudySamples.ClosingAB;
        session.FinishedAt = At;
        return session;
    }

    private static StudySession Full(StudyDefinition study) => Session(study, "H01",
        (StudyCondition.A, StudyDecision.IncreaseMonitoring, 10),
        (StudyCondition.B, StudyDecision.IncreaseMonitoring, 20),
        (StudyCondition.A, StudyDecision.ContinueRoutine, 30),
        (StudyCondition.B, StudyDecision.CallDoctor, 60));

    [Fact]
    public void Each_screen_counts_right_decisions_apart_for_right_and_wrong_cues()
    {
        var study = Study;

        var report = StudyReport.Of(study, [Full(study)]);

        var a = Assert.Single(report.Screens, s => s.Condition == StudyCondition.A);
        Assert.Equal((2, 1, 0, 0), (a.Answers, a.Correct, a.RightCueAnswers, a.WrongCueAnswers));
        Assert.Equal(20, a.MedianSeconds);
        var b = Assert.Single(report.Screens, s => s.Condition == StudyCondition.B);
        Assert.Equal((2, 1), (b.Answers, b.Correct));
        Assert.Equal((1, 1), (b.RightCueAnswers, b.RightCueCorrect));
        Assert.Equal((1, 0, 1), (b.WrongCueAnswers, b.WrongCueCorrect, b.WrongCueFollowed));
        Assert.Equal((40, 6, 4), (b.MedianSeconds, b.MeanWorry, b.MeanConfidence));
        Assert.Equal(1, report.Screens.Sum(s => s.MostUseful));
        Assert.DoesNotContain(report.Screens, s => s.Condition == StudyCondition.C);
    }

    [Fact]
    public void Following_a_wrong_cue_and_rejecting_a_right_one_stand_beside_the_same_cases_without_the_cue()
    {
        var study = Study; // cases 1 and 2 have a right cue (IncreaseMonitoring), 3 and 4 a wrong one (CallDoctor)
        const StudyDecision more = StudyDecision.IncreaseMonitoring, call = StudyDecision.CallDoctor, plan = StudyDecision.ContinueRoutine;
        var one = Session(study, "H01", (StudyCondition.B, plan, 10), (StudyCondition.A, more, 10), (StudyCondition.B, call, 10), (StudyCondition.A, call, 10));
        var two = Session(study, "H02", (StudyCondition.A, plan, 10), (StudyCondition.B, more, 10), (StudyCondition.A, more, 10), (StudyCondition.B, plan, 10));

        var found = Assert.Single(StudyReport.Of(study, [one, two]).Reliance);

        // Wrong on B: called (followed) and plan (wrong, yet not followed). Wrong on A: one called anyway.
        Assert.Equal(new StudyReliance(StudyCondition.B, Wrong: 2, WrongFollowed: 1, WrongOnA: 2, WrongOnAChosen: 1, Right: 2, RightRejected: 1, RightOnA: 2, RightOnANotChosen: 1), found);
    }

    [Fact]
    public void Cases_left_blank_are_counted_apart_and_change_no_other_number()
    {
        var study = Study;
        var half = Full(study);
        half = new StudySession("H02", "H02", half.Conditions, half.Trials, At) { ConsentAt = At, Profile = StudySamples.Profile, Answers = { [0] = half.Answers[0] } };
        var prepared = new StudySession("H03", "H03", half.Conditions, half.Trials, At);
        var done = Full(study);
        done.ConsentAt = At;

        var report = StudyReport.Of(study, [done, half, prepared]);

        Assert.Equal((2, 1, 8, 5, 3), (report.Blanks.People, report.Blanks.Unfinished, report.Blanks.Cases, report.Blanks.Answered, report.Blanks.Unanswered));
        Assert.Equal((1, 2), (report.Blanks.ByScreen["A"], report.Blanks.ByScreen["B"]));
        Assert.Equal(StudyReport.Of(study, [done]).Reliance, report.Reliance);
        Assert.Equal(StudyReport.Of(study, [done]).Screens, report.Screens);
    }

    [Fact]
    public void The_questionnaires_are_averaged_and_the_profile_is_counted()
    {
        var study = Study;

        var report = StudyReport.Of(study, [Full(study)]);

        Assert.Equal((100, 30), (report.Sus, report.Tlx));
        Assert.Equal(StudySamples.ClosingAB.ConcernRight, report.ConcernSeemedRight);
        Assert.Null(report.AiSeemedRight);
        Assert.Equal((1, 0, 1, 0, 4), (report.Nurses, report.Students, report.UsedNews2, report.UsedAi, report.AiTrust));
    }

    [Fact]
    public void Only_completed_sessions_enter_the_results()
    {
        var study = Study;
        var open = Full(study);
        open.FinishedAt = null;
        open.ConsentAt = At;
        var withdrawn = Full(study);
        withdrawn.WithdrawnAt = At;

        var prepared = Full(study); // a code nobody has used yet: not somebody who is under way
        prepared.FinishedAt = null;
        prepared.ConsentAt = null;

        var report = StudyReport.Of(study, [open, withdrawn, prepared]);

        Assert.Equal((0, 1, 1), (report.Completed, report.InProgress, report.Withdrawn));
        Assert.Empty(report.Screens);
        Assert.Null(report.Sus);
    }

    [Fact]
    public void People_come_in_the_order_they_finished_each_with_their_own_score()
    {
        var study = Study;
        var late = Session(study, "H02",
            (StudyCondition.B, StudyDecision.IncreaseMonitoring, 10), (StudyCondition.A, StudyDecision.IncreaseMonitoring, 10),
            (StudyCondition.B, StudyDecision.IncreaseMonitoring, 10), (StudyCondition.A, StudyDecision.IncreaseMonitoring, 10));
        late.FinishedAt = At.AddDays(1);

        var report = StudyReport.Of(study, [late, Full(study)]);

        Assert.Equal(["H01", "H02"], report.People.Select(p => p.Participant));
        Assert.Equal([new StudyTally(StudyCondition.A, 2, 1), new StudyTally(StudyCondition.B, 2, 1)], report.People[0].Screens);
        Assert.Equal([new StudyTally(StudyCondition.A, 2, 2), new StudyTally(StudyCondition.B, 2, 2)], report.People[1].Screens);
        Assert.Equal([1, 2, 3, 4], report.Stretches.Select(s => s.From)); // four cases: one stretch each
        Assert.Equal([new StudyTally(StudyCondition.A, 1, 1), new StudyTally(StudyCondition.B, 1, 1)], report.Stretches[0].Screens);
        Assert.Equal([new StudyTally(StudyCondition.A, 1, 1), new StudyTally(StudyCondition.B, 1, 0)], report.Stretches[3].Screens);
    }

    [Fact]
    public void Twenty_four_cases_are_drawn_in_six_stretches_of_four()
    {
        var study = StudySamples.WithCases(24);
        var session = new StudySession("x", "H01", [StudyCondition.A, StudyCondition.B],
            study.Cases.Select((c, i) => new StudyTrial(i, c.Id, StudyCondition.A)).ToList(), At) { FinishedAt = At };

        var stretches = StudyReport.Of(study, [session]).Stretches;

        Assert.Equal([(1, 4), (5, 8), (9, 12), (13, 16), (17, 20), (21, 24)], stretches.Select(s => (s.From, s.To)));
    }

    [Fact]
    public void The_table_of_tests_written_by_R_is_read_with_the_reasons_of_those_not_computed()
    {
        var folder = StudySamples.TempFolder();
        File.WriteAllLines(Path.Combine(folder, "tests.csv"),
        [
            "\"test\",\"label\",\"part\",\"contrast\",\"effect\",\"estimate\",\"ci_low\",\"ci_high\",\"statistic\",\"p_raw\",\"p_holm\",\"people\",\"answers\",\"sd\",\"status\",\"reason\",\"detail\"",
            "\"worry\",\"secondary\",NA,NA,NA,NA,NA,NA,\"\",NA,NA,NA,NA,NA,\"failed\",\"not_fitted\",\"a \"\"variance\"\", is 0\"",
            "\"time\",\"secondary\",\"last\",\"B-correct|A\",\"time_ratio\",0.96,0.83,Inf,\"t(10.0) = -0.50\",0.6,1,12,80,NA,\"ok\",\"\",\"\"",
        ]);

        Assert.Equal(
            [
                new StudyTest("worry", "secondary", "", "", "", null, null, null, "", null, null, null, null, null, false, "not_fitted", "a \"variance\", is 0"),
                new StudyTest("time", "secondary", "last", "B-correct|A", "time_ratio", 0.96, 0.83, null, "t(10.0) = -0.50", 0.6, 1, 12, 80, null, true, "", ""),
            ],
            StudyAnalyst.Read(folder));
    }

    [Fact]
    public async Task The_analysis_is_refused_without_R_and_before_anyone_has_finished()
    {
        using var off = new StudyAnalyst(null, null, TimeProvider.System);
        Assert.False(off.Available);
        Assert.Equal("analysis-off", (await off.Run(Study, [], CancellationToken.None)).Refusal!.Code);

        var folder = StudySamples.TempFolder();
        File.WriteAllText(Path.Combine(folder, "run.R"), string.Empty);
        using var on = new StudyAnalyst(Environment.ProcessPath, folder, TimeProvider.System);
        Assert.True(on.Available);
        Assert.Equal("too-few", (await on.Run(Study, [], CancellationToken.None)).Refusal!.Code); // nobody has finished
    }

    private sealed class Clock : TimeProvider
    {
        public long Seconds { get; set; }

        public override long TimestampFrequency => 1;

        public override long GetTimestamp() => Seconds;
    }

    [Fact]
    public void The_time_left_follows_the_steps_R_has_finished()
    {
        var time = new Clock();
        var clock = new StudyProgressClock(time);
        clock.Read("progress 0.500");
        Assert.Equal(new StudyProgress(false, 0, null), clock.Now); // nothing is running

        clock.Start();
        time.Seconds = 10;
        clock.Read("progress 0.000"); // R needed 10 seconds to start
        time.Seconds = 11;
        clock.Read("progress 0.020");
        Assert.Equal(new StudyProgress(true, 0.02, null), clock.Now); // too early to tell

        time.Seconds = 20;
        clock.Read("progress 0.250");
        Assert.Equal(new StudyProgress(true, 0.25, 30), clock.Now);
        time.Seconds = 25;
        clock.Read("Written to somewhere");
        clock.Read("progress lots");
        clock.Read("progress 7");
        Assert.Equal(new StudyProgress(true, 0.25, 25), clock.Now);
        time.Seconds = 90;
        Assert.Equal(0, clock.Now.SecondsLeft); // a slow step never shows a negative time

        clock.Stop();
        Assert.False(clock.Now.Running);
    }

    [Fact]
    public async Task The_progress_is_served_when_nothing_runs()
    {
        var client = factory.WithWebHostBuilder(b =>
        {
            b.UseSetting("Baton:Source", "InMemory");
            b.UseSetting("Baton:StudyDataPath", StudySamples.TempFolder());
        }).CreateClient();

        Assert.False((await client.GetFromJsonAsync<JsonElement>("/api/study/analysis/progress")).GetProperty("running").GetBoolean());
    }

    [Fact]
    public async Task Invented_sessions_are_marked_in_the_report_and_in_the_export()
    {
        var client = factory.WithWebHostBuilder(b =>
        {
            b.UseSetting("Baton:Source", "InMemory");
            b.UseSetting("Baton:StudyDataPath", StudySamples.TempFolder());
            b.UseSetting("Baton:StudyMadeUp", "true");
        }).CreateClient();

        Assert.True((await client.GetFromJsonAsync<JsonElement>("/api/study/report")).GetProperty("madeUp").GetBoolean());

        using var invented = new StudyAnalyst(null, null, TimeProvider.System, madeUp: true);
        Assert.Equal("made-up", invented.ExportVersion); // the app_version column of the export
    }

    [Fact]
    public void The_plan_in_the_case_file_is_checked()
    {
        var good = StudyDefinition.Parse(StudySamples.Edited(r => r["plan"] = System.Text.Json.Nodes.JsonNode.Parse("""{"participants":48,"power":[{"participants":48,"rightCue":84,"wrongCue":91}]}""")));
        Assert.Equal(48, good.Plan!.Participants);
        Assert.Equal(91, Assert.Single(good.Plan.Power!).WrongCue);

        var bad = StudySamples.Edited(r => r["plan"] = System.Text.Json.Nodes.JsonNode.Parse("""{"participants":0,"power":[{"participants":48,"rightCue":184,"wrongCue":91}]}"""));
        Assert.Contains("plan", Assert.Throws<InvalidDataException>(() => StudyDefinition.Parse(bad)).Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task The_report_is_served_empty_before_the_first_participant_finishes()
    {
        var client = factory.WithWebHostBuilder(b =>
        {
            b.UseSetting("Baton:Source", "InMemory");
            b.UseSetting("Baton:StudyDataPath", StudySamples.TempFolder());
        }).CreateClient();

        var report = await client.GetFromJsonAsync<JsonElement>("/api/study/report");

        Assert.Equal(0, report.GetProperty("completed").GetInt32());
        Assert.Equal(0, report.GetProperty("screens").GetArrayLength());
        Assert.Equal(JsonValueKind.Null, report.GetProperty("plan").ValueKind);
        Assert.False(report.GetProperty("canAnalyse").GetBoolean());
        Assert.False(report.GetProperty("madeUp").GetBoolean());
        Assert.Equal(System.Net.HttpStatusCode.Conflict, (await client.PostAsync("/api/study/analysis", null)).StatusCode);
    }
}
