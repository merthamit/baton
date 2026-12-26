using System.Reflection;

namespace Baton.Api.Study;

public sealed record StudyStartRequest(string? Participant, IReadOnlyList<StudyCondition>? Conditions);

public sealed record StudyConsentRequest(bool Agreed);

/// <summary>
/// One case's answer: the decision, how worried about the patient (0–10), how sure (1–5), and the screen's times to the
/// first decision pressed and to the last one. Missing values are refused, never read as 0.
/// </summary>
public sealed record StudyAnswerRequest(
    int TrialIndex, StudyDecision Decision, int Confidence, int RtMs, int? Worry, StudyDecision? FirstDecision, int? FirstRtMs,
    int? InfoOpens = null, int? InfoMs = null);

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

/// <summary>One answered case, for the researcher who corrects it.</summary>
public sealed record StudyAnswerLook(int Index, string CaseId, StudyCondition Condition, StudyDecision Decision, int Worry, int Confidence, StudyDecision? ChangedFrom);

/// <summary>A case as the research team looks at it: the screen without a cue, both cues it can have, and the answer.</summary>
public sealed record CaseLook(CaseView Case, ConcernView? Concern, AiAlertView? AiAlert, StudyDecision Answer, bool Spare);

public sealed record TlxView(string Key, string Label, string Low, string High);

