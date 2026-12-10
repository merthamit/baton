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
public sealed record StudyAnswer(
    StudyDecision Decision, int Confidence, int RtMs, DateTimeOffset AnsweredAt, int Worry, StudyDecision FirstDecision, int FirstRtMs);

/// <summary>Why the store refused something; <see cref="Code"/> is stable for the UI.</summary>
public sealed record StudyRefusal(string Code, string Message);

public sealed record StudyStartResult(StudySession? Session, StudyRefusal? Refusal);

/// <summary>One participant's session. Only the participant code identifies them; no name is ever stored.</summary>
public sealed class StudySession(string id, string code, IReadOnlyList<StudyCondition> conditions, IReadOnlyList<StudyTrial> trials, DateTimeOffset startedAt)
{
    public string Id { get; } = id;

    public string Code { get; } = code;

    public IReadOnlyList<StudyCondition> Conditions { get; } = conditions;

    public IReadOnlyList<StudyTrial> Trials { get; } = trials;

    public DateTimeOffset StartedAt { get; } = startedAt;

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
public sealed class StudyStore
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { Converters = { new JsonStringEnumConverter() } };

    private readonly string folder;
    private readonly StudyDefinition study;
    private readonly TimeProvider time;
    private readonly Dictionary<string, StudySession> sessions = new(StringComparer.Ordinal);
    private readonly Lock gate = new();

    public StudyStore(string folder, StudyDefinition study, TimeProvider time)
    {
        this.folder = folder;
        this.study = study;
        this.time = time;
        Directory.CreateDirectory(folder);
        foreach (var file in Directory.GetFiles(folder, "*.jsonl"))
        {
            if (Replay(file) is { } session)
            {
                sessions[session.Id] = session;
            }
        }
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
        if (code.Length is 0 or > 20 || code.Any(c => !char.IsAsciiLetterOrDigit(c) && c != '-'))
        {
            return new(null, new("bad-code", "A participant code is 1–20 letters, digits or dashes (H01)."));
        }

        var valid = conditions is { Count: >= 2 }
            && conditions.Distinct().Count() == conditions.Count
            && conditions.Contains(StudyCondition.A)
            && conditions.Contains(StudyCondition.B)
            && (study.OffersAi || !conditions.Contains(StudyCondition.C));
        if (!valid)
        {
            return new(null, new("bad-conditions", study.OffersAi ? "Choose A+B or A+B+C." : "Choose A+B (this case file has no AI alerts)."));
        }

        lock (gate)
        {
            if (sessions.Values.Any(s => string.Equals(s.Code, code, StringComparison.OrdinalIgnoreCase)))
            {
                return new(null, new("code-taken", $"Code {code} is already used. Delete that session first or choose another code."));
            }

            var ordered = conditions.Order().ToList();
            var number = StudyAssignment.ParticipantNumber(code, sessions.Count + 1);
            var trials = StudyAssignment.Assign(study, ordered, code, number);
            var session = new StudySession(Guid.NewGuid().ToString("N"), code, ordered, trials, time.GetUtcNow());
            Append(session.Id, new Event("start", session.StartedAt) { Code = code, Conditions = ordered, Trials = [.. trials] });
            sessions[session.Id] = session;
            return new(session, null);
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
        var (trialIndex, decision, confidence, rtMs, worry, firstDecision, firstRtMs) = given;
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

            var answer = new StudyAnswer(decision, confidence, rtMs, time.GetUtcNow(), worry.Value, first, firstMs);
            Append(id, new Event("answer", answer.AnsweredAt)
            {
                Trial = trialIndex,
                Decision = decision,
                Confidence = confidence,
                RtMs = rtMs,
                Worry = worry,
                FirstDecision = first,
                FirstRtMs = firstMs,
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
            return null;
        }
    }

    /// <summary>Deletes a session and its file (a participant withdrawing their data).</summary>
    public bool Delete(string id)
    {
        lock (gate)
        {
            if (!sessions.Remove(id))
            {
                return false;
            }

            File.Delete(PathOf(id));
            return true;
        }
    }

    private static readonly StudyRefusal Unknown = new("unknown-session", "Unknown or deleted session.");

    private string PathOf(string id) => Path.Combine(folder, $"{id}.jsonl");

    private void Append(string id, Event e)
    {
        using var stream = new FileStream(PathOf(id), FileMode.Append, FileAccess.Write, FileShare.Read);
        using var writer = new StreamWriter(stream);
        writer.WriteLine(JsonSerializer.Serialize(e, Json));
        writer.Flush();
        stream.Flush(flushToDisk: true);
    }

    private static StudySession? Replay(string file)
    {
        var id = Path.GetFileNameWithoutExtension(file);
        StudySession? session = null;
        foreach (var line in File.ReadLines(file).Where(l => !string.IsNullOrWhiteSpace(l)))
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
                    session = new StudySession(id, code, conditions, trials, e.At);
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
                case { Type: "profile", Profile: { } profile } when session is not null:
                    session.Profile = profile;
                    break;
                case { Type: "answer", Trial: { } trial, Decision: { } decision, Confidence: { } confidence, RtMs: { } rt, Worry: { } worry, FirstDecision: { } first, FirstRtMs: { } firstRt } when session is not null:
                    session.Answers[trial] = new StudyAnswer(decision, confidence, rt, e.At, worry, first, firstRt);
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

        public StudyClosing? Closing { get; init; }

        public int[]? Sus { get; init; }

        public Dictionary<string, int>? Tlx { get; init; }
    }
}
