using System.Text;

namespace Baton.Api.Study;

/// <summary>One case in a participant's session: its place in the order and the condition it is shown in.</summary>
public sealed record StudyTrial(int Index, string CaseId, StudyCondition Condition);

/// <summary>
/// Which cases a participant sees, in which condition, and in what order. Every k participants take the next booklet. Case i of
/// a booklet (file order) is in group i mod k; participant number n shows group g in condition (g + n) mod k, so over k
/// participants every case of the booklet meets every condition once (Latin-square rotation). The order is a shuffle seeded
/// from the study id and the code: reproducible, never repeating a case.
/// </summary>
public static class StudyAssignment
{
    private const int MaxRun = 3;

    /// <summary>A bound for very long case files, where an order without a long run may be too rare to find.</summary>
    private const int MaxDraws = 1000;

    /// <summary>The digits of the code ("H07" → 7), or <paramref name="fallback"/> when it has none.</summary>
    public static int ParticipantNumber(string code, int fallback)
    {
        var digits = new string((code ?? string.Empty).Where(char.IsAsciiDigit).ToArray());
        return digits.Length > 0 && int.TryParse(digits.Length > 9 ? digits[^9..] : digits, out var n) ? n : fallback;
    }

    public static IReadOnlyList<StudyTrial> Assign(StudyDefinition study, IReadOnlyList<StudyCondition> conditions, string code, int participantNumber)
    {
        ArgumentNullException.ThrowIfNull(study);
        ArgumentNullException.ThrowIfNull(conditions);
        var k = conditions.Count;
        var round = participantNumber / k;
        var assigned = study.Cases
            .Skip(round % study.Booklets * study.CasesEach)
            .Take(study.CasesEach)
            .Select((c, i) => (c.Id, Condition: conditions[((i % k) + participantNumber) % k]))
            .ToList();

        var random = new Random(Seed($"{study.StudyId}|{code.ToUpperInvariant()}"));
        var half = study.BreakAfter ?? 0;

        // Each half of the booklet stays on its own side of the break, shuffled within itself, so both sides keep the file's
        // balance. Which half comes first changes once every booklet had its turn, so it crosses with the booklets and with the
        // rotation of the conditions.
        // Without a break the first part is empty. An order with a long run of one screen is drawn again.
        var first = assigned.Take(half).ToList();
        var second = assigned.Skip(half).ToList();
        for (var draw = 1; ; draw++)
        {
            Shuffle(first, random);
            Shuffle(second, random);
            var order = (round / study.Booklets % 2 == 0 ? first.Concat(second) : second.Concat(first)).ToList();
            if (draw == MaxDraws || !HasLongRun(order))
            {
                return Numbered(order);
            }
        }
    }

    /// <summary>The same screen more than three times in a row would look as if the notes had stopped coming.</summary>
    private static bool HasLongRun(List<(string Id, StudyCondition Condition)> order)
    {
        var run = 0;
        for (var i = 0; i < order.Count; i++)
        {
            run = i > 0 && order[i].Condition == order[i - 1].Condition ? run + 1 : 1;
            if (run > MaxRun)
            {
                return true;
            }
        }

        return false;
    }

    private static void Shuffle<T>(List<T> items, Random random)
    {
        for (var i = items.Count - 1; i > 0; i--)
        {
            var j = random.Next(i + 1);
            (items[i], items[j]) = (items[j], items[i]);
        }
    }

    private static List<StudyTrial> Numbered(IEnumerable<(string Id, StudyCondition Condition)> ordered)
    {
        return ordered.Select((a, i) => new StudyTrial(i, a.Id, a.Condition)).ToList();
    }

    /// <summary>FNV-1a over UTF-8: the same seed on every machine and .NET version (string.GetHashCode is randomised).</summary>
    private static int Seed(string text)
    {
        var hash = 2166136261u;
        foreach (var b in Encoding.UTF8.GetBytes(text))
        {
            hash = unchecked((hash ^ b) * 16777619u);
        }

        return (int)(hash & 0x7FFFFFFF);
    }
}
