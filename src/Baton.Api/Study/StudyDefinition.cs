using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;
using Baton.Core.News2;
using Baton.Scenarios;

namespace Baton.Api.Study;

// Study mode (WP2): the case file. Synthetic cases only; the real file lives outside the repository.

/// <summary>What the participant decides for a case.</summary>
public enum StudyDecision
{
    CallDoctor,
    IncreaseMonitoring,
    ContinueRoutine,
}

/// <summary>A: NEWS2 only. B: NEWS2 and a colleague's concern. C: NEWS2 and an AI alert.</summary>
public enum StudyCondition
{
    A,
    B,
    C,
}

public enum AiLevel
{
    Low,
    Medium,
    High,
}

/// <summary>A text in Turkish and English.</summary>
public sealed record StudyText(string Tr, string En)
{
    public string In(string? lang) => string.Equals(lang, "en", StringComparison.OrdinalIgnoreCase) ? En : Tr;
}

/// <summary>One line of the patient's chart: reason for stay, history, medicines, today.</summary>
public sealed record StudyDetail(StudyText Label, StudyText Text);

/// <summary>A term the participant can press and its neutral explanation (never a hint at the answer).</summary>
public sealed record StudyTerm(StudyText Term, StudyText Text);

public sealed record StudyPatient(int Age, string Sex, StudyText Story, IReadOnlyList<StudyDetail>? Details = null);

/// <summary>One observation set at a clock time ("HH:mm"); sets are in order and may cross midnight.</summary>
public sealed record StudyObservation(string Time, VitalSet Vitals);

/// <summary>A previous nurse's graded concern (0 none, 1 mild, 2 clear, 3 serious). Correct/Suggests are never shown.</summary>
public sealed record StudyConcern(int Level, StudyText Reason, string Time, StudyText By, bool Correct, StudyDecision Suggests);

/// <summary>An AI alert from the file (WP3 replaces the text with a model's output). Correct/Suggests are never shown.</summary>
public sealed record StudyAiAlert(AiLevel Level, StudyText Message, bool Correct, StudyDecision Suggests);

public sealed record StudyCase(
    string Id,
    StudyPatient Patient,
    IReadOnlyList<StudyObservation> Observations,
    StudyConcern? Concern,
    StudyAiAlert? AiAlert,
    StudyDecision ExpertDecision,
    StudyExpertReview? Experts = null,
    IReadOnlyList<StudySource>? Sources = null);

/// <summary>
/// A guideline, or a published case report, the case was checked against. Only the researcher sees it: it would tell a participant
/// or an expert what the answer is.
/// </summary>
public sealed record StudySource(string Kind, string Title, string Url, int? Year = null, string? By = null);

/// <summary>How many experts answered a case and how many of them chose its <c>ExpertDecision</c>. Missing until they have.</summary>
public sealed record StudyExpertReview(int Answers, int Agreed);

public sealed record StudyTlxItem(string Key, StudyText Label, StudyText Low, StudyText High);

/// <summary>From the power simulation: the chance (%) to find the assumed effect of a right and of a wrong cue.</summary>
public sealed record StudyPower(int Participants, int RightCue, int WrongCue);

/// <summary>How many participants the study aims for and why; shown on the researcher's report, never to a participant.</summary>
/// <param name="Conditions">The screens every participant gets ("ABC" or "AB"); with it no other set can be started.</param>
public sealed record StudyPlan(int Participants, IReadOnlyList<StudyPower>? Power = null, string? Conditions = null);

