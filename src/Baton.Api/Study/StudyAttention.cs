using System.Text.Json;

namespace Baton.Api.Study;

/// <param name="Name">The words on the button, or the heading of the card, the pointer rested on.</param>
/// <param name="Times">How often the pointer came to rest there.</param>
public sealed record StudyRested(string Name, int Seconds, int Times);

/// <summary>What the open page saw since its last note.</summary>
public sealed record StudyAttentionRequest(string? Place, int Seconds, IReadOnlyList<StudyRested>? Rested);

public sealed record StudyPlaceAttention(string Place, int Seconds, IReadOnlyList<StudyRested> Rested);

/// <summary>
/// How long each of the research team looked at each part of the screen, and what the pointer rested on, for the admin. The
/// screen tells them so. Sums only: no trail of movements, and nothing about nurses.
/// </summary>
public sealed class StudyAttention
{
    public const int MostSeconds = 60; // one note; the page sends one every 15 s
    public const int MostThings = 100; // of one part of the screen
    public const int LongestName = 80;

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    private readonly string path;
    private readonly ILogger<StudyAttention> log;
    private readonly Lock gate = new();
    private readonly Dictionary<string, List<StudyPlaceAttention>> all;

    public StudyAttention(string path, ILogger<StudyAttention> log)
    {
        this.path = path;
        this.log = log;
        all = Read();
    }

    /// <summary>By account (empty for the admin); the longest first.</summary>
    public IReadOnlyDictionary<string, IReadOnlyList<StudyPlaceAttention>> All
    {
        get
        {
            lock (gate)
            {
                return all.ToDictionary(a => a.Key, a => (IReadOnlyList<StudyPlaceAttention>)a.Value.OrderByDescending(p => p.Seconds).ToList());
            }
        }
    }

    /// <summary>Adds a note to the sums; the place has been checked.</summary>
    public void Add(string account, string place, int seconds, IReadOnlyList<StudyRested> rested)
    {
        ArgumentNullException.ThrowIfNull(rested);
        lock (gate)
        {
            if (!all.TryGetValue(account, out var places))
            {
                all[account] = places = [];
            }

            var i = places.FindIndex(p => p.Place == place);
            var before = i < 0 ? new(place, 0, []) : places[i];
            var things = before.Rested
                .Concat(rested.Take(MostThings).Where(r => r is not null && !string.IsNullOrWhiteSpace(r.Name) && r.Seconds > 0).Select(r => new StudyRested(
                    r.Name.Trim() is { Length: > LongestName } name ? name[..LongestName] : r.Name.Trim(), Math.Min(r.Seconds, MostSeconds), Math.Clamp(r.Times, 0, MostSeconds))))
                .GroupBy(r => r.Name, StringComparer.Ordinal)
                .Select(g => new StudyRested(g.Key, g.Sum(r => r.Seconds), g.Sum(r => r.Times)))
                .OrderByDescending(r => r.Seconds)
                .Take(MostThings)
                .ToList();
            var after = new StudyPlaceAttention(place, before.Seconds + Math.Clamp(seconds, 0, MostSeconds), things);
            if (i < 0)
            {
                places.Add(after);
            }
            else
            {
                places[i] = after;
            }

            Save();
        }
    }

    private Dictionary<string, List<StudyPlaceAttention>> Read()
    {
        try
        {
            return File.Exists(path) ? JsonSerializer.Deserialize<Dictionary<string, List<StudyPlaceAttention>>>(File.ReadAllText(path), Json) ?? [] : [];
        }
        catch (Exception e) when (e is JsonException or IOException or UnauthorizedAccessException)
        {
            log.LogWarning(e, "What the research team looked at could not be read; a new list begins.");
            return [];
        }
    }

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
            log.LogWarning(e, "What the research team looked at could not be written.");
        }
    }
}
