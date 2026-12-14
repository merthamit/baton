using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Baton.Api.Study;

/// <summary>The admin signs in as "admin" or without a name, everybody else with the name they registered with.</summary>
public sealed record StudySignInRequest(string? Password, string? Name = null);

/// <summary>Who is at the door; each one may do what the one before may.</summary>
public enum StudyVisitor
{
    Nobody,
    Viewer,
    Researcher,
    Admin,
}

public enum StudySignIn
{
    Wrong,
    Waiting,
    Done,
}

/// <summary>
/// Who may see the researcher's side. Nurses never pass it: their code opens their own session and nothing else.
/// <list type="bullet">
/// <item>On the web (Baton:Password is set) everybody signs in, from any address, because behind a proxy every visitor looks
/// local. The admin has that password; others register and get their role from the admin.</item>
/// <item>On a desk with Baton:AskPassword, only the computer that runs Baton, and only with the password chosen at the first
/// start: the same computer is handed to nurses.</item>
/// <item>Otherwise (development) the computer that runs Baton, without a password.</item>
/// </list>
/// </summary>
public sealed class StudyDoor : IDisposable
{
    public const string Cookie = "baton-researcher";
    public const int ShortestPassword = 12;

    private static readonly TimeSpan Stay = TimeSpan.FromHours(12);

    private readonly TimeProvider time;
    private readonly StudyAccounts accounts;
    private readonly StudyVisits visits;
    private readonly bool ask;
    private readonly string deskPath;
    private readonly byte[]? webKey;
    private readonly SemaphoreSlim tries = new(1, 1);
    private readonly SemaphoreSlim codes = new(5, 5);
    private DeskPassword? desk;

    public StudyDoor(string? password, bool askPassword, string folder, StudyAccounts accounts, StudyVisits visits, TimeProvider time)
    {
        this.time = time;
        this.accounts = accounts;
        this.visits = visits;
        ask = askPassword;
        deskPath = Path.Combine(folder, "admin.json");
        if (!string.IsNullOrWhiteSpace(password))
        {
            webKey = password.Length >= ShortestPassword
                ? SHA256.HashData(Encoding.UTF8.GetBytes("baton-door:" + password))
                : throw new InvalidOperationException($"Baton:Password needs at least {ShortestPassword} characters.");
        }
        else if (ask && File.Exists(deskPath))
        {
            desk = JsonSerializer.Deserialize<DeskPassword>(File.ReadAllText(deskPath));
        }
    }

    /// <summary>The password of a desk, only as a hash, and the key that signs its tickets.</summary>
    private sealed record DeskPassword(string Salt, string Hash, string Key);

    /// <summary>Baton is on the web.</summary>
    public bool Online => webKey is not null;

    /// <summary>The researcher's side asks for a password.</summary>
    public bool Closed => Online || ask;

    /// <summary>A desk that has no password yet: the first one to open it chooses one.</summary>
    public bool NeedsPassword => !Online && ask && desk is null;

    private byte[]? Key => webKey ?? (desk is null ? null : Convert.FromHexString(desk.Key));

    private bool IsAdminPassword(string? password) =>
        webKey is not null ? CryptographicOperations.FixedTimeEquals(webKey, SHA256.HashData(Encoding.UTF8.GetBytes("baton-door:" + password)))
        : desk is not null && CryptographicOperations.FixedTimeEquals(
            Convert.FromHexString(desk.Hash), Convert.FromHexString(StudyAccounts.Hash(password ?? string.Empty, Convert.FromHexString(desk.Salt))));

    /// <summary>Chooses the password of a desk, once. It is forgotten by deleting accounts/admin.json beside the answers.</summary>
    public async Task<StudyRefusal?> Choose(string? password, CancellationToken cancel)
    {
        if (password is not { Length: >= StudyAccounts.ShortestPassword and <= 200 })
        {
            return new("bad-password", $"A password has at least {StudyAccounts.ShortestPassword} characters.");
        }

        await tries.WaitAsync(cancel);
        try
        {
            if (!NeedsPassword)
            {
                return new("has-password", "There is a password already.");
            }

            var salt = RandomNumberGenerator.GetBytes(16);
            var chosen = new DeskPassword(Convert.ToHexString(salt), StudyAccounts.Hash(password, salt), Convert.ToHexString(RandomNumberGenerator.GetBytes(32)));
            Directory.CreateDirectory(Path.GetDirectoryName(deskPath)!);
            await File.WriteAllTextAsync(deskPath + ".part", JsonSerializer.Serialize(chosen), cancel);
            File.Move(deskPath + ".part", deskPath, overwrite: true);
            desk = chosen;
            return null;
        }
        finally
        {
            tries.Release();
        }
    }

