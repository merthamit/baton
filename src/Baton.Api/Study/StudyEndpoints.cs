using System.Reflection;

namespace Baton.Api.Study;

public sealed record StudyStartRequest(string? Participant, IReadOnlyList<StudyCondition>? Conditions);

public sealed record StudyConsentRequest(bool Agreed);

/// <summary>
/// One case's answer: the decision, how worried about the patient (0–10), how sure (1–5), and the screen's times to the
/// first decision pressed and to the last one. Missing values are refused, never read as 0.
/// </summary>
public sealed record StudyAnswerRequest(
    int TrialIndex, StudyDecision Decision, int Confidence, int RtMs, int? Worry, StudyDecision? FirstDecision, int? FirstRtMs);

public sealed record StudyQuestionnaireRequest(IReadOnlyList<int>? Sus, IReadOnlyDictionary<string, int>? Tlx);

/// <summary>A concern as the participant sees it: level, reason, time, who. Whether it was right is never sent.</summary>
public sealed record ConcernView(int Level, string Reason, string Time, string By);

public sealed record AiAlertView(AiLevel Level, string Message);

public sealed record DetailView(string Label, string Text);

public sealed record TermView(string Term, string Text);

public sealed record StudyPatientView(int Age, string Sex, string Story, IReadOnlyList<DetailView> Details);

/// <summary>
/// One case on the participant's screen: the patient, every set scored by the engine, and the cue of the trial's condition
/// only (B: concern, C: AI alert, A: neither). No condition letter, no answer key.
/// </summary>
public sealed record CaseView(string Id, StudyPatientView Patient, IReadOnlyList<ScorePoint> Points, ConcernView? Concern, AiAlertView? AiAlert);

public sealed record TrialView(int Index, CaseView Case);

public sealed record TlxView(string Key, string Label, string Low, string High);

public sealed record StudySessionView(
    string SessionId,
    StudyStatus Status,
    bool Consented,
    bool Profiled,
    bool QuestionnairesDone,
    int Answered,
    int Total,
    string Consent,
    IReadOnlyList<CaseView> Practice,
    IReadOnlyList<TrialView> Trials,
    IReadOnlyList<string> Sus,
    IReadOnlyList<TlxView> Tlx,
    IReadOnlyList<TermView> Glossary,
    int? BreakAfter,
    string? Debrief);

public sealed record StudySessionSummary(string Id, string Participant, string ConditionSet, DateTimeOffset StartedAt, int Answered, int Total, StudyStatus Status);

/// <param name="CaseCount">All cases of the file; a participant answers <paramref name="CasesEach"/> of them.</param>
public sealed record StudyOverview(string StudyId, string Version, int CaseCount, int CasesEach, bool OffersAi, IReadOnlyList<StudySessionSummary> Sessions);

/// <summary>Study mode (WP2) endpoints under /api/study.</summary>
public static class StudyEndpoints
{
    private static readonly HashSet<string> Conflicts =
        ["analysis-off", "too-few", "code-taken", "not-consented", "no-profile", "profile-given", "already-answered", "out-of-order", "finished", "cases-left", "questionnaires-left", "consent-given", "withdrawn"];

    public static string AppVersion { get; } =
        typeof(StudyEndpoints).Assembly.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion.Split('+')[0] ?? "0.0.0";

    private static IResult Refused(StudyRefusal refusal) => Results.Problem(
        refusal.Message,
        statusCode: refusal.Code == "unknown-session" ? StatusCodes.Status404NotFound
            : Conflicts.Contains(refusal.Code) ? StatusCodes.Status409Conflict
            : StatusCodes.Status400BadRequest,
        title: "Study step refused",
        type: $"urn:baton:study:{refusal.Code}");

    private static IResult Done(StudyRefusal? refusal) => refusal is null ? Results.NoContent() : Refused(refusal);

    public static CaseView View(StudyCase c, StudyCondition condition, string? lang) => new(
        c.Id,
        new StudyPatientView(c.Patient.Age, c.Patient.Sex, c.Patient.Story.In(lang),
            (c.Patient.Details ?? []).Select(d => new DetailView(d.Label.In(lang), d.Text.In(lang))).ToList()),
        StudyScoring.Points(c),
        condition == StudyCondition.B && c.Concern is { } k ? new ConcernView(k.Level, k.Reason.In(lang), k.Time, k.By.In(lang)) : null,
        condition == StudyCondition.C && c.AiAlert is { } a ? new AiAlertView(a.Level, a.Message.In(lang)) : null);

