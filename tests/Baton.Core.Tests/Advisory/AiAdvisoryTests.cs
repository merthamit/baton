using Baton.Core.Advisory;

namespace Baton.Core.Tests.Advisory;

// WP4: when the model speaks, when it steps back for the nurse, and when it asks for a second look.
public class AiAdvisoryTests
{
    private static readonly AiAdvisoryOptions Options = new();

    // risk: 0.5 confident high, 0.10 uncertain, 0.01 confident low, null no model. concern: null none, 0–3 grade.
    [Theory]
    [InlineData(0.5, null, AdviceKind.Alert)]
    [InlineData(0.5, 0, AdviceKind.LookAgain)]
    [InlineData(0.5, 1, AdviceKind.Alert)]
    [InlineData(0.5, 2, AdviceKind.Alert)]
    [InlineData(0.5, 3, AdviceKind.Alert)]
    [InlineData(0.10, null, AdviceKind.Silent)]
    [InlineData(0.10, 0, AdviceKind.Silent)]
    [InlineData(0.10, 1, AdviceKind.Silent)]
    [InlineData(0.10, 2, AdviceKind.RaiseNurseConcern)]
    [InlineData(0.10, 3, AdviceKind.RaiseNurseConcern)]
    [InlineData(0.01, null, AdviceKind.Silent)]
    [InlineData(0.01, 0, AdviceKind.Silent)]
    [InlineData(0.01, 1, AdviceKind.Silent)]
    [InlineData(0.01, 2, AdviceKind.LookAgain)]
    [InlineData(0.01, 3, AdviceKind.LookAgain)]
    [InlineData(null, null, AdviceKind.Silent)]
    [InlineData(null, 3, AdviceKind.Silent)]
    public void The_rule_table(double? risk, int? concern, AdviceKind expected)
    {
        Assert.Equal(expected, AiAdvisory.Decide(risk, concern, Options).Kind);
    }

    [Fact]
    public void The_thresholds_are_inclusive_at_alert_and_exclusive_at_quiet()
    {
        Assert.Equal(ModelBand.ConfidentHigh, AiAdvisory.Decide(0.20, null, Options).Band);
        Assert.Equal(ModelBand.Uncertain, AiAdvisory.Decide(0.03, null, Options).Band);
        Assert.Equal(ModelBand.ConfidentLow, AiAdvisory.Decide(0.0299, null, Options).Band);
        Assert.Equal(ModelBand.None, AiAdvisory.Decide(null, null, Options).Band);
    }

    [Fact]
    public void Every_decision_says_why()
    {
        var advice = AiAdvisory.Decide(0.01, 3, Options);

        Assert.Equal("Model confident low, nurse concern 3: they disagree, look again.", advice.Reason);
    }

    [Theory]
    [InlineData(-0.1)]
    [InlineData(1.1)]
    [InlineData(double.NaN)]
    public void A_risk_outside_0_to_1_is_refused(double risk)
    {
        Assert.Throws<ArgumentOutOfRangeException>(() => AiAdvisory.Decide(risk, null, Options));
    }

    [Fact]
    public void A_concern_grade_outside_0_to_3_is_refused()
    {
        Assert.Throws<ArgumentOutOfRangeException>(() => AiAdvisory.Decide(0.1, 4, Options));
    }

    [Theory]
    [InlineData(0.2, 0.2)]
    [InlineData(0.3, 0.2)]
    [InlineData(0.0, 0.2)]
    [InlineData(0.03, 1.0)]
    public void Thresholds_must_be_ordered_inside_0_to_1(double quietBelow, double alertAt)
    {
        Assert.Throws<ArgumentOutOfRangeException>(() => new AiAdvisoryOptions(quietBelow, alertAt));
    }
}
