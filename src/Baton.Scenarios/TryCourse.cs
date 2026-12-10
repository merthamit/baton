using Baton.Core.Escalation;

namespace Baton.Scenarios;

public enum TryActionKind
{
    Concern,
    PatientOrFamilyConcern,
    Call,
    Assessed,
    Planned,
}

/// <summary>Something the user did in Try mode, at a moment of the shift.</summary>
/// <param name="Level">A concern's grade (0–3, WP1); without one a concern is 2.</param>
public sealed record TryAction(TryActionKind Kind, DateTimeOffset At, string? Text = null, EscalationTier? Tier = null, int? Level = null);

/// <summary>The Try patient's re-simulated shift and escalation records.</summary>
public sealed record TryResult(WardBed Bed, IReadOnlyList<EscalationRecord> Records);

/// <summary>
/// Try mode ("you are the nurse"): re-runs one bed from the user's actions. Before the start moment the scenario stands;
/// from it the scenario's own escalation (concerns, doctor calls, arrivals, treatment) is replaced by the user's. Each
/// call's arrival is simulated; treatment starts the card's arrival-to-treatment gap after the earliest arrival, and a
/// delay past the card's timely treatment worsens the patient by the card's delay rule (decision 2B). Calling earlier
/// than the card does not improve on the card's timely course: the model has no early-treatment benefit.
/// </summary>
public static class TryCourse
{
    public const string You = "Practitioner/synthetic-you";
    public const string Family = "RelatedPerson/synthetic-family";

    public static readonly TimeSpan DefaultOnCallArrival = TimeSpan.FromMinutes(20);
    public static readonly TimeSpan SeniorArrival = TimeSpan.FromMinutes(15);
    public static readonly TimeSpan CriticalCareArrival = TimeSpan.FromMinutes(10);

    public static TryResult Run(DateTimeOffset shiftStart, int seed, int bedIndex, double noiseLevel, DateTimeOffset startAt, IReadOnlyList<TryAction> actions, double treatmentDelayHours = 0)
    {
        ArgumentNullException.ThrowIfNull(actions);
        var plan = Ward.Plan(Ward.MaxBeds)[bedIndex];
        var card = CardShift.Shift(plan.Card, plan.ShiftHours);
        var startHour = (startAt - shiftStart).TotalHours;

        // Watch, to keep what happened before the start and to read the card's own response times.
        // The board's own treatment delay (Baton:TreatmentDelayHours), so the past matches what the board showed.
        var watch = Simulate(plan, card, shiftStart, seed, bedIndex, noiseLevel, delay: treatmentDelayHours, until: null);
        var onCallGap = OnCallArrivalGap(watch.Patient.Events);
        var treatmentGap = ArrivalToTreatmentGap(card);

        var records = ScenarioEscalation.From(watch, shiftStart).Where(r => r.At < startAt).ToList();
        foreach (var open in records.OfType<Called>().Where(c => !records.OfType<Arrived>().Any(a => a.CallId == c.CallId)).ToList())
        {
            records.Add(Arrival(open.CallId, open.Tier, open.At, onCallGap));
        }

        var number = 0;
        string? latestArrivedCall = null;
        foreach (var action in actions.OrderBy(a => a.At))
        {
            switch (action.Kind)
            {
                case TryActionKind.Concern:
                    records.Add(new ConcernRaised(action.At, You, action.Text ?? "", action.Level ?? ConcernRaised.Clear));
                    break;
                case TryActionKind.PatientOrFamilyConcern:
                    records.Add(new PatientOrFamilyConcern(action.At, Family, action.Text ?? ""));
                    break;
                case TryActionKind.Call:
                    var callId = $"try-{bedIndex}-{++number}";
                    var tier = action.Tier ?? EscalationTier.OnCallDoctor;
                    records.Add(new Called(action.At, You, callId, tier));
                    records.Add(Arrival(callId, tier, action.At, onCallGap));
                    break;
                case TryActionKind.Assessed when (latestArrivedCall = AnsweredLatestCall(records, action.At)) is not null:
                    records.Add(new Assessed(action.At, You, latestArrivedCall, action.Text ?? ""));
                    break;
                case TryActionKind.Planned when (latestArrivedCall = AnsweredLatestCall(records, action.At)) is not null
                    && records.OfType<Assessed>().Any(a => a.CallId == latestArrivedCall && a.At <= action.At):
                    records.Add(new Planned(action.At, You, latestArrivedCall, action.Text ?? ""));
                    break;
            }
        }

        var delay = 0.0;
        if (card.Delay is { } rule)
        {
            var arrivals = records.OfType<Arrived>().Select(a => (a.At - shiftStart).TotalHours).ToList();
            var treatment = arrivals.Count > 0 ? arrivals.Min() + treatmentGap.TotalHours : ShiftSimulator.ShiftHours;
            delay = Math.Max(0, treatment - rule.TreatmentHour);

            // An arrival before the start belongs to the board's past, which was generated with its own delay.
            if (arrivals.Count > 0 && arrivals.Min() < startHour)
            {
                delay = Math.Max(delay, treatmentDelayHours);
            }
        }

        // The user's concerns replace the card's from the start on (they drive the 3C schedule).
        var events = card.Events
            .Where(e => !(e.Hour >= startHour && e.Kind is ScenarioEventKind.Concern or ScenarioEventKind.DoctorArrived or ScenarioEventKind.TreatmentStarted))
            .Concat(actions.Where(a => a.Kind == TryActionKind.Concern).Select(a => new ScenarioEvent(
                (a.At - shiftStart).TotalHours,
                a.Level == ConcernRaised.None ? ScenarioEventKind.ConcernClosed : ScenarioEventKind.Concern,
                a.Text ?? "")))
            .OrderBy(e => e.Hour)
            .ToList();
        var bed = Simulate(plan, card with { Events = events }, shiftStart, seed, bedIndex, noiseLevel, delay, until: startHour);

        return new TryResult(bed, records.OrderBy(r => r.At).ToList());
    }

