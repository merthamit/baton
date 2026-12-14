using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;

namespace Baton.Api.Study;

/// <summary>
/// One comparison of one test of the analysis plan, as research/analysis/R/tests.R wrote it. A comparison that could not
/// be computed has <paramref name="Computed"/> false and says why; the others still stand. The words are the web app's.
/// </summary>
public sealed record StudyTest(
    string Test, string Label, string Part, string Contrast, string Effect, double? Estimate, double? CiLow, double? CiHigh,
    string Statistic, double? P, double? PHolm, int? People, int? Answers, double? Sd, bool Computed, string Reason, string Detail);

/// <summary>One dot or bar of a check chart: a model's assumption as the eye judges it (research/analysis/R/checks.R).</summary>
public sealed record StudyCheckPoint(string Check, string Panel, double X, double Y, double? Low, double? High);

public sealed record StudyAnalysis(int Participants, DateTimeOffset RanAt, IReadOnlyList<StudyTest> Tests, IReadOnlyList<StudyCheckPoint> Checks);

public sealed record StudyAnalysisResult(StudyAnalysis? Analysis, StudyRefusal? Refusal);

/// <summary>How far the running analysis is. <paramref name="SecondsLeft"/> is null until enough of it is done to tell.</summary>
public sealed record StudyProgress(bool Running, double Done, int? SecondsLeft);

/// <summary>Turns R's "progress 0.42" lines into the time that is left, at the speed of this computer.</summary>
public sealed class StudyProgressClock(TimeProvider time)
{
    private const double Enough = 0.05;

    private readonly Lock gate = new();
    private long? started;
    private long marked;
    private double done;

    public StudyProgress Now
    {
        get
        {
            lock (gate)
            {
                if (started is not { } from)
                {
                    return new(false, 0, null);
                }

                var now = time.GetTimestamp();
                var total = done < Enough ? (double?)null : time.GetElapsedTime(from, marked).TotalSeconds / done;
                return new(true, done, total is { } t ? (int)Math.Ceiling(Math.Max(0, t - time.GetElapsedTime(from, now).TotalSeconds)) : null);
            }
        }
    }

    public void Start()
    {
        lock (gate)
        {
            started = marked = time.GetTimestamp();
            done = 0;
        }
    }

    public void Stop()
    {
        lock (gate)
        {
            started = null;
        }
    }

    /// <summary>One line R printed; anything but a share of the work is ignored.</summary>
    public void Read(string line)
    {
        ArgumentNullException.ThrowIfNull(line);
        if (!line.StartsWith("progress ", StringComparison.Ordinal)
            || !double.TryParse(line.AsSpan(9), NumberStyles.Float, CultureInfo.InvariantCulture, out var share) || share is not (>= 0 and <= 1))
        {
            return;
        }

        lock (gate)
        {
            if (started is null)
            {
                return;
            }

            marked = time.GetTimestamp();
            done = share;
            if (share == 0)
            {
                started = marked; // R has started: how long that took says nothing about the work
            }
        }
    }
}

/// <summary>
/// The report's "run the analysis" button. It runs research/analysis/run.R on the same CSV the researcher downloads, so
/// the screen and the paper come from one piece of code. Off unless both paths are configured; nothing from the request
/// reaches the command line.
/// </summary>
public sealed class StudyAnalyst(string? rscript, string? folder, TimeProvider time, bool madeUp = false) : IDisposable
{
    /// <summary>The app_version of an export whose answers are invented; R then marks its own output too.</summary>
    public const string MadeUpVersion = "made-up";

    private static readonly TimeSpan Limit = TimeSpan.FromMinutes(5);

    private readonly SemaphoreSlim one = new(1, 1);

    private readonly StudyProgressClock progress = new(time);

    public StudyProgress Progress => progress.Now;

    /// <summary>The last run's tables and summary as one zip, for the paper; null before the first run.</summary>
    public byte[]? Tables { get; private set; }

    /// <summary>The sessions are invented (Baton:StudyMadeUp): every result is marked as such.</summary>
    public bool MadeUp => madeUp;

    public string ExportVersion => madeUp ? MadeUpVersion : StudyEndpoints.AppVersion;

    public bool Available => !string.IsNullOrWhiteSpace(rscript) && File.Exists(rscript) && File.Exists(Path.Combine(folder ?? string.Empty, "run.R"));

    public async Task<StudyAnalysisResult> Run(StudyDefinition study, IReadOnlyList<StudySession> sessions, CancellationToken cancel)
    {
        ArgumentNullException.ThrowIfNull(sessions);
        if (!Available)
        {
            return new(null, new("analysis-off", "The analysis needs R on this computer (Baton:Rscript and Baton:AnalysisPath)."));
        }

        var completed = sessions.Count(s => s.Status == StudyStatus.Completed);
        if (completed == 0) // with a few people R itself says, test by test, what it cannot compute
        {
            return new(null, new("too-few", "Nobody has finished the study yet."));
        }

        await one.WaitAsync(cancel);
        var work = Directory.CreateTempSubdirectory("baton-analysis-").FullName;
        progress.Start();
        try
        {
            var data = Path.Combine(work, "export.csv");
            await File.WriteAllTextAsync(data, StudyCsv.Write(study, sessions, ExportVersion), cancel);
            if (!await Execute(data, work, cancel))
            {
                return new(null, new("analysis-failed", "R could not finish the analysis."));
            }

            File.Delete(data); // the raw answers have their own download
            var tables = Path.Combine(Path.GetTempPath(), $"{Path.GetFileName(work)}.zip");
            System.IO.Compression.ZipFile.CreateFromDirectory(work, tables);
            Tables = await File.ReadAllBytesAsync(tables, cancel);
            File.Delete(tables);
            return new(new(completed, time.GetUtcNow(), Read(work), ReadChecks(work)), null);
        }
        finally
        {
            progress.Stop();
            one.Release();
            Directory.Delete(work, recursive: true);
        }
    }

