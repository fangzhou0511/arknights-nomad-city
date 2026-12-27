using System;
using System.Drawing;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: System.Runtime.CompilerServices.InternalsVisibleTo("NativeSmoke")]

internal static class Program
{
    internal static string Home()
    {
        string home = Environment.GetEnvironmentVariable("NOMAD_NATIVE_HOME")
            ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "NomadCity", "Native");
        if (!Path.IsPathRooted(home) || Path.GetPathRoot(home).Length < 3)
            throw new ArgumentException("NOMAD_NATIVE_HOME 需要填入绝对目录。");
        return Path.GetFullPath(home);
    }

    internal static FileStream Lock(string home)
    {
        Directory.CreateDirectory(home);
        try
        {
            return File.Open(Path.Combine(home, "instance.lock"), FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None);
        }
        catch (IOException)
        {
            throw new IOException("当前资料目录已被占用。请切回已打开的窗口或等它退出后再试。");
        }
    }

    [STAThread]
    static int Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        try
        {
            string home = Home();
            using (Lock(home))
            using (var server = new LocalServer(home))
            using (var window = new GameWindow())
            {
                window.Shown += async delegate {
                    try { await window.Start(server, home); }
                    catch (Exception e)
                    {
                        if (!window.IsDisposed) window.Fail(e.Message);
                    }
                };
                Application.Run(window);
                if (window.Error != null) throw new IOException(window.Error);
            }
            return 0;
        }
        catch (Exception e)
        {
            MessageBox.Show(e.Message, "游城拓荒", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return 1;
        }
    }
}

internal sealed class GameWindow : Form
{
    readonly WebView2 view = new WebView2 { Dock = DockStyle.Fill };
    readonly ToolStrip bar = new ToolStrip { GripStyle = ToolStripGripStyle.Hidden };
    readonly Timer watch = new Timer { Interval = 1000 };
    bool full;
    FormWindowState previous;
    Rectangle bounds;
    internal string Error { get; private set; }

    internal GameWindow()
    {
        Text = "游城拓荒 · 正在启动本机服务";
        StartPosition = FormStartPosition.CenterScreen;
        Size = new Size(1440, 900);
        MinimumSize = new Size(800, 540);
        var area = Screen.FromPoint(Cursor.Position).WorkingArea;
        if (Width > area.Width || Height > area.Height) WindowState = FormWindowState.Maximized;
        bar.BackColor = Color.FromArgb(37, 39, 39);
        bar.ForeColor = Color.White;
        bar.Enabled = false;
        bar.Items.Add("缩小", null, (s, e) => Zoom(-1));
        bar.Items.Add("100%", null, (s, e) => Zoom(0));
        bar.Items.Add("放大", null, (s, e) => Zoom(1));
        bar.Items.Add("全屏  F11", null, (s, e) => ToggleFullScreen());
        Controls.Add(view);
        Controls.Add(bar);
        view.KeyDown += (s, e) => {
            if (e.KeyCode == Keys.F11 || (full && e.KeyCode == Keys.Escape))
            {
                e.Handled = true;
                BeginInvoke(new Action(ToggleFullScreen));
            }
        };
    }

    internal async Task Start(LocalServer server, string home)
    {
        await server.Start();
        if (IsDisposed) return;
        watch.Tick += (s, e) => {
            if (!server.Running) Fail("本机服务已停止，请重新启动客户端。");
        };
        watch.Start();
        Environment.SetEnvironmentVariable("WEBVIEW2_USER_DATA_FOLDER", null);
        try
        {
            var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(home, "webview"));
            if (IsDisposed) return;
            await view.EnsureCoreWebView2Async(env);
        }
        catch (WebView2RuntimeNotFoundException)
        {
            throw new IOException("请安装 Microsoft Edge WebView2 运行时后再启动。");
        }
        if (IsDisposed) return;
        var core = view.CoreWebView2;
        core.Settings.IsStatusBarEnabled = false;
        core.NewWindowRequested += (s, e) => e.Handled = true;
        core.NavigationStarting += (s, e) => {
            e.Cancel = !server.Running || !e.Uri.StartsWith(server.Origin + "/", StringComparison.Ordinal);
        };
        core.ContainsFullScreenElementChanged += (s, e) => SetFullScreen(core.ContainsFullScreenElement);
        core.NavigationCompleted += (s, e) => {
            if (!e.IsSuccess && e.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled)
                Fail("本机页面未能载入，请检查运行包是否完整。");
        };
        bar.Enabled = true;
        Text = "游城拓荒";
        core.Navigate(server.Origin + "/client");
    }

    internal void Fail(string message)
    {
        if (IsDisposed || Error != null) return;
        Error = message;
        BeginInvoke(new Action(Close));
    }

    void Zoom(int step)
    {
        view.ZoomFactor = step == 0 ? 1 : Math.Max(0.5, Math.Min(2, view.ZoomFactor + 0.1 * step));
    }

    protected override bool ProcessCmdKey(ref Message msg, Keys keys)
    {
        if (bar.Enabled && (keys == Keys.F11 || (full && keys == Keys.Escape)))
        {
            ToggleFullScreen();
            return true;
        }
        return base.ProcessCmdKey(ref msg, keys);
    }

    void ToggleFullScreen()
    {
        if (view.CoreWebView2.ContainsFullScreenElement)
            view.CoreWebView2.ExecuteScriptAsync("document.exitFullscreen()");
        else SetFullScreen(!full);
    }

    void SetFullScreen(bool on)
    {
        if (full == on) return;
        full = on;
        bar.Visible = !on;
        if (on)
        {
            var screen = Screen.FromControl(this);
            previous = WindowState;
            bounds = previous == FormWindowState.Normal ? Bounds : RestoreBounds;
            WindowState = FormWindowState.Normal;
            FormBorderStyle = FormBorderStyle.None;
            Bounds = screen.Bounds;
        }
        else
        {
            FormBorderStyle = FormBorderStyle.Sizable;
            Bounds = bounds;
            WindowState = previous;
        }
        view.Focus();
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) watch.Dispose();
        base.Dispose(disposing);
    }
}
