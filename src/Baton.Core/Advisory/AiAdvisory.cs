using System.Globalization;

namespace Baton.Core.Advisory;

/// <summary>What the AI does on screen: say nothing, alert, point at the nurse's concern, or ask for a second look.</summary>
public enum AdviceKind
{
    Silent,
    Alert,
    RaiseNurseConcern,
    LookAgain,
}

/// <summary>How sure the model is: no model output, confident low, uncertain, confident high.</summary>
public enum ModelBand
{
    None,
    ConfidentLow,
    Uncertain,
    ConfidentHigh,
}

/// <summary>
/// The model's thresholds: a risk at or above <paramref name="AlertAt"/> is confident high, below
/// <paramref name="QuietBelow"/> confident low, anything between uncertain. Choose them from the WP3 results; the
/// defaults are placeholders for an outcome with a 5–10 % event rate.
/// </summary>
public sealed record AiAdvisoryOptions(double QuietBelow = 0.03, double AlertAt = 0.20)
{
    public double QuietBelow { get; init; } = QuietBelow > 0 && QuietBelow < AlertAt
        ? QuietBelow
        : throw new ArgumentOutOfRangeException(nameof(QuietBelow), QuietBelow, "QuietBelow must be above 0 and below AlertAt.");

    public double AlertAt { get; init; } = AlertAt < 1 && AlertAt > QuietBelow
        ? AlertAt
        : throw new ArgumentOutOfRangeException(nameof(AlertAt), AlertAt, "AlertAt must be below 1 and above QuietBelow.");
}

public sealed record AiAdvice(AdviceKind Kind, ModelBand Band, string Reason);

/// <summary>
/// WP4, "when should the AI stay silent?". A confident model speaks; an uncertain model steps back and lets a clear or
/// serious nurse concern lead; when the two disagree (confident high against "not worried now", confident low against
/// a clear or serious concern) it asks for a second look. Without a model output it says nothing. NEWS2 and its
/// response are never changed by this rule.
/// </summary>
public static class AiAdvisory
{
    private const int NotWorried = 0;
    private const int Clear = 2;

    public static AiAdvice Decide(double? risk, int? concernLevel, AiAdvisoryOptions options)
    {
        ArgumentNullException.ThrowIfNull(options);
        if (risk is { } r && !(r >= 0 && r <= 1))
        {
            throw new ArgumentOutOfRangeException(nameof(risk), risk, "A risk is between 0 and 1.");
        }

        if (concernLevel is < 0 or > 3)
        {
            throw new ArgumentOutOfRangeException(nameof(concernLevel), concernLevel, "A concern grade is 0 to 3.");
        }

        var band = risk switch
        {
            null => ModelBand.None,
            var value when value >= options.AlertAt => ModelBand.ConfidentHigh,
            var value when value < options.QuietBelow => ModelBand.ConfidentLow,
            _ => ModelBand.Uncertain,
        };
        var worried = concernLevel >= Clear;
        var kind = band switch
        {
            ModelBand.ConfidentHigh when concernLevel == NotWorried => AdviceKind.LookAgain,
            ModelBand.ConfidentHigh => AdviceKind.Alert,
            ModelBand.Uncertain when worried => AdviceKind.RaiseNurseConcern,
            ModelBand.ConfidentLow when worried => AdviceKind.LookAgain,
            _ => AdviceKind.Silent,
        };
        return new AiAdvice(kind, band, Reason(band, concernLevel, kind));
    }

    private static string Reason(ModelBand band, int? concern, AdviceKind kind)
    {
        var model = band switch
        {
            ModelBand.None => "No model output",
            ModelBand.ConfidentHigh => "Model confident high",
            ModelBand.ConfidentLow => "Model confident low",
            _ => "Model uncertain",
        };
        var nurse = concern is { } c ? "nurse concern " + c.ToString(CultureInfo.InvariantCulture) : "no nurse concern";
        var action = kind switch
        {
            AdviceKind.Alert => "alert",
            AdviceKind.RaiseNurseConcern => "the nurse's concern leads",
            AdviceKind.LookAgain => "they disagree, look again",
            _ => "stay silent",
        };
        return $"{model}, {nurse}: {action}.";
    }
}