/// <param name="Stopped">The case file has changed under this session, so it takes no more answers.</param>
public sealed record StudySessionView(
    string SessionId,
    StudyStatus Status,
    bool Stopped,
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

public sealed record StudyStartManyRequest(int Count, IReadOnlyList<StudyCondition>? Conditions);

/// <summary>A code made for a nurse who joins from her own device.</summary>
public sealed record StudyMadeCode(string Id, string Participant, string JoinCode);

public sealed record StudyPlaceRequest(string? Place);

/// <param name="Booklet">Which booklet the session answers, from 1.</param>
/// <param name="Begun">The participant has agreed to take part; before that the session is only a prepared code.</param>
/// <param name="Current">Started with this version of the case file. Only these are in the report and the export.</param>
public sealed record StudySessionSummary(
    string Id, string Participant, string JoinCode, string ConditionSet, int Booklet, DateTimeOffset StartedAt, int Answered, int Total, StudyStatus Status,
    bool Begun, bool Current, StudyProfile? Profile, string? Note);

/// <summary>Completed and open sessions of one booklet.</summary>
public sealed record StudyBookletCount(int Booklet, int Completed, int Open);

/// <summary>Over the completed sessions: how many answers the least and the most answered case has on one kind of screen.</summary>
public sealed record StudyBalance(IReadOnlyList<StudyBookletCount> Booklets, int FewestAnswers, int MostAnswers);

/// <param name="CaseCount">All cases of the file; a participant answers <paramref name="CasesEach"/> of them.</param>
/// <param name="Conditions">The set the plan fixes ("ABC"); null when the researcher chooses.</param>
/// <param name="NextCodes">The participant code to give next, for each set of screens.</param>
/// <param name="JoinAddresses">Where other devices on the same network find the study; empty when only this computer can.</param>
/// <param name="Approved">Cases whose answer key comes from experts.</param>
public sealed record StudyOverview(
    string StudyId, string Version, int CaseCount, int CasesEach, bool OffersAi, IReadOnlyList<StudySessionSummary> Sessions,
    string? Conditions, int Target, IReadOnlyDictionary<string, string> NextCodes, StudyBalance Balance, int Approved, bool MadeUp,
    DateTimeOffset? BackedUpAt, IReadOnlyList<string> JoinAddresses, StudyLost? Lost, bool Online,
    bool Closed, StudyVisitor Role, int Waiting, string Name);

/// <summary>Study mode (WP2) endpoints under /api/study.</summary>
public static class StudyEndpoints
{
    private static readonly HashSet<string> Conflicts =
        ["name-taken", "has-password", "too-many", "waiting", "restart-needed", "other-version", "data-exists", "no-case-file", "nothing-agreed", "analysis-off", "too-few", "code-taken", "not-consented", "no-profile", "profile-given", "already-answered", "out-of-order", "finished", "cases-left", "questionnaires-left", "consent-given", "withdrawn"];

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

    /// <summary>A missing address is the in-process test server.</summary>
    public static bool IsThisComputer(System.Net.IPAddress? remote, System.Net.IPAddress? local) =>
        remote is null || System.Net.IPAddress.IsLoopback(remote) || remote.Equals(local);

    /// <summary>The answer key is fixed once somebody has answered a case of this version.</summary>
    private static bool Locked(StudyStore store) => store.Current.Any(s => s.Answers.Count > 0);

    private static int BookletOf(StudyDefinition study, StudySession session)
    {
        var at = study.Cases.ToList().FindIndex(c => c.Id == session.Trials[0].CaseId);
        return at < 0 ? 0 : (at / study.CasesEach) + 1;
    }

    internal static StudyBalance BalanceOf(StudyDefinition study, IReadOnlyList<StudySession> sessions)
    {
        var byBooklet = sessions.Where(s => s.Status != StudyStatus.Withdrawn).ToLookup(s => BookletOf(study, s));
        var done = sessions.Where(s => s.Status == StudyStatus.Completed).ToList();
        var shown = done.SelectMany(s => s.Trials.Select(t => (t.CaseId, t.Condition))).GroupBy(x => x).ToDictionary(g => g.Key, g => g.Count());
        var screens = done.SelectMany(s => s.Conditions).Distinct().ToList();
        var counts = study.Cases.SelectMany(c => screens.Select(k => shown.GetValueOrDefault((c.Id, k)))).DefaultIfEmpty().ToList();
        return new(
            Enumerable.Range(1, study.Booklets).Select(b => new StudyBookletCount(
                b, byBooklet[b].Count(s => s.Status == StudyStatus.Completed), byBooklet[b].Count(s => s.Status == StudyStatus.InProgress))).ToList(),
            counts.Min(),
            counts.Max());
    }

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

        // Everything that shows or changes other people's data is behind the door: this computer, or the password on the web. A
        // participant's own device reaches its own session, whose id nobody else knows, and the page that asks for a join code.
        var door = app.Services.GetRequiredService<StudyDoor>();
        RouteGroupBuilder Behind(StudyVisitor least) => app.MapGroup("/api/study").AddEndpointFilter(async (context, next) =>
        {
            var who = door.Who(context.HttpContext);
            return who >= least ? await next(context)
                : who > StudyVisitor.Nobody ? Results.Problem("Your role does not allow this.", statusCode: StatusCodes.Status403Forbidden, title: "Study step refused", type: "urn:baton:study:not-your-role")
                : door.Online || (door.Closed && IsThisComputer(context.HttpContext.Connection.RemoteIpAddress, context.HttpContext.Connection.LocalIpAddress))
                    ? Results.Problem("Sign in first.", statusCode: StatusCodes.Status401Unauthorized, title: "Study step refused",
                        type: $"urn:baton:study:{(door.Online ? "sign-in" : door.NeedsPassword ? "choose-password" : "desk-sign-in")}")
                : Results.Problem("The researcher's screen opens only on the computer that runs Baton.", statusCode: StatusCodes.Status403Forbidden, title: "Study step refused", type: "urn:baton:study:local-only");
        });
        var here = Behind(StudyVisitor.Researcher);
        var seen = Behind(StudyVisitor.Viewer);
        var admin = Behind(StudyVisitor.Admin);

        seen.MapGet("", (HttpRequest request, StudyAccounts accounts, StudyDefinition study, StudyStore store, StudyAnalyst analyst, Microsoft.AspNetCore.Hosting.Server.IServer server) =>
        {
            var who = door.Who(request.HttpContext);
            var viewer = who == StudyVisitor.Viewer;
            door.Seen(request.HttpContext);
            return Results.Ok(new StudyOverview(
                study.StudyId,
                study.Version,
                study.Cases.Count,
                study.CasesEach,
                study.OffersAi,
                viewer ? [] : store.Sessions.Select(s => new StudySessionSummary(
                    s.Id, s.Code, s.JoinCode, s.ConditionSet, BookletOf(study, s), s.StartedAt, s.Answers.Count, s.Trials.Count, s.Status, s.ConsentAt is not null, store.IsCurrent(s), s.Profile, s.Note)).ToList(),
                study.Plan?.Conditions,
                study.Plan?.Participants ?? 0,
                new Dictionary<string, string> { ["ab"] = store.NextCode(2), ["abc"] = store.NextCode(3) },
                BalanceOf(study, store.Current),
                study.Cases.Count(c => c.Experts is not null),
                analyst.MadeUp,
                store.BackedUpAt,
                door.Online ? [StudyNetwork.OnlineAddress(request.Host)] : StudyNetwork.Addresses(server),
                viewer ? null : store.Lost,
                door.Online,
                door.Closed,
                who,
                who == StudyVisitor.Admin ? accounts.All.Count(a => a.Role == MemberRole.Waiting) : 0,
                door.Closed ? door.NameOf(request.HttpContext) : string.Empty));
        });

        app.MapPost("/api/study/sign-in", async (StudySignInRequest body, HttpContext context, CancellationToken cancel) =>
            !door.Closed ? Results.NotFound() : await door.SignIn(body.Name, body.Password, context, cancel) switch
            {
                StudySignIn.Done => Results.NoContent(),
                StudySignIn.Waiting => Refused(new("waiting", "The admin has not given this account a role yet.")),
                _ => Results.Problem("Wrong name or password.", statusCode: StatusCodes.Status401Unauthorized, title: "Study step refused", type: "urn:baton:study:wrong-password"),
            });

        app.MapPost("/api/study/password", async (StudySignInRequest body, HttpContext context, CancellationToken cancel) =>
        {
            if (!door.NeedsPassword || !IsThisComputer(context.Connection.RemoteIpAddress, context.Connection.LocalIpAddress))
            {
                return Refused(new("has-password", "There is a password already."));
            }

            var refusal = await door.Choose(body.Password, cancel);
            return refusal is null && await door.SignIn(null, body.Password, context, cancel) == StudySignIn.Done ? Results.NoContent() : Refused(refusal!);
        });

        app.MapPost("/api/study/register", async (StudySignInRequest body, CancellationToken cancel) =>
            door.Online ? Done(await door.Register(body.Name, body.Password, cancel)) : Results.NotFound());

        // Everybody inside, for themselves.
        seen.MapPost("/me/password", async (StudyNewPasswordRequest body, HttpContext context, CancellationToken cancel) =>
            door.Closed ? Done(await door.ChangePassword(body, context, cancel)) : Results.NotFound());

        seen.MapPost("/me/name", (StudySignInRequest body, HttpContext context) =>
            door.Closed ? Done(door.Rename(body.Name, context)) : Results.NotFound());

        seen.MapPost("/me/place", (StudyPlaceRequest body, HttpContext context) =>
        {
            if (body.Place is not { } place || !StudyVisits.Places.Contains(place))
            {
                return Refused(new("bad-place", "No such part of the screen."));
            }

            door.Went(context, place);
            return Results.NoContent();
        });

        seen.MapPost("/me/attention", (StudyAttentionRequest body, HttpContext context, StudyAttention attention) =>
        {
            if (body.Place is not { } place || !StudyVisits.Places.Contains(place))
            {
                return Refused(new("bad-place", "No such part of the screen."));
            }

            if (door.AccountOf(context) is { } account)
            {
                attention.Add(account, place, body.Seconds, body.Rested ?? []);
            }

            return Results.NoContent();
        });

        admin.MapGet("/members", (StudyAccounts accounts) => Results.Ok(accounts.All));

        admin.MapGet("/visits", (StudyVisits visits, StudyAttention attention) =>
        {
            var list = visits.List;
            return Results.Ok(new { list.Last, list.All, Attention = attention.All });
        });

        admin.MapPost("/members/{id}", (string id, MemberRoleRequest body, StudyAccounts accounts) =>
            accounts.Give(id, body.Role) ? Results.NoContent() : Refused(new("unknown-session", "No such account.")));

        admin.MapDelete("/members/{id}", (string id, StudyAccounts accounts) =>
            accounts.Remove(id) ? Results.NoContent() : Refused(new("unknown-session", "No such account.")));

        app.MapPost("/api/study/sign-out", (HttpContext context) =>
        {
            door.SignOut(context);
            return Results.NoContent();
        });

        app.MapGet("/api/study/join/{code}", async (string code, StudyStore store, CancellationToken cancel) =>
        {
            if (store.Join(code) is { } session)
            {
                return Results.Ok(new { sessionId = session.Id });
            }

            await door.WrongCode(cancel); // slow for a guesser, unnoticed after a typing mistake
            return Refused(new("unknown-session", "No session has this code."));
        });

        here.MapPost("/sessions/many", (StudyStartManyRequest body, StudyStore store) =>
        {
            var (opened, refusal) = store.StartMany(body.Count, body.Conditions ?? []);
            return refusal is null ? Results.Ok(new { opened = opened.Count, codes = opened.Select(s => new StudyMadeCode(s.Id, s.Code, s.JoinCode)).ToList() }) : Refused(refusal);
        });

        here.MapGet("/backup.zip", (HttpContext context, StudyDefinition study, StudyStore store, TimeProvider time) =>
        {
            door.Took(context, StudyVisitKind.DownloadedBackup);
            return Results.File(store.Backup(), "application/zip", $"{study.StudyId}-yedek-{time.GetLocalNow():yyyyMMdd-HHmm}.zip");
        });

        here.MapPost("/backup", async (HttpRequest request, StudyStore store, CancellationToken cancel) =>
        {
            using var file = new MemoryStream();
            await request.Body.CopyToAsync(file, cancel);
            file.Position = 0;
            var result = store.Restore(file);
            return result.Restore is { } done ? Results.Ok(done) : Refused(result.Refusal!);
        }).Accepts<byte[]>("application/zip");

        here.MapGet("/cases/{id}", (string id, string? lang, StudyDefinition study) =>
        {
            var spare = study.Spares?.FirstOrDefault(c => c.Id == id);
            return (study.Case(id) ?? spare) is { } c
                ? Results.Ok(new CaseLook(View(c, StudyCondition.A, lang), View(c, StudyCondition.B, lang).Concern, View(c, StudyCondition.C, lang).AiAlert, c.ExpertDecision, spare is not null))
                : Results.NotFound();
        });

        here.MapGet("/experts", (StudyExperts experts, StudyStore store) => Results.Ok(experts.Summary(Locked(store))));

        here.MapGet("/experts/form.html", (int? expert, int? experts, StudyDefinition study) =>
        {
            var of = experts ?? StudyExperts.Needed;
            if (of < StudyExperts.Needed || of > 30 || expert < 1 || expert > of)
            {
                return Refused(new("bad-expert", $"The cases can be split among {StudyExperts.Needed} to 30 experts."));
            }

            var name = expert is { } n ? $"uzman-formu-U{n}.html" : "uzman-formu.html";
            return Results.File(System.Text.Encoding.UTF8.GetBytes(StudyExpertForm.Write(study, expert, of)), "text/html; charset=utf-8", name);
        });

        here.MapPost("/experts", (StudyExpertFile body, StudyExperts experts, StudyStore store) =>
        {
            var refusal = experts.Add(body);
            store.KeepCopy();
            return Done(refusal);
        });

        here.MapDelete("/experts/{expert}", (string expert, StudyExperts experts, StudyStore store) =>
        {
            if (!experts.Remove(expert))
            {
                return Refused(new("unknown-session", "No answers from this expert."));
            }

            store.KeepCopy();
            return Results.NoContent();
        });

        here.MapPost("/experts/apply", (StudyExperts experts, StudyStore store, IHostApplicationLifetime life) =>
        {
            // Closed before looking whether anybody has answered: an answer that came in between would belong to the old key.
            if (!store.Close())
            {
                return Refused(new("restart-needed", "The answers are already in the file; start Baton again."));
            }

            StudyExpertApplied? applied = null;
            try
            {
                (applied, var refusal) = experts.Apply(Locked(store));
                if (applied is not null && door.Online)
                {
                    // Nobody can close a window on the web: Baton stops by itself and the container starts it with the new file.
                    _ = Task.Delay(TimeSpan.FromSeconds(1), CancellationToken.None).ContinueWith(_ => life.StopApplication(), TaskScheduler.Default);
                }

                return applied is not null ? Results.Ok(applied) : Refused(refusal!);
            }
            finally
            {
                if (applied is null)
                {
                    store.Reopen();
                }
            }
        });

        here.MapPost("/sessions", (StudyStartRequest body, StudyStore store) =>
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
                store.IsStopped(s),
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

        seen.MapGet("/report", (HttpContext context, StudyDefinition study, StudyStore store, StudyAnalyst analyst) =>
        {
            var report = StudyReport.Of(study, store.Current, analyst.Available, analyst.MadeUp);
            return Results.Ok(door.Who(context) == StudyVisitor.Viewer ? report.WithoutCodes() : report);
        });

        seen.MapPost("/analysis", async (StudyDefinition study, StudyStore store, StudyAnalyst analyst, CancellationToken cancel) =>
        {
            var result = await analyst.Run(study, store.Current, cancel);
            return result.Analysis is { } analysis ? Results.Ok(analysis) : Refused(result.Refusal!);
        });

        seen.MapGet("/analysis/progress", (StudyAnalyst analyst) => Results.Ok(analyst.Progress));

        seen.MapGet("/analysis/tables.zip", (HttpContext context, StudyDefinition study, StudyAnalyst analyst) =>
        {
            if (analyst.Tables is not { } tables)
            {
                return Refused(new("unknown-session", "Run the analysis first."));
            }

            door.Took(context, StudyVisitKind.DownloadedAnalysis);
            return Results.File(tables, "application/zip", $"{study.StudyId}-analiz.zip");
        });

        here.MapGet("/export.csv", (HttpContext context, StudyDefinition study, StudyStore store, StudyAnalyst analyst, TimeProvider time) =>
        {
            var csv = StudyCsv.Write(study, store.Current, analyst.ExportVersion);
            var name = $"{study.StudyId}-{time.GetUtcNow():yyyyMMdd-HHmm}.csv";
            door.Took(context, StudyVisitKind.DownloadedCsv);
            return Results.File(System.Text.Encoding.UTF8.GetBytes(csv), "text/csv", name);
        });

        here.MapGet("/sessions/{id}/export.csv", (string id, HttpContext context, StudyDefinition study, StudyStore store, StudyAnalyst analyst) =>
        {
            if (store.Get(id) is not { } session || !store.IsCurrent(session))
            {
                return Refused(new("unknown-session", "No such session in this version of the cases."));
            }

            door.Took(context, StudyVisitKind.DownloadedCsv, session.Code);
            return Results.File(System.Text.Encoding.UTF8.GetBytes(StudyCsv.Write(study, [session], analyst.ExportVersion)), "text/csv", $"{study.StudyId}-{session.Code}.csv");
        });

        here.MapPost("/sessions/{id}/edit", (string id, StudyEditRequest body, StudyStore store) => Done(store.Edit(id, body)));

        here.MapGet("/sessions/{id}/answers", (string id, StudyStore store) => store.Get(id) is { } s
            ? Results.Ok(s.Trials.Where(t => s.Answers.ContainsKey(t.Index)).Select(t => s.Answers[t.Index] is var a
                ? new StudyAnswerLook(t.Index, t.CaseId, t.Condition, a.Decision, a.Worry, a.Confidence, a.ChangedFrom) : null).ToList())
            : Results.NotFound());

        here.MapPost("/sessions/{id}/answers/{index:int}", (string id, int index, StudyAnswerChange body, StudyStore store) => Done(store.ChangeAnswer(id, index, body)));
    }
}
