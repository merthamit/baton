namespace Baton.Api.Study;

/// <summary>
/// One kind of screen over every completed session. Right and wrong cues are counted apart: a right cue can help and a
/// wrong one mislead, and one average would hide both. Screen A has no cue.
/// </summary>
public sealed record StudyReportScreen(
    StudyCondition Condition,
    int Answers,
    int Correct,
    int RightCueAnswers,
    int RightCueCorrect,
    int WrongCueAnswers,
    int WrongCueCorrect,
    int WrongCueFollowed,
    double MedianSeconds,
    double MeanWorry,
    double MeanConfidence,
    int MostUseful,
    int Fastest,
    int Preferred);

/// <summary>Correct decisions out of answers on one kind of screen.</summary>
public sealed record StudyTally(StudyCondition Condition, int Answers, int Correct);

/// <summary>
/// Following a cue, counted as it is in studies of advice: a wrong cue followed (the decision it points to was chosen) and a
/// right cue rejected (any other decision). Beside each, the same cases on screen A, where nobody saw the cue: how often that
/// decision was chosen, or not chosen, anyway.
/// </summary>
public sealed record StudyReliance(
    StudyCondition Condition, int Wrong, int WrongFollowed, int WrongOnA, int WrongOnAChosen, int Right, int RightRejected, int RightOnA, int RightOnANotChosen);

/// <summary>
/// Cases that were given out and never answered, over everybody who agreed to take part. They are counted here and nowhere
/// else: never as a wrong decision, never as a rejected cue.
/// </summary>
/// <param name="Unfinished">People who began and have not finished.</param>
public sealed record StudyBlanks(int People, int Unfinished, int Cases, int Answered, int Unanswered, IReadOnlyDictionary<string, int> ByScreen);

/// <summary>One completed participant, by code, in the order they finished: the report's line over participants.</summary>
public sealed record StudyReportPerson(string Participant, DateTimeOffset FinishedAt, IReadOnlyList<StudyTally> Screens);

/// <summary>Cases <paramref name="From"/> to <paramref name="To"/> in the order they were seen (1 is the first), over everyone.</summary>
public sealed record StudyReportStretch(int From, int To, IReadOnlyList<StudyTally> Screens);

