using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.WinForms;

// Run against the assemblies from the actual distribution, in a disposable profile.
internal static class NativeSmoke
{
    static bool play;

    static void Check(bool passed, string name)
    {
        if (!passed) throw new Exception("FAIL " + name);
        Console.WriteLine("PASS " + name);
    }

    static string FreePort()
    {
        var probe = new TcpListener(IPAddress.Loopback, 0);
        probe.Start();
        try { return ((IPEndPoint)probe.LocalEndpoint).Port.ToString(); }
        finally { probe.Stop(); }
    }

    static bool Responds(string url)
    {
        try
        {
            var request = (HttpWebRequest)WebRequest.Create(url);
            request.Proxy = null;
            request.AllowAutoRedirect = false;
            request.Timeout = 500;
            using (var result = (HttpWebResponse)request.GetResponse())
                return result.StatusCode == HttpStatusCode.OK;
        }
        catch (WebException) { return false; }
    }

    static async Task CheckWindow(GameWindow window, LocalServer server, string home)
    {
        await window.Start(server, home);
        var view = window.Controls.OfType<WebView2>().Single();
        var bar = window.Controls.OfType<ToolStrip>().Single();
        var core = view.CoreWebView2;
        var target = server.Origin + "/client";
        for (int i = 0; i < 150; i++)
        {
            await Task.Delay(100);
            if (core.Source == target && await core.ExecuteScriptAsync(
                "!!document.querySelector('.client-local[href^=\"/local/\"]')") == "true")
            {
                Check(true, "WebView2 /client with local play link");
                Check(Responds(server.Origin + "/api/client"), "desktop API");
                Check(File.Exists(Path.Combine(home, "state", "nomad-city.sqlite")), "isolated SQLite");
                Check(Directory.Exists(Path.Combine(home, "webview")), "isolated WebView2 profile");
                bar.Items[1].PerformClick();
                bar.Items[2].PerformClick();
                Check(view.ZoomFactor > 1, "zoom in");
                bar.Items[0].PerformClick();
                bar.Items[0].PerformClick();
                Check(view.ZoomFactor < 1, "zoom out");
                bar.Items[1].PerformClick();
                Check(view.ZoomFactor == 1, "zoom reset");
                var state = window.WindowState;
                bar.Items[3].PerformClick();
                Check(!bar.Visible && window.FormBorderStyle == FormBorderStyle.None, "fullscreen");
                bar.Items[3].PerformClick();
                Check(bar.Visible && window.WindowState == state, "restore window");
                if (play) await GameSmoke.Play(core, home);
                return;
            }
        }
        throw new TimeoutException("Missing /client UI");
    }

    static void CheckSession(string home)
    {
        var original = Program.Lock(home);
        string address;
        using (original)
        {
            bool duplicate = false;
            try { using (Program.Lock(home)) { } }
            catch (IOException) { duplicate = true; }
            Check(duplicate, "second instance cannot lock this profile");

            using (var server = new LocalServer(home))
            using (var window = new GameWindow { Opacity = 0, ShowInTaskbar = false })
            {
                address = server.Origin;
                Exception failure = null;
                window.Shown += async delegate {
                    try { await CheckWindow(window, server, home); }
                    catch (Exception e) { failure = e; }
                    finally { window.Close(); }
                };
                Application.Run(window);
                if (failure != null) throw failure;
                if (window.Error != null) throw new Exception(window.Error);
            }
        }
        Check(!Responds(address + "/api/health"), "owned service stopped");
        using (Program.Lock(home)) { Check(true, "profile unlocked"); }
    }

    [STAThread]
    static int Main(string[] args)
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        string root = AppDomain.CurrentDomain.BaseDirectory;
        Environment.SetEnvironmentVariable("NOMAD_NATIVE_HOME", Path.Combine(root, "profile"));
        Environment.SetEnvironmentVariable("NOMAD_PLATFORM_URL", null);
        Environment.SetEnvironmentVariable("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", null);
        string home = Program.Home();
        string port = FreePort();
        string legacy = "http://127.0.0.1:" + port;
        var info = new ProcessStartInfo(args[0], "launcher.mjs --client") {
            UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = root
        };
        info.EnvironmentVariables["PORT"] = port;
        info.EnvironmentVariables["DATABASE_PATH"] = Path.Combine(root, "legacy", "nomad-city.sqlite");
        info.EnvironmentVariables["BACKUP_DIR"] = Path.Combine(root, "legacy", "backups");
        using (var other = Process.Start(info))
        {
            try
            {
                for (int i = 0; i < 120 && !other.HasExited && !Responds(legacy + "/api/client"); i++)
                    System.Threading.Thread.Sleep(100);
                Check(!other.HasExited && Responds(legacy + "/client"), "original launcher.mjs --client");
                Environment.SetEnvironmentVariable("NOMAD_NATIVE_PORT", port);
                bool blocked = false;
                try { using (var server = new LocalServer(home)) { } }
                catch (IOException) { blocked = true; }
                Check(blocked, "occupied port rejected");
                play = args.Length > 1 && args[1] == "--play";
                Environment.SetEnvironmentVariable("NOMAD_NATIVE_PORT", FreePort());
                CheckSession(home);
                if (play) CheckSession(home);
                Check(!other.HasExited && Responds(legacy + "/api/client"), "original service still alive");
                return 0;
            }
            catch (Exception e)
            {
                Console.Error.WriteLine(e);
                return 1;
            }
            finally
            {
                // Only the isolated CLI fixture, which normally expects Ctrl+C.
                if (!other.HasExited) other.Kill();
                other.WaitForExit();
            }
        }
    }
}
