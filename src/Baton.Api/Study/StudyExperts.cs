using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;

namespace Baton.Api.Study;

/// <summary>One expert's answer to one case. <see cref="Print"/> is the fingerprint of the case they read.</summary>
public sealed record StudyExpertAnswer(string Id, string Print, StudyDecision Decision, int? Sure = null, bool? Realistic = null, string? Note = null);

/// <summary>The file an expert's form saves: a code (never a name), years in the job and the answers.</summary>
public sealed record StudyExpertFile(string StudyId, string Expert, int? Years, IReadOnlyList<StudyExpertAnswer> Answers);

public enum StudyExpertStatus
{
    /// <summary>Fewer answers than needed.</summary>
    Waiting,

    /// <summary>Enough answers and at least two thirds of them the same.</summary>
    Agreed,

    /// <summary>Enough answers, but no decision has two thirds of them.</summary>
    Split,
}

public sealed record StudyExpertNote(string Expert, string Text, bool NeedsWork);

/// <param name="Draft">What the case file says now.</param>
/// <param name="Decision">What the experts agreed on; null until they do.</param>
/// <param name="Replacement">The spare case that takes this case's place when the answers are put into the file.</param>
/// <param name="Realistic">How many of the experts who answered "Is the case realistic?" said yes.</param>
/// <param name="Sources">What the case was checked against. The researcher's eyes only: it would give the answer away.</param>
/// <param name="Open">After that, the case still needs a person: no agreement, or a cue that no longer fits, and no spare.</param>
public sealed record StudyExpertCase(
    string Id, int? Booklet, StudyExpertStatus Status, int Answers, IReadOnlyDictionary<string, int> Votes, StudyDecision Draft,
    StudyDecision? Decision, string? Replacement, bool Open, IReadOnlyList<StudyExpertNote> Notes, int Realistic, int RealisticAnswers,
    IReadOnlyList<StudySource> Sources);

public sealed record StudyExpertPerson(string Expert, int? Years, int Answers, int Outdated);

/// <summary>A booklet with more cues of one kind than of the other.</summary>
public sealed record StudyUneven(int Booklet, int Right, int Wrong);

/// <summary>"Is the case realistic?" over the cases of the study, for the paper: an empty answer is counted as not answered, never as no.</summary>
/// <param name="Cases">Cases with at least one answer to the question.</param>
/// <param name="AllYes">Of them, cases every expert called realistic.</param>
/// <param name="MostlyNo">Of them, cases at least half of the experts would change.</param>
public sealed record StudyRealism(int Answers, int Yes, int NotAnswered, int Cases, int AllYes, int MostlyNo);

/// <summary>Agreement beyond chance over every case with two or more answers (Fleiss' kappa, also with unequal numbers).</summary>
public sealed record StudyAgreement(int Cases, double Same, double? Kappa, double? Low, double? High);

public sealed record StudyExpertSummary(
    int Needed, int Total, int Agreed, int Split, int Waiting, int Approved, IReadOnlyList<StudyExpertPerson> People,
    StudyAgreement? Agreement, IReadOnlyList<StudyExpertCase> Cases, bool Locked, StudyRealism Realism,
    IReadOnlyList<StudyUneven> Uneven);

public sealed record StudyExpertApplied(string Version, int Approved, int Replaced, int Open, string KeptAs);

