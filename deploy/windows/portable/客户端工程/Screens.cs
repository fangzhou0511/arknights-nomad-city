using System;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Forms;

internal static class Screens
{
    [StructLayout(LayoutKind.Sequential)]
    struct Rect { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr hwnd);
    [DllImport("shcore.dll")] static extern int GetDpiForMonitor(IntPtr monitor, int kind, out uint x, out uint y);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromPoint(Point pt, int flags);

    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
    struct DisplayDevice {
        public int size;
        [MarshalAs(UnmanagedType.ByValTStr,SizeConst=32)] public string name;
        [MarshalAs(UnmanagedType.ByValTStr,SizeConst=128)] public string label;
        public uint flags;
        [MarshalAs(UnmanagedType.ByValTStr,SizeConst=128)] public string path;
        [MarshalAs(UnmanagedType.ByValTStr,SizeConst=128)] public string key;
    }
    [DllImport("user32.dll",CharSet=CharSet.Unicode)]
    static extern bool EnumDisplayDevices(string name,uint index,ref DisplayDevice info,uint flags);
    internal static string ZoomKey(string device)
    {
        var info=new DisplayDevice{size=Marshal.SizeOf(typeof(DisplayDevice))};
        string id=EnumDisplayDevices(device,0,ref info,1) && !string.IsNullOrEmpty(info.path)?info.path:device;
        using(var sha=System.Security.Cryptography.SHA256.Create())
            return "board-zoom-"+BitConverter.ToString(sha.ComputeHash(System.Text.Encoding.UTF8.GetBytes(id)),0,10).Replace("-","");
    }

    internal static Rectangle Suggested(IntPtr ptr)
    {
        var r = (Rect)Marshal.PtrToStructure(ptr, typeof(Rect));
        return Rectangle.FromLTRB(r.Left, r.Top, r.Right, r.Bottom);
    }

    internal static double Ratio(IntPtr window, Point pt)
    {
        try
        {
            uint x, y;
            if (window != IntPtr.Zero && (x = GetDpiForWindow(window)) > 0) return x / 96.0;
            if (GetDpiForMonitor(MonitorFromPoint(pt, 2), 0, out x, out y) == 0 && x > 0) return x / 96.0;
        }
        catch (EntryPointNotFoundException) { }
        catch (DllNotFoundException) { }
        using (var g = Graphics.FromHwnd(IntPtr.Zero)) return g.DpiX / 96.0;
    }

    internal static Rectangle Fit(Rectangle rect, Rectangle area)
    {
        int width = Math.Min(Math.Max(1, rect.Width), area.Width);
        int height = Math.Min(Math.Max(1, rect.Height), area.Height);
        return new Rectangle(Math.Min(Math.Max(area.X, rect.X), area.Right - width),
            Math.Min(Math.Max(area.Y, rect.Y), area.Bottom - height), width, height);
    }
}

internal sealed partial class GameWindow
{
    internal static int ReadChoice(string key,int count)
    {
        int value;
        try {
            if(int.TryParse(File.ReadAllText(Path.Combine(Program.Profile,key+".txt")),out value)
                && value>=0 && value<count) return value;
        } catch(IOException) {} catch(UnauthorizedAccessException) {}
        return 0;
    }

    internal static bool SaveChoice(string key,string value)
    {
        try { Desk.AtomicText(Path.Combine(Program.Profile,key+".txt"),value); return true; }
        catch(IOException) {} catch(UnauthorizedAccessException) {}
        return false;
    }

    internal static readonly string[] LaunchModes={"记住上次窗口","普通窗口","最大化","全屏"};
    FormWindowState lastVisible;
    bool launchFull;

    void RestoreWindow()
    {
        int choice=ReadChoice("window-mode",LaunchModes.Length);
        bool wasFull=false, maximized=WindowState==FormWindowState.Maximized;
        try {
            string[] parts=File.ReadAllText(Path.Combine(Program.Profile,"window-placement.txt")).Split(',');
            int[] v=new int[6];
            bool valid=parts.Length==6;
            for(int i=0;valid && i<v.Length;i++)
                valid=int.TryParse(parts[i],out v[i]) && v[i]>=-100000 && v[i]<=100000;
            if(valid && v[2]>=320 && v[3]>=240){
                var rect=new Rectangle(v[0],v[1],v[2],v[3]);
                var screen=Screen.FromRectangle(rect);
                if(!screen.WorkingArea.IntersectsWith(rect)) screen=Screen.PrimaryScreen;
                var area=screen.WorkingArea;
                scale=Screens.Ratio(IntPtr.Zero,new Point(area.Left+1,area.Top+1));
                rect.Width=Math.Max(rect.Width,(int)(820*scale));
                rect.Height=Math.Max(rect.Height,(int)(530*scale));
                WindowState=FormWindowState.Normal;
                Bounds=Screens.Fit(rect,area);
                maximized=v[4]==1;
                wasFull=v[5]==1;
            }
        } catch(IOException) {} catch(UnauthorizedAccessException) {}
        launchFull=choice==3 || (choice==0 && wasFull);
        lastVisible=WindowState=(choice==2 || (choice!=1 && maximized))
            ?FormWindowState.Maximized:FormWindowState.Normal;
    }