    public void Dispose() => one.Dispose();

    /// <summary>tests.csv: every test of the plan in the plan's order.</summary>
    public static IReadOnlyList<StudyTest> Read(string folder) =>
        Rows(Path.Combine(folder, "tests.csv"))
            .Select(r => new StudyTest(
                r["test"], r["label"], Text(r["part"]), Text(r["contrast"]), Text(r["effect"]), Maybe(r["estimate"]), Maybe(r["ci_low"]), Maybe(r["ci_high"]),
                Text(r["statistic"]), Maybe(r["p_raw"]), Maybe(r["p_holm"]), (int?)Maybe(r["people"]), (int?)Maybe(r["answers"]), Maybe(r["sd"]),
                r["status"] == "ok", Text(r["reason"]), Text(r["detail"])))
            .ToList();

    /// <summary>checks.csv: the dots of the assumption charts; empty when R could not draw any.</summary>
    public static IReadOnlyList<StudyCheckPoint> ReadChecks(string folder)
    {
        var path = Path.Combine(folder, "checks.csv");
        return !File.Exists(path)
            ? []
            : Rows(path)
                .Where(r => Maybe(r["x"]) is not null && Maybe(r["y"]) is not null)
                .Select(r => new StudyCheckPoint(r["check"], Text(r["panel"]), Maybe(r["x"])!.Value, Maybe(r["y"])!.Value, Maybe(r["low"]), Maybe(r["high"])))
                .ToList();
    }

    /// <summary>
    /// Rscript: the configured one, else an R folder delivered beside Baton, else the newest R installed on this Windows
    /// computer. Null when there is none.
    /// </summary>
    public static string? FindRscript(string? configured, string contentRoot)
    {
        if (!string.IsNullOrWhiteSpace(configured))
        {
            return configured;
        }

        var beside = Path.GetFullPath(Path.Combine(contentRoot, "..", "R", "bin", "Rscript.exe"));
        if (File.Exists(beside))
        {
            return beside;
        }

        var installed = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "R");
        return !OperatingSystem.IsWindows() || !Directory.Exists(installed)
            ? null
            : Directory.GetDirectories(installed, "R-*")
                .OrderByDescending(d => Version.TryParse(Path.GetFileName(d)[2..], out var v) ? v : new Version(0, 0))
                .Select(d => Path.Combine(d, "bin", "Rscript.exe"))
                .FirstOrDefault(File.Exists);
    }

    private async Task<bool> Execute(string data, string output, CancellationToken cancel)
    {
        var start = new ProcessStartInfo(rscript!)
        {
            WorkingDirectory = folder!,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
        };
        foreach (var argument in new[] { "run.R", "analyse", "--data", data, "--out", output })
        {
            start.ArgumentList.Add(argument);
        }

        using var limit = CancellationTokenSource.CreateLinkedTokenSource(cancel);
        limit.CancelAfter(Limit);
        Process? process = null;
        try
        {
            process = Process.Start(start);
            if (process is null)
            {
                return false;
            }

            // Both pipes are drained, or a chatty run would block on a full buffer.
            var drained = Task.WhenAll(Follow(process.StandardOutput, limit.Token), process.StandardError.ReadToEndAsync(limit.Token));
            await process.WaitForExitAsync(limit.Token);
            await drained;
            return process.ExitCode == 0 && File.Exists(Path.Combine(output, "tests.csv"));
        }
        catch (Win32Exception)
        {
            return false;
        }
        catch (OperationCanceledException)
        {
            process?.Kill(entireProcessTree: true);
            if (process is not null)
            {
                await process.WaitForExitAsync(CancellationToken.None);
            }

            cancel.ThrowIfCancellationRequested();
            return false;
        }
        finally
        {
            process?.Dispose();
        }
    }

    private async Task Follow(StreamReader output, CancellationToken cancel)
    {
        while (await output.ReadLineAsync(cancel) is { } line)
        {
            progress.Read(line);
        }
    }

    /// <summary>R's write.csv: every text quoted, a quote doubled, no line breaks inside the tables read here.</summary>
    private static List<Dictionary<string, string>> Rows(string path)
    {
        var lines = File.ReadAllLines(path).Where(l => l.Length > 0).Select(Split).ToList();
        return lines.Skip(1).Select(l => lines[0].Zip(l).ToDictionary(p => p.First, p => p.Second)).ToList();
    }

    private static List<string> Split(string line)
    {
        var fields = new List<string>();
        var field = new System.Text.StringBuilder();
        var quoted = false;
        for (var i = 0; i < line.Length; i++)
        {
            if (line[i] == '"' && quoted && i + 1 < line.Length && line[i + 1] == '"')
            {
                field.Append('"');
                i++;
            }
            else if (line[i] == '"')
            {
                quoted = !quoted;
            }
            else if (line[i] == ',' && !quoted)
            {
                fields.Add(field.ToString());
                field.Clear();
            }
            else
            {
                field.Append(line[i]);
            }
        }

        fields.Add(field.ToString());
        return fields;
    }

    private static string Text(string text) => text == "NA" ? string.Empty : text;

    private static double Number(string text) => double.TryParse(text, NumberStyles.Float, CultureInfo.InvariantCulture, out var n) ? n : double.NaN;

    private static double? Maybe(string? text) => text is not null && double.IsFinite(Number(text)) ? Number(text) : null;
}
