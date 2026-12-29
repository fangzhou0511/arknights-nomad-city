using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

[assembly: AssemblyTitle("游城拓荒")]
[assembly: AssemblyProduct("游城拓荒 Windows 便携版")]
[assembly: AssemblyVersion("1.18.1.0")]
[assembly: AssemblyFileVersion("1.18.1.0")]

internal static class Program
{
    internal static readonly string Edition = typeof(Program).Assembly.GetName().Version.ToString(3);
    internal static readonly Stopwatch Launch = new Stopwatch();
    internal static readonly string Root = AppDomain.CurrentDomain.BaseDirectory;
    internal static readonly string Components = Path.Combine(Root, "客户端组件");
    internal static readonly string Profile = Path.Combine(Root, "客户端数据");
    internal static readonly string Game = Path.Combine(Root, "游戏文件");
    internal const string Channel = "nomad-city-windows-portable-v1";

    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hwnd, int command);

    internal static string UpdateRequest;
    internal static bool Repair;
    internal static readonly string FirstRun=Path.Combine(Root,".nomad-first-run");
    internal static string PortConflict(){
        return "本机端口 3000 已有服务监听。请检查之前启动的游戏脚本，或在资源监视器的「网络 → 侦听端口」核对所属程序，正常退出后重试。\n\n客户端 "+Edition+"\n"+Root;
    }
    internal static string RollbackHint(){
        return File.Exists(FirstRun)?"\n本次升级尚未通过启动检查。退出后可在独立升级包中运行「回退客户端.cmd」，选择本安装目录。":"";
    }
    internal static void ConfirmClient(){
        try{File.Delete(FirstRun);}catch(IOException){}catch(UnauthorizedAccessException){}
    }
    [STAThread]
    static void Main()
    {
        string marker = Path.Combine(Root, "portable.id");
        if (!File.Exists(marker) || File.ReadAllText(marker).Trim() != Channel)
        {
            MessageBox.Show("请在独立的便携版安装目录启动。请勿覆盖其他客户端。", "游城拓荒");
            return;
        }
        Environment.SetEnvironmentVariable("WEBVIEW2_USER_DATA_FOLDER", null);
        Launch.Start();
        var launchArgs = Environment.GetCommandLineArgs();
        if (launchArgs.Length >= 2 && launchArgs[1]=="--update")
            UpdateRequest = launchArgs.Length==3 ? Path.GetFullPath(launchArgs[2]) : "";
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        bool first;
        using (var mutex = new Mutex(true, @"Local\NomadCity.Portable.3000", out first))
        {
            if (!first)
            {
                string here=Application.ExecutablePath;
                string info="本次打开 "+Edition+"\n"+here;
                var self=Process.GetCurrentProcess();
                foreach(var other in Process.GetProcessesByName(self.ProcessName))
                using(other){
                    if(other.Id==self.Id)continue;
                    try{
                        if(other.SessionId!=self.SessionId)continue;
                        string path=other.MainModule.FileName;
                        var meta=FileVersionInfo.GetVersionInfo(path);
                        if(meta.ProductName!="游城拓荒 Windows 便携版")continue;
                        bool same=string.Equals(path,here,StringComparison.OrdinalIgnoreCase);
                        if(!same||UpdateRequest!=null){
                            MessageBox.Show((same?"请在已打开的客户端按 F10 进入游戏更新。":"另一目录的客户端正在运行。请先从原窗口退出，再启动此版本。")+
                                "\n\n正在运行 "+meta.FileVersion+"\n"+path+"\n\n"+info,"游城拓荒");
                            return;
                        }
                        var hwnd=other.MainWindowHandle;
                        if(hwnd==IntPtr.Zero)continue;
                        if(IsIconic(hwnd))ShowWindow(hwnd,9);
                        SetForegroundWindow(hwnd);return;
                    }catch(InvalidOperationException){}catch(System.ComponentModel.Win32Exception){}catch(IOException){}catch(UnauthorizedAccessException){}
                }
                MessageBox.Show("已有客户端启动中或无法读取其路径。请等待启动完成或正常退出后重试。\n\n"+info,"游城拓荒");
                return;
            }
            FaultLog.Start();
            try
            {
                if(File.Exists(Path.Combine(Root,".nomad-client.pending")))
                    throw new IOException("上次客户端升级未完成，请重新运行独立升级包中的「升级客户端.cmd」恢复。");
                if (GameUpdate.Recover()) MessageBox.Show("上次更新中断，已恢复原游戏和原存档。", "游城拓荒");
                foreach (var name in new[] { "desktop.mjs", "saves.mjs", "Microsoft.Web.WebView2.Core.dll",
                    "Microsoft.Web.WebView2.WinForms.dll", "WebView2Loader.dll" })
                    CheckFile(Components, name);
                if(UpdateRequest!=null) {
                    var choice=MessageBox.Show("游戏无法启动，需要从原包修复吗？\n\n是　直接修复，不启动旧游戏\n否　正常打开游戏更新页",
                        "游城拓荒 · 更新与修复",MessageBoxButtons.YesNoCancel,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2);
                    if(choice==DialogResult.Cancel)return;
                    Repair=choice==DialogResult.Yes;
                }
                if(!Repair) foreach (var name in new[] { "portable-runtime.json", "launcher.mjs", @"node\node.exe",
                    @"apps\web\dist\index.html", @"apps\server\src\index.ts", @"node_modules\ws\package.json" })
                    CheckFile(Game, name);
                AppDomain.CurrentDomain.AssemblyResolve += delegate(object sender, ResolveEventArgs args)
                {
                    string name = new AssemblyName(args.Name).Name;
                    return name == "Microsoft.Web.WebView2.Core" || name == "Microsoft.Web.WebView2.WinForms"
                        ? Assembly.LoadFrom(Path.Combine(Components, name + ".dll")) : null;
                };
                if(!Repair)RoomBackup.RecoverRestore();
                Run();
            }
            catch (Exception e)
            {
                FaultLog.Add("START_FAILED");
                MessageBox.Show(e.GetBaseException().Message+RollbackHint(), "游城拓荒 · 启动失败",
                    MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
            finally { FaultLog.Stop(); }
        }
    }

    static void CheckFile(string directory, string name)
    {
        string path = Path.Combine(directory, name);
        if (!File.Exists(path))
            throw new FileNotFoundException("请完整解压客户端，保留游戏和组件目录。\n\n游戏受损时可双击「一键更新.cmd」选择修复。\n缺少 " + path+"\n本体缺失时，解压独立升级包，选择原安装目录修复。");
    }

    // Load WebView2 only after registering the resolver for the side-by-side SDK.
    [MethodImpl(MethodImplOptions.NoInlining)]
    static void Run()
    {
        CoreWebView2Environment.SetLoaderDllFolderPath(Components);
        try { CoreWebView2Environment.GetAvailableBrowserVersionString(); }
        catch (WebView2RuntimeNotFoundException)
        {
            FaultLog.Add("RUNTIME_MISSING");
            if (MessageBox.Show("这台电脑缺少 Microsoft Edge WebView2 运行时。要打开微软下载页吗？\n\n"
                + "也可以用游戏目录里的「开始游戏.cmd」在浏览器游玩。", "游城拓荒",
                MessageBoxButtons.YesNo, MessageBoxIcon.Information) == DialogResult.Yes)
                OpenBrowser("https://developer.microsoft.com/microsoft-edge/webview2/");
            return;
        }
        Directory.CreateDirectory(Profile);
        using (var window = new GameWindow()) Application.Run(window);
    }

    internal static void OpenBrowser(string url)
    {
        Uri uri;
        if (!Uri.TryCreate(url, UriKind.Absolute, out uri) ||
            (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps)) return;
        try { Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true }); }
        catch { MessageBox.Show("请在浏览器中打开\n" + uri.AbsoluteUri, "游城拓荒"); }
    }
}

