using System.Globalization;
using System.Net;
using System.Text;
using System.Text.Json;
using Baton.Core.News2;

namespace Baton.Api.Study;

/// <summary>
/// The form sent to an expert: one web page that needs no network and no installation. It shows what the nurse sees on the
/// plainest screen, without the NEWS2 score, without any cue and without the drafted answer, so the key is the expert's own.
/// Answers stay in the expert's browser until they save them as a file.
/// </summary>
public static class StudyExpertForm
{
    public static string Write(StudyDefinition study, int? booklet)
    {
        ArgumentNullException.ThrowIfNull(study);
        var cases = (booklet is { } b ? study.Cases.Skip((b - 1) * study.CasesEach).Take(study.CasesEach) : study.Cases.Concat(study.Spares ?? []))
            .OrderBy(c => c.Id, StringComparer.Ordinal) // the order of the file would show how the cases are balanced
            .ToList();
        var body = new StringBuilder();
        for (var i = 0; i < cases.Count; i++)
        {
            Case(body, cases[i], i + 1);
        }

        var about = JsonSerializer.Serialize(new { studyId = study.StudyId, part = booklet ?? 0, ids = cases.Select(c => new { id = c.Id, print = StudyExperts.PrintOf(c) }) }, new JsonSerializerOptions(JsonSerializerDefaults.Web));
        return Page
            .Replace("{{about}}", about.Replace("<", "\\u003c", StringComparison.Ordinal), StringComparison.Ordinal)
            .Replace("{{count}}", cases.Count.ToString(CultureInfo.InvariantCulture), StringComparison.Ordinal)
            .Replace("{{cases}}", body.ToString(), StringComparison.Ordinal);
    }

    private static void Case(StringBuilder html, StudyCase c, int number)
    {
        static string E(string text) => WebUtility.HtmlEncode(text);
        var sex = c.Patient.Sex switch { "F" => "kadın", "M" => "erkek", var other => other };
        html.Append(CultureInfo.InvariantCulture, $"""<section data-case="{E(c.Id)}"><h2>Vaka {number} <small>{E(c.Id)}</small></h2><p><b>{c.Patient.Age} yaş, {E(sex)}.</b> {E(c.Patient.Story.Tr)}</p><dl>""");
        foreach (var detail in c.Patient.Details ?? [])
        {
            html.Append(CultureInfo.InvariantCulture, $"<dt>{E(detail.Label.Tr)}</dt><dd>{E(detail.Text.Tr)}</dd>");
        }

        html.Append("""</dl><div class="t"><table><thead><tr><th>Saat</th><th>Solunum</th><th>SpO₂</th><th>Oksijen</th><th>Sistolik</th><th>Nabız</th><th>Ateş</th><th>Bilinç</th></tr></thead><tbody>""");
        foreach (var o in c.Observations)
        {
            var v = o.Vitals;
            var oxygen = v.OxygenLitresPerMinute > 0 ? $"{Num(v.OxygenLitresPerMinute)} L/dk" : "oda havası";
            html.Append(CultureInfo.InvariantCulture, $"<tr><td>{E(o.Time)}</td><td>{Num(v.RespirationRate)}</td><td>%{Num(v.SpO2)}</td><td>{oxygen}</td><td>{Num(v.SystolicBp)}</td><td>{Num(v.PulseRate)}</td><td>{Num(v.TemperatureCelsius)}</td><td>{Mind(v.Consciousness)}</td></tr>");
        }

        var id = E(c.Id);
        html.Append(CultureInfo.InvariantCulture, $"""
            </tbody></table></div>
            <fieldset><legend>Saat {E(c.Observations[^1].Time)}. Hemşire şimdi ne yapmalı?</legend>{Pick(id, "decision", [("CallDoctor", "Doktoru çağırmalı"), ("IncreaseMonitoring", "Daha sık ölçmeli"), ("ContinueRoutine", "Plana göre devam etmeli")])}</fieldset>
            <fieldset><legend>Ne kadar eminsiniz? (1 hiç, 5 çok)</legend>{Pick(id, "sure", [("1", "1"), ("2", "2"), ("3", "3"), ("4", "4"), ("5", "5")])}</fieldset>
            <fieldset><legend>Vaka gerçekçi mi?</legend>{Pick(id, "realistic", [("true", "Evet"), ("false", "Düzeltilmeli")])}</fieldset>
            <label class="n">Gerekçe veya düzeltme (isteğe bağlı)<textarea rows="2" maxlength="2000" name="{id}-note"></textarea></label></section>
            """);
    }

