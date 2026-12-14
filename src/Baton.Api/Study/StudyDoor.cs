using System.Globalization;
using System.Security.Cryptography;
using System.Text;

namespace Baton.Api.Study;

public sealed record StudySignInRequest(string? Password);

/// <summary>
/// Who may see the researcher's side. On a desk: only the computer that runs Baton. On the web (Baton:Password is set): only
/// who has signed in, from any address, because behind a proxy every visitor looks local. Nurses never need the password;
/// their code opens their own session and nothing else.
/// </summary>
public sealed class StudyDoor : IDisposable
{
    public const string Cookie = "baton-researcher";
    public const int ShortestPassword = 12;

    private static readonly TimeSpan Stay = TimeSpan.FromHours(12);

    private readonly TimeProvider time;
    private readonly byte[]? key;
    private readonly SemaphoreSlim tries = new(1, 1);
    private readonly SemaphoreSlim codes = new(5, 5);

    public StudyDoor(string? password, TimeProvider time)
    {
        this.time = time;
        if (string.IsNullOrWhiteSpace(password))
        {
            return;
        }

        if (password.Length < ShortestPassword)
        {
            throw new InvalidOperationException($"Baton:Password needs at least {ShortestPassword} characters.");
        }

        key = SHA256.HashData(Encoding.UTF8.GetBytes("baton-door:" + password));
    }

    /// <summary>Baton is on the web: the researcher signs in.</summary>
    public bool Online => key is not null;

    /// <summary>One guess at a time, each half a second: a long password cannot be guessed, whatever the number of computers.</summary>
    public async Task<bool> SignIn(string? password, HttpContext context, CancellationToken cancel)
    {
        ArgumentNullException.ThrowIfNull(context);
        if (key is null)
        {
            return false;
        }

        await tries.WaitAsync(cancel);
        try
        {
            if (!CryptographicOperations.FixedTimeEquals(key, SHA256.HashData(Encoding.UTF8.GetBytes("baton-door:" + password))))
            {
                await Task.Delay(TimeSpan.FromMilliseconds(500), cancel);
                return false;
            }
        }
        finally
        {
            tries.Release();
        }

        var until = time.GetUtcNow().Add(Stay);
        context.Response.Cookies.Append(Cookie, Ticket(until), Options(until));
        return true;
    }

    public static void SignOut(HttpContext context)
    {
        ArgumentNullException.ThrowIfNull(context);
        context.Response.Cookies.Delete(Cookie, Options(null));
    }

    public bool Opens(HttpContext context)
    {
        ArgumentNullException.ThrowIfNull(context);
        return Online
            ? IsValid(context.Request.Cookies[Cookie])
            : StudyEndpoints.IsThisComputer(context.Connection.RemoteIpAddress, context.Connection.LocalIpAddress);
    }

    /// <summary>The wait after a wrong entry code; on the web only a few at a time, so that codes cannot be tried in bulk.</summary>
    public async Task WrongCode(CancellationToken cancel)
    {
        await codes.WaitAsync(cancel);
        try
        {
            await Task.Delay(TimeSpan.FromMilliseconds(400), cancel);
        }
        finally
        {
            codes.Release();
        }
    }

    public void Dispose()
    {
        tries.Dispose();
        codes.Dispose();
    }

    // Signed with the password itself: it stays valid when Baton restarts and ends when the password changes.
    private string Ticket(DateTimeOffset until)
    {
        var seconds = until.ToUnixTimeSeconds().ToString(CultureInfo.InvariantCulture);
        return $"{seconds}.{Convert.ToHexString(HMACSHA256.HashData(key!, Encoding.ASCII.GetBytes(seconds)))}";
    }

    private bool IsValid(string? ticket) =>
        ticket?.Split('.') is [var seconds, _]
        && long.TryParse(seconds, NumberStyles.None, CultureInfo.InvariantCulture, out var until)
        && until > time.GetUtcNow().ToUnixTimeSeconds()
        && until <= time.GetUtcNow().Add(Stay).ToUnixTimeSeconds()
        && CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(ticket), Encoding.ASCII.GetBytes(Ticket(DateTimeOffset.FromUnixTimeSeconds(until))));

    private static CookieOptions Options(DateTimeOffset? until) => new()
    {
        HttpOnly = true,
        Secure = true,
        SameSite = SameSiteMode.Strict,
        Path = "/",
        Expires = until,
    };
}