// Only manage the process that we created. Never attach to another game or
// terminate an unrelated listener on the same port.
internal sealed class GameServer
{
    readonly Process child = new Process();
    readonly TaskCompletionSource<bool> ready = new TaskCompletionSource<bool>();
    readonly StringBuilder errors = new StringBuilder();
    bool started;
    internal volatile bool LanLost;
    internal void RebindLan(){
        try { if(Running && LanLost) { child.StandardInput.WriteLine("REBIND");child.StandardInput.Flush(); } }
        catch(IOException){}catch(InvalidOperationException){}
    }

    public bool Running { get { return started && !child.HasExited; } }

    internal long Memory
    {
        get { try { if(Running) { child.Refresh(); return child.WorkingSet64; } } catch(Exception) { } return 0; }
    }

    public async Task StartAsync(string ip)
    {
        var info = new ProcessStartInfo
        {
            FileName = Path.Combine(Program.Game, @"node\node.exe"),
            Arguments = "\"" + Path.Combine(Program.Components, "desktop.mjs") + "\"" + (ip!=null ? " --lan "+System.Net.IPAddress.Parse(ip) : ""),
            WorkingDirectory = Program.Game,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            StandardOutputEncoding = Encoding.UTF8,
            StandardErrorEncoding = Encoding.UTF8
        };
        info.EnvironmentVariables.Remove("NODE_OPTIONS");
        child.StartInfo = info;
        child.OutputDataReceived += delegate(object sender, DataReceivedEventArgs e)
        {
            if(e.Data=="NOMAD_LAN_LOST")LanLost=true;
            if(e.Data=="NOMAD_LAN_RESTORED")LanLost=false;
            if (e.Data == "NOMAD_DESKTOP_READY") ready.TrySetResult(true);
            if (e.Data == null) ready.TrySetResult(false);
        };
        child.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs e)
        {
            if (e.Data != null) lock (errors)
                if (errors.Length < 4096) errors.AppendLine(e.Data);
        };
        started = child.Start();
        child.BeginErrorReadLine();
        child.BeginOutputReadLine();
        if (await Task.WhenAny(ready.Task, Task.Delay(20000)) != ready.Task)
            throw new Exception("游戏服务启动超时，请检查游戏目录是否完整、可写。");
        if (!await ready.Task || !Running)
        {
            if (!Running) child.WaitForExit(); // flush redirected stderr
            throw Failure();
        }
    }

    public Exception Failure()
    {
        string detail;
        lock (errors) detail = errors.ToString().Trim();
        if (detail.Contains("EADDRINUSE"))
            return new Exception(Program.PortConflict());
        if (detail.Contains("EACCES") || detail.Contains("SQLITE_READONLY"))
            return new Exception("游戏目录无法写入，或端口 3000 不可用。请把整个客户端解压到有写入权限的目录。");
        return new Exception("游戏服务已停止，请重新打开客户端。\n\n" +
            detail.Substring(0, Math.Min(detail.Length, 600)));
    }

    public async Task StopAsync()
    {
        if (!started) { child.Dispose(); return; }
        started = false;
        await Task.Run(delegate
        {
            using (child)
            {
                try { child.StandardInput.Close(); }
                catch (IOException) { }
                if (!child.WaitForExit(10000))
                {
                    try { child.Kill(); }
                    catch (InvalidOperationException) { }
                    child.WaitForExit(2000);
                }
            }
        });
    }
}

