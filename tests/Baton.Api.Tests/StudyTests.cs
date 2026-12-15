using System.Text.Json.Nodes;
using Baton.Api.Study;

namespace Baton.Api.Tests;

internal static class StudySamples
{
    public static string SamplePath => Path.Combine(AppContext.BaseDirectory, "Study", "sample-study.json");

    public static string SampleJson => File.ReadAllText(SamplePath);

    public static StudyDefinition Sample => StudyDefinition.Parse(SampleJson);

    public static readonly StudyProfile Profile = new(StudyRole.Nurse, StudyExperience.From3To5, News2Used: true, AiAtWork: false, AiTrust: 4);

    public static readonly StudyClosing ClosingAB = new(
        [StudyScreen.Concern, StudyScreen.News2], [StudyScreen.News2, StudyScreen.Concern], [StudyScreen.Concern, StudyScreen.News2], 60, null, "I read it last.", null);

    public static StudyAnswerRequest Answer(int trial, StudyDecision decision, int confidence, int rtMs, int? worry = 6) =>
        new(trial, decision, confidence, rtMs, worry, decision, Math.Max(0, rtMs));

    /// <summary>The sample with a change applied to its JSON, for validation tests.</summary>
    public static string Edited(Action<JsonObject> edit)
    {
        var node = JsonNode.Parse(SampleJson)!.AsObject();
        edit(node);
        return node.ToJsonString();
    }

    /// <summary>A study of <paramref name="count"/> copies of the first sample case (ids C01…).</summary>
    public static StudyDefinition WithCases(int count)
    {
        var sample = Sample;
        var cases = Enumerable.Range(1, count).Select(i => sample.Cases[0] with { Id = $"C{i:00}" }).ToList();
        return sample with { Cases = cases };
    }

    public static string TempFolder()
    {
        var folder = Path.Combine(Path.GetTempPath(), "baton-study-tests", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(folder);
        return folder;
    }
}

public class StudyFileTests
{
    [Fact]
    public void The_Turkish_usability_items_are_the_published_ones_word_for_word()
    {
        // SUS-TR, Demirkol and Şeneler 2018, Table A2. An edited item is no longer the validated scale.
        Assert.Equal(
            [
                "Bu sistemi sıklıkla kullanmak isteyeceğimi düşünüyorum.",
                "Bu sistemi gereksiz bir şekilde karmaşık buldum.",
                "Bu sistemin kullanımının kolay olduğunu düşündüm.",
                "Bu sistemi kullanabilmek için daha teknik bir kişinin desteğine ihtiyaç duyacağımı düşünüyorum.",
                "Bu sistemdeki çeşitli fonksiyonları iyi entegre edilmiş buldum.",
                "Bu sistemde çok fazla tutarsızlık olduğunu düşündüm.",
                "Birçok insanın bu sistemi kullanmayı çok çabuk öğreneceğini sanıyorum.",
                "Bu sistemin kullanımını çok elverişsiz buldum.",
                "Bu sistemi kullanırken kendimden çok emin hissettim.",
                "Bu sistemde bir şeyler yapabilmek için öncelikle bir çok şey öğrenmem gerekti.",
            ],
            StudyDefinition.Load(StudySamples.SamplePath).Sus.Select(item => item.Tr));
    }

    [Fact]
    public void Sample_file_loads_with_its_cases_practice_and_questionnaires()
    {
        var study = StudyDefinition.Load(StudySamples.SamplePath);

        Assert.Equal("baton-sample", study.StudyId);
        Assert.Equal(3, study.Cases.Count);
        Assert.Equal(["P1", "P2", "P3"], study.Practice.Select(c => c.Id));
        Assert.Equal(10, study.Sus.Count);
        Assert.Equal(["mental", "physical", "temporal", "performance", "effort", "frustration"], study.Tlx.Select(t => t.Key));
        Assert.True(study.OffersAi);
        Assert.Equal(StudyDecision.CallDoctor, study.Cases[0].ExpertDecision);
        Assert.Equal(3, study.Cases[0].Concern!.Level);
        Assert.Equal(AiLevel.High, study.Cases[0].AiAlert!.Level);
    }

