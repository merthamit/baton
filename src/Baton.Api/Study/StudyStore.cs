using System.Text.Json;
using System.Text.Json.Serialization;

namespace Baton.Api.Study;

public enum StudyStatus
{
    InProgress,
    Completed,
    Withdrawn,
}

/// <summary>
/// A participant's answer: decision, confidence 1–5, decision time measured by the screen, the server's stamp, worry about
/// the patient 0–10, and the first decision pressed with its time (it differs when they changed their mind).
/// </summary>
/// <param name="InfoOpens">How often "What is NEWS2?" was opened before the decision; null in sessions from before it was kept.</param>
/// <param name="InfoMs">How long it was open before the decision. It is part of the decision time, never taken off it.</param>
/// <param name="ChangedFrom">The decision given on the screen, when the researcher changed it afterwards at the person's wish.</param>
/// <param name="ChangedAt">When the researcher last changed this answer.</param>
public sealed record StudyAnswer(
    StudyDecision Decision, int Confidence, int RtMs, DateTimeOffset AnsweredAt, int Worry, StudyDecision FirstDecision, int FirstRtMs,
    int? InfoOpens = null, int? InfoMs = null, StudyDecision? ChangedFrom = null, DateTimeOffset? ChangedAt = null);

/// <summary>A person wants another answer to a case they gave: the decision, how worried, how sure.</summary>
public sealed record StudyAnswerChange(StudyDecision Decision, int Worry, int Confidence);

/// <summary>Corrections to a session: its code, the answers to the first questions, a note of the researcher.</summary>
public sealed record StudyEditRequest(string? Code, string? Note, StudyProfile? Profile);

/// <summary>Why the store refused something; <see cref="Code"/> is stable for the UI.</summary>
public sealed record StudyRefusal(string Code, string Message);

public sealed record StudyStartResult(StudySession? Session, StudyRefusal? Refusal);

/// <summary>One participant's session. Only the participant code identifies them; no name is ever stored.</summary>
public sealed class StudySession(string id, string code, IReadOnlyList<StudyCondition> conditions, IReadOnlyList<StudyTrial> trials, DateTimeOffset startedAt, string? version = null)
{
    public string Id { get; } = id;

    public string Code { get; set; } = code;

    /// <summary>The code the booklet was drawn from; correcting <see cref="Code"/> later does not change the booklet.</summary>
    public string FirstCode { get; } = code;

    /// <summary>What the researcher wrote down about this session; not part of the data that is analysed.</summary>
    public string? Note { get; set; }

    public IReadOnlyList<StudyCondition> Conditions { get; } = conditions;

    public IReadOnlyList<StudyTrial> Trials { get; private set; } = trials;

    public DateTimeOffset StartedAt { get; } = startedAt;

    /// <summary>The version of the case file the session was started with; null in sessions from before it was kept.</summary>
    public string? Version { get; private set; } = version;

    /// <summary>Gives a session without answers the cases of another version.</summary>
    internal void MoveTo(string version, IReadOnlyList<StudyTrial> trials)
    {
        if (Answers.Count > 0)
        {
            throw new InvalidOperationException("Answers belong to the cases they were given to.");
        }

        (Version, Trials) = (version, trials);
    }

    /// <summary>Six characters that open this session on another device. They come from the id, so nothing more is stored.</summary>
    public string JoinCode { get; } = StudyJoinCode.Of(id);

    public DateTimeOffset? ConsentAt { get; set; }

    public DateTimeOffset? WithdrawnAt { get; set; }

    public StudyProfile? Profile { get; set; }

    public Dictionary<int, StudyAnswer> Answers { get; } = [];

    public int[]? Sus { get; set; }

    public Dictionary<string, int>? Tlx { get; set; }

    public StudyClosing? Closing { get; set; }

    public DateTimeOffset? FinishedAt { get; set; }

    public StudyStatus Status => WithdrawnAt is not null ? StudyStatus.Withdrawn : FinishedAt is not null ? StudyStatus.Completed : StudyStatus.InProgress;

    public string ConditionSet => string.Concat(Conditions.Select(c => c.ToString()));
}

