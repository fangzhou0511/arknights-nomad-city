using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;

[assembly: AssemblyTitle("游城拓荒 · 105")]
[assembly: AssemblyProduct("游城拓荒")]

class NomadCity
{
    static int Main()
    {
        Console.Title = "游城拓荒 · 105";
        string root = AppDomain.CurrentDomain.BaseDirectory;
        if (File.Exists(Path.Combine(root, "launcher.mjs")))
        {
            try
            {
                using (var game = Process.Start(new ProcessStartInfo("node.exe", "launcher.mjs --client")
                {
                    WorkingDirectory = root,
                    UseShellExecute = false
                }))
                {
                    game.WaitForExit();
                    if (game.ExitCode == 0) return 0;
                }
            }
            catch (System.ComponentModel.Win32Exception)
            {
                Console.Error.WriteLine("请安装 Node.js 24.14 或更高版本的 24.x。");
            }
        }
        else Console.Error.WriteLine("请完整解压游城拓荒运行包。");
        if (!Console.IsInputRedirected) Console.ReadLine();
        return 1;
    }
}