    private static string Pick(string id, string name, (string Value, string Text)[] options) =>
        string.Concat(options.Select(o => $"""<label><input type="radio" name="{id}-{name}" value="{o.Value}"> <span>{o.Text}</span></label>"""));

    private static string Num(object? value) => value is null ? "–" : Convert.ToDecimal(value, CultureInfo.InvariantCulture).ToString("0.##", CultureInfo.GetCultureInfo("tr-TR"));

    private static string Mind(Consciousness? level) => level switch
    {
        Consciousness.Alert => "Uyanık",
        Consciousness.Confusion => "Yeni kafa karışıklığı",
        Consciousness.Voice => "Sese yanıt",
        Consciousness.Pain => "Ağrıya yanıt",
        Consciousness.Unresponsive => "Yanıtsız",
        _ => "–",
    };

    private const string Page = """
        <!DOCTYPE html>
        <html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Uzman formu</title>
        <style>
        :root{--ink:#17152c;--soft:#575a75;--line:#dcd8ee;--paper:#fff;--ground:#f3f1fc;--go:#5b45ee}
        *{box-sizing:border-box}body{font:17px/1.55 system-ui,"Segoe UI",sans-serif;margin:0;color:var(--ink);background:var(--ground)}
        main,.bar>div{max-width:900px;margin:0 auto;padding:0 16px}h1{margin:28px 0 8px;font-size:1.9rem}section,.top{background:var(--paper);border:1px solid var(--line);border-radius:16px;padding:18px 20px;margin:18px 0;break-inside:avoid}
        section[data-done]{border-color:var(--go)}h2{margin:0 0 6px}h2 small{font-weight:400;color:var(--soft);font-size:.9rem}
        dl{display:grid;grid-template-columns:8.5em 1fr;gap:6px 12px;margin:12px 0}dt{color:var(--soft)}dd{margin:0}.t{overflow-x:auto}table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}
        th,td{border-bottom:1px solid var(--line);padding:6px 8px;text-align:right;white-space:nowrap}th:first-child,td:first-child{text-align:left}tbody tr:last-child{font-weight:700;background:var(--ground)}
        fieldset{border:0;margin:16px 0 0;padding:0;display:flex;flex-wrap:wrap;gap:8px}legend{font-weight:700;padding:0 0 6px}
        fieldset label{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:6px 14px;border:1.5px solid var(--line);border-radius:12px;cursor:pointer}
        fieldset label:has(:checked){border-color:var(--go);background:#e2f1f7;font-weight:700}.n{display:block;margin-top:16px;color:var(--soft)}
        textarea,input[type=text],input[type=number]{display:block;width:100%;font:inherit;color:inherit;padding:8px 10px;border:1.5px solid var(--line);border-radius:10px;background:#fff}.who{display:flex;flex-wrap:wrap;gap:14px;margin-top:14px}.who label{flex:1 1 200px}
        .bar{position:sticky;bottom:0;background:var(--paper);border-top:1px solid var(--line);padding:12px 0}.bar>div{display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between}
        button{font:inherit;font-weight:700;min-height:48px;padding:8px 22px;border:0;border-radius:12px;background:var(--go);color:#fff;cursor:pointer}:focus-visible{outline:3px solid #f0a020;outline-offset:2px}#said{flex-basis:100%;margin:0;color:var(--soft)}
        @media(max-width:560px){dl{grid-template-columns:1fr;gap:0}dd{margin-bottom:8px}}@media print{.bar{display:none}body{background:#fff}}
        </style></head><body><main>
        <h1>Uzman değerlendirme formu</h1>
        <div class="top"><p>Aşağıdaki {{count}} hastanın hepsi uydurmadır. Her vakada, yalnız ekrandaki bilgiyle, hemşirenin yapması gereken <b>en uygun tek işi</b> seçin. Lütfen öteki uzmanlarla konuşmadan doldurun.</p>
        <ul><li><b>Doktoru çağırmalı:</b> hekim hastayı şimdi değerlendirmeli.</li><li><b>Daha sık ölçmeli:</b> hekim şimdi gerekmez, ölçüm aralığı kısaltılmalı.</li><li><b>Plana göre devam etmeli:</b> ek bir şey gerekmez.</li></ul>
        <p>Yanıtlarınız bu bilgisayarda, bu tarayıcıda saklanır; ara verip aynı dosyayı yeniden açarak sürdürebilirsiniz. Bitince alttaki düğmeyle dosyayı kaydedip araştırmacıya gönderin.</p>
        <div class="who"><label>Uzman kodunuz (ad yazmayın, örneğin U1)<input type="text" id="expert" maxlength="12" autocomplete="off"></label><label>Meslekte kaç yıl?<input type="number" id="years" min="0" max="60"></label></div></div>
        {{cases}}
        </main><div class="bar"><div><b id="count" role="status"></b><button type="button" id="save">Yanıtları dosyaya kaydet</button><p id="said" role="alert"></p></div></div>
        <script>
        const about = {{about}};
        const key = 'baton-uzman-' + about.studyId + '-' + about.part;
        const el = (id) => document.getElementById(id);
        const field = (id, name) => { const f = document.getElementsByName(id + '-' + name); return name === 'note' ? f[0].value.trim() : ([...f].find((x) => x.checked) || {}).value; };
        const read = () => about.ids.map(({ id, print }) => ({ id, print, decision: field(id, 'decision'), sure: field(id, 'sure'), realistic: field(id, 'realistic'), note: field(id, 'note') }));
        const show = () => {
          const all = read(); const done = all.filter((a) => a.decision).length;
          el('count').textContent = done + ' / ' + all.length + ' vaka yanıtlandı';
          all.forEach((a) => document.querySelector('[data-case="' + a.id + '"]').toggleAttribute('data-done', !!a.decision));
          return all;
        };
        const keep = () => { try { localStorage.setItem(key, JSON.stringify({ expert: el('expert').value, years: el('years').value, answers: show() })); } catch { show(); } };
        try {
          const old = JSON.parse(localStorage.getItem(key) || 'null');
          if (old) {
            el('expert').value = old.expert; el('years').value = old.years;
            for (const a of old.answers) {
              if (!about.ids.some((x) => x.id === a.id && x.print === a.print)) continue;
              for (const name of ['decision', 'sure', 'realistic']) for (const x of document.getElementsByName(a.id + '-' + name)) x.checked = x.value === a[name];
              document.getElementsByName(a.id + '-note')[0].value = a.note || '';
            }
          }
        } catch { /* nothing kept in this browser */ }
        document.addEventListener('input', keep);
        show();
        el('save').addEventListener('click', () => {
          const expert = el('expert').value.trim().toUpperCase();
          if (!/^[A-Z0-9-]{1,12}$/.test(expert)) { el('said').textContent = 'Önce uzman kodunuzu yazın: yalnız harf ve rakam, örneğin U1.'; el('expert').focus(); return; }
          const answers = read().filter((a) => a.decision).map((a) => ({ id: a.id, print: a.print, decision: a.decision, sure: a.sure ? Number(a.sure) : null, realistic: a.realistic ? a.realistic === 'true' : null, note: a.note || null }));
          if (!answers.length) { el('said').textContent = 'Henüz yanıtlanmış vaka yok.'; return; }
          const years = el('years').value;
          const file = new Blob([JSON.stringify({ studyId: about.studyId, expert, years: years === '' ? null : Math.round(Number(years)), answers }, null, 1)], { type: 'application/json' });
          const link = document.createElement('a'); link.href = URL.createObjectURL(file); link.download = 'uzman-' + expert + '.json'; link.click();
          const left = about.ids.length - answers.length;
          el('said').textContent = 'Dosya kaydedildi: uzman-' + expert + '.json. ' + (left ? left + ' vaka henüz yanıtsız; sonra tamamlayıp yeniden kaydedebilirsiniz.' : 'Bütün vakalar tamam. Teşekkürler.');
        });
        </script></body></html>
        """;
}
