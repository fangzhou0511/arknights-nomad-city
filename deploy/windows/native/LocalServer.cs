using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Threading.Tasks;

// Own the process handle and stdin pipe. Never look up a process by name or port.
internal sealed class LocalServer : IDisposable
{
    readonly Process child = new Process();
    readonly TaskCompletionSource<bool> ready = new TaskCompletionSource<bool>();
    bool started;
    internal readonly string Origin;

    internal LocalServer(string home)
    {
        int port;
        if (!int.TryParse(Environment.GetEnvironmentVariable("NOMAD_NATIVE_PORT") ?? "32178", out port)
            || port < 1 || port > 65535)
            throw new ArgumentException("NOMAD_NATIVE_PORT 需要填入 1 至 65535 之间的端口号。");
        Origin = "http://127.0.0.1:" + port;
        var probe = new TcpListener(IPAddress.Loopback, port);
        try
        {
            probe.ExclusiveAddressUse = true;
            probe.Start();
        }
        catch (SocketException)
        {
            throw new IOException("本机端口 " + port + " 不可用，请关闭占用它的程序或设置 NOMAD_NATIVE_PORT。");
        }
        finally { probe.Stop(); }

        var info = new ProcessStartInfo(FindNode(), "native.mjs --client") {
            WorkingDirectory = AppDomain.CurrentDomain.BaseDirectory,
            UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true
        };
        info.EnvironmentVariables["PORT"] = port.ToString();
        info.EnvironmentVariables["DATABASE_PATH"] = Path.Combine(home, "state", "nomad-city.sqlite");
        info.EnvironmentVariables["BACKUP_DIR"] = Path.Combine(home, "backups");
        info.EnvironmentVariables.Remove("NODE_OPTIONS");
        child.StartInfo = info;
        child.OutputDataReceived += (s, e) => {
            if (e.Data == "NOMAD_NATIVE_READY") ready.TrySetResult(true);
        };
        child.Exited += (s, e) => ready.TrySetResult(false);
        child.EnableRaisingEvents = true;
    }

    static string FindNode()
    {
        foreach (string entry in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';'))
        {
            var folder = entry.Trim('"');
            if (!Path.IsPathRooted(folder)) continue;
            var node = Path.Combine(folder, "node.exe");
            if (File.Exists(node)) return node;
        }
        throw new FileNotFoundException("请安装 Node.js 24.14 或更新的 24.x，确保 PATH 含有 node.exe。");
    }

    internal bool Running { get { return started && !child.HasExited; } }

    internal async Task Start()
    {
        child.Start();
        started = true;
        child.BeginOutputReadLine();
        child.BeginErrorReadLine();
        if (await Task.WhenAny(ready.Task, Task.Delay(30000)) != ready.Task)
            throw new TimeoutException("等待本机服务启动超时。");
        if (!await ready.Task || !Running)
            throw new IOException("本机服务启动失败。请检查 Node.js 24.14 或更新的 24.x、端口、平台地址和运行包完整性。");
    }

    public void Dispose()
    {
        try
        {
            if (Running)
            {
                child.StandardInput.Close();
                if (!child.WaitForExit(15000) && !child.HasExited)
                {
                    child.Kill();
                    child.WaitForExit();
                }
            }
        }
        finally
        {
            started = false;
            child.Dispose();
        }
    }
}
