using Baton.Core.Escalation;
using Baton.Core.News2;

namespace Baton.Core.Tests.Escalation;

// WP1: a concern has a grade (0 not worried now, 1 mild, 2 clear, 3 serious). The latest concern decides; a 0 closes it.
// The grade never changes NEWS2.
public class GradedConcernTests
{
    private static readonly DateTimeOffset Day = new(2026, 11, 23, 0, 0, 0, TimeSpan.FromHours(3));

    private static DateTimeOffset T(int hour, int minute) => Day.AddHours(hour).AddMinutes(minute);

    private const string Nurse = "Practitioner/synthetic-nurse";

    private static readonly ScoreMark[] Scores = [new(T(20, 0), RiskLevel.Low)];

    [Fact]
    public void A_concern_without_a_grade_is_clear()
    {
        Assert.Equal(2, new ConcernRaised(T(20, 15), Nurse, "Restless").Level);
    }

    [Fact]
    public void The_chain_carries_the_latest_grade()
    {
        EscalationRecord[] records = [new ConcernRaised(T(20, 15), Nurse, "Restless", 1), new ConcernRaised(T(21, 0), Nurse, "Pale and sweaty", 3)];

        var state = EscalationChain.At(records, Scores, T(21, 30));

        Assert.Equal(3, state.ConcernLevel);
        Assert.Equal(T(21, 0), state.ConcernRaisedAt);
        Assert.Equal("Pale and sweaty", state.ConcernNote);
    }

    [Fact]
    public void A_zero_closes_the_open_concern()
    {
        EscalationRecord[] records = [new ConcernRaised(T(20, 15), Nurse, "Restless", 2), new ConcernRaised(T(22, 0), Nurse, "Settled after analgesia", 0)];

        var state = EscalationChain.At(records, Scores, T(22, 30));

        Assert.Equal(0, state.ConcernLevel);
        Assert.Null(state.ConcernRaisedAt);
        Assert.Null(state.ConcernNote);
    }

    [Fact]
    public void Without_any_concern_the_grade_is_empty()
    {
        Assert.Null(EscalationChain.At([], Scores, T(22, 0)).ConcernLevel);
    }

    [Theory]
    [InlineData(-1)]
    [InlineData(4)]
    public void A_grade_outside_0_to_3_is_refused(int level) =>
        Assert.Throws<ArgumentOutOfRangeException>(() => new ConcernRaised(T(20, 15), Nurse, "x", level));

    [Fact]
    public void Only_open_concerns_after_the_last_zero_tighten_the_schedule()
    {
        EscalationRecord[] records =
        [
            new ConcernRaised(T(20, 15), Nurse, "Restless", 2),
            new ConcernRaised(T(21, 0), Nurse, "Settled", 0),
            new ConcernRaised(T(21, 30), Nurse, "Worried again", 1),
        ];

        Assert.Equal([T(21, 30)], ConcernSchedule.OpenConcernTimes(records));
        Assert.Empty(ConcernSchedule.OpenConcernTimes(records.Take(2).ToList()));
    }
}
