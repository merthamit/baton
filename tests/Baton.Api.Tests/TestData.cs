using System.Runtime.CompilerServices;

namespace Baton.Api.Tests;

internal static class TestData
{
    /// <summary>No test host may open the developer's own study sessions, which live in the API project's folder.</summary>
    [ModuleInitializer]
    internal static void KeepAwayFromTheDevelopersSessions() =>
        Environment.SetEnvironmentVariable("Baton__StudyDataPath", Path.Combine(Path.GetTempPath(), "baton-study-tests", $"shared-{Environment.ProcessId}"));
}