    /// <summary>One guess at a time, each half a second: a long password cannot be guessed, whatever the number of computers.</summary>
    public async Task<StudySignIn> SignIn(string? name, string? password, HttpContext context, CancellationToken cancel)
    {
        ArgumentNullException.ThrowIfNull(context);
        if (Key is null)
        {
            return StudySignIn.Wrong;
        }

        var who = string.Empty;
        var called = string.Empty;
        await tries.WaitAsync(cancel);
        try
        {
            if (Online && !StudyAccounts.IsAdmin(name))
            {
                if (accounts.Find(name, password) is not { } account)
                {
                    var meant = accounts.Named(name);
                    visits.Add(StudyVisitKind.WrongPassword, meant?.Id, meant?.Name);
                    await Task.Delay(TimeSpan.FromMilliseconds(500), cancel);
                    return StudySignIn.Wrong;
                }

                if (account.Role == MemberRole.Waiting)
                {
                    visits.Add(StudyVisitKind.Waiting, account.Id, account.Name);
                    return StudySignIn.Waiting;
                }

                who = account.Id;
                called = account.Name;
            }
            else if (!IsAdminPassword(password))
            {
                visits.Add(StudyVisitKind.WrongPassword, string.Empty, string.Empty);
                await Task.Delay(TimeSpan.FromMilliseconds(500), cancel);
                return StudySignIn.Wrong;
            }
        }
        finally
        {
            tries.Release();
        }

        var until = time.GetUtcNow().Add(Stay);
        context.Response.Cookies.Append(Cookie, Ticket(until, who), Options(until, Online));
        visits.Add(StudyVisitKind.SignedIn, who, called);
        return StudySignIn.Done;
    }

    public void SignOut(HttpContext context)
    {
        ArgumentNullException.ThrowIfNull(context);
        context.Response.Cookies.Delete(Cookie, Options(null, Online));
    }

    /// <summary>Registering hashes a password, so it waits in the same line as a guess.</summary>
    public async Task<StudyRefusal?> Register(string? name, string? password, CancellationToken cancel)
    {
        await tries.WaitAsync(cancel);
        try
        {
            var refusal = accounts.Register(name, password);
            if (refusal is null && accounts.Named(name) is { } account)
            {
                visits.Add(StudyVisitKind.Registered, account.Id, account.Name);
            }

            return refusal;
        }
        finally
        {
            tries.Release();
        }
    }

    public StudyVisitor Who(HttpContext context)
    {
        ArgumentNullException.ThrowIfNull(context);
        return Online ? Holder(context.Request.Cookies[Cookie])
            : !StudyEndpoints.IsThisComputer(context.Connection.RemoteIpAddress, context.Connection.LocalIpAddress) ? StudyVisitor.Nobody
            : ask ? Holder(context.Request.Cookies[Cookie])
            : StudyVisitor.Admin;
    }

    /// <summary>The researcher's page is open. Where nobody signs in there is nobody to tell apart.</summary>
    public void Seen(HttpContext context)
    {
        if (Closed)
        {
            var (account, name) = Visitor(context);
            visits.Seen(account, name);
        }
    }

    /// <summary>Somebody inside takes data with them.</summary>
    public void Took(HttpContext context, StudyVisitKind what, string? detail = null)
    {
        if (Closed)
        {
            var (account, name) = Visitor(context);
            visits.Add(what, account, name, detail);
        }
    }

    // Only for somebody Who has let in: the ticket has been checked.
    private (string Account, string Name) Visitor(HttpContext context)
    {
        ArgumentNullException.ThrowIfNull(context);
        var account = context.Request.Cookies[Cookie]?.Split('.') is [_, var id, _] ? id : string.Empty;
        return (account, account.Length == 0 ? string.Empty : accounts.NameOf(account));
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
    private string Ticket(DateTimeOffset until, string account)
    {
        var says = $"{until.ToUnixTimeSeconds().ToString(CultureInfo.InvariantCulture)}.{account}";
        return $"{says}.{Convert.ToHexString(HMACSHA256.HashData(Key!, Encoding.UTF8.GetBytes(says)))}";
    }

    // An account is looked up every time: removing somebody closes the door at once.
    private StudyVisitor Holder(string? ticket) =>
        Key is null || ticket?.Split('.') is not [var seconds, var account, _] || !IsValid(ticket, seconds, account) ? StudyVisitor.Nobody
        : account.Length == 0 ? StudyVisitor.Admin
        : accounts.RoleOf(account) switch
        {
            MemberRole.Researcher => StudyVisitor.Researcher,
            MemberRole.Viewer => StudyVisitor.Viewer,
            _ => StudyVisitor.Nobody,
        };

    private bool IsValid(string ticket, string seconds, string account) =>
        long.TryParse(seconds, NumberStyles.None, CultureInfo.InvariantCulture, out var until)
        && until > time.GetUtcNow().ToUnixTimeSeconds()
        && until <= time.GetUtcNow().Add(Stay).ToUnixTimeSeconds()
        && CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(ticket), Encoding.UTF8.GetBytes(Ticket(DateTimeOffset.FromUnixTimeSeconds(until), account)));

    private static CookieOptions Options(DateTimeOffset? until, bool secure) => new()
    {
        HttpOnly = true,
        Secure = secure, // a desk has no https, and its cookie never leaves the computer
        SameSite = SameSiteMode.Strict,
        Path = "/",
        Expires = until,
    };
}