/// <param name="Practice">One practice case per kind of screen, in order: NEWS2 only, with a concern, with an AI alert.</param>
/// <param name="BreakHalfway">
/// A rest after half of a participant's cases. The two halves of the booklet are then shown as two blocks, so balance each half.
/// </param>
/// <param name="Booklets">
/// The cases in file order are split into this many equal booklets and each participant answers one: more cases in the study
/// without a longer session. Balance each booklet.
/// </param>
/// <param name="Spares">Extra cases for the experts: one takes the place of a case they do not agree on. Never shown to a participant.</param>
/// <param name="Debrief">
/// What the consent text did not say because knowing it could change the answers. Shown after the last page, never earlier.
/// </param>
public sealed record StudyDefinition(
    string StudyId,
    string Version,
    StudyText Consent,
    IReadOnlyList<StudyCase> Practice,
    IReadOnlyList<StudyCase> Cases,
    IReadOnlyList<StudyText> Sus,
    IReadOnlyList<StudyTlxItem> Tlx,
    IReadOnlyList<StudyTerm>? Glossary = null,
    bool BreakHalfway = false,
    StudyPlan? Plan = null,
    StudyText? Debrief = null,
    int Booklets = 1,
    IReadOnlyList<StudyCase>? Spares = null)
{
    public static readonly IReadOnlyList<string> TlxKeys = ["mental", "physical", "temporal", "performance", "effort", "frustration"];

    private static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter() },
        ReadCommentHandling = JsonCommentHandling.Skip,
        AllowTrailingCommas = true,
    };

    /// <summary>Condition C is offered only when every case has an AI alert.</summary>
    public bool OffersAi => Cases.All(c => c.AiAlert is not null);

    /// <summary>How many cases one participant answers: a booklet.</summary>
    public int CasesEach => Cases.Count / Booklets;

    /// <summary>How many cases come before the break; null without one.</summary>
    public int? BreakAfter => BreakHalfway ? CasesEach / 2 : null;

    public StudyCase? Case(string id) => Cases.FirstOrDefault(c => c.Id == id);

    public static StudyDefinition Load(string path)
    {
        if (!File.Exists(path))
        {
            throw new InvalidDataException($"Study file not found: {path}");
        }

        return Parse(File.ReadAllText(path));
    }

    /// <summary>Reads and checks a study file. A bad file throws <see cref="InvalidDataException"/> naming the problem.</summary>
    public static StudyDefinition Parse(string json)
    {
        StudyDefinition? study;
        try
        {
            study = JsonSerializer.Deserialize<StudyDefinition>(json, Options);
        }
        catch (JsonException e)
        {
            throw new InvalidDataException($"Study file is not valid JSON for a study: {e.Message}", e);
        }

        if (study is null)
        {
            throw new InvalidDataException("Study file is empty.");
        }

        var problems = study.Problems().ToList();
        return problems.Count == 0 ? study : throw new InvalidDataException("Study file refused: " + string.Join(" ", problems));
    }

    private IEnumerable<string> Problems()
    {
        if (string.IsNullOrWhiteSpace(StudyId) || string.IsNullOrWhiteSpace(Version))
        {
            yield return "studyId and version are required.";
        }

        if (Consent is null || Practice is null || Cases is null || Sus is null || Tlx is null)
        {
            yield return "consent, practice, cases, sus and tlx are required.";
            yield break;
        }

        if (Cases.Count < 2)
        {
            yield return "At least two cases are needed.";
        }

        foreach (var id in Cases.Concat(Practice).Concat(Spares ?? []).Select(c => c.Id).GroupBy(id => id, StringComparer.OrdinalIgnoreCase).Where(g => g.Count() > 1))
        {
            yield return $"Duplicate case id '{id.Key}'.";
        }

        if (Booklets < 1)
        {
            yield return "A study needs at least one booklet.";
        }
        else if (Cases.Count % Booklets != 0)
        {
            yield return $"{Cases.Count} cases cannot be split into {Booklets} booklets with the same number of cases.";
        }
        else if (BreakHalfway && CasesEach % 2 != 0)
        {
            yield return "A break halfway needs an even number of cases.";
        }

        if (Plan is { } plan && (plan.Participants < 1 || (plan.Power ?? []).Any(p => p.Participants < 1 || p.RightCue is < 0 or > 100 || p.WrongCue is < 0 or > 100)))
        {
            yield return "The plan needs a positive number of participants and percentages from 0 to 100.";
        }

        if (Plan?.Conditions is { } set && set != "AB" && !(set == "ABC" && Cases.Count > 0 && OffersAi))
        {
            yield return "The plan's conditions are AB, or ABC when every case has an AI alert.";
        }

        var kinds = Cases.Count > 0 && OffersAi ? 3 : 2;
        if (Practice.Count < kinds)
        {
            yield return $"{kinds} practice cases are needed, one for each kind of screen (NEWS2 only, concern{(kinds == 3 ? ", AI alert" : string.Empty)}).";
        }

        if (Practice.Count > 1 && Practice[1].Concern is null)
        {
            yield return "Practice case 2 shows a concern, so it needs one.";
        }

        if (Practice.Count > 2 && Practice[2].AiAlert is null)
        {
            yield return "Practice case 3 shows an AI alert, so it needs one.";
        }

        foreach (var problem in Practice.SelectMany(c => CaseProblems(c, needsConcern: false)))
        {
            yield return problem;
        }

        foreach (var problem in Cases.Concat(Spares ?? []).SelectMany(c => CaseProblems(c, needsConcern: true)))
        {
            yield return problem;
        }

        if (Glossary?.Any(g => !Filled(g.Term) || !Filled(g.Text)) == true)
        {
            yield return "Every glossary entry needs a term and a text in both languages.";
        }

        if (Sus.Count != 10)
        {
            yield return $"SUS needs 10 items, found {Sus.Count}.";
        }

        if (!Tlx.Select(t => t.Key).Order(StringComparer.Ordinal).SequenceEqual(TlxKeys.Order(StringComparer.Ordinal)))
        {
            yield return $"NASA-TLX needs the six items {string.Join(", ", TlxKeys)}, each once.";
        }
    }

    private static bool Filled(StudyText? text) => !string.IsNullOrWhiteSpace(text?.Tr) && !string.IsNullOrWhiteSpace(text.En);

    private static IEnumerable<string> CaseProblems(StudyCase c, bool needsConcern)
    {
        if (string.IsNullOrWhiteSpace(c.Id) || c.Id.Any(ch => !char.IsAsciiLetterOrDigit(ch) && ch != '-'))
        {
            yield return $"Case id '{c.Id}' must be letters, digits or dashes.";
        }

        if (c.Patient?.Story is null)
        {
            yield return $"Case {c.Id}: patient and story are required.";
        }

        if (c.Patient?.Details?.Any(d => !Filled(d.Label) || !Filled(d.Text)) == true)
        {
            yield return $"Case {c.Id}: every detail needs a label and a text in both languages.";
        }

        if (c.Observations is not { Count: > 0 })
        {
            yield return $"Case {c.Id}: at least one observation set is needed.";
            yield break;
        }

        foreach (var o in c.Observations)
        {
            if (!TryClock(o.Time, out _))
            {
                yield return $"Case {c.Id}: time '{o.Time}' must be HH:mm.";
            }

            if (o.Vitals is null)
            {
                yield return $"Case {c.Id}: vitals are required at {o.Time}.";
            }
            else if (VitalLimits.Check(o.Vitals) is { } bad)
            {
                yield return $"Case {c.Id}: vitals at {o.Time}: {bad.Message}";
            }
        }

        if (needsConcern && c.Concern is null)
        {
            yield return $"Case {c.Id}: a concern is needed (condition B).";
        }

        if (c.Concern is { } concern)
        {
            if (concern.Level is < 0 or > 3)
            {
                yield return $"Case {c.Id}: concern level must be 0 to 3.";
            }

            if (!TryClock(concern.Time, out _))
            {
                yield return $"Case {c.Id}: concern time '{concern.Time}' must be HH:mm.";
            }

            if (concern.Reason is null || concern.By is null)
            {
                yield return $"Case {c.Id}: concern reason and by are required.";
            }
        }

        if (c.Sources?.Any(s => s.Kind is not ("guideline" or "case") || string.IsNullOrWhiteSpace(s.Title) || !Uri.TryCreate(s.Url, UriKind.Absolute, out var at) || at.Scheme != Uri.UriSchemeHttps) == true)
        {
            yield return $"Case {c.Id}: a source is a guideline or a case, with a title and an https address.";
        }

        if (c.AiAlert is { Message: null })
        {
            yield return $"Case {c.Id}: an AI alert needs a message.";
        }
    }

    internal static bool TryClock(string? text, out TimeSpan time) =>
        TimeSpan.TryParseExact(text, @"hh\:mm", CultureInfo.InvariantCulture, out time) && text!.Length == 5;
}

