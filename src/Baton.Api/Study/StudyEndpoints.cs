using System.Reflection;

namespace Baton.Api.Study;

public sealed record StudyStartRequest(string? Participant, IReadOnlyList<StudyCondition>? Conditions);

public sealed record StudyConsentRequest(bool Agreed);

public sealed record StudyAnswerRequest(int TrialIndex, StudyDecision Decision, int Confidence, int RtMs);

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
    int Answered,
    int Total,
    string Consent,
    CaseView Practice,
    IReadOnlyList<TrialView> Trials,
    IReadOnlyList<string> Sus,
    IReadOnlyList<TlxView> Tlx,
    IReadOnlyList<TermView> Glossary);

public sealed record StudySessionSummary(string Id, string Participant, string ConditionSet, DateTimeOffset StartedAt, int Answered, int Total, StudyStatus Status);

public sealed record StudyOverview(string StudyId, string Version, int CaseCount, bool OffersAi, IReadOnlyList<StudySessionSummary> Sessions);

/// <summary>Study mode (WP2) endpoints under /api/study.</summary>
public static class StudyEndpoints
{
    private static readonly HashSet<string> Conflicts =
        ["code-taken", "not-consented", "already-answered", "out-of-order", "finished", "cases-left", "consent-given", "withdrawn"];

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
                s.Answers.Count,
                s.Trials.Count,
                study.Consent.In(language),
                View(study.Practice, StudyCondition.A, language),
                s.Trials.Where(t => study.Case(t.CaseId) is not null).Select(t => new TrialView(t.Index, View(study.Case(t.CaseId)!, t.Condition, language))).ToList(),
                study.Sus.Select(q => q.In(language)).ToList(),
                study.Tlx.Select(q => new TlxView(q.Key, q.Label.In(language), q.Low.In(language), q.High.In(language))).ToList(),
                (study.Glossary ?? []).Select(g => new TermView(g.Term.In(language), g.Text.In(language))).ToList()));
        });

        app.MapPost("/api/study/sessions/{id}/consent", (string id, StudyConsentRequest body, StudyStore store) => Done(store.Consent(id, body.Agreed)));

        app.MapPost("/api/study/sessions/{id}/answers", (string id, StudyAnswerRequest body, StudyStore store) =>
            Done(store.Answer(id, body.TrialIndex, body.Decision, body.Confidence, body.RtMs)));

        app.MapPost("/api/study/sessions/{id}/questionnaires", (string id, StudyQuestionnaireRequest body, StudyStore store) =>
            Done(store.Questionnaires(id, body.Sus, body.Tlx)));

        app.MapDelete("/api/study/sessions/{id}", (string id, StudyStore store) =>
            store.Delete(id) ? Results.NoContent() : Refused(new("unknown-session", "Unknown or deleted session.")));

        app.MapGet("/api/study/export.csv", (StudyDefinition study, StudyStore store, TimeProvider time) =>
        {
            var csv = StudyCsv.Write(study, store.Sessions, AppVersion);
            var name = $"{study.StudyId}-{time.GetUtcNow():yyyyMMdd-HHmm}.csv";
            return Results.File(System.Text.Encoding.UTF8.GetBytes(csv), "text/csv", name);
        });
    }
}