/// <summary>
/// Study sessions, one JSON-lines file each in a folder. Every event is appended and flushed before the call returns, so a
/// restart loses nothing; a new store reads the folder back.
/// </summary>
public sealed partial class StudyStore
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { Converters = { new JsonStringEnumConverter() } };

    private readonly string folder;
    private readonly StudyDefinition study;
    private readonly TimeProvider time;
    private readonly Dictionary<string, StudySession> sessions = new(StringComparer.Ordinal);
    private readonly HashSet<string> deleted = new(StringComparer.Ordinal);
    private readonly HashSet<string> moved = new(StringComparer.Ordinal);
    private readonly Lock gate = new();

    public StudyStore(string folder, StudyDefinition study, TimeProvider time, string? backupFolder = null)
    {
        this.folder = folder;
        this.backupFolder = string.IsNullOrWhiteSpace(backupFolder) ? null : backupFolder;
        this.study = study;
        this.time = time;
        Directory.CreateDirectory(folder);
        if (File.Exists(DeletedPath))
        {
            deleted.UnionWith(File.ReadLines(DeletedPath).Where(l => l.Length > 0));
        }

        foreach (var file in Directory.GetFiles(folder, "*.jsonl"))
        {
            if (deleted.Contains(Path.GetFileNameWithoutExtension(file)))
            {
                TryDelete(file); // another program held it when the participant was deleted
                continue;
            }

            if (Replay(Path.GetFileNameWithoutExtension(file), File.ReadLines(file)) is { } session)
            {
                sessions[session.Id] = session;
            }
        }

        MoveUnanswered();
        AutoBackup();
    }

    /// <summary>
    /// The answer key has been written into the case file, and this process still runs the old one. Nothing more is taken until
    /// Baton is started again, or the answers would belong to the old version and be left out of the results.
    /// </summary>
    public bool Closed { get; private set; }

    /// <returns>False when it was closed already: somebody else is writing the key, or has written it.</returns>
    public bool Close()
    {
        lock (gate)
        {
            return !Closed && (Closed = true);
        }
    }

    /// <summary>The answer key was not written after all.</summary>
    public void Reopen()
    {
        lock (gate)
        {
            Closed = false;
        }
    }

    /// <summary>The participant cannot go on: the case file has changed, or is about to, while they were in the middle of it.</summary>
    public bool IsStopped(StudySession session)
    {
        ArgumentNullException.ThrowIfNull(session);
        return session.Status == StudyStatus.InProgress && (Closed || (!IsCurrent(session) && session.Answers.Count < session.Trials.Count));
    }

    public IReadOnlyList<StudySession> Sessions
    {
        get
        {
            lock (gate)
            {
                return sessions.Values.OrderBy(s => s.StartedAt).ToList();
            }
        }
    }

    /// <summary>
    /// The sessions the results are made of: those started with this version of the case file. After the cases change, older
    /// sessions (a pilot) stay on the list but never mix with the new ones.
    /// </summary>
    public IReadOnlyList<StudySession> Current => Sessions.Where(IsCurrent).ToList();

    public bool IsCurrent(StudySession session) => session?.Version == study.Version;

    public StudySession? Get(string id)
    {
        lock (gate)
        {
            return sessions.GetValueOrDefault(id);
        }
    }

    public StudyStartResult Start(string code, IReadOnlyList<StudyCondition> conditions)
    {
        code = (code ?? string.Empty).Trim();
        if (BadCode(code) is { } bad)
        {
            return new(null, bad);
        }

        if (!Allowed(conditions))
        {
            return new(null, new("bad-conditions", study.OffersAi ? "Choose A+B or A+B+C." : "Choose A+B (this case file has no AI alerts)."));
        }

        lock (gate)
        {
            if (Closed)
            {
                return new(null, RestartNeeded);
            }

            if (sessions.Values.Any(s => string.Equals(s.Code, code, StringComparison.OrdinalIgnoreCase)))
            {
                return new(null, new("code-taken", $"Code {code} is already used. Delete that session first or choose another code."));
            }

            var ordered = conditions.Order().ToList();
            var number = StudyAssignment.ParticipantNumber(code, sessions.Count + 1);
            var trials = StudyAssignment.Assign(study, ordered, code, number);
            var session = new StudySession(NewId(), code, ordered, trials, time.GetUtcNow(), study.Version);
            Append(session.Id, new Event("start", session.StartedAt) { Code = code, Version = study.Version, Conditions = ordered, Trials = [.. trials] });
            sessions[session.Id] = session;
            return new(session, null);
        }
    }

    private static StudyRefusal? BadCode(string code) =>
        code.Length is 0 or > 20 || code.Any(c => !char.IsAsciiLetterOrDigit(c) && c != '-')
            ? new("bad-code", "A participant code is 1–20 letters, digits or dashes (H01).")
            : null;

    private bool Allowed(IReadOnlyList<StudyCondition>? conditions) =>
        conditions is { Count: >= 2 }
        && conditions.Distinct().Count() == conditions.Count
        && conditions.Contains(StudyCondition.A)
        && conditions.Contains(StudyCondition.B)
        && (study.OffersAi || !conditions.Contains(StudyCondition.C))
        && (study.Plan?.Conditions is not { } planned || planned == string.Concat(conditions.Order()));

    /// <summary>
    /// Codes handed out before the case file changed stay good: a session nobody has answered in yet gets the new cases. With
    /// the same code it gets the same booklet, screens and half as before. One with answers is never touched, and opening Baton
    /// changes no file: the move is written with the session's next event.
    /// </summary>
    private void MoveUnanswered()
    {
        var number = 0;
        foreach (var session in sessions.Values.OrderBy(s => s.StartedAt).ToList())
        {
            number++;
            if (IsCurrent(session) || session.Answers.Count > 0 || session.Status != StudyStatus.InProgress || !Allowed(session.Conditions))
            {
                continue;
            }

            var trials = StudyAssignment.Assign(study, [.. session.Conditions], session.FirstCode, StudyAssignment.ParticipantNumber(session.FirstCode, number));
            session.MoveTo(study.Version, trials);
            moved.Add(session.Id);
        }
    }

    public StudyRefusal? Consent(string id, bool agreed)
    {
        lock (gate)
        {
            if (!sessions.TryGetValue(id, out var session))
            {
                return Unknown;
            }

            if (Closed)
            {
                return RestartNeeded;
            }

            if (session.ConsentAt is not null || session.WithdrawnAt is not null)
            {
                return new("consent-given", "Consent was already answered for this session.");
            }

            var now = time.GetUtcNow();
            Append(id, new Event("consent", now) { Agreed = agreed });
            if (agreed)
            {
                session.ConsentAt = now;
            }
            else
            {
                session.WithdrawnAt = now;
            }

            return null;
        }
    }

    public StudyRefusal? Profile(string id, StudyProfile profile)
    {
        lock (gate)
        {
            if (!sessions.TryGetValue(id, out var session))
            {
                return Unknown;
            }

            if (session.WithdrawnAt is not null)
            {
                return new("withdrawn", "This session was withdrawn.");
            }

            if (session.ConsentAt is null)
            {
                return new("not-consented", "Consent comes first.");
            }

            if (session.Profile is not null)
            {
                return new("profile-given", "These questions were already answered.");
            }

            if (StudyForms.Check(profile) is { } bad)
            {
                return bad;
            }

            Append(id, new Event("profile", time.GetUtcNow()) { Profile = profile });
            session.Profile = profile;
            return null;
        }
    }

    public StudyRefusal? Answer(string id, StudyAnswerRequest given)
    {
        ArgumentNullException.ThrowIfNull(given);
        var (trialIndex, decision, confidence, rtMs, worry, firstDecision, firstRtMs, infoOpens, infoMs) = given;
        lock (gate)
        {
            if (!sessions.TryGetValue(id, out var session))
            {
                return Unknown;
            }

            if (session.WithdrawnAt is not null)
            {
                return new("withdrawn", "This session was withdrawn.");
            }

            if (session.ConsentAt is null)
            {
                return new("not-consented", "Consent comes first.");
            }

            if (session.Profile is null)
            {
                return new("no-profile", "The five questions about you come before the cases.");
            }

            if (IsStopped(session))
            {
                return Closed ? RestartNeeded : new("other-version", "The cases have changed since this session began; its answers cannot be mixed with the new ones.");
            }

            if (trialIndex < 0 || trialIndex >= session.Trials.Count)
            {
                return new("unknown-trial", $"There is no case {trialIndex}.");
            }

            if (session.Answers.ContainsKey(trialIndex))
            {
                return new("already-answered", "This case was already answered; answers cannot be changed.");
            }

            if (trialIndex != session.Answers.Count)
            {
                return new("out-of-order", $"Case {session.Answers.Count} comes next.");
            }

            if (!Enum.IsDefined(decision))
            {
                return new("bad-decision", "Unknown decision.");
            }

            if (confidence is < 1 or > 5)
            {
                return new("bad-confidence", "Confidence is 1 to 5.");
            }

            if (rtMs is < 0 or > 3_600_000)
            {
                return new("bad-time", "Decision time must be 0 to 3,600,000 ms.");
            }

            if (worry is not (>= 0 and <= 10))
            {
                return new("bad-worry", "Worry is 0 to 10.");
            }

            if (firstDecision is not { } first || !Enum.IsDefined(first) || firstRtMs is not { } firstMs || firstMs < 0 || firstMs > rtMs)
            {
                return new("bad-first", "The first decision and its time are needed; it cannot come after the last one.");
            }

            if (infoOpens is < 0 or > 10_000 || infoMs is < 0 or > 3_600_000 || infoOpens is null != infoMs is null)
            {
                return new("bad-info", "How often and how long the explanation was open go together, 0 or more.");
            }

            var answer = new StudyAnswer(decision, confidence, rtMs, time.GetUtcNow(), worry.Value, first, firstMs, infoOpens, infoMs);
            Append(id, new Event("answer", answer.AnsweredAt)
            {
                Trial = trialIndex,
                Decision = decision,
                Confidence = confidence,
                RtMs = rtMs,
                Worry = worry,
                FirstDecision = first,
                FirstRtMs = firstMs,
                InfoOpens = infoOpens,
                InfoMs = infoMs,
            });
            session.Answers[trialIndex] = answer;
            return null;
        }
    }

    public StudyRefusal? Questionnaires(string id, IReadOnlyList<int>? sus, IReadOnlyDictionary<string, int>? tlx)
    {
        lock (gate)
        {
            if (!sessions.TryGetValue(id, out var session))
            {
                return Unknown;
            }

            if (session.WithdrawnAt is not null)
            {
                return new("withdrawn", "This session was withdrawn.");
            }

            if (session.Sus is not null)
            {
                return new("finished", "The questionnaires were already saved.");
            }

            if (session.Answers.Count < session.Trials.Count)
            {
                return new("cases-left", "Every case comes before the questionnaires.");
            }

            if (sus is not { Count: 10 } || sus.Any(v => v is < 1 or > 5))
            {
                return new("bad-sus", "SUS needs 10 answers from 1 to 5.");
            }

            if (tlx is null || tlx.Count != StudyDefinition.TlxKeys.Count || StudyDefinition.TlxKeys.Any(k => !tlx.TryGetValue(k, out var v) || v is < 0 or > 100))
            {
                return new("bad-tlx", $"NASA-TLX needs {string.Join(", ", StudyDefinition.TlxKeys)}, each 0 to 100.");
            }

            var now = time.GetUtcNow();
            var tlxCopy = StudyDefinition.TlxKeys.ToDictionary(k => k, k => tlx[k]);
            Append(id, new Event("questionnaires", now) { Sus = [.. sus], Tlx = tlxCopy });
            session.Sus = [.. sus];
            session.Tlx = tlxCopy;
            return null;
        }
    }

    /// <summary>The comparison of the screens: the last step, so it completes the session.</summary>
    public StudyRefusal? Closing(string id, StudyClosing closing)
    {
        lock (gate)
        {
            if (!sessions.TryGetValue(id, out var session))
            {
                return Unknown;
            }

            if (session.WithdrawnAt is not null)
            {
                return new("withdrawn", "This session was withdrawn.");
            }

            if (session.FinishedAt is not null)
            {
                return new("finished", "This session is already finished.");
            }

            if (session.Sus is null)
            {
                return new("questionnaires-left", "The questionnaires come first.");
            }

            if (StudyForms.Check(closing, session.Conditions) is { } bad)
            {
                return bad;
            }

            var now = time.GetUtcNow();
            Append(id, new Event("closing", now) { Closing = closing });
            session.Closing = closing;
            session.FinishedAt = now;
            AutoBackup();
            return null;
        }
    }

    /// <summary>
    /// Corrects what was typed wrong about a person: the code, the first questions, a note. The answers to the cases cannot be
    /// changed. The correction is one more line in the session's file, so what was there before stays readable.
    /// </summary>
    public StudyRefusal? Edit(string id, StudyEditRequest edit)
    {
        ArgumentNullException.ThrowIfNull(edit);
        var code = (edit.Code ?? string.Empty).Trim();
        var note = string.IsNullOrWhiteSpace(edit.Note) ? null : edit.Note.Trim();
        lock (gate)
        {
            if (!sessions.TryGetValue(id, out var session))
            {
                return Unknown;
            }

            if (BadCode(code) is { } bad)
            {
                return bad;
            }

            if (sessions.Values.Any(s => s != session && string.Equals(s.Code, code, StringComparison.OrdinalIgnoreCase)))
            {
                return new("code-taken", $"Code {code} is already used.");
            }

            if (note?.Length > 300)
            {
                return new("bad-note", "A note has at most 300 characters.");
            }

            // Questions the person has not answered are theirs to answer.
            var profile = session.Profile is null ? null : edit.Profile;
            if (profile is not null && StudyForms.Check(profile) is { } badProfile)
            {
                return badProfile;
            }

            Append(id, new Event("edit", time.GetUtcNow()) { Code = code, Note = note, Profile = profile });
            (session.Code, session.Note, session.Profile) = (code, note, profile ?? session.Profile);
            return null;
        }
    }

    /// <summary>
    /// Changes the answer to one case at the person's wish. The times stay those of the screen; the decision given there is
    /// kept as <see cref="StudyAnswer.ChangedFrom"/>, and the change is one more line in the file.
    /// </summary>
    public StudyRefusal? ChangeAnswer(string id, int trialIndex, StudyAnswerChange change)
    {
        ArgumentNullException.ThrowIfNull(change);
        lock (gate)
        {
            if (!sessions.TryGetValue(id, out var session))
            {
                return Unknown;
            }

            if (!session.Answers.TryGetValue(trialIndex, out var before))
            {
                return new("unknown-trial", $"Case {trialIndex} has no answer yet.");
            }

            if (!Enum.IsDefined(change.Decision) || change.Confidence is < 1 or > 5 || change.Worry is < 0 or > 10)
            {
                return new("bad-answer", "A decision, worry 0 to 10 and confidence 1 to 5 are needed.");
            }

            var at = time.GetUtcNow();
            Append(id, new Event("answer-change", at) { Trial = trialIndex, Decision = change.Decision, Worry = change.Worry, Confidence = change.Confidence });
            session.Answers[trialIndex] = Changed(before, change, at);
            return null;
        }
    }

    private static StudyAnswer Changed(StudyAnswer before, StudyAnswerChange change, DateTimeOffset at)
    {
        var given = before.ChangedFrom ?? before.Decision;
        return before with { Decision = change.Decision, Worry = change.Worry, Confidence = change.Confidence, ChangedFrom = change.Decision == given ? null : given, ChangedAt = at };
    }

    /// <summary>Deletes a session and its file (a participant withdrawing their data).</summary>
    public bool Delete(string id)
    {
        lock (gate)
        {
            if (!sessions.ContainsKey(id))
            {
                return false;
            }

            // Remembered first, so that neither an older backup nor a file another program holds open ever brings a deleted
            // participant back. The id is random.
            File.AppendAllText(DeletedPath, id + "\n");
            deleted.Add(id);
            sessions.Remove(id);
            TryDelete(PathOf(id));
            AutoBackup();
            return true;
        }
    }

    /// <summary>A file held by a virus scanner or a sync program goes at the next start instead.</summary>
    private static void TryDelete(string path)
    {
        try
        {
            File.Delete(path);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            // its id is in the list of deleted sessions, so it is never read again
        }
    }

    private static readonly StudyRefusal RestartNeeded = new("restart-needed", "The case file has changed; close Baton and start it again.");

    private static readonly StudyRefusal Unknown = new("unknown-session", "Unknown or deleted session.");

    private string PathOf(string id) => Path.Combine(folder, $"{id}.jsonl");

    private void Append(string id, Event e)
    {
        if (moved.Contains(id))
        {
            Write(id, new Event("version", e.At) { Version = sessions[id].Version, Trials = [.. sessions[id].Trials] });
            moved.Remove(id);
        }

        Write(id, e);
    }

    private void Write(string id, Event e)
    {
        using var stream = new FileStream(PathOf(id), FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.Read);

        // A crash can cut the last line short. The next event starts on its own line, or it would be lost with the cut one.
        var cut = false;
        if (stream.Length > 0)
        {
            stream.Seek(-1, SeekOrigin.End);
            cut = stream.ReadByte() != '\n';
        }

        stream.Seek(0, SeekOrigin.End);
        using var writer = new StreamWriter(stream);
        if (cut)
        {
            writer.WriteLine();
        }

        writer.WriteLine(JsonSerializer.Serialize(e, Json));
        writer.Flush();
        stream.Flush(flushToDisk: true);
    }

    private static StudySession? Replay(string id, IEnumerable<string> lines)
    {
        StudySession? session = null;
        foreach (var line in lines.Where(l => !string.IsNullOrWhiteSpace(l)))
        {
            Event? e;
            try
            {
                e = JsonSerializer.Deserialize<Event>(line, Json);
            }
            catch (JsonException)
            {
                continue; // a line cut by a crash; the events before it stand
            }

            switch (e)
            {
                case { Type: "start", Code: { } code, Conditions: { } conditions, Trials: { } trials }:
                    session = new StudySession(id, code, conditions, trials, e.At, e.Version);
                    break;
                case { Type: "consent" } when session is not null:
                    if (e.Agreed == true)
                    {
                        session.ConsentAt = e.At;
                    }
                    else
                    {
                        session.WithdrawnAt = e.At;
                    }

                    break;
                case { Type: "edit", Code: { } corrected } when session is not null:
                    (session.Code, session.Note, session.Profile) = (corrected, e.Note, e.Profile ?? session.Profile);
                    break;
                case { Type: "profile", Profile: { } profile } when session is not null:
                    session.Profile = profile;
                    break;
                case { Type: "answer", Trial: { } trial, Decision: { } decision, Confidence: { } confidence, RtMs: { } rt, Worry: { } worry, FirstDecision: { } first, FirstRtMs: { } firstRt } when session is not null:
                    session.Answers[trial] = new StudyAnswer(decision, confidence, rt, e.At, worry, first, firstRt, e.InfoOpens, e.InfoMs);
                    break;
                case { Type: "answer-change", Trial: { } changed, Decision: { } to, Worry: { } w, Confidence: { } sure } when session is not null && session.Answers.TryGetValue(changed, out var was):
                    session.Answers[changed] = Changed(was, new(to, w, sure), e.At);
                    break;
                case { Type: "version", Version: { } version, Trials: { } moved } when session is { Answers.Count: 0 }:
                    session.MoveTo(version, moved);
                    break;
                case { Type: "questionnaires", Sus: { } sus, Tlx: { } tlx } when session is not null:
                    session.Sus = sus;
                    session.Tlx = tlx;
                    break;
                case { Type: "closing", Closing: { } closing } when session is not null:
                    session.Closing = closing;
                    session.FinishedAt = e.At;
                    break;
            }
        }

        return session;
    }

    private sealed record Event(string Type, DateTimeOffset At)
    {
        public string? Code { get; init; }

        public string? Note { get; init; }

        public string? Version { get; init; }

        public List<StudyCondition>? Conditions { get; init; }

        public List<StudyTrial>? Trials { get; init; }

        public bool? Agreed { get; init; }

        public StudyProfile? Profile { get; init; }

        public int? Trial { get; init; }

        public StudyDecision? Decision { get; init; }

        public int? Confidence { get; init; }

        public int? RtMs { get; init; }

        public int? Worry { get; init; }

        public StudyDecision? FirstDecision { get; init; }

        public int? FirstRtMs { get; init; }

        public int? InfoOpens { get; init; }

        public int? InfoMs { get; init; }

        public StudyClosing? Closing { get; init; }

        public int[]? Sus { get; init; }

        public Dictionary<string, int>? Tlx { get; init; }
    }
}
