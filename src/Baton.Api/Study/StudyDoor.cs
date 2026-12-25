using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Baton.Api.Study;

/// <summary>The admin signs in as "admin" or without a name, everybody else with the name they registered with.</summary>
public sealed record StudySignInRequest(string? Password, string? Name = null);

public sealed record StudyNewPasswordRequest(string? Current, string? Next);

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
    private readonly string? given;
    private readonly SemaphoreSlim tries = new(1, 1);
    private readonly SemaphoreSlim codes = new(5, 5);
    private OwnPassword? own; // chosen at a desk, or by the admin of a web address instead of Baton:Password

    public StudyDoor(string? password, bool askPassword, string folder, StudyAccounts accounts, StudyVisits visits, TimeProvider time)
    {
        this.time = time;
        this.accounts = accounts;
        this.visits = visits;
        ask = askPassword;
        deskPath = Path.Combine(folder, "admin.json");
        var chosen = File.Exists(deskPath) ? JsonSerializer.Deserialize<OwnPassword>(File.ReadAllText(deskPath)) : null;
        if (!string.IsNullOrWhiteSpace(password))
        {
            webKey = password.Length >= ShortestPassword
                ? SHA256.HashData(Encoding.UTF8.GetBytes("baton-door:" + password))
                : throw new InvalidOperationException($"Baton:Password needs at least {ShortestPassword} characters.");
            given = password;
            own = chosen?.For == HashOf(password, chosen?.Salt) ? chosen : null; // a new Baton:Password wins: so a forgotten one is replaced
        }
        else if (ask)
        {
            own = chosen is { For: null } ? chosen : null;
        }
    }

    /// <summary>A password only as a hash, and the key that signs its tickets.</summary>
    /// <param name="For">On the web: the hash of the Baton:Password it replaces.</param>
    private sealed record OwnPassword(string Salt, string Hash, string Key, string? For = null);

    private static string? HashOf(string password, string? salt) => salt is null ? null : StudyAccounts.Hash(password, Convert.FromHexString(salt));

    /// <summary>Baton is on the web.</summary>
    public bool Online => webKey is not null;

    /// <summary>The researcher's side asks for a password.</summary>
    public bool Closed => Online || ask;

    /// <summary>A desk that has no password yet: the first one to open it chooses one.</summary>
    public bool NeedsPassword => !Online && ask && own is null;

    private byte[]? Key => own is null ? webKey : Convert.FromHexString(own.Key);

    private bool IsAdminPassword(string? password) =>
        own is not null ? CryptographicOperations.FixedTimeEquals(Convert.FromHexString(own.Hash), Convert.FromHexString(HashOf(password ?? string.Empty, own.Salt)!))
        : webKey is not null && CryptographicOperations.FixedTimeEquals(webKey, SHA256.HashData(Encoding.UTF8.GetBytes("baton-door:" + password)));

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

            await Keep(password, cancel);
            return null;
        }
        finally
        {
            tries.Release();
        }
    }

    private async Task Keep(string password, CancellationToken cancel)
    {
        var salt = Convert.ToHexString(RandomNumberGenerator.GetBytes(16));
        var chosen = new OwnPassword(
            salt, HashOf(password, salt)!, Convert.ToHexString(RandomNumberGenerator.GetBytes(32)), given is null ? null : HashOf(given, salt));
        Directory.CreateDirectory(Path.GetDirectoryName(deskPath)!);
        await File.WriteAllTextAsync(deskPath + ".part", JsonSerializer.Serialize(chosen), cancel);
        File.Move(deskPath + ".part", deskPath, overwrite: true);
        own = chosen;
    }

    /// <summary>
    /// Somebody inside changes their own password. Every other sign-in with the old one ends; this one goes on. Guesses wait
    /// in the same line as at the door.
    /// </summary>
    public async Task<StudyRefusal?> ChangePassword(StudyNewPasswordRequest request, HttpContext context, CancellationToken cancel)
    {
        ArgumentNullException.ThrowIfNull(request);
        var (account, name) = Visitor(context);
        var shortest = Online && account.Length == 0 ? ShortestPassword : StudyAccounts.ShortestPassword;
        if (request.Next is not { Length: <= 200 } next || next.Length < shortest)
        {
            return new("bad-password", $"A password has at least {shortest} characters.");
        }

        await tries.WaitAsync(cancel);
        try
        {
            if (account.Length == 0 ? !IsAdminPassword(request.Current) : accounts.Find(name, request.Current)?.Id != account)
            {
                visits.Add(StudyVisitKind.WrongPassword, account, name);
                await Task.Delay(TimeSpan.FromMilliseconds(500), cancel);
                return new("wrong-password", "The password of now is wrong.");
            }

            if (account.Length == 0)
            {
                await Keep(next, cancel);
            }
            else
            {
                accounts.ChangePassword(account, next);
            }
        }
        finally
        {
            tries.Release();
        }

        Open(context, account);
        visits.Add(StudyVisitKind.ChangedPassword, account, name);
        return null;
    }

    /// <summary>The admin has no account and so no name to change.</summary>
    public StudyRefusal? Rename(string? name, HttpContext context)
    {
        var (account, before) = Visitor(context);
        if (account.Length == 0)
        {
            return new("no-account", "The admin's name is fixed.");
        }

        var refusal = accounts.Rename(account, name);
        if (refusal is null)
        {
            visits.Add(StudyVisitKind.ChangedName, account, accounts.NameOf(account), before);
        }

        return refusal;
    }

    /// <summary>Empty for the admin.</summary>
    public string NameOf(HttpContext context) => Visitor(context).Name;

    private void Open(HttpContext context, string account)
    {
        var until = time.GetUtcNow().Add(Stay);
        context.Response.Cookies.Append(Cookie, Ticket(until, account), Options(until, Online));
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

        Open(context, who);
        visits.Add(StudyVisitKind.SignedIn, who, called);
        return StudySignIn.Done;
    }

    public void SignOut(HttpContext context)
    {
        ArgumentNullException.ThrowIfNull(context);
        if (Closed && Holder(context.Request.Cookies[Cookie]) != StudyVisitor.Nobody)
        {
            var (account, name) = Visitor(context);
            visits.Left(account, name);
        }

        context.Response.Cookies.Delete(Cookie, Options(null, Online));
    }

    /// <summary>Somebody inside opened a part of the screen; the place has been checked.</summary>
    public void Went(HttpContext context, string place)
    {
        if (Closed)
        {
            var (account, name) = Visitor(context);
            visits.Went(account, name, place);
        }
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

    /// <summary>The account of somebody inside, empty for the admin; null where nobody signs in.</summary>
    public string? AccountOf(HttpContext context) => Closed ? Visitor(context).Account : null;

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
        return $"{says}.{Convert.ToHexString(HMACSHA256.HashData(Key!, Encoding.UTF8.GetBytes($"{says}.{accounts.StampOf(account)}")))}";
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
