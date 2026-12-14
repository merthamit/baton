using System.IO.Compression;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Baton.Api.Study;

/// <summary>What a restore did. A conflict is a session whose participant code another session already has here.</summary>
public sealed record StudyRestore(int Added, int Updated, int Unchanged, int Deleted, IReadOnlyList<string> Conflicts);

public sealed record StudyRestoreResult(StudyRestore? Restore, StudyRefusal? Refusal);

// Backups, the next participant code and the code for another device: everything about the sessions as a set.
public sealed partial class StudyStore
{
    private const string ManifestName = "baton.json";
    private const long MaxEntryBytes = 5_000_000;
    private const int MaxEntries = 5_000;

    private readonly string? backupFolder;

    private sealed record Manifest(string StudyId, string Version, DateTimeOffset At, int Sessions);

    [GeneratedRegex("^sessions/([0-9a-f]{32})[.]jsonl$")]
    private static partial Regex EntryName();

    private string DeletedPath => Path.Combine(folder, "deleted.txt");

    /// <summary>When the automatic copy was last written; null without one.</summary>
    public DateTimeOffset? BackedUpAt { get; private set; }

    /// <summary>The session behind a typed join code, or null.</summary>
    public StudySession? Join(string? typed)
    {
        var code = StudyJoinCode.Clean(typed);
        lock (gate)
        {
            return sessions.Values.FirstOrDefault(s => s.JoinCode == code);
        }
    }

    /// <summary>
    /// The code to give next. Each booklet, screen rotation and half should end up with the same number of people, so it goes
    /// to the combination with the fewest; one left empty by somebody who withdrew is filled first.
    /// </summary>
    public string NextCode(int screens)
    {
        lock (gate)
        {
            return NextCodeLocked(screens);
        }
    }

    /// <summary>Opens several sessions at once, for a group that starts together.</summary>
    public (IReadOnlyList<StudySession> Sessions, StudyRefusal? Refusal) StartMany(int count, IReadOnlyList<StudyCondition> conditions)
    {
        if (count is < 1 or > 100)
        {
            return ([], new("bad-count", "Open 1 to 100 sessions at a time."));
        }

        lock (gate)
        {
            var opened = new List<StudySession>();
            for (var i = 0; i < count; i++)
            {
                var started = Start(NextCodeLocked(conditions?.Count ?? 2), conditions!);
                if (started.Session is not { } session)
                {
                    return (opened, started.Refusal);
                }

                opened.Add(session);
            }

            return (opened, null);
        }
    }

    /// <summary>Every session file in one zip.</summary>
    public byte[] Backup()
    {
        lock (gate)
        {
            using var buffer = new MemoryStream();
            using (var zip = new ZipArchive(buffer, ZipArchiveMode.Create, leaveOpen: true))
            {
                using (var manifest = zip.CreateEntry(ManifestName).Open())
                {
                    JsonSerializer.Serialize(manifest, new Manifest(study.StudyId, study.Version, time.GetUtcNow(), sessions.Count), Json);
                }

                foreach (var id in sessions.Keys.Order(StringComparer.Ordinal))
                {
                    zip.CreateEntryFromFile(PathOf(id), $"sessions/{id}.jsonl");
                }
            }

            return buffer.ToArray();
        }
    }