    /// <summary>
    /// Shift mode's bedside "Measure": the bed's true vitals at <paramref name="at"/>. Before <paramref name="startAt"/>
    /// the board's past stands (its own arrivals and delay); from it, treatment starts the card's arrival-to-treatment gap
    /// after the earliest real <paramref name="arrivals"/>, and with no arrival the card's delay rule keeps worsening the
    /// patient (decision 2B). Measurement noise is cosmetic: it never changes the NEWS2 total or risk.
    /// </summary>
    public static (VitalSet Vitals, Core.News2.SpO2Scale Scale) TrueVitalsAt(
        DateTimeOffset shiftStart,
        int seed,
        int bedIndex,
        DateTimeOffset startAt,
        IReadOnlyList<DateTimeOffset> arrivals,
        DateTimeOffset at,
        double treatmentDelayHours = 0,
        double noiseLevel = 1)
    {
        ArgumentNullException.ThrowIfNull(arrivals);
        var plan = Ward.Plan(Ward.MaxBeds)[bedIndex];
        var card = CardShift.Shift(plan.Card, plan.ShiftHours);
        var startHour = (startAt - shiftStart).TotalHours;
        var hour = Math.Clamp((at - shiftStart).TotalHours, 0, ShiftSimulator.ShiftHours);

        var delay = 0.0;
        if (card.Delay is { } rule)
        {
            var watch = Simulate(plan, card, shiftStart, seed, bedIndex, noiseLevel: 0, delay: treatmentDelayHours, until: null);
            var past = ScenarioEscalation.From(watch, shiftStart).OfType<Arrived>().Where(a => a.At < startAt).Select(a => a.At);
            var hours = past.Concat(arrivals.Where(a => a >= startAt)).Select(a => (a - shiftStart).TotalHours).ToList();
            var treatment = hours.Count > 0 ? hours.Min() + ArrivalToTreatmentGap(card).TotalHours : ShiftSimulator.ShiftHours;
            delay = Math.Max(0, treatment - rule.TreatmentHour);
            if (hours.Count > 0 && hours.Min() < startHour)
            {
                delay = Math.Max(delay, treatmentDelayHours);
            }
        }

        var truth = Delay.Apply(card, hour, delay);
        if (noiseLevel <= 0)
        {
            return (truth, card.Scale);
        }

        // Same rule as the simulator: keep a noisy reading only when it scores like the truth (Scale 2 with its decision).
        var decision = card.Events.FirstOrDefault(e => e.Kind == ScenarioEventKind.Scale2Decision);
        var authorisation = decision is null ? null : new Core.News2.Scale2Authorisation(decision.Text, ShiftSimulator.AtMinute(shiftStart, decision.Hour));
        var random = new Random(HashCode.Combine(Ward.SeedFor(seed, bedIndex), (int)Math.Round(hour * 60)));
        var score = Core.News2.News2Calculator.Calculate(truth.ToNews2Input(card.Scale, authorisation));
        for (var attempt = 0; attempt < 10; attempt++)
        {
            var noisy = MeasurementNoise.Apply(truth, random, noiseLevel);
            var noisyScore = Core.News2.News2Calculator.Calculate(noisy.ToNews2Input(card.Scale, authorisation));
            if (noisyScore.Total == score.Total && noisyScore.Risk == score.Risk)
            {
                return (noisy, card.Scale);
            }
        }

        return (truth, card.Scale);
    }