    public static void Map(WebApplication app)
    {
        ArgumentNullException.ThrowIfNull(app);

        app.MapGet("/api/study", (StudyDefinition study, StudyStore store) => Results.Ok(new StudyOverview(
            study.StudyId,
            study.Version,
            study.Cases.Count,
            study.CasesEach,
            study.OffersAi,
            store.Sessions.Select(s => new StudySessionSummary(s.Id, s.Code, s.ConditionSet, s.StartedAt, s.Answers.Count, s.Trials.Count, s.Status)).ToList())));

        app.MapPost("/api/study/sessions", (StudyStartRequest body, StudyStore store) =>
        {
            var started = store.Start(body.Participant ?? string.Empty, body.Conditions ?? []);
            return started.Session is { } session
                ? Results.Created($"/api/study/sessions/{session.Id}", new { sessionId = session.Id })
                : Refused(started.Refusal!);
        });

        app.MapGet("/api/study/sessions/{id}", (string id, string? lang, StudyDefinition study, StudyStore store) =>
        {
            if (store.Get(id) is not { } s)
            {
                return Refused(new("unknown-session", "Unknown or deleted session."));
            }

            var language = string.Equals(lang, "en", StringComparison.OrdinalIgnoreCase) ? "en" : "tr";
            return Results.Ok(new StudySessionView(
                s.Id,
                s.Status,
                s.ConsentAt is not null,
                s.Profile is not null,
                s.Sus is not null,
                s.Answers.Count,
                s.Trials.Count,
                study.Consent.In(language),
                study.Practice.Zip(s.Conditions, (c, condition) => View(c, condition, language)).ToList(),
                s.Trials.Where(t => study.Case(t.CaseId) is not null).Select(t => new TrialView(t.Index, View(study.Case(t.CaseId)!, t.Condition, language))).ToList(),
                study.Sus.Select(q => q.In(language)).ToList(),
                study.Tlx.Select(q => new TlxView(q.Key, q.Label.In(language), q.Low.In(language), q.High.In(language))).ToList(),
                (study.Glossary ?? []).Select(g => new TermView(g.Term.In(language), g.Text.In(language))).ToList(),
                study.BreakAfter,
                s.Status == StudyStatus.Completed ? study.Debrief?.In(language) : null));
        });

        app.MapPost("/api/study/sessions/{id}/consent", (string id, StudyConsentRequest body, StudyStore store) => Done(store.Consent(id, body.Agreed)));

        app.MapPost("/api/study/sessions/{id}/profile", (string id, StudyProfile body, StudyStore store) => Done(store.Profile(id, body)));

        app.MapPost("/api/study/sessions/{id}/answers", (string id, StudyAnswerRequest body, StudyStore store) =>
            Done(store.Answer(id, body)));

        app.MapPost("/api/study/sessions/{id}/questionnaires", (string id, StudyQuestionnaireRequest body, StudyStore store) =>
            Done(store.Questionnaires(id, body.Sus, body.Tlx)));

        app.MapPost("/api/study/sessions/{id}/closing", (string id, StudyClosing body, StudyStore store) => Done(store.Closing(id, body)));

        app.MapDelete("/api/study/sessions/{id}", (string id, StudyStore store) =>
            store.Delete(id) ? Results.NoContent() : Refused(new("unknown-session", "Unknown or deleted session.")));

        app.MapGet("/api/study/report", (StudyDefinition study, StudyStore store, StudyAnalyst analyst) =>
            Results.Ok(StudyReport.Of(study, store.Sessions, analyst.Available, analyst.MadeUp)));

        app.MapPost("/api/study/analysis", async (StudyDefinition study, StudyStore store, StudyAnalyst analyst, CancellationToken cancel) =>
        {
            var result = await analyst.Run(study, store.Sessions, cancel);
            return result.Analysis is { } analysis ? Results.Ok(analysis) : Refused(result.Refusal!);
        });

        app.MapGet("/api/study/export.csv", (StudyDefinition study, StudyStore store, StudyAnalyst analyst, TimeProvider time) =>
        {
            var csv = StudyCsv.Write(study, store.Sessions, analyst.ExportVersion);
            var name = $"{study.StudyId}-{time.GetUtcNow():yyyyMMdd-HHmm}.csv";
            return Results.File(System.Text.Encoding.UTF8.GetBytes(csv), "text/csv", name);
        });
    }
}
