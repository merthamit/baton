using System.Globalization;
using System.Text;

namespace Baton.Api.Study;

/// <summary>
/// The study's one CSV, long format: a row per answered case and a row per questionnaire item. UTF-8 with a BOM so Excel
/// and R read Turkish letters; RFC 4180 quoting; a leading = + - @ is neutralised so a spreadsheet never runs it.
/// </summary>
public static class StudyCsv
{
    public static readonly IReadOnlyList<string> Columns =
    [
        "study_id", "study_version", "app_version", "participant", "condition_set", "status", "row_type", "trial_index", "case_id",
        "condition", "cue", "cue_level", "cue_correct", "cue_suggests", "news2_total", "decision", "expert_decision", "is_correct",
        "followed_cue", "confidence", "rt_ms", "answered_at_utc", "item", "value",
    ];

    public static string Write(StudyDefinition study, IEnumerable<StudySession> sessions, string appVersion)
    {
        ArgumentNullException.ThrowIfNull(study);
        ArgumentNullException.ThrowIfNull(sessions);
        var csv = new StringBuilder("﻿");
        Line(csv, Columns);
        foreach (var session in sessions)
        {
            var status = session.Status switch
            {
                StudyStatus.Completed => "completed",
                StudyStatus.Withdrawn => "withdrawn",
                _ => "in_progress",
            };
            var common = new Dictionary<string, string>
            {
                ["study_id"] = study.StudyId,
                ["study_version"] = study.Version,
                ["app_version"] = appVersion,
                ["participant"] = session.Code,
                ["condition_set"] = session.ConditionSet,
                ["status"] = status,
            };

            foreach (var trial in session.Trials)
            {
                if (!session.Answers.TryGetValue(trial.Index, out var answer) || study.Case(trial.CaseId) is not { } c)
                {
                    continue;
                }

                var row = new Dictionary<string, string>(common)
                {
                    ["row_type"] = "trial",
                    ["trial_index"] = Num(trial.Index),
                    ["case_id"] = c.Id,
                    ["condition"] = trial.Condition.ToString(),
                    ["news2_total"] = StudyScoring.Points(c)[^1].Total is { } total ? Num(total) : string.Empty,
                    ["decision"] = answer.Decision.ToString(),
                    ["expert_decision"] = c.ExpertDecision.ToString(),
                    ["is_correct"] = Bit(answer.Decision == c.ExpertDecision),
                    ["confidence"] = Num(answer.Confidence),
                    ["rt_ms"] = Num(answer.RtMs),
                    ["answered_at_utc"] = answer.AnsweredAt.UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture),
                };

                (string Cue, string Level, bool Correct, StudyDecision Suggests)? cue = trial.Condition switch
                {
                    StudyCondition.B when c.Concern is { } k => ("concern", Num(k.Level), k.Correct, k.Suggests),
                    StudyCondition.C when c.AiAlert is { } a => ("ai", a.Level.ToString(), a.Correct, a.Suggests),
                    _ => null,
                };
                row["cue"] = cue?.Cue ?? "none";
                if (cue is { } shown)
                {
                    row["cue_level"] = shown.Level;
                    row["cue_correct"] = Bit(shown.Correct);
                    row["cue_suggests"] = shown.Suggests.ToString();
                    row["followed_cue"] = Bit(answer.Decision == shown.Suggests);
                }

                Line(csv, Columns.Select(col => row.GetValueOrDefault(col, string.Empty)));
            }

            if (session.Sus is { } sus)
            {
                for (var i = 0; i < sus.Length; i++)
                {
                    Item(csv, common, "sus", $"sus_{i + 1}", Num(sus[i]));
                }

                Item(csv, common, "sus", "sus_score", Num(SusScore(sus)));
            }

            if (session.Tlx is { } tlx)
            {
                foreach (var key in StudyDefinition.TlxKeys.Where(tlx.ContainsKey))
                {
                    Item(csv, common, "tlx", $"tlx_{key}", Num(tlx[key]));
                }

                Item(csv, common, "tlx", "tlx_raw", Num(Math.Round((decimal)tlx.Values.Sum() / tlx.Count, 2)));
            }
        }

        return csv.ToString();
    }

    /// <summary>SUS (Brooke 1996): odd items score − 1, even items 5 − score, sum × 2.5 (0–100).</summary>
    public static decimal SusScore(IReadOnlyList<int> sus)
    {
        ArgumentNullException.ThrowIfNull(sus);
        return sus.Select((v, i) => i % 2 == 0 ? v - 1 : 5 - v).Sum() * 2.5m;
    }

    public static string Field(string value)
    {
        ArgumentNullException.ThrowIfNull(value);
        if (value.Length > 0 && "=+-@".Contains(value[0], StringComparison.Ordinal) && !decimal.TryParse(value, NumberStyles.Number, CultureInfo.InvariantCulture, out _))
        {
            value = "'" + value;
        }

        return value.IndexOfAny([',', '"', '\r', '\n']) >= 0 ? $"\"{value.Replace("\"", "\"\"", StringComparison.Ordinal)}\"" : value;
    }

    private static void Item(StringBuilder csv, Dictionary<string, string> common, string type, string item, string value)
    {
        var row = new Dictionary<string, string>(common) { ["row_type"] = type, ["item"] = item, ["value"] = value };
        Line(csv, Columns.Select(col => row.GetValueOrDefault(col, string.Empty)));
    }

    private static void Line(StringBuilder csv, IEnumerable<string> fields) => csv.Append(string.Join(',', fields.Select(Field))).Append("\r\n");

    private static string Num(decimal n) => n.ToString("0.##", CultureInfo.InvariantCulture);

    private static string Num(int n) => n.ToString(CultureInfo.InvariantCulture);

    private static string Bit(bool b) => b ? "1" : "0";
}