    /// <summary>The card's own call-to-arrival time, read from the Watch run (bed 02: 21 minutes).</summary>
    public static TimeSpan OnCallArrivalGap(IReadOnlyList<ScenarioEvent> events)
    {
        ArgumentNullException.ThrowIfNull(events);
        var called = events.FirstOrDefault(e => e.Kind == ScenarioEventKind.DoctorCalled);
        var arrived = events.FirstOrDefault(e => e.Kind == ScenarioEventKind.DoctorArrived && called is not null && e.Hour >= called.Hour);
        return called is not null && arrived is not null ? TimeSpan.FromMinutes(Math.Round((arrived.Hour - called.Hour) * 60)) : DefaultOnCallArrival;
    }

    private static TimeSpan ArrivalToTreatmentGap(ScenarioCard card)
    {
        var arrived = card.Events.FirstOrDefault(e => e.Kind == ScenarioEventKind.DoctorArrived);
        var treated = card.Events.FirstOrDefault(e => e.Kind == ScenarioEventKind.TreatmentStarted);
        return arrived is not null && treated is not null && treated.Hour >= arrived.Hour
            ? TimeSpan.FromHours(treated.Hour - arrived.Hour)
            : TimeSpan.Zero;
    }

    private static Arrived Arrival(string callId, EscalationTier tier, DateTimeOffset calledAt, TimeSpan onCallGap) => tier switch
    {
        EscalationTier.SeniorDoctor => new Arrived(calledAt + SeniorArrival, ScenarioEscalation.SeniorDoctor, callId, Simulated: true),
        EscalationTier.CriticalCare => new Arrived(calledAt + CriticalCareArrival, ScenarioEscalation.CriticalCareTeam, callId, Simulated: true),
        _ => new Arrived(calledAt + onCallGap, ScenarioEscalation.OnCallDoctor, callId, Simulated: true),
    };

    /// <summary>
    /// The latest call made at or before <paramref name="at"/>, if its clinician is already there; otherwise null. An
    /// assessment or plan belongs to the clinician just called, never to an earlier team.
    /// </summary>
    public static string? AnsweredLatestCall(IReadOnlyList<EscalationRecord> records, DateTimeOffset at)
    {
        ArgumentNullException.ThrowIfNull(records);
        var latest = records.OfType<Called>().Where(c => c.At <= at).OrderBy(c => c.At).LastOrDefault();
        return latest is not null && records.OfType<Arrived>().Any(a => a.CallId == latest.CallId && a.At <= at) ? latest.CallId : null;
    }

    private static WardBed Simulate(BedPlan plan, ScenarioCard card, DateTimeOffset shiftStart, int seed, int bedIndex, double noiseLevel, double delay, double? until)
    {
        var options = new SimulationOptions(shiftStart)
        {
            Seed = Ward.SeedFor(seed, bedIndex),
            NoiseLevel = noiseLevel,
            TreatmentDelayHours = delay,
            LateObservation = plan.Late,
            ScriptedEscalationUntilHour = until,
        };
        return new WardBed(plan.Bed, $"synthetic-{plan.Bed}", plan.PatientName, plan.Age, plan.Diagnosis ?? card.Diagnosis, ShiftSimulator.Run(card, options));
    }
}
