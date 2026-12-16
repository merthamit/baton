using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Baton.Api.Study;

public enum MemberRole
{
    /// <summary>Has registered and waits for the admin: opens nothing.</summary>
    Waiting,

    /// <summary>The explanation and the report; no codes, no single answers, no download of them.</summary>
    Viewer,

    /// <summary>Everything except the members.</summary>
    Researcher,
}

/// <summary>Somebody who has registered.</summary>
public sealed record StudyAccount(string Id, string Name, DateTimeOffset AskedAt, MemberRole Role);

public sealed record MemberRoleRequest(MemberRole Role);

/// <summary>
/// People who have registered on the web. The admin gives each one a role or removes them. Kept in one file beside the
/// sessions; passwords only as a hash.
/// </summary>
public sealed class StudyAccounts
{
    public const int ShortestPassword = 8;
    private const int MostWaiting = 100;
    /// <summary>The admin signs in with one of these names; nobody can register with them.</summary>
    private static readonly string[] AdminNames = ["admin", "yönetici", "yonetici"];

    private const int Rounds = 600_000;

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { WriteIndented = true, Converters = { new JsonStringEnumConverter() } };

    private readonly string path;
    private readonly TimeProvider time;
    private readonly Lock gate = new();
    private List<Stored> all;

    public StudyAccounts(string path, TimeProvider time)
    {
        this.path = path;
        this.time = time;
        all = File.Exists(path) ? JsonSerializer.Deserialize<List<Stored>>(File.ReadAllText(path), Json) ?? [] : [];
    }

    private sealed record Stored(string Id, string Name, DateTimeOffset AskedAt, MemberRole Role, string Salt, string Hash)
    {
        public StudyAccount Shown => new(Id, Name, AskedAt, Role);
    }

    public IReadOnlyList<StudyAccount> All
    {
        get
        {
            lock (gate)
            {
                return all.Select(a => a.Shown).OrderBy(a => a.Role).ThenBy(a => a.AskedAt).ToList();
            }
        }
    }

    public MemberRole RoleOf(string id)
    {
        lock (gate)
        {
            return all.FirstOrDefault(a => a.Id == id)?.Role ?? MemberRole.Waiting;
        }
    }

    public StudyRefusal? Register(string? name, string? password)
    {
        var clean = Clean(name);
        if (!IsName(clean))
        {
            return BadName;
        }

        if (password is not { Length: >= ShortestPassword and <= 200 })
        {
            return new("bad-password", $"A password has at least {ShortestPassword} characters.");
        }

        var salt = RandomNumberGenerator.GetBytes(16);
        var account = new Stored(Guid.NewGuid().ToString("N"), clean, time.GetUtcNow(), MemberRole.Waiting, Convert.ToHexString(salt), Hash(password, salt));
        lock (gate)
        {
            if (IsAdmin(clean) || all.Any(a => Same(a.Name, clean)))
            {
                return NameTaken;
            }

            if (all.Count(a => a.Role == MemberRole.Waiting) >= MostWaiting)
            {
                return new("too-many", "Too many people are waiting for an answer.");
            }

            Save([.. all, account]);
            return null;
        }
    }

    /// <summary>Changes with the password, so that a ticket from before the change is worth nothing.</summary>
    public string StampOf(string id)
    {
        lock (gate)
        {
            return all.FirstOrDefault(a => a.Id == id)?.Hash ?? string.Empty;
        }
    }

    public StudyRefusal? Rename(string id, string? name)
    {
        var clean = Clean(name);
        lock (gate)
        {
            if (!IsName(clean))
            {
                return BadName;
            }

            if (IsAdmin(clean) || all.Any(a => a.Id != id && Same(a.Name, clean)))
            {
                return NameTaken;
            }

            Save(all.Select(a => a.Id == id ? a with { Name = clean } : a).ToList());
            return null;
        }
    }

    /// <summary>The caller has checked the password of before and the length of the new one.</summary>
    public void ChangePassword(string id, string password)
    {
        var salt = RandomNumberGenerator.GetBytes(16);
        var hash = Hash(password, salt);
        lock (gate)
        {
            Save(all.Select(a => a.Id == id ? a with { Salt = Convert.ToHexString(salt), Hash = hash } : a).ToList());
        }
    }

    /// <summary>The account with this name, for the list of visits.</summary>
    public StudyAccount? Named(string? name)
    {
        lock (gate)
        {
            return all.FirstOrDefault(a => Same(a.Name, Clean(name)))?.Shown;
        }
    }

    public string NameOf(string id)
    {
        lock (gate)
        {
            return all.FirstOrDefault(a => a.Id == id)?.Name ?? string.Empty;
        }
    }

    /// <summary>The account of this name and password, whatever its role; null when either is wrong.</summary>
    public StudyAccount? Find(string? name, string? password)
    {
        Stored? account;
        lock (gate)
        {
            account = all.FirstOrDefault(a => Same(a.Name, Clean(name)));
        }

        // Hashed also for an unknown name, so that the time does not tell which names exist.
        var hash = Hash(password ?? string.Empty, account is null ? new byte[16] : Convert.FromHexString(account.Salt));
        return account is not null && CryptographicOperations.FixedTimeEquals(Convert.FromHexString(hash), Convert.FromHexString(account.Hash)) ? account.Shown : null;
    }

    public bool Give(string id, MemberRole role)
    {
        lock (gate)
        {
            if (!Enum.IsDefined(role) || all.All(a => a.Id != id))
            {
                return false;
            }

            Save(all.Select(a => a.Id == id ? a with { Role = role } : a).ToList());
            return true;
        }
    }

    public bool Remove(string id)
    {
        lock (gate)
        {
            if (all.All(a => a.Id != id))
            {
                return false;
            }

            Save(all.Where(a => a.Id != id).ToList());
            return true;
        }
    }

    private void Save(List<Stored> next)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllText(path + ".part", JsonSerializer.Serialize(next, Json));
        File.Move(path + ".part", path, overwrite: true);
        all = next;
    }

    private static StudyRefusal BadName => new("bad-name", "A name has 3 to 60 characters.");

    private static StudyRefusal NameTaken => new("name-taken", "Somebody has registered with this name.");

    private static bool IsName(string clean) => clean.Length is >= 3 and <= 60 && !clean.Any(char.IsControl);

    /// <summary>One way of writing: no invisible characters, any kind of space as one space.</summary>
    private static string Clean(string? name)
    {
        var visible = new string((name ?? string.Empty).Normalize(System.Text.NormalizationForm.FormC)
            .Where(c => char.GetUnicodeCategory(c) != System.Globalization.UnicodeCategory.Format).ToArray());
        return string.Join(' ', visible.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
    }

    public static bool IsAdmin(string? name) => Clean(name) is var clean && (clean.Length == 0 || AdminNames.Any(a => Same(a, clean)));

    // İlknur, ilknur and ILKNUR are one name: the Turkish dotted and dotless i are one letter here, also in Işık and ışık.
    private static bool Same(string a, string b) => string.Equals(Key(a), Key(b), StringComparison.Ordinal);

    private static string Key(string name) =>
        Clean(name).Normalize(System.Text.NormalizationForm.FormKC).Replace('İ', 'i').Replace('I', 'i').Replace('ı', 'i')
            .ToLowerInvariant().Replace("\u0307", string.Empty, StringComparison.Ordinal);

    internal static string Hash(string password, byte[] salt) =>
        Convert.ToHexString(Rfc2898DeriveBytes.Pbkdf2(password, salt, Rounds, HashAlgorithmName.SHA256, 32));
}
