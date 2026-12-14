using System.IO.Compression;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Baton.Api.Study;

/// <summary>What a restore did. A conflict is a session whose participant code another session already has here.</summary>
public sealed record StudyRestore(int Added, int Updated, int Unchanged, int Deleted, IReadOnlyList<string> Conflicts);

public sealed record StudyRestoreResult(StudyRestore? Restore, StudyRefusal? Refusal);

/// <summary>Sessions and experts' answers that only an earlier automatic copy still holds, and the copy to restore them from.</summary>
public sealed record StudyLost(int Sessions, int Experts, string File);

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

    [GeneratedRegex("^experts/([A-Z0-9-]{1,12})[.]json$")]
    private static partial Regex ExpertEntryName();

    /// <summary>The experts' answers, next to the sessions (<see cref="StudyExperts"/> writes them) and in every backup.</summary>
    private string ExpertFolder => Path.Combine(folder, "experts");

    private string DeletedPath => Path.Combine(folder, "deleted.txt");

    /// <summary>When the automatic copy was last written; null without one.</summary>
    public DateTimeOffset? BackedUpAt { get; private set; }

    /// <summary>Something of an earlier copy is no longer readable here (a damaged disk, a file taken away); null when nothing is.</summary>
    public StudyLost? Lost { get; private set; }

    private string CopyPath => Path.Combine(backupFolder!, $"{study.StudyId}-yedek.zip");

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

    /// <summary>Writes the automatic copy again, after something beside the sessions has changed (an expert's answers).</summary>
    public void KeepCopy()
    {
        lock (gate)
        {
            AutoBackup();
        }
    }

    /// <summary>Every session file and every expert's answers in one zip.</summary>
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

                foreach (var id in sessions.Keys.Where(k => File.Exists(PathOf(k))).Order(StringComparer.Ordinal))
                {
                    zip.CreateEntryFromFile(PathOf(id), $"sessions/{id}.jsonl");
                }

                foreach (var file in Directory.Exists(ExpertFolder) ? Directory.GetFiles(ExpertFolder, "*.json") : [])
                {
                    zip.CreateEntryFromFile(file, $"experts/{Path.GetFileName(file)}");
                }
            }

            return buffer.ToArray();
        }
    }

    /// <summary>
    /// Brings sessions back from a backup. It only adds: a session that is already here gets the events it lacks or can no longer
    /// read, if all the others are the same, and one that was deleted here stays deleted.
    /// </summary>
    public StudyRestoreResult Restore(Stream backup)
    {
        var files = new Dictionary<string, string>(StringComparer.Ordinal);
        var experts = new Dictionary<string, string>(StringComparer.Ordinal);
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
                if (entry.Length > MaxEntryBytes)
                {
                    continue;
                }

                if (EntryName().Match(entry.FullName) is { Success: true } name && TextOf(entry) is { } session)
                {
                    files[name.Groups[1].Value] = session;
                }
                else if (ExpertEntryName().Match(entry.FullName) is { Success: true } expert && TextOf(entry) is { } answers)
                {
                    experts[expert.Groups[1].Value] = answers;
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
                    if (Repaired(File.Exists(PathOf(id)) ? File.ReadAllText(PathOf(id)) : string.Empty, text) is { } whole)
                    {
                        Put(Replay(id, whole.Split('\n'))!, whole);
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

            // An expert who is already here keeps what they sent last.
            var removed = StudyExperts.RemovedIn(ExpertFolder);
            foreach (var (expert, text) in experts.Where(e => !removed.Contains(e.Key) && !StudyExperts.IsReadable(ExpertPath(e.Key))))
            {
                Directory.CreateDirectory(ExpertFolder);
                File.WriteAllText(ExpertPath(expert) + ".part", text);
                File.Move(ExpertPath(expert) + ".part", ExpertPath(expert), overwrite: true);
            }

            MoveUnanswered();
            AutoBackup();
            return new(new(added, updated, unchanged, gone, conflicts.Order(StringComparer.OrdinalIgnoreCase).ToList()), null);
        }
    }

    /// <summary>
    /// What is here, completed from a backup of the same session: events that were cut off, and lines a damaged disk made
    /// unreadable. Null when the backup adds nothing, or when two readable events differ and nobody can say which is right.
    /// </summary>
    private static string? Repaired(string here, string backup)
    {
        var mine = LinesOf(here);
        var theirs = LinesOf(backup);
        var whole = new List<string>(mine);
        var gained = false;
        for (var i = 0; i < theirs.Count; i++)
        {
            if (!IsEvent(theirs[i]) || (i < mine.Count && mine[i].Trim() == theirs[i].Trim()))
            {
                if (i >= whole.Count)
                {
                    break; // a line cut in the backup itself
                }
            }
            else if (i >= whole.Count)
            {
                whole.Add(theirs[i]);
                gained = true;
            }
            else if (IsEvent(mine[i]))
            {
                return null;
            }
            else
            {
                whole[i] = theirs[i];
                gained = true;
            }
        }

        return gained ? string.Join('\n', whole) + "\n" : null;
    }

    private static List<string> LinesOf(string text) => [.. text.Split('\n').Where(l => !string.IsNullOrWhiteSpace(l))];

    private static bool IsEvent(string line)
    {
        try
        {
            return JsonSerializer.Deserialize<Event>(line, Json) is not null;
        }
        catch (JsonException)
        {
            return false;
        }
    }

    /// <summary>The text of one file in a zip; null when that file is damaged, which says nothing about the others.</summary>
    private static string? TextOf(ZipArchiveEntry entry)
    {
        try
        {
            using var reader = new StreamReader(entry.Open());
            return reader.ReadToEnd();
        }
        catch (InvalidDataException)
        {
            return null;
        }
    }

    private string ExpertPath(string expert) => Path.Combine(ExpertFolder, $"{expert}.json");

    /// <summary>Earlier automatic copies, set aside because they hold more than is here. Never a zip the researcher put there.</summary>
    private string[] SetAside() => Directory.GetFiles(backupFolder!, $"{study.StudyId}-yedek-eksik-*.zip");

    /// <summary>Takes deleted participants and removed experts out of a copy. The copy may be the only one, so it is changed beside itself.</summary>
    private void Purge(string copy)
    {
        var removed = StudyExperts.RemovedIn(ExpertFolder);
        bool Goes(ZipArchiveEntry e) =>
            (EntryName().Match(e.FullName) is { Success: true } s && deleted.Contains(s.Groups[1].Value))
            || (ExpertEntryName().Match(e.FullName) is { Success: true } x && removed.Contains(x.Groups[1].Value));

        using (var zip = ZipFile.OpenRead(copy))
        {
            if (!zip.Entries.Any(Goes))
            {
                return;
            }
        }

        var half = copy + ".part";
        File.Copy(copy, half, overwrite: true);
        using (var zip = ZipFile.Open(half, ZipArchiveMode.Update))
        {
            foreach (var entry in zip.Entries.Where(Goes).ToList())
            {
                entry.Delete();
            }
        }

        File.Move(half, copy, overwrite: true);
    }

    /// <summary>What this copy holds that is missing or unreadable here; null when it is no zip any more.</summary>
    private (int Sessions, int Experts)? OnlyIn(string copy)
    {
        try
        {
            var removed = StudyExperts.RemovedIn(ExpertFolder);
            using var zip = ZipFile.OpenRead(copy);
            int lostSessions = 0, lostExperts = 0;
            foreach (var entry in zip.Entries)
            {
                if (EntryName().Match(entry.FullName) is { Success: true } name && name.Groups[1].Value is var id && !deleted.Contains(id))
                {
                    var here = sessions.ContainsKey(id) && File.Exists(PathOf(id)) ? File.ReadAllText(PathOf(id)) : null;

                    // Events are only ever added, so what is here begins with what was here.
                    if (TextOf(entry) is { } text && here?.StartsWith(text, StringComparison.Ordinal) != true && Replay(id, text.Split('\n')) is not null
                        && (here is null || Repaired(here, text) is not null))
                    {
                        lostSessions++;
                    }
                }
                else if (ExpertEntryName().Match(entry.FullName) is { Success: true } expert && !removed.Contains(expert.Groups[1].Value)
                    && !StudyExperts.IsReadable(ExpertPath(expert.Groups[1].Value)) && TextOf(entry) is not null)
                {
                    lostExperts++;
                }
            }

            return (lostSessions, lostExperts);
        }
        catch (InvalidDataException)
        {
            return null;
        }
    }

    /// <summary>Looks through the copies set aside: one whose records are all here again goes, the newest other one is named.</summary>
    private StudyLost? FindLost()
    {
        StudyLost? found = null;
        foreach (var copy in SetAside().OrderByDescending(File.GetLastWriteTimeUtc).Append(CopyPath).Where(File.Exists))
        {
            try
            {
                if (copy != CopyPath)
                {
                    Purge(copy);
                }

                if (OnlyIn(copy) is not { } only)
                {
                    continue;
                }

                if (only is not (0, 0))
                {
                    found ??= new(only.Sessions, only.Experts, Path.GetFileName(copy));
                }
                else if (copy != CopyPath)
                {
                    TryDelete(copy);
                }
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException or InvalidDataException)
            {
                // Held by another program or damaged: looked at again the next time.
            }
        }

        return found;
    }

    private static readonly StudyRefusal NotABackup = new("not-a-backup", "This file is not a backup of study sessions.");

    private void Put(StudySession session, string text)
    {
        var half = PathOf(session.Id) + ".part";
        File.WriteAllText(half, text);
        File.Move(half, PathOf(session.Id), overwrite: true);
        sessions[session.Id] = session;
        moved.Remove(session.Id);
    }

    private string NextCodeLocked(int screens)
    {
        var places = Math.Max(2, screens) * study.Booklets * 2;
        var taken = sessions.Values.Select(s => StudyAssignment.ParticipantNumber(s.Code, 0)).Where(n => n > 0).ToHashSet();
        var filled = sessions.Values
            .Where(s => IsCurrent(s) && s.Status != StudyStatus.Withdrawn && s.Conditions.Count == screens)
            .GroupBy(s => StudyAssignment.ParticipantNumber(s.Code, 0) % places)
            .ToDictionary(g => g.Key, g => g.Count());
        var next = Enumerable.Range(1, (taken.Count + 1) * places) // one combination can lose several people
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
    /// deleted participant leaves the copy too. If the copy holds something that is no longer readable here, it is set aside
    /// first: it may be the only one left. A full disk or a missing folder never stops a session.
    /// </summary>
    private void AutoBackup()
    {
        if (backupFolder is null)
        {
            return;
        }

        try
        {
            Directory.CreateDirectory(backupFolder);
            if (sessions.Count + deleted.Count > 0 || Directory.Exists(ExpertFolder))
            {
                if (File.Exists(CopyPath) && OnlyIn(CopyPath) is not (0, 0))
                {
                    File.Copy(CopyPath, Path.Combine(backupFolder, $"{study.StudyId}-yedek-eksik-{time.GetLocalNow():yyyyMMdd-HHmmss}.zip"), overwrite: true);
                }

                File.WriteAllBytes(CopyPath + ".part", Backup());
                File.Move(CopyPath + ".part", CopyPath, overwrite: true);
                BackedUpAt = time.GetUtcNow();
            }

            Lost = FindLost();
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            BackedUpAt = null;
        }
    }
}