    /// <summary>
    /// Brings sessions back from a backup. It only adds: a session that is already here stays unless the backup holds the same
    /// answers and more after them, and one that was deleted here stays deleted.
    /// </summary>
    public StudyRestoreResult Restore(Stream backup)
    {
        var files = new Dictionary<string, string>(StringComparer.Ordinal);
        try
        {
            using var zip = new ZipArchive(backup, ZipArchiveMode.Read);
            if (zip.Entries.Count > MaxEntries || zip.GetEntry(ManifestName) is not { } about || about.Length > MaxEntryBytes)
            {
                return new(null, NotABackup);
            }

            using (var stream = about.Open())
            {
                if (JsonSerializer.Deserialize<Manifest>(stream, Json) is not { } manifest)
                {
                    return new(null, NotABackup);
                }

                if (manifest.StudyId != study.StudyId)
                {
                    return new(null, new("other-study", $"This backup belongs to the study '{manifest.StudyId}'."));
                }
            }

            foreach (var entry in zip.Entries)
            {
                if (EntryName().Match(entry.FullName) is { Success: true } name && entry.Length <= MaxEntryBytes)
                {
                    using var reader = new StreamReader(entry.Open());
                    files[name.Groups[1].Value] = reader.ReadToEnd();
                }
            }
        }
        catch (Exception e) when (e is InvalidDataException or JsonException)
        {
            return new(null, NotABackup);
        }

        lock (gate)
        {
            int added = 0, updated = 0, unchanged = 0, gone = 0;
            var conflicts = new List<string>();
            foreach (var (id, text) in files)
            {
                if (Replay(id, text.Split('\n')) is not { } session)
                {
                    continue;
                }

                if (deleted.Contains(id))
                {
                    gone++;
                }
                else if (sessions.ContainsKey(id))
                {
                    var here = File.ReadAllText(PathOf(id));
                    if (text.Length > here.Length && text.StartsWith(here, StringComparison.Ordinal))
                    {
                        Put(session, text);
                        updated++;
                    }
                    else
                    {
                        unchanged++;
                    }
                }
                else if (sessions.Values.Any(s => string.Equals(s.Code, session.Code, StringComparison.OrdinalIgnoreCase)))
                {
                    conflicts.Add(session.Code);
                }
                else
                {
                    Put(session, text);
                    added++;
                }
            }

            AutoBackup();
            return new(new(added, updated, unchanged, gone, conflicts.Order(StringComparer.OrdinalIgnoreCase).ToList()), null);
        }
    }

    private static readonly StudyRefusal NotABackup = new("not-a-backup", "This file is not a backup of study sessions.");

    private void Put(StudySession session, string text)
    {
        var half = PathOf(session.Id) + ".part";
        File.WriteAllText(half, text);
        File.Move(half, PathOf(session.Id), overwrite: true);
        sessions[session.Id] = session;
    }

    private string NextCodeLocked(int screens)
    {
        var places = Math.Max(2, screens) * study.Booklets * 2;
        var taken = sessions.Values.Select(s => StudyAssignment.ParticipantNumber(s.Code, 0)).Where(n => n > 0).ToHashSet();
        var filled = sessions.Values
            .Where(s => IsCurrent(s) && s.Status != StudyStatus.Withdrawn && s.Conditions.Count == screens)
            .GroupBy(s => StudyAssignment.ParticipantNumber(s.Code, 0) % places)
            .ToDictionary(g => g.Key, g => g.Count());
        var next = Enumerable.Range(1, taken.Count + places)
            .Where(n => !taken.Contains(n))
            .OrderBy(n => filled.GetValueOrDefault(n % places))
            .ThenBy(n => n)
            .First();
        return $"H{next:00}";
    }

    /// <summary>A random id whose join code nobody else has.</summary>
    private string NewId()
    {
        while (true)
        {
            var id = Guid.NewGuid().ToString("N");
            var code = StudyJoinCode.Of(id);
            if (sessions.Values.All(s => s.JoinCode != code))
            {
                return id;
            }
        }
    }

    /// <summary>
    /// One copy that always matches the sessions: written at the start and after every finished or deleted session, so a
    /// deleted participant leaves the copy too. A full disk or a missing folder never stops a session.
    /// </summary>
    private void AutoBackup()
    {
        if (backupFolder is null || sessions.Count + deleted.Count == 0)
        {
            return;
        }

        try
        {
            Directory.CreateDirectory(backupFolder);
            var path = Path.Combine(backupFolder, $"{study.StudyId}-yedek.zip");
            File.WriteAllBytes(path + ".part", Backup());
            File.Move(path + ".part", path, overwrite: true);
            BackedUpAt = time.GetUtcNow();
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            BackedUpAt = null;
        }
    }
}
