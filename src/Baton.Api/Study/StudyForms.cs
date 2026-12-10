namespace Baton.Api.Study;

// What the participant fills in besides the cases: five questions before them, and a comparison of the screens at the end.

public enum StudyRole
{
    Nurse,
    Student,
}

/// <summary>Years of experience as a range: with 16–20 people an exact number could point to one person.</summary>
public enum StudyExperience
{
    Under1,
    From1To2,
    From3To5,
    From6To10,
    Over10,
}

/// <summary>A kind of screen as the participant knows it; they never see the condition letter.</summary>
public enum StudyScreen
{
    News2,
    Concern,
    Ai,
}

/// <summary>Five questions after consent. Ward and exact age are never asked. AI trust is 1 (not at all) to 7 (completely).</summary>
public sealed record StudyProfile(StudyRole? Role, StudyExperience? Experience, bool? News2Used, bool? AiAtWork, int? AiTrust);

/// <summary>
/// The last page: the screens ranked best first on three questions, how often each cue seemed right (0–100 %, only for
/// cues that were seen), how they were used, and an optional comment.
/// </summary>
public sealed record StudyClosing(
    IReadOnlyList<StudyScreen>? Useful,
    IReadOnlyList<StudyScreen>? Fastest,
    IReadOnlyList<StudyScreen>? Preferred,
    int? ConcernRight,
    int? AiRight,
    string? HowUsed,
    string? Comments);

public static class StudyForms
{
    public const int MaxText = 2000;

    public static StudyScreen ScreenOf(StudyCondition condition) => condition switch
    {
        StudyCondition.B => StudyScreen.Concern,
        StudyCondition.C => StudyScreen.Ai,
        _ => StudyScreen.News2,
    };

    public static StudyRefusal? Check(StudyProfile? p) =>
        p is { Role: { } role, Experience: { } experience, News2Used: not null, AiAtWork: not null, AiTrust: >= 1 and <= 7 }
        && Enum.IsDefined(role) && Enum.IsDefined(experience)
            ? null
            : new("bad-profile", "All five questions need an answer; trust is 1 to 7.");

    public static StudyRefusal? Check(StudyClosing? closing, IReadOnlyList<StudyCondition> conditions)
    {
        var seen = conditions.Select(ScreenOf).Order().ToList();
        if (closing is null || new[] { closing.Useful, closing.Fastest, closing.Preferred }.Any(r => r is null || !r.Order().SequenceEqual(seen)))
        {
            return new("bad-ranking", "Each ranking needs every screen that was seen, once.");
        }

        if (!PercentFits(closing.ConcernRight, seen.Contains(StudyScreen.Concern)) || !PercentFits(closing.AiRight, seen.Contains(StudyScreen.Ai)))
        {
            return new("bad-percent", "Each cue that was seen needs a percentage from 0 to 100.");
        }

        return string.IsNullOrWhiteSpace(closing.HowUsed) || closing.HowUsed.Length > MaxText || closing.Comments?.Length > MaxText
            ? new("bad-text", $"Say how the information was used (up to {MaxText} characters).")
            : null;
    }

    private static bool PercentFits(int? value, bool seen) => seen ? value is >= 0 and <= 100 : value is null;
}
