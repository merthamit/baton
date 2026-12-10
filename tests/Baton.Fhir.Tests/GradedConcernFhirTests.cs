using Baton.Core.Escalation;
using Baton.Core.News2;
using Baton.Tests.Shared;
using Hl7.Fhir.Model;

namespace Baton.Fhir.Tests;

// WP1: the concern's grade travels on the Flag as a second coding (urn:baton:concern-level); a 0 is an inactive Flag.
// The shared Firely validator is not safe to load from parallel test classes.
[Collection("Firely validator")]
public class GradedConcernFhirTests
{
    private const string PatientId = "synthetic-02";
    private const string Nurse = "Practitioner/synthetic-nurse";

    private static readonly DateTimeOffset Day = new(2026, 11, 23, 0, 0, 0, TimeSpan.FromHours(3));

    private static DateTimeOffset T(int hour, int minute) => Day.AddHours(hour).AddMinutes(minute);

    private static readonly EscalationRecord[] Story =
    [
        new ConcernRaised(T(20, 15), Nurse, "Restless", 3),
        new ConcernRaised(T(22, 0), Nurse, "Settled", 0),
    ];

    private static IReadOnlyList<Resource> Resources() =>
        EscalationFhir.ToResources(Story, PatientId, _ => null, [new ScoreMark(T(20, 0), RiskLevel.Low)]);

    [Fact]
    public void The_grade_is_a_coding_on_the_flag()
    {
        var flags = Resources().OfType<Flag>().OrderBy(f => f.Period!.Start).ToList();

        var serious = flags[0].Code.Coding.Single(c => c.System == EscalationFhir.ConcernLevelSystem);
        Assert.Equal(("3", "Serious"), (serious.Code, serious.Display));
        Assert.Equal(Flag.FlagStatus.Active, flags[0].Status);
        Assert.Equal("0", flags[1].Code.Coding.Single(c => c.System == EscalationFhir.ConcernLevelSystem).Code);
        Assert.Equal(Flag.FlagStatus.Inactive, flags[1].Status);
    }

    [Fact]
    public void The_grade_survives_the_round_trip()
    {
        var back = EscalationFhir.FromResources(Resources()).OfType<ConcernRaised>().OrderBy(c => c.At).ToList();

        Assert.Equal(Story, back);
    }

    [Fact]
    public void A_flag_without_a_grade_reads_as_clear()
    {
        var flag = Resources().OfType<Flag>().First();
        flag.Code.Coding.RemoveAll(c => c.System == EscalationFhir.ConcernLevelSystem);

        var concern = EscalationFhir.FromResources([flag]).OfType<ConcernRaised>().Single();

        Assert.Equal(2, concern.Level);
    }

    [Fact]
    public void Graded_flags_pass_the_validator()
    {
        foreach (var flag in Resources().OfType<Flag>())
        {
            var errors = FhirValidation.Validator.Validate(flag).Issue
                .Where(i => i.Severity is OperationOutcome.IssueSeverity.Error or OperationOutcome.IssueSeverity.Fatal)
                .Select(i => $"Flag/{flag.Id} {i.Details?.Text ?? i.Diagnostics}")
                .ToList();
            Assert.True(errors.Count == 0, string.Join(Environment.NewLine, errors));
        }
    }
}
