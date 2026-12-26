using System.ComponentModel;
using System.Diagnostics;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;

namespace Baton.Api.Study;

/// <summary>Who already uses the port Baton wants.</summary>
public enum PortHolder
{
    Nobody,
    Baton,
    Other,
}

/// <summary>Where the study's page is, for this computer's browser and for tablets on the same network.</summary>
public static class StudyNetwork
{
    /// <summary>Empty while Baton listens to this computer only, which is the default.</summary>
    public static IReadOnlyList<string> Addresses(IServer server)
    {
        ArgumentNullException.ThrowIfNull(server);
        var open = Bindings(server).Where(b => !IsLocal(b.Host)).Select(b => (int?)b.Port).FirstOrDefault();
        return open is not { } port
            ? []
            : NetworkInterface.GetAllNetworkInterfaces()
                .Where(n => n.OperationalStatus == OperationalStatus.Up && n.NetworkInterfaceType != NetworkInterfaceType.Loopback)
                .Select(n => n.GetIPProperties())
                .Where(p => p.GatewayAddresses.Count > 0) // leaves out virtual adapters that lead nowhere
                .SelectMany(p => p.UnicastAddresses)
                .Where(a => a.Address.AddressFamily == AddressFamily.InterNetwork)
                .Select(a => $"http://{a.Address}:{port}/study")
                .Distinct()
                .ToList();
    }

    /// <summary>
    /// The page's address for a Baton on the internet, from the name the researcher reached it by. The proxy in front speaks
    /// https; Baton itself speaks plain http, so the same Baton opened on its own computer has no https to send anybody to.
    /// </summary>
    public static string OnlineAddress(HostString host) => $"{(IsLocal(host.Host) ? "http" : "https")}://{host}/study";

    /// <summary>
    /// Runs Baton for somebody who double-clicked a start file: plain Turkish text in the window, the page in the browser, and
    /// a second double click opens the page again instead of failing on the busy port.
    /// </summary>
    public static async Task RunOnDeskAsync(WebApplication app)
    {
        ArgumentNullException.ThrowIfNull(app);
        Console.OutputEncoding = System.Text.Encoding.UTF8;
        var binding = BindingAddress.Parse((app.Configuration["urls"] ?? "http://localhost:5188").Split(';')[0]);
        var page = $"http://localhost:{binding.Port}/study";
        var shared = !IsLocal(binding.Host);
        var holder = await HolderAsync(binding.Port);
        if (holder != PortHolder.Nobody)
        {
            await SayBusyAsync(holder, binding.Port, page, shared);
            return;
        }

        Say("Baton açılıyor. Sayfa birkaç saniye içinde tarayıcıda açılacak.",
            app.Services.GetRequiredService<StudyAnalyst>().MadeUp ? "DENEME: buradaki cevaplar uydurmadır, gerçek cevaplara karışmaz." : null,
            "İşiniz bitene kadar BU PENCEREYİ KAPATMAYIN.",
            $"Sayfa açılmazsa tarayıcıya şunu yazın: {page}",
            shared ? "Windows izin sorarsa yalnız \"Özel ağlar\" kutusunu işaretleyip izin verin." : null);
        app.Lifetime.ApplicationStarted.Register(() =>
        {
            if (shared)
            {
                var addresses = Addresses(app.Services.GetRequiredService<IServer>());
                Say(addresses.Count == 0 ? "Bu bilgisayar bir ağa bağlı değil; tabletler bağlanamaz." : $"Tablet ve telefonlara yazılacak adres: {string.Join("  ya da  ", addresses)}");
            }

            Open(page);
        });
        try
        {
            await app.RunAsync();
        }
        catch (IOException) when (HolderAsync(binding.Port).GetAwaiter().GetResult() is var late && late != PortHolder.Nobody)
        {
            await SayBusyAsync(late, binding.Port, page, shared); // two starts in the same second
        }
        catch (IOException e)
        {
            Environment.ExitCode = 1;
            Say("Baton açılamadı.", e.Message, "Bilgisayarı yeniden başlatıp bir daha deneyin. Kaydedilen cevaplar duruyor.");
        }
    }

    private static bool IsLocal(string host) => host is "localhost" or "127.0.0.1" or "[::1]";

    /// <summary>Who listens on this port of the computer. A Baton that is still starting gets a few seconds to answer.</summary>
    public static async Task<PortHolder> HolderAsync(int port, int tries = 8)
    {
        using var client = new HttpClient(new HttpClientHandler { UseProxy = false }) { Timeout = TimeSpan.FromSeconds(3) };
        for (var i = 0; i < tries; i++)
        {
            if (!IPGlobalProperties.GetIPGlobalProperties().GetActiveTcpListeners().Any(l => l.Port == port))
            {
                return PortHolder.Nobody;
            }

            try
            {
                using var response = await client.GetAsync(new Uri($"http://localhost:{port}/api/study"));
                var text = await response.Content.ReadAsStringAsync();

                // Open, or behind the password: either way the answer is in Baton's own words.
                return text.Contains("\"studyId\"", StringComparison.Ordinal) || text.Contains("urn:baton:", StringComparison.Ordinal) ? PortHolder.Baton : PortHolder.Other;
            }
            catch (Exception e) when (e is HttpRequestException or TaskCanceledException)
            {
                await Task.Delay(500);
            }
        }

        return PortHolder.Other;
    }

    private static async Task SayBusyAsync(PortHolder holder, int port, string page, bool shared)
    {
        if (holder == PortHolder.Baton && !shared)
        {
            Say("Baton zaten açık; sayfası tarayıcıda açılıyor. Bu pencere kendiliğinden kapanır.");
            Open(page);
            await Task.Delay(TimeSpan.FromSeconds(4)); // long enough to read
            return;
        }

        Environment.ExitCode = 1; // the start file keeps the window open
        if (holder == PortHolder.Baton)
        {
            Say("Baton zaten açık. Tabletlere açmak için önce öteki siyah pencereyi kapatın, sonra bu dosyayı yeniden açın.");
        }
        else
        {
            Say($"Baton açılamadı: bu bilgisayarda başka bir program {port} numaralı kapıyı kullanıyor.",
                "Öteki programları kapatıp yeniden deneyin. Olmazsa bilgisayarı yeniden başlatın. Kaydedilen cevaplar duruyor.");
        }
    }

    private static void Say(params string?[] lines)
    {
        Console.WriteLine();
        foreach (var line in lines.OfType<string>())
        {
            Console.WriteLine($"  {line}");
        }
    }

    private static void Open(string page)
    {
        if (Environment.GetEnvironmentVariable("BATON_NO_BROWSER") is not null)
        {
            return;
        }

        try
        {
            Process.Start(new ProcessStartInfo(page) { UseShellExecute = true })?.Dispose();
        }
        catch (Exception e) when (e is Win32Exception or PlatformNotSupportedException)
        {
            Say($"Tarayıcı açılamadı. Şu adresi kendiniz yazın: {page}");
        }
    }

    private static IEnumerable<(string Host, int Port)> Bindings(IServer server) =>
        (server.Features.Get<IServerAddressesFeature>()?.Addresses ?? []).Select(a => BindingAddress.Parse(a)).Select(b => (b.Host, b.Port));
}