/// <summary>Scores a case's sets with the NEWS2 engine (Scale 1). The case's clock is placed on a fixed synthetic night.</summary>
public static class StudyScoring
{
    /// <summary>The synthetic date the first set of every case falls on (ward time, +03:00).</summary>
    public static readonly DateTimeOffset BaseDate = new(2026, 11, 23, 0, 0, 0, TimeSpan.FromHours(3));

    public static IReadOnlyList<ScorePoint> Points(StudyCase c)
    {
        ArgumentNullException.ThrowIfNull(c);
        var points = new List<ScorePoint>();
        var day = 0;
        TimeSpan? previous = null;
        foreach (var o in c.Observations)
        {
            StudyDefinition.TryClock(o.Time, out var time);
            if (previous is { } p && time < p)
            {
                day++; // crossed midnight
            }

            previous = time;
            var at = BaseDate.AddDays(day) + time;
            var input = o.Vitals.ToNews2Input(SpO2Scale.Scale1, null);
            var score = News2Calculator.Calculate(input);
            points.Add(new ScorePoint(at, score.Total, score.MinimumTotal, score.Risk, score.Response, score.MinimumMonitoringFrequency,
                score.SubScores, score.ParametersScoring3, score.Problems, input, [], []));
        }

        return points;
    }
}