// Persist only a fixed category and local timestamp. Never store exception details, hosts or route strings.
internal static class FaultLog
{
    static readonly string FileName=Path.Combine(Program.Profile,"故障历史.txt");
    static readonly string Running=Path.Combine(Program.Profile,".desktop-session");
    static readonly string[] Codes={"UNCLEAN_EXIT","START_FAILED","RUNTIME_MISSING","REPAIR_FAILED","ROOM_OFFLINE","ROOM_REPLACED",
        "ROOM_INVALID","HEALTH_TIMEOUT","EMPTY_BOARD","SERVICE_EXIT","LAN_CHANGED","RECONNECT_FAILED","MAINTENANCE_FAILED",
        "ROLLBACK_CHECK","BEACON_UNAVAILABLE","PAGE_FAILED","BACKUP_FAILED","JOIN_FAILED"};
    static readonly string[] Titles={"上次未正常退出","启动失败","缺少运行环境","游戏修复失败","房间持续断线","席位被接管",
        "席位已失效","服务响应超时","棋桌无响应","本机服务退出","网卡变化","重新连接失败","维护失败",
        "回退检查失败","自动发现不可用","页面加载异常","自动备份失败","加入检查失败"};
    const string Format="yyyy-MM-dd HH:mm:ss";
    static readonly object Gate=new object();
    static System.Collections.Generic.List<string> Read() {
        var rows=new System.Collections.Generic.List<string>();
        if(!File.Exists(FileName) || new FileInfo(FileName).Length>8192)return rows;
        foreach(string line in File.ReadAllLines(FileName)) {
            DateTime date;
            if(line.Length>20 && line[19]==' ' && Array.IndexOf(Codes,line.Substring(20))>=0 &&
                DateTime.TryParseExact(line.Substring(0,19),Format,System.Globalization.CultureInfo.InvariantCulture,
                    System.Globalization.DateTimeStyles.None,out date))rows.Add(line);
        }
        while(rows.Count>20)rows.RemoveAt(0);
        return rows;
    }
    internal static void Add(string code) {
        if(Array.IndexOf(Codes,code)<0)return;
        lock(Gate)try {
            Directory.CreateDirectory(Program.Profile);
            var rows=Read();
            rows.Add(DateTime.Now.ToString(Format,System.Globalization.CultureInfo.InvariantCulture)+" "+code);
            if(rows.Count>20)rows.RemoveAt(0);
            string temp=FileName+"."+Guid.NewGuid().ToString("N");
            File.WriteAllLines(temp,rows);
            if(File.Exists(FileName))File.Replace(temp,FileName,null);else File.Move(temp,FileName);
        }catch(Exception) {}
    }
    internal static string Summary(int count) {
        lock(Gate)try {
            var rows=Read(); var output=new StringBuilder();
            for(int i=rows.Count-1;i>=Math.Max(0,rows.Count-count);i--) {
                string line=rows[i],code=line.Substring(20);
                output.AppendLine(line.Substring(0,19)+"   "+Titles[Array.IndexOf(Codes,code)]+"  "+code);
            }
            return rows.Count==0?"暂无故障记录":output.ToString().TrimEnd();
        }catch(Exception) { return "故障记录暂不可用"; }
    }
    internal static void Start() {
        try {
            Directory.CreateDirectory(Program.Profile);
            if(File.Exists(Running))Add("UNCLEAN_EXIT");
            else using(File.Create(Running)) {}
        }catch(Exception) {}
    }
    internal static void Stop() { try { File.Delete(Running); }catch(Exception) {} }
}