/// <summary>
/// What the researcher's report tab shows: counts and averages only, no test and no p-value. Answers of one participant
/// belong together, so the comparison itself is the mixed model in research/analysis.
/// </summary>
public sealed record StudyReport(
    string StudyId,
    string Version,
    int Completed,
    int InProgress,
    int Withdrawn,
    StudyPlan? Plan,
    IReadOnlyList<StudyReportScreen> Screens,
    double? Sus,
    double? Tlx,
    double? ConcernSeemedRight,
    double? AiSeemedRight,
    int Nurses,
    int Students,
    int UsedNews2,
    int UsedAi,
    double? AiTrust,
    IReadOnlyList<StudyReportPerson> People,
    IReadOnlyList<StudyReportStretch> Stretches,
    IReadOnlyList<StudyReliance> Reliance,
    StudyBlanks Blanks,
    bool CanAnalyse,
    bool MadeUp,
    DateTimeOffset? AnswersChangedAt = null)
{
    private const int StretchCount = 6;

    /// <summary>For somebody who only looks: the order of the people stays, their codes and times do not.</summary>
    public StudyReport WithoutCodes() =>
        this with { People = People.Select((p, i) => p with { Participant = (i + 1).ToString(System.Globalization.CultureInfo.InvariantCulture), FinishedAt = default }).ToList() };

    public static StudyReport Of(StudyDefinition study, IReadOnlyList<StudySession> sessions, bool canAnalyse = false, bool madeUp = false)
    {
        ArgumentNullException.ThrowIfNull(study);
        ArgumentNullException.ThrowIfNull(sessions);
        var done = sessions.Where(s => s.Status == StudyStatus.Completed).OrderBy(s => s.FinishedAt).ToList();
        var profiles = done.Select(s => s.Profile).OfType<StudyProfile>().ToList();
        return new(
            study.StudyId,
            study.Version,
            done.Count,
            sessions.Count(s => s.Status == StudyStatus.InProgress && s.ConsentAt is not null), // a prepared code is nobody yet
            sessions.Count(s => s.Status == StudyStatus.Withdrawn),
            study.Plan,
            Enum.GetValues<StudyCondition>().Select(c => Screen(study, done, c)).OfType<StudyReportScreen>().ToList(),
            Mean(done.Where(s => s.Sus is not null).Select(s => (double)StudyCsv.SusScore(s.Sus!))),
            Mean(done.Where(s => s.Tlx is not null).Select(s => s.Tlx!.Values.Average())),
            Mean(done.Select(s => s.Closing?.ConcernRight).OfType<int>().Select(v => (double)v)),
            Mean(done.Select(s => s.Closing?.AiRight).OfType<int>().Select(v => (double)v)),
            profiles.Count(p => p.Role == StudyRole.Nurse),
            profiles.Count(p => p.Role == StudyRole.Student),
            profiles.Count(p => p.News2Used == true),
            profiles.Count(p => p.AiAtWork == true),
            Mean(profiles.Select(p => p.AiTrust).OfType<int>().Select(v => (double)v)),
            done.Select(s => new StudyReportPerson(s.Code, s.FinishedAt!.Value, Tally(study, [s], _ => true))).ToList(),
            StretchesOf(study, done),
            new[] { StudyCondition.B, StudyCondition.C }.Select(c => RelianceOf(study, done, c)).OfType<StudyReliance>().ToList(),
            BlanksOf(sessions),
            canAnalyse,
            madeUp,
            done.SelectMany(s => s.Answers.Values).Max(a => a.ChangedAt));
    }

    private static StudyReliance? RelianceOf(StudyDefinition study, List<StudySession> done, StudyCondition condition)
    {
        var rows = (
            from session in done
            from trial in session.Trials
            where (trial.Condition == condition || trial.Condition == StudyCondition.A) && session.Answers.ContainsKey(trial.Index)
            let c = study.Case(trial.CaseId)
            let cue = condition == StudyCondition.B ? (c?.Concern is { } k ? (k.Correct, k.Suggests) : null) : c?.AiAlert is { } a ? (a.Correct, a.Suggests) : ((bool Correct, StudyDecision Suggests)?)null
            where cue is not null
            select (Shown: trial.Condition == condition, cue.Value.Correct, Chosen: session.Answers[trial.Index].Decision == cue.Value.Suggests)).ToList();
        int Count(bool shown, bool correct, bool? chosen = null) => rows.Count(r => r.Shown == shown && r.Correct == correct && (chosen is null || r.Chosen == chosen));
        return rows.Any(r => r.Shown)
            ? new(condition, Count(true, false), Count(true, false, true), Count(false, false), Count(false, false, true),
                Count(true, true), Count(true, true, false), Count(false, true), Count(false, true, false))
            : null;
    }

    private static StudyBlanks BlanksOf(IReadOnlyList<StudySession> sessions)
    {
        var begun = sessions.Where(s => s.ConsentAt is not null && s.Status != StudyStatus.Withdrawn).ToList();
        var blank = begun.SelectMany(s => s.Trials.Where(t => !s.Answers.ContainsKey(t.Index))).ToList();
        var cases = begun.Sum(s => s.Trials.Count);
        return new(begun.Count, begun.Count(s => s.Status == StudyStatus.InProgress), cases, cases - blank.Count, blank.Count,
            blank.GroupBy(t => t.Condition).OrderBy(g => g.Key).ToDictionary(g => g.Key.ToString(), g => g.Count()));
    }

    private static List<StudyReportStretch> StretchesOf(StudyDefinition study, List<StudySession> done)
    {
        var length = done.Count == 0 ? 0 : done.Max(s => s.Trials.Count);
        var size = Math.Max(1, (int)Math.Ceiling(length / (double)StretchCount));
        return Enumerable.Range(0, (length + size - 1) / size)
            .Select(i => (From: i * size, To: Math.Min(length, (i + 1) * size)))
            .Select(x => new StudyReportStretch(x.From + 1, x.To, Tally(study, done, index => index >= x.From && index < x.To)))
            .ToList();
    }

    private static List<StudyTally> Tally(StudyDefinition study, IEnumerable<StudySession> sessions, Func<int, bool> counted) =>
        sessions
            .SelectMany(s => s.Trials.Where(t => counted(t.Index) && s.Answers.ContainsKey(t.Index) && study.Case(t.CaseId) is not null)
                .Select(t => (t.Condition, IsCorrect: s.Answers[t.Index].Decision == study.Case(t.CaseId)!.ExpertDecision)))
            .GroupBy(x => x.Condition)
            .OrderBy(g => g.Key)
            .Select(g => new StudyTally(g.Key, g.Count(), g.Count(x => x.IsCorrect)))
            .ToList();

    private static StudyReportScreen? Screen(StudyDefinition study, List<StudySession> done, StudyCondition condition)
    {
        var rows = (
            from session in done
            from trial in session.Trials
            where trial.Condition == condition && session.Answers.ContainsKey(trial.Index)
            let shown = study.Case(trial.CaseId)
            where shown is not null
            let answer = session.Answers[trial.Index]
            let cue = condition switch
            {
                StudyCondition.B when shown.Concern is { } k => (k.Correct, k.Suggests),
                StudyCondition.C when shown.AiAlert is { } a => (a.Correct, a.Suggests),
                _ => ((bool Correct, StudyDecision Suggests)?)null,
            }
            select (Answer: answer, IsCorrect: answer.Decision == shown.ExpertDecision, Cue: cue)).ToList();
        if (rows.Count == 0)
        {
            return null;
        }

        var right = rows.Where(r => r.Cue is { Correct: true }).ToList();
        var wrong = rows.Where(r => r.Cue is { Correct: false }).ToList();
        var screen = StudyForms.ScreenOf(condition);
        int First(Func<StudyClosing, IReadOnlyList<StudyScreen>?> ranking) =>
            done.Count(s => s.Closing is { } closing && ranking(closing) is [var best, ..] && best == screen);

        return new(
            condition,
            rows.Count,
            rows.Count(r => r.IsCorrect),
            right.Count,
            right.Count(r => r.IsCorrect),
            wrong.Count,
            wrong.Count(r => r.IsCorrect),
            wrong.Count(r => r.Answer.Decision == r.Cue!.Value.Suggests),
            Math.Round(Median(rows.Select(r => r.Answer.RtMs / 1000.0)), 1),
            Math.Round(rows.Average(r => r.Answer.Worry), 1),
            Math.Round(rows.Average(r => r.Answer.Confidence), 1),
            First(c => c.Useful),
            First(c => c.Fastest),
            First(c => c.Preferred));
    }

    private static double? Mean(IEnumerable<double> values)
    {
        var all = values.ToList();
        return all.Count == 0 ? null : Math.Round(all.Average(), 1);
    }

    private static double Median(IEnumerable<double> values)
    {
        var sorted = values.Order().ToList();
        var middle = sorted.Count / 2;
        return sorted.Count % 2 == 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
    }
}
