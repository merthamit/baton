using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;

namespace Baton.Api.Study;

/// <summary>
/// One line of the preregistered model: the odds of a correct decision with this cue against screen A (1 is no
/// difference), its 95 % interval and p, and how many times longer the decision took (with its interval).
/// </summary>
public sealed record StudyEffect(
    string Term, double OddsRatio, double CiLow, double CiHigh, double PValue, double? TimeRatio, double? TimeCiLow, double? TimeCiHigh);

public sealed record StudyAnalysis(int Participants, DateTimeOffset RanAt, IReadOnlyList<StudyEffect> Effects, string Notes);

public sealed record StudyAnalysisResult(StudyAnalysis? Analysis, StudyRefusal? Refusal);

/// <summary>
/// The report's "run the analysis" button. It runs research/analysis/run.R on the same CSV the researcher downloads, so
/// the screen and the paper come from one piece of code. Off unless both paths are configured; nothing from the request
/// reaches the command line.
/// </summary>
public sealed class StudyAnalyst(string? rscript, string? folder, TimeProvider time) : IDisposable
{
    /// <summary>One full rotation of three screens and two halves; below it the model has too little to fit.</summary>
    public const int MinParticipants = 6;

    private static readonly TimeSpan Limit = TimeSpan.FromMinutes(2);

    private readonly SemaphoreSlim one = new(1, 1);

    public bool Available => !string.IsNullOrWhiteSpace(rscript) && File.Exists(rscript) && File.Exists(Path.Combine(folder ?? string.Empty, "run.R"));

    public async Task<StudyAnalysisResult> Run(StudyDefinition study, IReadOnlyList<StudySession> sessions, CancellationToken cancel)
    {
        ArgumentNullException.ThrowIfNull(sessions);
        if (!Available)
        {
            return new(null, new("analysis-off", "The analysis needs R on this computer (Baton:Rscript and Baton:AnalysisPath)."));
        }

        var completed = sessions.Count(s => s.Status == StudyStatus.Completed);
        if (completed < MinParticipants)
        {
            return new(null, new("too-few", $"The analysis needs at least {MinParticipants} completed participants."));
        }

        await one.WaitAsync(cancel);
        var work = Directory.CreateTempSubdirectory("baton-analysis-").FullName;
        try
        {
            var data = Path.Combine(work, "export.csv");
            await File.WriteAllTextAsync(data, StudyCsv.Write(study, sessions, StudyEndpoints.AppVersion), cancel);
            return await Execute(data, work, cancel)
                ? new(new(completed, time.GetUtcNow(), Read(work, out var notes), notes), null)
                : new(null, new("analysis-failed", "R could not finish the analysis."));
        }
        finally
        {
            one.Release();
            Directory.Delete(work, recursive: true);
        }
    }

    public void Dispose() => one.Dispose();

    /// <summary>Joins models.csv (odds ratios) and rt.csv (time ratios); the intercept is screen A itself and is left out.</summary>
    public static IReadOnlyList<StudyEffect> Read(string folder, out string notes)
    {
        var models = Rows(Path.Combine(folder, "models.csv"));
        var times = Rows(Path.Combine(folder, "rt.csv")).ToDictionary(r => r["arm"]);
        notes = models.Select(r => r["notes"]).FirstOrDefault(n => n.Length > 0) ?? string.Empty;
        return models
            .Where(r => r["term"] is not "A (intercept)")
            .Select(r =>
            {
                var t = times.GetValueOrDefault(r["term"]);
                return new StudyEffect(
                    r["term"], Number(r["odds_ratio"]), Number(r["ci_low"]), Number(r["ci_high"]), Number(r["p_value"]),
                    Maybe(t?["time_ratio"]), Maybe(t?["ci_low"]), Maybe(t?["ci_high"]));
            })
            .Where(e => double.IsFinite(e.OddsRatio) && double.IsFinite(e.CiLow) && double.IsFinite(e.CiHigh) && double.IsFinite(e.PValue))
            .ToList();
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
            var drained = Task.WhenAll(process.StandardOutput.ReadToEndAsync(limit.Token), process.StandardError.ReadToEndAsync(limit.Token));
            await process.WaitForExitAsync(limit.Token);
            await drained;
            return process.ExitCode == 0 && File.Exists(Path.Combine(output, "models.csv"));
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

    private static double Number(string text) => double.TryParse(text, NumberStyles.Float, CultureInfo.InvariantCulture, out var n) ? n : double.NaN;

    private static double? Maybe(string? text) => text is not null && double.IsFinite(Number(text)) ? Number(text) : null;
}