/// <summary>
/// The experts' answer key. Each expert fills a form (a web page that works without a network) and sends back one file; the
/// files are kept next to the sessions. When the experts agree, one step writes their decisions into the case file.
/// </summary>
public sealed class StudyExperts(StudyDefinition study, string? studyFile, string folder)
{
    /// <summary>With fewer, two people who happen to agree would settle a case.</summary>
    public const int Needed = 3;

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter() },
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
        WriteIndented = true,
    };

    private readonly Lock gate = new();

    /// <summary>
    /// A fingerprint of what an expert reads: the patient and the observations, never the cues. After a case is rewritten, the
    /// answers to the old text no longer count; the answers to all other cases still do.
    /// </summary>
    public static string PrintOf(StudyCase c)
    {
        ArgumentNullException.ThrowIfNull(c);
        var text = JsonSerializer.Serialize(new { c.Patient, c.Observations }, new JsonSerializerOptions(JsonSerializerDefaults.Web));
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(text)))[..12];
    }

    public StudyRefusal? Add(StudyExpertFile? file)
    {
        if (file is null || file.StudyId != study.StudyId || file.Answers is not { Count: > 0 and <= 1000 })
        {
            return new("not-an-expert-file", "This file was not saved by this study's expert form.");
        }

        var expert = (file.Expert ?? string.Empty).Trim().ToUpperInvariant();
        if (expert.Length is 0 or > 12 || expert.Any(c => !char.IsAsciiLetterOrDigit(c) && c != '-'))
        {
            return new("bad-expert", "An expert code is 1–12 letters, digits or dashes (U1).");
        }

        if (file.Answers.Any(a => string.IsNullOrEmpty(a.Id) || !Enum.IsDefined(a.Decision) || a.Sure is < 1 or > 5) || file.Answers.DistinctBy(a => a.Id).Count() != file.Answers.Count)
        {
            return new("not-an-expert-file", "This file holds an answer that cannot be read.");
        }

        lock (gate)
        {
            Directory.CreateDirectory(folder);

            // A long form can be sent in parts: the newest answer to a case stands.
            var before = Read(PathOf(expert))?.Answers ?? [];
            var all = file.Answers.Concat(before.Where(b => file.Answers.All(a => a.Id != b.Id))).OrderBy(a => a.Id, StringComparer.Ordinal).ToList();
            File.WriteAllText(PathOf(expert) + ".part", JsonSerializer.Serialize(file with { Expert = expert, Answers = all }, Json));
            File.Move(PathOf(expert) + ".part", PathOf(expert), overwrite: true); // a crash never leaves half a file
            if (RemovedIn(folder) is var removed && removed.Remove(expert))
            {
                File.WriteAllLines(Path.Combine(folder, RemovedName), removed);
            }

            return null;
        }
    }

    public bool Remove(string expert)
    {
        var found = Files().FirstOrDefault(f => string.Equals(f.Expert, expert, StringComparison.OrdinalIgnoreCase));
        if (found is null)
        {
            return false;
        }

        // Remembered first: a backup made earlier must not bring the answers back.
        File.AppendAllText(Path.Combine(folder, RemovedName), found.Expert.ToUpperInvariant() + "\n");
        File.Delete(PathOf(found.Expert));
        return true;
    }

    private const string RemovedName = "removed.txt";

    /// <summary>Experts whose answers the researcher took out, unless they sent them again.</summary>
    public static HashSet<string> RemovedIn(string folder)
    {
        var list = Path.Combine(folder, RemovedName);
        return File.Exists(list) ? File.ReadAllLines(list).Where(l => l.Length > 0).ToHashSet(StringComparer.OrdinalIgnoreCase) : [];
    }

    public static bool IsReadable(string path) => Read(path) is not null;

    /// <param name="locked">Answers of participants exist, so the key may no longer change.</param>
    public StudyExpertSummary Summary(bool locked)
    {
        var files = Files();
        var spares = study.Spares ?? [];
        var all = study.Cases.Concat(spares).ToList();
        var prints = all.ToDictionary(c => c.Id, PrintOf, StringComparer.Ordinal);
        var answers = files
            .SelectMany(f => f.Answers.Select(a => (f.Expert, Answer: a)))
            .Where(x => prints.TryGetValue(x.Answer.Id, out var print) && print == x.Answer.Print)
            .ToLookup(x => x.Answer.Id, StringComparer.Ordinal);

        (StudyExpertStatus Status, StudyDecision? Decision) Judge(StudyCase c)
        {
            var given = answers[c.Id].Select(x => x.Answer.Decision).ToList();
            if (given.Count < Needed)
            {
                return (StudyExpertStatus.Waiting, null);
            }

            var top = given.GroupBy(d => d).OrderByDescending(g => g.Count()).First();
            return top.Count() * 3 >= given.Count * 2 ? (StudyExpertStatus.Agreed, top.Key) : (StudyExpertStatus.Split, null);
        }

        // A case keeps its place in the balance only if its cue still points the same way for the same decision. A spare may
        // take the place when the experts agreed on it and it fits that place exactly.
        var free = spares.Where(s => Judge(s) is { Status: StudyExpertStatus.Agreed } j && j.Decision == s.ExpertDecision).ToList();
        var cases = all.Select((c, i) =>
        {
            var inUse = i < study.Cases.Count;
            var (status, decision) = Judge(c);
            var settled = status == StudyExpertStatus.Agreed && decision == c.ExpertDecision;
            string? replacement = null;
            if (inUse && status != StudyExpertStatus.Waiting && !settled
                && free.Find(s => s.ExpertDecision == c.ExpertDecision && s.Concern?.Suggests == c.Concern?.Suggests && s.AiAlert?.Suggests == c.AiAlert?.Suggests) is { } spare)
            {
                free.Remove(spare);
                replacement = spare.Id;
            }

            return new StudyExpertCase(
                c.Id,
                inUse ? (i / study.CasesEach) + 1 : null,
                status,
                answers[c.Id].Count(),
                Enum.GetValues<StudyDecision>().ToDictionary(d => d.ToString(), d => answers[c.Id].Count(x => x.Answer.Decision == d)),
                c.ExpertDecision,
                decision,
                replacement,
                inUse && !settled && replacement is null,
                answers[c.Id]
                    .Where(x => x.Answer.Realistic == false || !string.IsNullOrWhiteSpace(x.Answer.Note))
                    .Select(x => new StudyExpertNote(x.Expert, x.Answer.Note?.Trim() ?? string.Empty, x.Answer.Realistic == false))
                    .ToList(),
                answers[c.Id].Count(x => x.Answer.Realistic == true),
                answers[c.Id].Count(x => x.Answer.Realistic is not null),
                c.Sources ?? []);
        }).ToList();

        var used = cases.Where(c => c.Booklet is not null).ToList();
        return new(
            Needed,
            used.Count,
            used.Count(c => c.Status == StudyExpertStatus.Agreed),
            used.Count(c => c.Status == StudyExpertStatus.Split),
            used.Count(c => c.Status == StudyExpertStatus.Waiting),
            study.Cases.Count(c => c.Experts is not null),
            files.Select(f => new StudyExpertPerson(f.Expert, f.Years, f.Answers.Count(a => prints.GetValueOrDefault(a.Id) == a.Print), f.Answers.Count(a => prints.GetValueOrDefault(a.Id) != a.Print))).ToList(),
            AgreementOf(all.Select(c => (IReadOnlyList<StudyDecision>)answers[c.Id].Select(x => x.Answer.Decision).ToList()).ToList()),
            cases,
            locked,
            RealismOf(used),
            UnevenOf(study));
    }

    /// <summary>
    /// The kinds of case (decision and what the cue suggests) that no spare could stand in for. A case of such a kind would
    /// have to be rewritten by hand when the experts do not agree on it.
    /// </summary>
    public static IReadOnlyList<(StudyDecision Decision, StudyDecision? Suggests)> WithoutSpare(StudyDefinition study)
    {
        ArgumentNullException.ThrowIfNull(study);
        return study.Cases.Select(Kind).Distinct().Except((study.Spares ?? []).Select(Kind)).ToList();

        static (StudyDecision, StudyDecision?) Kind(StudyCase c) => (c.ExpertDecision, c.Concern?.Suggests);
    }

    /// <summary>
    /// Booklets whose right and wrong cues are no longer equal in number once experts have set the key. The old key cannot
    /// stay, so the numbers change, and the researcher has to know before the first participant.
    /// </summary>
    private static List<StudyUneven> UnevenOf(StudyDefinition study) => study.Cases.All(c => c.Experts is null)
        ? []
        : study.Cases
            .Chunk(study.CasesEach)
            .Select((cases, i) =>
            {
                var cues = cases.Select(c => c.Concern?.Correct ?? c.AiAlert?.Correct).OfType<bool>().ToList();
                return new StudyUneven(i + 1, cues.Count(right => right), cues.Count(right => !right));
            })
            .Where(u => u.Right != u.Wrong)
            .ToList();

    private static StudyRealism RealismOf(List<StudyExpertCase> used)
    {
        var asked = used.Where(c => c.RealisticAnswers > 0).ToList();
        return new(
            asked.Sum(c => c.RealisticAnswers),
            asked.Sum(c => c.Realistic),
            used.Sum(c => c.Answers - c.RealisticAnswers),
            asked.Count,
            asked.Count(c => c.Realistic == c.RealisticAnswers),
            asked.Count(c => c.Realistic * 2 <= c.RealisticAnswers));
    }

    /// <summary>
    /// Writes the agreed decisions into the case file: the answer key, whether each cue is right, and how many experts stand
    /// behind it. A spare replaces a case that needs one. Cases still open keep their draft and stay marked as not approved.
    /// </summary>
    public (StudyExpertApplied? Applied, StudyRefusal? Refusal) Apply(bool locked)
    {
        if (locked)
        {
            return (null, new("data-exists", "Participants have already answered this version; its answer key cannot change."));
        }

        if (studyFile is null || !File.Exists(studyFile))
        {
            return (null, new("no-case-file", "The bundled sample cannot be changed; start Baton with a case file of your own."));
        }

        lock (gate)
        {
            var summary = Summary(locked);
            if (summary.Agreed == 0)
            {
                return (null, new("nothing-agreed", $"No case has {Needed} answers that agree yet."));
            }

            var text = File.ReadAllText(studyFile);
            var root = JsonNode.Parse(text, documentOptions: new() { CommentHandling = JsonCommentHandling.Skip, AllowTrailingCommas = true })!.AsObject();
            var cases = root["cases"]!.AsArray();
            var spares = root["spares"] as JsonArray ?? [];
            var byId = cases.Concat(spares).ToDictionary(n => (string)n!["id"]!, n => n!.DeepClone(), StringComparer.Ordinal);
            var judged = summary.Cases.ToDictionary(c => c.Id, StringComparer.Ordinal);

            JsonNode Settled(string id)
            {
                var node = byId[id].DeepClone();
                var verdict = judged[id];
                if (verdict.Decision is { } decision)
                {
                    node["expertDecision"] = decision.ToString();
                    foreach (var cue in new[] { "concern", "aiAlert" })
                    {
                        if (node[cue] is JsonObject shown)
                        {
                            shown["correct"] = string.Equals((string?)shown["suggests"], decision.ToString(), StringComparison.OrdinalIgnoreCase);
                        }
                    }

                    node["experts"] = new JsonObject { ["answers"] = verdict.Answers, ["agreed"] = verdict.Votes[decision.ToString()] };
                }
                else
                {
                    node.AsObject().Remove("experts");
                }

                return node;
            }

            var replaced = summary.Cases.Where(c => c.Replacement is not null).ToDictionary(c => c.Id, c => c.Replacement!, StringComparer.Ordinal);
            root["cases"] = new JsonArray([.. study.Cases.Select(c => Settled(replaced.GetValueOrDefault(c.Id, c.Id)))]);
            if (spares.Count > 0)
            {
                // What left the study stays in the file as a spare, so nothing is lost.
                var left = (study.Spares ?? []).Select(s => s.Id).Except(replaced.Values).Concat(replaced.Keys);
                root["spares"] = new JsonArray([.. left.Select(Settled)]);
            }

            var version = NextVersion(study.Version);
            root["version"] = version;
            var written = root.ToJsonString(Json);
            var approved = StudyDefinition.Parse(written).Cases.Count(c => c.Experts is not null); // a file Baton could not open again is never written

            var kept = Path.Combine(Path.GetDirectoryName(studyFile)!, $"{Path.GetFileNameWithoutExtension(studyFile)}.{study.Version}.json");
            File.Copy(studyFile, kept, overwrite: true);
            File.WriteAllText(studyFile + ".part", written);
            File.Move(studyFile + ".part", studyFile, overwrite: true);
            return (new(version, approved, replaced.Count, summary.Cases.Count(c => c.Open), Path.GetFileName(kept)), null);
        }
    }

    /// <summary>Fleiss' kappa in the form that allows a different number of answers per case, with a bootstrap interval over cases.</summary>
    public static StudyAgreement? AgreementOf(IReadOnlyList<IReadOnlyList<StudyDecision>> answers)
    {
        ArgumentNullException.ThrowIfNull(answers);
        var rated = answers.Where(a => a.Count >= 2).ToList();
        if (rated.Count == 0)
        {
            return null;
        }

        var (same, kappa) = Kappa(rated);
        var random = new Random(1);
        var draws = Enumerable.Range(0, 2000)
            .Select(_ => Kappa(Enumerable.Range(0, rated.Count).Select(_ => rated[random.Next(rated.Count)]).ToList()).Kappa)
            .OfType<double>()
            .Order()
            .ToList();
        var interval = kappa is not null && rated.Count >= 5 && draws.Count >= 1000;
        return new(rated.Count, same, kappa, interval ? draws[(int)(0.025 * draws.Count)] : null, interval ? draws[(int)(0.975 * draws.Count)] : null);
    }

    private static (double Same, double? Kappa) Kappa(IReadOnlyList<IReadOnlyList<StudyDecision>> rated)
    {
        var options = Enum.GetValues<StudyDecision>();
        var same = rated.Average(a => options.Sum(o => (double)a.Count(d => d == o) * (a.Count(d => d == o) - 1)) / (a.Count * (a.Count - 1.0)));
        var chance = options.Sum(o => Math.Pow(rated.Average(a => a.Count(d => d == o) / (double)a.Count), 2));
        return (same, chance >= 1 - 1e-12 ? null : (same - chance) / (1 - chance)); // everybody always the same answer: undefined
    }

    /// <summary>"taslak-7" → "taslak-7-uzman1" → "taslak-7-uzman2".</summary>
    private static string NextVersion(string version)
    {
        const string mark = "-uzman";
        var at = version.LastIndexOf(mark, StringComparison.Ordinal);
        return at >= 0 && int.TryParse(version[(at + mark.Length)..], out var n) ? $"{version[..at]}{mark}{n + 1}" : $"{version}{mark}1";
    }

    private string PathOf(string expert) => Path.Combine(folder, $"{expert}.json");

    private List<StudyExpertFile> Files() => !Directory.Exists(folder)
        ? []
        : Directory.GetFiles(folder, "*.json").Order(StringComparer.OrdinalIgnoreCase).Select(Read).OfType<StudyExpertFile>().ToList();

    private static StudyExpertFile? Read(string path)
    {
        try
        {
            return File.Exists(path) ? JsonSerializer.Deserialize<StudyExpertFile>(File.ReadAllText(path), Json) : null;
        }
        catch (JsonException)
        {
            return null;
        }
    }
}
