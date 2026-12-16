using System.Text.Json;
using System.Text.Json.Serialization;

namespace Baton.Api.Study;

public enum StudyVisitKind
{
    SignedIn,

    /// <summary>Still signed in, and back after a pause: a sign-in lasts 12 hours, so it alone does not tell who was here.</summary>
    CameBack,
    Registered,

    /// <summary>The right password, but the admin has not given a role yet.</summary>
    Waiting,
    WrongPassword,

    /// <summary>The answers of everybody (no detail) or of one participant (the code).</summary>
    DownloadedCsv,
    DownloadedBackup,
    DownloadedAnalysis,
    ChangedPassword,

    /// <summary>The detail is the name of before.</summary>
    ChangedName,

    /// <summary>Signed out with the button. Closing the page says nothing, so a visit can also just stop.</summary>
    SignedOut,

    /// <summary>Opened a part of the researcher's screen; the detail is which one of <see cref="StudyVisits.Places"/>.</summary>
    Opened,
}

/// <param name="Account">Empty for the admin; null when a wrong password came with a name nobody has.</param>
/// <param name="Name">The name of the account. A name nobody has is not kept: people also type their password there.</param>
/// <param name="Times">Wrong passwords in a row are one line.</param>
/// <param name="Until">For a sign-in or a coming back: the last moment of that stay the open page was seen.</param>
public sealed record StudyVisit(DateTimeOffset At, StudyVisitKind Kind, string? Account, string? Name, string? Detail = null, int Times = 1, DateTimeOffset? Until = null);

/// <summary>When somebody was last here, and how many minutes all their stays in the list add up to.</summary>
public sealed record StudyLastVisit(string Account, string Name, DateTimeOffset At, int Minutes = 0);

public sealed record StudyVisitList(IReadOnlyList<StudyLastVisit> Last, IReadOnlyList<StudyVisit> All);

/// <summary>
/// Who of the research team was here and what they took with them, for the admin. Neither addresses nor devices, and nothing
/// about nurses. One file beside the accounts, the newest 1000 lines.
/// </summary>
public sealed class StudyVisits
{
    public const int Most = 1000;

    /// <summary>The parts of the researcher's screen, and the two guides beside it.</summary>
    public static readonly IReadOnlySet<string> Places = new HashSet<string>(StringComparer.Ordinal) { "about", "people", "experts", "report", "members", "visits", "profile", "guide", "nurse-guide" };

    private static readonly TimeSpan Pause = TimeSpan.FromMinutes(30);
    private static readonly TimeSpan SameTry = TimeSpan.FromHours(1);
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { Converters = { new JsonStringEnumConverter() } };

    private readonly string path;
    private readonly TimeProvider time;
    private readonly ILogger<StudyVisits> log;
    private readonly Lock gate = new();
    private readonly List<StudyVisit> all;
    private readonly Dictionary<string, StudyLastVisit> last = [];

    public StudyVisits(string path, TimeProvider time, ILogger<StudyVisits> log)
    {
        this.path = path;
        this.time = time;
        this.log = log;
        all = Read();
        foreach (var visit in all)
        {
            Remember(visit);
        }
    }

    /// <summary>The newest first.</summary>
    public StudyVisitList List
    {
        get
        {
            lock (gate)
            {
                return new(last.Values.OrderByDescending(v => v.At).Select(v => v with { Minutes = MinutesOf(v.Account) }).ToList(), all.AsEnumerable().Reverse().ToList());
            }
        }
    }

    public void Add(StudyVisitKind kind, string? account, string? name, string? detail = null)
    {
        lock (gate)
        {
            var now = time.GetUtcNow();
            // Trying again and again is one line, so that it cannot push the real history out of the list.
            var same = kind is StudyVisitKind.WrongPassword or StudyVisitKind.Waiting
                ? all.FindLastIndex(v => v.Kind == kind && v.Account == account && now - v.At < SameTry)
                : -1;
            var visit = new StudyVisit(now, kind, account, name, detail, same < 0 ? 1 : all[same].Times + 1);
            if (same >= 0)
            {
                all.RemoveAt(same);
            }

            if (kind is not (StudyVisitKind.SignedIn or StudyVisitKind.CameBack) && account is not null)
            {
                Stretch(account, now);
            }

            all.Add(visit);
            all.RemoveRange(0, Math.Max(0, all.Count - Most));
            Remember(visit);
            Save();
        }
    }

    /// <summary>The open page asks for news every few seconds; only the first time after a pause is written down.</summary>
    public void Seen(string account, string name)
    {
        lock (gate)
        {
            var now = time.GetUtcNow();
            if (last.TryGetValue(account, out var before) && now - before.At < Pause)
            {
                last[account] = new(account, name, now);
                if (Stretch(account, now))
                {
                    Save(); // about once a minute, so that a restart keeps how long the stay was
                }

                return;
            }

            Add(StudyVisitKind.CameBack, account, name);
        }
    }

    /// <summary>A part of the screen was opened. The same part twice in a row is one line.</summary>
    public void Went(string account, string name, string place)
    {
        lock (gate)
        {
            Seen(account, name);
            var before = all.FindLast(v => v.Account == account);
            if (before is not { Kind: StudyVisitKind.Opened } || before.Detail != place)
            {
                Add(StudyVisitKind.Opened, account, name, place);
            }
        }
    }

    /// <summary>Signed out: the stay ends now.</summary>
    public void Left(string account, string name) => Add(StudyVisitKind.SignedOut, account, name);

    /// <summary>The stay of this account goes on until now; true when that passes into a new minute.</summary>
    private bool Stretch(string account, DateTimeOffset now)
    {
        var i = all.FindLastIndex(v => v.Account == account && v.Kind is StudyVisitKind.SignedIn or StudyVisitKind.CameBack);
        if (i < 0 || now <= (all[i].Until ?? all[i].At))
        {
            return false;
        }

        var stay = all[i];
        var minute = (int)((stay.Until ?? stay.At) - stay.At).TotalMinutes;
        all[i] = stay with { Until = now };
        return (int)(now - stay.At).TotalMinutes != minute;
    }

    private int MinutesOf(string account) =>
        (int)all.Where(v => v.Account == account && v.Kind is StudyVisitKind.SignedIn or StudyVisitKind.CameBack)
            .Sum(v => ((v.Until ?? v.At) - v.At).TotalMinutes);

    private void Remember(StudyVisit visit)
    {
        if (visit is { Account: { } account, Name: { } name } && visit.Kind is not (StudyVisitKind.WrongPassword or StudyVisitKind.Waiting or StudyVisitKind.Registered))
        {
            var at = visit.Until is { } until && until > visit.At ? until : visit.At;
            last[account] = new(account, name, last.TryGetValue(account, out var before) && before.At > at ? before.At : at);
        }
    }

    private List<StudyVisit> Read()
    {
        try
        {
            return File.Exists(path) ? JsonSerializer.Deserialize<List<StudyVisit>>(File.ReadAllText(path), Json) ?? [] : [];
        }
        catch (Exception e) when (e is JsonException or IOException or UnauthorizedAccessException)
        {
            log.LogWarning(e, "The list of visits could not be read; a new one begins.");
            return [];
        }
    }

    // Nobody is kept out because this list could not be written; the next visit writes it again.
    private void Save()
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path)!);
            File.WriteAllText(path + ".part", JsonSerializer.Serialize(all, Json));
            File.Move(path + ".part", path, overwrite: true);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            log.LogWarning(e, "The list of visits could not be written.");
        }
    }
}