    [Fact]
    public void A_case_is_scored_by_the_engine_from_its_vitals()
    {
        var points = StudyScoring.Points(StudySamples.Sample.Cases[0]);

        Assert.Equal(6, points.Count);
        Assert.Equal(7, points[^1].Total); // RR 24 +2, SpO2 94 +1, SBP 96 +2, HR 118 +2
        Assert.True(points[^1].At > points[0].At); // 02:00 is the next day after 18:00
        Assert.Equal(TimeSpan.FromHours(8), points[^1].At - points[0].At);
    }

    [Theory]
    [InlineData("duplicate case id")]
    [InlineData("SUS")]
    [InlineData("NASA-TLX")]
    [InlineData("concern level")]
    [InlineData("time")]
    [InlineData("vitals")]
    [InlineData("concern")]
    [InlineData("detail")]
    [InlineData("glossary")]
    [InlineData("practice")]
    [InlineData("practice case 2")]
    [InlineData("practice case 3")]
    public void A_bad_file_is_refused_with_the_reason(string reason)
    {
        var json = StudySamples.Edited(root =>
        {
            var first = root["cases"]![0]!.AsObject();
            switch (reason)
            {
                case "duplicate case id":
                    root["cases"]![1]!["id"] = "S01";
                    break;
                case "SUS":
                    root["sus"]!.AsArray().RemoveAt(0);
                    break;
                case "NASA-TLX":
                    root["tlx"]![1]!["key"] = "mental";
                    break;
                case "concern level":
                    first["concern"]!["level"] = 4;
                    break;
                case "time":
                    first["observations"]![0]!["time"] = "25:00";
                    break;
                case "vitals":
                    first["observations"]![0]!["vitals"]!["spO2"] = 9;
                    break;
                case "concern":
                    first["concern"] = null;
                    break;
                case "detail":
                    first["patient"]!["details"]![0]!["text"] = null;
                    break;
                case "practice":
                    root["practice"]!.AsArray().RemoveAt(2); // the file offers the AI alert, so three are needed
                    break;
                case "practice case 2":
                    root["practice"]![1]!["concern"] = null;
                    break;
                case "practice case 3":
                    root["practice"]![2]!["aiAlert"] = null;
                    break;
                case "glossary":
                    root["glossary"]![0]!["text"]!["en"] = " ";
                    break;
            }
        });

        var error = Assert.Throws<InvalidDataException>(() => StudyDefinition.Parse(json));
        Assert.Contains(reason, error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void Details_and_glossary_are_optional()
    {
        var json = StudySamples.Edited(root =>
        {
            root.Remove("glossary");
            root["cases"]![0]!["patient"]!.AsObject().Remove("details");
        });

        var study = StudyDefinition.Parse(json);
        Assert.Null(study.Glossary);
        Assert.Empty(StudyEndpoints.View(study.Cases[0], StudyCondition.A, "tr").Patient.Details);
    }

    [Fact]
    public void Without_an_AI_alert_on_every_case_condition_C_is_not_offered()
    {
        var json = StudySamples.Edited(root => root["cases"]![2]!["aiAlert"] = null);

        Assert.False(StudyDefinition.Parse(json).OffersAi);
    }
}

public class StudyAssignmentTests
{
    [Theory]
    [InlineData("H01", 0, 1)]
    [InlineData("h-17", 0, 17)]
    [InlineData("ABC", 5, 5)]
    public void The_participant_number_is_the_digits_of_the_code_or_the_fallback(string code, int fallback, int expected) =>
        Assert.Equal(expected, StudyAssignment.ParticipantNumber(code, fallback));

    [Fact]
    public void Every_case_is_shown_once_and_conditions_are_split_evenly()
    {
        var study = StudySamples.WithCases(12);

        var trials = StudyAssignment.Assign(study, [StudyCondition.A, StudyCondition.B], "H01", 1);

        Assert.Equal(12, trials.Count);
        Assert.Equal(12, trials.Select(t => t.CaseId).Distinct().Count());
        Assert.Equal(Enumerable.Range(0, 12), trials.Select(t => t.Index));
        Assert.Equal(6, trials.Count(t => t.Condition == StudyCondition.A));
        Assert.Equal(6, trials.Count(t => t.Condition == StudyCondition.B));
    }

    [Theory]
    [InlineData(2)]
    [InlineData(3)]
    public void Over_k_participants_each_case_meets_each_condition_exactly_once(int k)
    {
        var study = StudySamples.WithCases(12);
        var conditions = new[] { StudyCondition.A, StudyCondition.B, StudyCondition.C }.Take(k).ToList();

        var seen = Enumerable.Range(1, k)
            .SelectMany(n => StudyAssignment.Assign(study, conditions, $"H{n:00}", n))
            .GroupBy(t => t.CaseId);

        foreach (var group in seen)
        {
            Assert.Equal(conditions.OrderBy(c => c), group.Select(t => t.Condition).OrderBy(c => c));
        }
    }

    [Fact]
    public void The_order_is_shuffled_and_the_same_for_the_same_code()
    {
        var study = StudySamples.WithCases(12);
        var conditions = new[] { StudyCondition.A, StudyCondition.B };

        var first = StudyAssignment.Assign(study, conditions, "H01", 1).Select(t => t.CaseId).ToList();
        var again = StudyAssignment.Assign(study, conditions, "H01", 1).Select(t => t.CaseId).ToList();
        var other = StudyAssignment.Assign(study, conditions, "H02", 1).Select(t => t.CaseId).ToList();

        Assert.Equal(first, again);
        Assert.NotEqual(study.Cases.Select(c => c.Id), first);
        Assert.NotEqual(first, other);
    }
}

public class StudyBreakTests
{
    private static readonly StudyCondition[] AB = [StudyCondition.A, StudyCondition.B];

    private static StudyDefinition WithBreak => StudySamples.WithCases(24) with { BreakHalfway = true };

    [Fact]
    public void With_a_break_each_half_of_the_file_is_shown_on_one_side_of_it()
    {
        var study = WithBreak;
        var halves = study.Cases.Select(c => c.Id).Chunk(12).ToList();

        for (var n = 1; n <= 4; n++)
        {
            var trials = StudyAssignment.Assign(study, AB, $"H{n:00}", n);
            var first = trials.Take(12).ToList();

            Assert.Equal(Enumerable.Range(0, 24), trials.Select(t => t.Index));
            Assert.Contains(halves, h => h.Order().SequenceEqual(first.Select(t => t.CaseId).Order()));
            Assert.Equal(6, first.Count(t => t.Condition == StudyCondition.A)); // both screens equally on each side
            Assert.Equal(12, trials.Count(t => t.Condition == StudyCondition.A));
        }
    }

    [Fact]
    public void Over_four_participants_each_half_comes_first_twice_and_once_per_rotation()
    {
        var seen = Enumerable.Range(1, 4)
            .Select(n => StudyAssignment.Assign(WithBreak, AB, $"H{n:00}", n))
            .Select(trials => (FirstHalfFirst: trials.Take(12).Any(t => t.CaseId == "C01"), C01: trials.Single(t => t.CaseId == "C01").Condition))
            .ToList();

        Assert.Equal(4, seen.Distinct().Count());
    }

    [Theory]
    [InlineData(2, true)]
    [InlineData(3, true)]
    [InlineData(2, false)]
    [InlineData(3, false)]
    public void The_same_screen_never_comes_more_than_three_times_in_a_row(int kinds, bool rest)
    {
        var study = StudySamples.WithCases(24) with { BreakHalfway = rest };
        StudyCondition[] conditions = [.. new[] { StudyCondition.A, StudyCondition.B, StudyCondition.C }.Take(kinds)];

        for (var n = 1; n <= 60; n++)
        {
            var shown = StudyAssignment.Assign(study, conditions, $"H{n:00}", n).Select(t => t.Condition).ToList();

            Assert.DoesNotContain(Enumerable.Range(0, 21), i => shown.Skip(i).Take(4).Distinct().Count() == 1);
            Assert.All(conditions, c => Assert.Equal(24 / kinds, shown.Count(x => x == c)));
        }
    }

    [Fact]
    public void Only_an_even_number_of_cases_can_have_a_break_halfway()
    {
        var json = StudySamples.Edited(root => root["breakHalfway"] = true); // the sample has three cases

        Assert.Contains("even number", Assert.Throws<InvalidDataException>(() => StudyDefinition.Parse(json)).Message, StringComparison.Ordinal);
        Assert.Null(StudySamples.Sample.BreakAfter);
        Assert.Equal(12, WithBreak.BreakAfter);
    }
}

public class StudyBookletTests
{
    private static readonly StudyCondition[] ABC = [StudyCondition.A, StudyCondition.B, StudyCondition.C];

    private static StudyDefinition ThreeBooklets => StudySamples.WithCases(72) with { Booklets = 3, BreakHalfway = true };

    private static List<IReadOnlyList<StudyTrial>> People(int count) =>
        Enumerable.Range(1, count).Select(n => StudyAssignment.Assign(ThreeBooklets, ABC, $"H{n:00}", n)).ToList();

    [Fact]
    public void A_participant_gets_one_booklet_whole_and_nothing_of_the_others()
    {
        var booklets = ThreeBooklets.Cases.Select(c => c.Id).Chunk(24).ToList();

        Assert.All(People(18), trials =>
        {
            Assert.Equal(Enumerable.Range(0, 24), trials.Select(t => t.Index));
            Assert.Contains(booklets, b => b.Order().SequenceEqual(trials.Select(t => t.CaseId).Order()));
            Assert.All(ABC, c => Assert.Equal(8, trials.Count(t => t.Condition == c)));
        });
    }

    [Fact]
    public void Seventy_two_participants_answer_every_case_equally_often_on_every_screen()
    {
        var cells = People(72).SelectMany(t => t).GroupBy(t => (t.CaseId, t.Condition)).ToList();

        Assert.Equal(72 * 3, cells.Count);
        Assert.All(cells, c => Assert.Equal(8, c.Count()));
    }

    [Fact]
    public void Nine_participants_in_a_row_already_show_every_case_on_every_screen()
    {
        var cells = People(9).SelectMany(t => t).GroupBy(t => (t.CaseId, t.Condition)).ToList();

        Assert.Equal(72 * 3, cells.Count);
    }

    [Fact]
    public void Each_half_of_a_booklet_stays_on_one_side_of_the_break_and_comes_first_as_often_as_the_other()
    {
        var halves = ThreeBooklets.Cases.Select(c => c.Id).Chunk(12).ToList();

        var first = People(18).Select(trials => halves.FindIndex(h => h.Order().SequenceEqual(trials.Take(12).Select(t => t.CaseId).Order()))).ToList();

        Assert.Equal(12, ThreeBooklets.BreakAfter);
        Assert.Equal(24, ThreeBooklets.CasesEach);
        Assert.Equal([0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5], first.Order());
    }

    [Theory]
    [InlineData(0, "at least one")]
    [InlineData(2, "same number of cases")]
    public void Booklets_that_do_not_divide_the_cases_are_refused(int booklets, string problem)
    {
        var json = StudySamples.Edited(root => root["booklets"] = booklets); // the sample has three cases

        Assert.Contains(problem, Assert.Throws<InvalidDataException>(() => StudyDefinition.Parse(json)).Message, StringComparison.Ordinal);
    }
}

public class StudyStoreTests
{
    private sealed class FakeTime : TimeProvider
    {
        public DateTimeOffset Now { get; set; } = new(2027, 3, 1, 9, 0, 0, TimeSpan.Zero);

        public override DateTimeOffset GetUtcNow() => Now;
    }

    private static readonly StudyCondition[] AB = [StudyCondition.A, StudyCondition.B];

    private static (StudyStore Store, StudySession Session) Consented(string folder, FakeTime? time = null)
    {
        var store = new StudyStore(folder, StudySamples.Sample, time ?? new FakeTime());
        var session = store.Start("H01", AB).Session!;
        Assert.Null(store.Consent(session.Id, agreed: true));
        Assert.Null(store.Profile(session.Id, StudySamples.Profile));
        return (store, session);
    }

    [Fact]
    public void A_started_session_has_its_trials_and_waits_for_consent()
    {
        var store = new StudyStore(StudySamples.TempFolder(), StudySamples.Sample, new FakeTime());

        var session = store.Start("H01", AB).Session!;

        Assert.Equal("H01", session.Code);
        Assert.Equal(3, session.Trials.Count);
        Assert.Equal(StudyStatus.InProgress, session.Status);
        Assert.Equal("not-consented", store.Answer(session.Id, StudySamples.Answer(0, StudyDecision.CallDoctor, 4, 1200))!.Code);
    }

    [Fact]
    public void A_code_already_in_use_is_refused_whatever_its_case()
    {
        var store = new StudyStore(StudySamples.TempFolder(), StudySamples.Sample, new FakeTime());
        store.Start("H01", AB);

        Assert.Equal("code-taken", store.Start("h01", AB).Refusal!.Code);
        Assert.Equal("bad-code", store.Start("H 01", AB).Refusal!.Code);
        Assert.Equal("bad-conditions", store.Start("H02", [StudyCondition.B]).Refusal!.Code);
    }

    [Fact]
    public void Answers_are_taken_in_order_once_each()
    {
        var (store, session) = Consented(StudySamples.TempFolder());

        Assert.Equal("out-of-order", store.Answer(session.Id, StudySamples.Answer(1, StudyDecision.CallDoctor, 3, 900))!.Code);
        Assert.Null(store.Answer(session.Id, StudySamples.Answer(0, StudyDecision.CallDoctor, 4, 1500)));
        Assert.Equal("already-answered", store.Answer(session.Id, StudySamples.Answer(0, StudyDecision.ContinueRoutine, 2, 700))!.Code);
        Assert.Equal("bad-confidence", store.Answer(session.Id, StudySamples.Answer(1, StudyDecision.CallDoctor, 6, 700))!.Code);
        Assert.Equal("bad-time", store.Answer(session.Id, StudySamples.Answer(1, StudyDecision.CallDoctor, 3, -1))!.Code);
        Assert.Single(store.Get(session.Id)!.Answers);
    }

    [Fact]
    public void Questionnaires_come_after_every_case_and_finish_the_session()
    {
        var (store, session) = Consented(StudySamples.TempFolder());
        int[] sus = [4, 2, 4, 2, 4, 2, 4, 2, 4, 2];
        var tlx = new Dictionary<string, int> { ["mental"] = 60, ["physical"] = 10, ["temporal"] = 40, ["performance"] = 30, ["effort"] = 50, ["frustration"] = 20 };

        Assert.Equal("cases-left", store.Questionnaires(session.Id, sus, tlx)!.Code);
        for (var i = 0; i < 3; i++)
        {
            Assert.Null(store.Answer(session.Id, StudySamples.Answer(i, StudyDecision.IncreaseMonitoring, 3, 1000 + i)));
        }

        Assert.Equal("bad-sus", store.Questionnaires(session.Id, [4, 2], tlx)!.Code);
        Assert.Equal("bad-tlx", store.Questionnaires(session.Id, sus, new Dictionary<string, int> { ["mental"] = 50 })!.Code);
        Assert.Equal("questionnaires-left", store.Closing(session.Id, StudySamples.ClosingAB)!.Code);
        Assert.Null(store.Questionnaires(session.Id, sus, tlx));
        Assert.Equal(StudyStatus.InProgress, store.Get(session.Id)!.Status); // the screens are still to be compared
        Assert.Equal("finished", store.Questionnaires(session.Id, sus, tlx)!.Code);

        Assert.Null(store.Closing(session.Id, StudySamples.ClosingAB));
        Assert.Equal(StudyStatus.Completed, store.Get(session.Id)!.Status);
        Assert.Equal("finished", store.Closing(session.Id, StudySamples.ClosingAB)!.Code);
    }

    [Fact]
    public void Five_questions_about_the_participant_come_between_consent_and_the_first_case()
    {
        var store = new StudyStore(StudySamples.TempFolder(), StudySamples.Sample, new FakeTime());
        var session = store.Start("H01", AB).Session!;

        Assert.Equal("not-consented", store.Profile(session.Id, StudySamples.Profile)!.Code);
        store.Consent(session.Id, agreed: true);
        Assert.Equal("no-profile", store.Answer(session.Id, StudySamples.Answer(0, StudyDecision.CallDoctor, 4, 1200))!.Code);
        Assert.Equal("bad-profile", store.Profile(session.Id, StudySamples.Profile with { AiTrust = 8 })!.Code);
        Assert.Equal("bad-profile", store.Profile(session.Id, StudySamples.Profile with { News2Used = null })!.Code);
        Assert.Null(store.Profile(session.Id, StudySamples.Profile));
        Assert.Equal("profile-given", store.Profile(session.Id, StudySamples.Profile)!.Code);
        Assert.Null(store.Answer(session.Id, StudySamples.Answer(0, StudyDecision.CallDoctor, 4, 1200)));
    }

    [Fact]
    public void An_answer_needs_the_worry_and_the_first_choice()
    {
        var (store, session) = Consented(StudySamples.TempFolder());
        var good = StudySamples.Answer(0, StudyDecision.CallDoctor, 4, 5000);

        Assert.Equal("bad-worry", store.Answer(session.Id, good with { Worry = null })!.Code);
        Assert.Equal("bad-worry", store.Answer(session.Id, good with { Worry = 11 })!.Code);
        Assert.Equal("bad-first", store.Answer(session.Id, good with { FirstDecision = null })!.Code);
        Assert.Equal("bad-first", store.Answer(session.Id, good with { FirstRtMs = 5001 })!.Code); // later than the last choice
        Assert.Null(store.Answer(session.Id, good with { Worry = 0, FirstDecision = StudyDecision.ContinueRoutine, FirstRtMs = 2000 }));
    }

    public static TheoryData<string, StudyClosing> BadClosings => new()
    {
        { "bad-ranking", StudySamples.ClosingAB with { Useful = [StudyScreen.Concern] } },
        { "bad-ranking", StudySamples.ClosingAB with { Fastest = [StudyScreen.Concern, StudyScreen.Concern] } },
        { "bad-ranking", StudySamples.ClosingAB with { Preferred = [StudyScreen.Concern, StudyScreen.Ai] } }, // never saw the AI
        { "bad-percent", StudySamples.ClosingAB with { ConcernRight = null } },
        { "bad-percent", StudySamples.ClosingAB with { ConcernRight = 101 } },
        { "bad-percent", StudySamples.ClosingAB with { AiRight = 50 } }, // never saw the AI
        { "bad-text", StudySamples.ClosingAB with { HowUsed = " " } },
        { "bad-text", StudySamples.ClosingAB with { Comments = new string('x', 2001) } },
    };

    [Theory]
    [MemberData(nameof(BadClosings))]
    public void The_closing_compares_exactly_the_screens_that_were_seen(string code, StudyClosing closing)
    {
        var (store, session) = Consented(StudySamples.TempFolder());
        for (var i = 0; i < 3; i++)
        {
            store.Answer(session.Id, StudySamples.Answer(i, StudyDecision.IncreaseMonitoring, 3, 1000));
        }

        store.Questionnaires(session.Id, [4, 2, 4, 2, 4, 2, 4, 2, 4, 2], StudyDefinition.TlxKeys.ToDictionary(k => k, _ => 50));

        Assert.Equal(code, store.Closing(session.Id, closing)!.Code);
        Assert.Equal(StudyStatus.InProgress, store.Get(session.Id)!.Status);
    }

    [Fact]
    public void Declining_consent_withdraws_and_no_answer_is_taken()
    {
        var store = new StudyStore(StudySamples.TempFolder(), StudySamples.Sample, new FakeTime());
        var session = store.Start("H01", AB).Session!;

        Assert.Null(store.Consent(session.Id, agreed: false));

        Assert.Equal(StudyStatus.Withdrawn, store.Get(session.Id)!.Status);
        Assert.Equal("withdrawn", store.Answer(session.Id, StudySamples.Answer(0, StudyDecision.CallDoctor, 3, 100))!.Code);
    }

    [Fact]
    public void A_new_store_on_the_same_folder_reads_every_session_back()
    {
        var folder = StudySamples.TempFolder();
        var time = new FakeTime();
        var (store, session) = Consented(folder, time);
        time.Now = time.Now.AddSeconds(30);
        store.Answer(session.Id, StudySamples.Answer(0, StudyDecision.CallDoctor, 5, 2345) with { Worry = 9, FirstDecision = StudyDecision.IncreaseMonitoring, FirstRtMs = 1200, InfoOpens = 2, InfoMs = 800 });

        var reopened = new StudyStore(folder, StudySamples.Sample, new FakeTime());

        var back = reopened.Get(session.Id)!;
        Assert.Equal("H01", back.Code);
        Assert.Equal(session.Trials, back.Trials);
        Assert.NotNull(back.ConsentAt);
        var answer = back.Answers[0];
        Assert.Equal(StudyDecision.CallDoctor, answer.Decision);
        Assert.Equal(5, answer.Confidence);
        Assert.Equal(2345, answer.RtMs);
        Assert.Equal(time.Now, answer.AnsweredAt);
        Assert.Equal((9, StudyDecision.IncreaseMonitoring, 1200), (answer.Worry, answer.FirstDecision, answer.FirstRtMs));
        Assert.Equal((2, 800), (answer.InfoOpens, answer.InfoMs));
        Assert.Equal(StudySamples.Profile, back.Profile);
        Assert.Equal("code-taken", reopened.Start("H01", AB).Refusal!.Code);
    }

    [Fact]
    public void Deleting_a_session_removes_its_file()
    {
        var folder = StudySamples.TempFolder();
        var (store, session) = Consented(folder);

        Assert.True(store.Delete(session.Id));

        Assert.Null(store.Get(session.Id));
        Assert.Empty(Directory.GetFiles(folder, "*.jsonl"));
        Assert.False(store.Delete(session.Id));
        Assert.NotNull(store.Start("H01", AB).Session); // the code is free again
    }
}

public class StudyCsvTests
{
    private static readonly DateTimeOffset At = new(2027, 3, 1, 9, 0, 0, TimeSpan.Zero);

    private static StudySession Finished()
    {
        var study = StudySamples.Sample;
        var trials = new List<StudyTrial> { new(0, "S02", StudyCondition.B), new(1, "S01", StudyCondition.A), new(2, "S03", StudyCondition.C) };
        return new StudySession("abc", "H01", [StudyCondition.A, StudyCondition.B, StudyCondition.C], trials, At)
        {
            ConsentAt = At,
            Answers =
            {
                [0] = new StudyAnswer(StudyDecision.CallDoctor, 4, 1500, At.AddMinutes(1), 8, StudyDecision.IncreaseMonitoring, 700),
                [1] = new StudyAnswer(StudyDecision.CallDoctor, 5, 900, At.AddMinutes(2), 9, StudyDecision.CallDoctor, 900),
                [2] = new StudyAnswer(StudyDecision.IncreaseMonitoring, 2, 3000, At.AddMinutes(3), 3, StudyDecision.IncreaseMonitoring, 3000),
            },
            Profile = StudySamples.Profile,
            Closing = new StudyClosing(
                [StudyScreen.Concern, StudyScreen.Ai, StudyScreen.News2], [StudyScreen.News2, StudyScreen.Concern, StudyScreen.Ai], [StudyScreen.Concern, StudyScreen.News2, StudyScreen.Ai], 70, 45, "Read it last", null),
            Sus = [5, 1, 5, 1, 5, 1, 5, 1, 5, 1],
            Tlx = new Dictionary<string, int> { ["mental"] = 60, ["physical"] = 0, ["temporal"] = 30, ["performance"] = 20, ["effort"] = 50, ["frustration"] = 20 },
            FinishedAt = At.AddMinutes(5),
        };
    }

    private static List<Dictionary<string, string>> Rows(string csv)
    {
        var lines = csv.TrimStart('﻿').Split("\r\n", StringSplitOptions.RemoveEmptyEntries);
        var header = lines[0].Split(',');
        return lines.Skip(1).Select(l => header.Zip(l.Split(',')).ToDictionary(p => p.First, p => p.Second)).ToList();
    }

    [Fact]
    public void The_header_names_every_column_in_order()
    {
        var csv = StudyCsv.Write(StudySamples.Sample, [], "1.0.0");

        Assert.StartsWith("﻿", csv, StringComparison.Ordinal);
        Assert.Equal(
            "study_id,study_version,app_version,participant,condition_set,status,row_type,trial_index,case_id,condition,cue,cue_level,cue_correct,cue_suggests,news2_total,decision,expert_decision,is_correct,followed_cue,worry,confidence,rt_ms,first_decision,first_rt_ms,info_opens,info_ms,answered_at_utc,item,value,changed_from",
            csv.TrimStart('﻿').TrimEnd());
    }

    [Fact]
    public void A_trial_row_says_what_was_shown_what_was_decided_and_whether_it_was_right()
    {
        var rows = Rows(StudyCsv.Write(StudySamples.Sample, [Finished()], "1.0.0"));
        var concern = rows.Single(r => r["row_type"] == "trial" && r["trial_index"] == "0");
        var none = rows.Single(r => r["row_type"] == "trial" && r["trial_index"] == "1");
        var ai = rows.Single(r => r["row_type"] == "trial" && r["trial_index"] == "2");

        Assert.Equal(("baton-sample", "sample-5", "1.0.0", "H01", "ABC", "completed"), (concern["study_id"], concern["study_version"], concern["app_version"], concern["participant"], concern["condition_set"], concern["status"]));
        Assert.Equal(("S02", "B", "concern", "2", "0", "CallDoctor"), (concern["case_id"], concern["condition"], concern["cue"], concern["cue_level"], concern["cue_correct"], concern["cue_suggests"]));
        Assert.Equal(("2", "CallDoctor", "ContinueRoutine", "0", "1"), (concern["news2_total"], concern["decision"], concern["expert_decision"], concern["is_correct"], concern["followed_cue"]));
        Assert.Equal(("4", "1500", "2027-03-01T09:01:00Z"), (concern["confidence"], concern["rt_ms"], concern["answered_at_utc"]));

        Assert.Equal(("8", "IncreaseMonitoring", "700"), (concern["worry"], concern["first_decision"], concern["first_rt_ms"]));

        Assert.Equal(("none", "", "", "", "7", "1"), (none["cue"], none["cue_level"], none["cue_correct"], none["cue_suggests"], none["news2_total"], none["is_correct"]));
        Assert.Equal("", none["followed_cue"]);
        Assert.Equal(("ai", "Low", "0", "0", "1"), (ai["cue"], ai["cue_level"], ai["cue_correct"], ai["followed_cue"], ai["is_correct"]));
    }

    [Fact]
    public void Questionnaire_rows_carry_each_item_and_the_scores()
    {
        var rows = Rows(StudyCsv.Write(StudySamples.Sample, [Finished()], "1.0.0"));
        string Value(string item) => rows.Single(r => r["item"] == item)["value"];

        Assert.Equal(10, rows.Count(r => r["row_type"] == "sus" && r["item"].StartsWith("sus_", StringComparison.Ordinal) && r["item"] != "sus_score"));
        Assert.Equal("5", Value("sus_1"));
        Assert.Equal("100", Value("sus_score"));
        Assert.Equal("60", Value("tlx_mental"));
        Assert.Equal("30", Value("tlx_raw")); // (60+0+30+20+50+20)/6
    }

    [Fact]
    public void Profile_and_closing_rows_carry_the_answers_with_the_condition_letters()
    {
        var rows = Rows(StudyCsv.Write(StudySamples.Sample, [Finished()], "1.0.0"));
        string Value(string type, string item) => rows.Single(r => r["row_type"] == type && r["item"] == item)["value"];

        Assert.Equal(("Nurse", "From3To5", "1", "0", "4"),
            (Value("profile", "role"), Value("profile", "experience"), Value("profile", "news2_used"), Value("profile", "ai_at_work"), Value("profile", "ai_trust")));
        Assert.Equal(("3", "1", "2"), (Value("closing", "rank_useful_A"), Value("closing", "rank_useful_B"), Value("closing", "rank_useful_C")));
        Assert.Equal(("1", "2"), (Value("closing", "rank_fastest_A"), Value("closing", "rank_preferred_A")));
        Assert.Equal(("70", "45", "Read it last"), (Value("closing", "concern_right_pct"), Value("closing", "ai_right_pct"), Value("closing", "how_used")));
        Assert.DoesNotContain(rows, r => r["item"] == "comments"); // left empty
    }

    [Fact]
    public void A_case_never_answered_is_a_row_of_its_own_and_never_a_wrong_answer()
    {
        var session = Finished();
        session.Answers.Remove(2);
        session.Profile = null;
        session.Closing = null;
        session.Sus = null;
        session.Tlx = null;
        session.FinishedAt = null;

        var rows = Rows(StudyCsv.Write(StudySamples.Sample, [session], "1.0.0"));

        Assert.Equal(["trial", "trial", "unanswered"], rows.Select(r => r["row_type"]));
        Assert.All(rows, r => Assert.Equal("in_progress", r["status"]));
        Assert.Equal(("S03", "ai", "", "", "", ""), (rows[2]["case_id"], rows[2]["cue"], rows[2]["decision"], rows[2]["is_correct"], rows[2]["followed_cue"], rows[2]["rt_ms"]));

        session.ConsentAt = null; // only a prepared code: nobody left anything blank
        session.Answers.Clear();
        Assert.Empty(Rows(StudyCsv.Write(StudySamples.Sample, [session], "1.0.0")));
    }

    [Theory]
    [InlineData("a,b", "\"a,b\"")]
    [InlineData("say \"hi\"", "\"say \"\"hi\"\"\"")]
    [InlineData("İğ", "İğ")]
    [InlineData("=1+1", "'=1+1")]
    public void Fields_are_quoted_when_needed(string value, string expected) => Assert.Equal(expected, StudyCsv.Field(value));
}