    internal void RememberWindow()
    {
        Rectangle r=fullscreen?previousBounds:WindowState==FormWindowState.Normal?Bounds:RestoreBounds;
        var state=fullscreen?previousState:WindowState==FormWindowState.Minimized?lastVisible:WindowState;
        if(r.Width>0 && r.Height>0 && !SaveChoice("window-placement",
            string.Join(",",r.X,r.Y,r.Width,r.Height,state==FormWindowState.Maximized?1:0,fullscreen?1:0)))
            FaultLog.Add("WINDOW_SAVE_FAILED");
    }

    string displayDevice;
    internal string DisplayZoomKey {get;private set;}
    void ApplyMonitor(bool force)
    {
        if(closing || WindowState==FormWindowState.Minimized)return;
        var screen=Screen.FromControl(this);
        if(!force && screen.DeviceName==displayDevice)return;
        bool first=DisplayZoomKey==null;
        displayDevice=screen.DeviceName;
        DisplayZoomKey=Screens.ZoomKey(displayDevice);
        // Import the old single preference for the initial screen only.
        if(first && !File.Exists(Path.Combine(Program.Profile,DisplayZoomKey+".txt")) &&
            File.Exists(Path.Combine(Program.Profile,"board-zoom.txt")) &&
            !File.Exists(Path.Combine(Program.Profile,"zoom-imported.txt")) &&
            SaveChoice(DisplayZoomKey,ReadChoice("board-zoom",ZoomChoices.Length).ToString()))
            SaveChoice("zoom-imported","1");
        SetGameZoom(ReadChoice(DisplayZoomKey,ZoomChoices.Length));
    }

    internal double ScaleRatio { get { return scale; } }
    internal bool IsFull { get { return fullscreen; } }
    internal string DisplayInfo
    {
        get
        {
            Screen s = Screen.FromControl(this);
            return "屏幕 " + s.Bounds.Width + " × " + s.Bounds.Height + "     /     Windows 缩放 " +
                Math.Round(scale * 100) + "%     /     " + (fullscreen ? "全屏" : "窗口") + "     /     F11 切换";
        }
    }

    void AdjustDpi(double next, Rectangle area)
    {
        scale = next;
        MinimumSize = new Size(Math.Min(area.Width, (int)(820 * next)), Math.Min(area.Height, (int)(530 * next)));
        if (bar == null) return;
        bar.Padding = new Padding((int)(10 * next), (int)next, (int)(10 * next), (int)next);
        foreach (ToolStripItem item in bar.Items)
            if (item is ToolStripButton) item.Padding = new Padding((int)(7 * next), 0, (int)(7 * next), 0);
        FitGame();
    }

    protected override void WndProc(ref Message m)
    {
        if(m.Msg==0x0218 && (m.WParam.ToInt64()==18||m.WParam.ToInt64()==7) && !closing && IsHandleCreated)
            PowerResumed();
        if (m.Msg == 0x02E0 && m.LParam != IntPtr.Zero && scale > 0)
        {
            double next = (m.WParam.ToInt64() & 65535) / 96.0;
            if (next > 0)
            {
                var target = Screens.Suggested(m.LParam);
                var screen = Screen.FromRectangle(target);
                AdjustDpi(next, screen.WorkingArea);
                if (fullscreen) Bounds = screen.Bounds;
                else if (WindowState == FormWindowState.Normal) Bounds = Screens.Fit(target, screen.WorkingArea);
                if (IsHandleCreated && !closing) BeginInvoke(new Action(FitGame));
                return;
            }
        }
        base.WndProc(ref m);
        if(m.Msg==0x001C && !closing){ // WM_ACTIVATEAPP includes owned settings dialogs
            appActive=m.WParam!=IntPtr.Zero;
            ApplyAudio();
        }
        if (m.Msg == 0x007E && IsHandleCreated && Visible && !closing)
            BeginInvoke(new Action(delegate
            {
                var screen = Screen.FromControl(this);
                AdjustDpi(Screens.Ratio(Handle, Location), screen.WorkingArea);
                if (fullscreen) Bounds = screen.Bounds;
                else if (WindowState == FormWindowState.Normal) Bounds = Screens.Fit(Bounds, screen.WorkingArea);
                ApplyMonitor(true);
                previousBounds = Screens.Fit(previousBounds, Screen.FromRectangle(previousBounds).WorkingArea);
            }));
    }

    internal void MoveToPrimary()
    {
        if (fullscreen) SetFullScreen(false);
        var area = Screen.PrimaryScreen.WorkingArea;
        WindowState = FormWindowState.Normal;
        var target = Screens.Fit(Bounds, area);
        target.Location = new Point(area.Left + (area.Width - target.Width) / 2, area.Top + (area.Height - target.Height) / 2);
        Bounds = target;
    }
}
