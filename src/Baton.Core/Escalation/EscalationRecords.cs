using Baton.Core.News2;

namespace Baton.Core.Escalation;

/// <summary>Who is called, in escalation order.</summary>
public enum EscalationTier
{
    OnCallDoctor,
    SeniorDoctor,
    CriticalCare,
}

/// <summary>How far the latest call has got.</summary>
public enum EscalationStep
{
    None,
    Called,

    /// <summary>The called clinician confirmed the call and is coming (nothing in NEWS2 sets a target for it).</summary>
    Acknowledged,
    Arrived,
    Assessed,
    Planned,
}

/// <summary>
/// One thing that happened in a patient's escalation chain. NEWS2 guidance asks for the time of escalation, the time and
/// grade of the response, the assessment and the plan to be recorded; these records are exactly that.
/// </summary>
/// <param name="At">When it happened.</param>
/// <param name="By">Who did it, as a FHIR reference (for example <c>Practitioner/synthetic-nurse</c>).</param>
public abstract record EscalationRecord(DateTimeOffset At, string By);

/// <summary>
/// A nurse's "I am worried about this patient" flag with its grade: 0 not worried now (closes an open concern), 1 mild,
/// 2 clear, 3 serious. Without a grade it is 2 (the original flag). The grade never changes NEWS2.
/// </summary>
public sealed record ConcernRaised(DateTimeOffset At, string By, string Note, int Level = ConcernRaised.Clear) : EscalationRecord(At, By)
{
    public const int None = 0;
    public const int Clear = 2;
    public const int Serious = 3;

    public int Level { get; init; } = Level is >= None and <= Serious
        ? Level
        : throw new ArgumentOutOfRangeException(nameof(Level), Level, "A concern grade is 0 to 3.");

    /// <summary>A grade 1–3 keeps the concern open; 0 closes it.</summary>
    public bool IsOpen => Level > None;
}

/// <summary>Which concerns still tighten the observation schedule: graded 1–3 and after the last 0.</summary>
public static class ConcernSchedule
{
    public static IReadOnlyList<DateTimeOffset> OpenConcernTimes(IEnumerable<EscalationRecord> records)
    {
        ArgumentNullException.ThrowIfNull(records);
        var concerns = records.OfType<ConcernRaised>().OrderBy(c => c.At).ToList();
        var lastClosed = concerns.FindLastIndex(c => !c.IsOpen);
        return concerns.Skip(lastClosed + 1).Select(c => c.At).ToList();
    }
}

/// <summary>A patient or a family member says they are worried.</summary>
public sealed record PatientOrFamilyConcern(DateTimeOffset At, string By, string Text) : EscalationRecord(At, By);

/// <summary>A clinician of <paramref name="Tier"/> is called. Later steps of this call carry the same <paramref name="CallId"/>.</summary>
public sealed record Called(DateTimeOffset At, string By, string CallId, EscalationTier Tier) : EscalationRecord(At, By);

/// <summary>The called clinician confirmed the call ("coming"). An automatic alert is never a call; only a call is acknowledged.</summary>
public sealed record Acknowledged(DateTimeOffset At, string By, string CallId) : EscalationRecord(At, By);

/// <summary>Why a set of observations due was not taken.</summary>
public enum NotDoneReason
{
    /// <summary>Clinical decision to let the patient sleep.</summary>
    PatientAsleep,
    PatientDeclined,
    OffTheWard,
    EquipmentUnavailable,

    /// <summary>End-of-life care: observations stopped by plan.</summary>
    EndOfLifeCare,

    /// <summary>The equipment works but no reading can be obtained: RCP NEWS2 asks for an immediate response.</summary>
    CouldNotBeObtained,
}

/// <summary>A set due was not taken, with the reason. It does not change the escalation chain.</summary>
public sealed record ObservationNotDone(DateTimeOffset At, string By, NotDoneReason Reason, string? Note) : EscalationRecord(At, By);

/// <summary>The called clinician arrived. <paramref name="Simulated"/> marks an arrival Baton assumed rather than recorded.</summary>
public sealed record Arrived(DateTimeOffset At, string By, string CallId, bool Simulated) : EscalationRecord(At, By);

/// <summary>The clinical assessment for a call.</summary>
public sealed record Assessed(DateTimeOffset At, string By, string CallId, string Text) : EscalationRecord(At, By);

/// <summary>The plan made for a call.</summary>
public sealed record Planned(DateTimeOffset At, string By, string CallId, string Text) : EscalationRecord(At, By);

/// <summary>The NEWS2 risk at a moment, used to set and tighten call targets.</summary>
public sealed record ScoreMark(DateTimeOffset At, RiskLevel? Risk);

/// <summary>Response targets in minutes (RCP NEWS2: 5–6 within 60, 7+ within 30). Configurable defaults.</summary>
public sealed class EscalationOptions
{
    /// <summary>For risk Medium (5–6) and, Baton's assumption, LowMedium (a single parameter scoring 3).</summary>
    public int MediumTargetMinutes { get; init; } = 60;

    /// <summary>For risk High (7+).</summary>
    public int HighTargetMinutes { get; init; } = 30;
}

/// <summary>One call and how far it has got.</summary>
public sealed record CallState(
    string CallId,
    EscalationTier Tier,
    DateTimeOffset CalledAt,
    DateTimeOffset? TargetAt,
    DateTimeOffset? ArrivedAt,
    bool ArrivalSimulated,
    DateTimeOffset? AssessedAt,
    string? Assessment,
    DateTimeOffset? PlannedAt,
    string? Plan,
    DateTimeOffset? AcknowledgedAt = null,
    string? AcknowledgedBy = null);

/// <summary>A patient's escalation chain at a moment. Baton reports; it never calls anyone.</summary>
public sealed record EscalationState(
    EscalationStep Step,
    DateTimeOffset? ConcernRaisedAt,
    string? ConcernNote,
    DateTimeOffset? PatientConcernAt,
    IReadOnlyList<CallState> Calls,
    CallState? OpenCall,
    int? MinutesWaited,
    bool TargetPassed,
    EscalationTier? SuggestedNextTier,
    int? ConcernLevel = null)
{
    public static EscalationState None { get; } = new(EscalationStep.None, null, null, null, [], null, null, false, null);
}
