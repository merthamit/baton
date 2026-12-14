namespace Baton.Api.Study;

/// <summary>
/// The code that opens a session on a tablet or phone: six characters without the ones that look alike (0/O, 1/I/L). It is
/// derived from the session's random id, so it cannot be guessed from the participant code.
/// </summary>
public static class StudyJoinCode
{
    private const string Letters = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
    private const int Length = 6;

    public static string Of(string id)
    {
        var hash = System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(id));
        return string.Concat(Enumerable.Range(0, Length).Select(i => Letters[((hash[2 * i] << 8) | hash[(2 * i) + 1]) % Letters.Length]));
    }

    /// <summary>What somebody typed, without the dash, spaces and small letters.</summary>
    public static string Clean(string? typed) => new((typed ?? string.Empty).ToUpperInvariant().Where(char.IsAsciiLetterOrDigit).ToArray());
}
