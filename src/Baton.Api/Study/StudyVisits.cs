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
}

/// <param name="Account">Empty for the admin; null when a wrong password came with a name nobody has.</param>
/// <param name="Name">The name of the account. A name nobody has is not kept: people also type their password there.</param>
/// <param name="Times">Wrong passwords in a row are one line.</param>
public sealed record StudyVisit(DateTimeOffset At, StudyVisitKind Kind, string? Account, string? Name, string? Detail = null, int Times = 1);

/// <summary>When somebody was last here.</summary>
public sealed record StudyLastVisit(string Account, string Name, DateTimeOffset At);

public sealed record StudyVisitList(IReadOnlyList<StudyLastVisit> Last, IReadOnlyList<StudyVisit> All);

/// <summary>
/// Who of the research team was here and what they took with them, for the admin. Neither addresses nor devices, and nothing
/// about nurses. One file beside the accounts, the newest 1000 lines.
/// </summary>
public sealed class StudyVisits
{
    public const int Most = 1000;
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
                return new(last.Values.OrderByDescending(v => v.At).ToList(), all.AsEnumerable().Reverse().ToList());
            }
        }
    }

    public void Add(StudyVisitKind kind, string? account, string? name, string? detail = null)
    {
        lock (gate)
        {
            var now = time.GetUtcNow();
            var same = kind == StudyVisitKind.WrongPassword
                ? all.FindLastIndex(v => v.Kind == kind && v.Account == account && now - v.At < SameTry)
                : -1;
            var visit = new StudyVisit(now, kind, account, name, detail, same < 0 ? 1 : all[same].Times + 1);
            if (same >= 0)
            {
                all.RemoveAt(same);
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
                return;
            }

            Add(StudyVisitKind.CameBack, account, name);
        }
    }

    private void Remember(StudyVisit visit)
    {
        if (visit is { Account: { } account, Name: { } name } && visit.Kind is not (StudyVisitKind.WrongPassword or StudyVisitKind.Waiting or StudyVisitKind.Registered))
        {
            last[account] = new(account, name, visit.At);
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
