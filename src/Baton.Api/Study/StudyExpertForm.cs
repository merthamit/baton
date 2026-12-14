using System.Globalization;
using System.Net;
using System.Text;
using System.Text.Json;
using Baton.Core.News2;
using Baton.Scenarios;

namespace Baton.Api.Study;

/// <summary>
/// The form sent to an expert: one web page (expert-form.html) that needs no network and no installation. It shows what the
/// nurse sees on the plainest screen, without the NEWS2 score, without any cue and without the drafted answer, so the key is
/// the expert's own. Answers stay in the expert's browser until they save them as a file.
/// </summary>
public static class StudyExpertForm
{
    private static readonly string Page = ReadPage();

    /// <summary>
    /// The cases one of several experts reads. Every case goes to exactly <see cref="StudyExperts.Needed"/> experts, everyone
    /// gets the same number (give or take one step of the round), and the three who meet on a case change from round to round.
    /// </summary>
    public static IReadOnlyList<StudyCase> CasesOf(StudyDefinition study, int expert, int experts)
    {
        ArgumentNullException.ThrowIfNull(study);
        ArgumentOutOfRangeException.ThrowIfLessThan(experts, StudyExperts.Needed);
        return [.. study.Cases.Concat(study.Spares ?? [])
            .OrderBy(c => c.Id, StringComparer.Ordinal) // the order of the file would show how the cases are balanced
            .Where((_, i) =>
            {
                var first = i % experts;
                var gap = 2 + (i / experts % (experts - 2));
                var me = expert - 1;
                return me == first || me == (first + 1) % experts || me == (first + gap) % experts;
            })];
    }

    public static string Write(StudyDefinition study, int? expert = null, int experts = StudyExperts.Needed)
    {
        ArgumentNullException.ThrowIfNull(study);
        var cases = CasesOf(study, expert ?? 1, expert is null ? StudyExperts.Needed : experts);
        var body = new StringBuilder();
        for (var i = 0; i < cases.Count; i++)
        {
            Case(body, cases[i], i + 1);
        }

        // The browser keeps the answers under this name. Two experts at one computer must never open each other's.
        var part = expert is null ? "0" : $"{expert}-{experts}";
        var about = JsonSerializer.Serialize(new { studyId = study.StudyId, part, ids = cases.Select(c => new { id = c.Id, print = StudyExperts.PrintOf(c) }) }, new JsonSerializerOptions(JsonSerializerDefaults.Web));
        return Page
            .Replace("{{about}}", about.Replace("<", "\\u003c", StringComparison.Ordinal), StringComparison.Ordinal)
            .Replace("{{expert}}", expert is { } e ? $"U{e}" : string.Empty, StringComparison.Ordinal)
            .Replace("{{count}}", cases.Count.ToString(CultureInfo.InvariantCulture), StringComparison.Ordinal)
            .Replace("{{cases}}", body.ToString(), StringComparison.Ordinal);
    }

    private static string ReadPage()
    {
        using var stream = typeof(StudyExpertForm).Assembly.GetManifestResourceStream("expert-form.html")!;
        using var reader = new StreamReader(stream);
        return reader.ReadToEnd();
    }

    private static void Case(StringBuilder html, StudyCase c, int number)
    {
        static string E(string text) => WebUtility.HtmlEncode(text);
        var id = E(c.Id);
        var sex = c.Patient.Sex switch { "F" => "kadın", "M" => "erkek", var other => other };
        html.Append(CultureInfo.InvariantCulture, $"""<section data-case="{id}" hidden><h2 tabindex="-1">{c.Patient.Age} yaş · {E(sex)}</h2><p class="story">{E(c.Patient.Story.Tr)}</p><dl>""");
        foreach (var detail in c.Patient.Details ?? [])
        {
            html.Append(CultureInfo.InvariantCulture, $"<div><dt>{E(detail.Label.Tr)}</dt><dd>{E(detail.Text.Tr)}</dd></div>");
        }

        html.Append("</dl><div><table><thead><tr><th scope=\"col\">Saat</th>");
        foreach (var o in c.Observations)
        {
            html.Append(CultureInfo.InvariantCulture, $"<th scope=\"col\">{E(o.Time)}</th>");
        }

        html.Append("</tr></thead><tbody>");
        Row("Solunum", v => Num(v.RespirationRate));
        Row("SpO₂", v => $"%{Num(v.SpO2)}");
        Row("Oksijen", v => v.OxygenLitresPerMinute > 0 ? "O₂" : "hava"); // the nurse is not shown the litres either
        Row("Sistolik", v => Num(v.SystolicBp));
        Row("Nabız", v => Num(v.PulseRate));
        Row("Ateş", v => Num(v.TemperatureCelsius, "0.0"));
        Row("Bilinç", v => Mind(v.Consciousness));
        html.Append(CultureInfo.InvariantCulture, $"""
            </tbody></table><p class="muted small">Bilinç: A uyanık, C yeni kafa karışıklığı, V sese yanıt, P ağrıya yanıt, U yanıtsız. Vaka {number} · {id}</p></div>
            <fieldset><legend class="q">Saat {E(c.Observations[^1].Time)}. Hemşire şimdi ne yapmalı?</legend>{Pick(id, "decision", "three", [("CallDoctor", "Doktoru çağırmalı"), ("IncreaseMonitoring", "Daha sık ölçmeli"), ("ContinueRoutine", "Plana göre devam etmeli")])}</fieldset>
            <fieldset><legend>Ne kadar eminsiniz?</legend>{Pick(id, "sure", "five", [("1", "1"), ("2", "2"), ("3", "3"), ("4", "4"), ("5", "5")])}<div class="ends"><span>1: hiç</span><span>5: çok</span></div></fieldset>
            <fieldset><legend>Vaka gerçekçi mi?</legend>{Pick(id, "realistic", "two", [("true", "Evet"), ("false", "Düzeltilmeli")])}</fieldset>
            <label class="label">Gerekçe veya düzeltme (isteğe bağlı)<textarea rows="3" maxlength="2000" name="{id}-note"></textarea></label></section>
            """);

        void Row(string label, Func<VitalSet, string> read)
        {
            html.Append(CultureInfo.InvariantCulture, $"<tr><th scope=\"row\">{label}</th>");
            foreach (var o in c.Observations)
            {
                html.Append(CultureInfo.InvariantCulture, $"<td>{read(o.Vitals)}</td>");
            }

            html.Append("</tr>");
        }
    }

    private static string Pick(string id, string name, string layout, (string Value, string Text)[] options) =>
        $"""<div class="opts {layout}">{string.Concat(options.Select(o => $"""<label><input type="radio" name="{id}-{name}" value="{o.Value}"><span>{o.Text}</span></label>"""))}</div>""";

    private static string Num(object? value, string format = "0.##") => value is null ? "–" : Convert.ToDecimal(value, CultureInfo.InvariantCulture).ToString(format, CultureInfo.GetCultureInfo("tr-TR"));

    private static string Mind(Consciousness? level) => level switch
    {
        Consciousness.Alert => "A",
        Consciousness.Confusion => "C",
        Consciousness.Voice => "V",
        Consciousness.Pain => "P",
        Consciousness.Unresponsive => "U",
        _ => "–",
    };
}
