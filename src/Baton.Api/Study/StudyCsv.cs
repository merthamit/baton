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
        "followed_cue", "worry", "confidence", "rt_ms", "first_decision", "first_rt_ms", "info_opens", "info_ms", "answered_at_utc", "item", "value", "changed_from",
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

            if (session.Profile is { } profile)
            {
                Item(csv, common, "profile", "role", profile.Role.ToString()!);
                Item(csv, common, "profile", "experience", profile.Experience.ToString()!);
                Item(csv, common, "profile", "news2_used", Bit(profile.News2Used == true));
                Item(csv, common, "profile", "ai_at_work", Bit(profile.AiAtWork == true));
                Item(csv, common, "profile", "ai_trust", Num(profile.AiTrust ?? 0));
            }

            foreach (var trial in session.Trials)
            {
                // A case that somebody who agreed to take part never answered gets a row of its own kind: it is neither a wrong
                // decision nor a rejected cue, and its answer columns stay empty.
                var answer = session.Answers.GetValueOrDefault(trial.Index);
                if ((answer is null && session.ConsentAt is null) || study.Case(trial.CaseId) is not { } c)
                {
                    continue;
                }

                var row = new Dictionary<string, string>(common)
                {
                    ["row_type"] = answer is null ? "unanswered" : "trial",
                    ["trial_index"] = Num(trial.Index),
                    ["case_id"] = c.Id,
                    ["condition"] = trial.Condition.ToString(),
                    ["news2_total"] = StudyScoring.Points(c)[^1].Total is { } total ? Num(total) : string.Empty,
                    ["expert_decision"] = c.ExpertDecision.ToString(),
                };
                if (answer is not null)
                {
                    row["decision"] = answer.Decision.ToString();
                    row["is_correct"] = Bit(answer.Decision == c.ExpertDecision);
                    row["worry"] = Num(answer.Worry);
                    row["confidence"] = Num(answer.Confidence);
                    row["rt_ms"] = Num(answer.RtMs);
                    row["first_decision"] = answer.FirstDecision.ToString();
                    row["first_rt_ms"] = Num(answer.FirstRtMs);
                    row["info_opens"] = answer.InfoOpens is { } opens ? Num(opens) : string.Empty;
                    row["info_ms"] = answer.InfoMs is { } open ? Num(open) : string.Empty;
                    row["changed_from"] = answer.ChangedFrom?.ToString() ?? string.Empty;
                    row["answered_at_utc"] = answer.AnsweredAt.UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture);
                }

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
                    row["followed_cue"] = answer is null ? string.Empty : Bit(answer.Decision == shown.Suggests);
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

            if (session.Closing is { } closing)
            {
                foreach (var (name, ranked) in new[] { ("useful", closing.Useful), ("fastest", closing.Fastest), ("preferred", closing.Preferred) })
                {
                    foreach (var condition in session.Conditions)
                    {
                        // 1 is best. The participant ranked descriptions; the letters join these rows to the answers.
                        Item(csv, common, "closing", $"rank_{name}_{condition}", Num(ranked!.ToList().IndexOf(StudyForms.ScreenOf(condition)) + 1));
                    }
                }

                foreach (var (name, value) in new[]
                {
                    ("concern_right_pct", closing.ConcernRight is { } concern ? Num(concern) : null),
                    ("ai_right_pct", closing.AiRight is { } ai ? Num(ai) : null),
                    ("how_used", closing.HowUsed),
                    ("comments", closing.Comments),
                })
                {
                    if (!string.IsNullOrWhiteSpace(value))
                    {
                        Item(csv, common, "closing", name, value);
                    }
                }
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
