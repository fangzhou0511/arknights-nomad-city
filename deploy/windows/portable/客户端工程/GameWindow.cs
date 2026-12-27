using System;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal sealed partial class GameWindow : Form
{
    static readonly Color Ink = Frontier.Ink;
    static readonly Color Gold = Frontier.Gold;
    readonly ToolStrip bar = new ToolStrip();
    readonly ToolStripLabel mode = new ToolStripLabel();
    readonly ToolStripButton network, copy;
    readonly Label status = new Label();
    WebView2 view;
    readonly Timer watch = new Timer { Interval = 2600 };
    Task daily;
    DateTime nextDaily;

    string roomError="", workshopError="", roomOk="暂无记录",workshopOk="暂无记录";
    internal string BackupWarning {get{return roomError+workshopError;}}
    internal async Task RetryBackup(){
        if(IsGuest||busy||daily!=null||server==null||!server.Running)return;
        workshopMark=null;workshopFiles=null;
        await CheckDaily(false);
    }
    async void ScheduleDaily() { await CheckDaily(false); }

    async Task CheckDaily(bool final)
    {
        if (daily != null) {
            if(!final)return;
            await daily;
            // Recheck all workshop data after the background snapshot.
            await ProtectWorkshop(true);
            return;
        }
        if (IsGuest || server == null || !server.Running) return;
        nextDaily = DateTime.UtcNow.AddMinutes(1);
        var job = daily = Task.WhenAll(ProtectWorkshop(final),Task.Run(delegate {
            try { RoomBackup.Daily(DateTime.Now);roomError="";roomOk=DateTime.Now.ToString("MM-dd HH:mm"); }
            catch (Exception e) { roomError="对局备份失败 · "+e.GetBaseException().Message+" 上次检查成功 "+roomOk+"  "; FaultLog.Add("BACKUP_FAILED"); RoomBackup.DailyStatus = "自动备份失败，请检查磁盘空间和目录权限，或点「立即备份」。"; }
        }));
        await job;
        if(daily==job)daily=null;
        if(!IsDisposed)Text=BackupWarning==""?"游城拓荒":"游城拓荒 · 备份失败，请按 F10 查看";
        if(settings!=null&&!settings.IsDisposed)settings.RefreshBackup();
    }
    async Task ProtectWorkshop(bool final){
        try{await BackupWorkshop(final);workshopError="";workshopOk=DateTime.Now.ToString("MM-dd HH:mm");}
        catch(Exception e){workshopError="工坊备份失败 · "+e.GetBaseException().Message+" 上次检查成功 "+workshopOk;WorkshopStatus="工坊备份失败，请检查可用空间或手动导出。";FaultLog.Add("BACKUP_FAILED");}
    }
    readonly string local = "http://127.0.0.1:3000";
    double scale;
    GameServer server;
    string origin;
    bool busy, closing, exitRequested, fullscreen;
    Rectangle previousBounds;
    FormWindowState previousState;

    [DllImport("dwmapi.dll")]
    static extern int DwmSetWindowAttribute(IntPtr hwnd, int key, ref int value, int size);

    internal GameWindow()
    {
        Text = "游城拓荒";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        BackColor = Ink;
        Font = new Font("Microsoft YaHei UI", 9f);
        AutoScaleMode = AutoScaleMode.None;
        StartPosition = FormStartPosition.Manual;
        var area = Screen.FromPoint(Cursor.Position).WorkingArea;
        scale = Screens.Ratio(IntPtr.Zero, Cursor.Position);
        var wanted = new Size((int)(1440 * scale), (int)(900 * scale));
        Bounds = Screens.Fit(new Rectangle(area.Left + (area.Width - wanted.Width) / 2,
            area.Top + (area.Height - wanted.Height) / 2, wanted.Width, wanted.Height), area);
        if (area.Width <= wanted.Width || area.Height <= wanted.Height + 30 * scale) WindowState = FormWindowState.Maximized;

        RestoreWindow();
        ApplyMonitor(true);
        LocationChanged+=delegate{ApplyMonitor(false);};
        ResizeEnd+=delegate{ApplyMonitor(false);};
        area=Screen.FromRectangle(Bounds).WorkingArea;
        bar.GripStyle = ToolStripGripStyle.Hidden;
        bar.BackColor = Ink;
        bar.ForeColor = Frontier.Cream;
        bar.Font = Font;
        bar.Renderer = new StripRenderer();
        bar.Padding = new Padding(10, 3, 10, 4);
        mode.ForeColor = Gold;
        mode.Margin = new Padding(4, 0, 12, 0);
        bar.Items.Add(mode);
        network = ButtonFor("联机大厅", delegate { OpenSettings(1); }, false);
        copy = ButtonFor("复制联机地址", delegate
        {
            if (!ValidHost()) { OpenSettings(1); return; }
            try { Clipboard.SetText(InviteAddress); copy.Text = "地址已复制"; }
            catch (ExternalException) { Notice.Show(this, InviteAddress, "请手动复制联机地址"); }
        }, false);
        ButtonFor("全屏  F11", ToggleFullScreen, true);
        ButtonFor("设置  F10", delegate { OpenSettings(0); }, true);
        SetupProgress();
        bar.Visible = false;

        status.TextAlign = ContentAlignment.MiddleCenter;
        status.ForeColor = Gold;
        status.Font = new Font(Font.FontFamily, 13);
        status.Dock = DockStyle.Fill;
        status.Text = "正在准备棋桌…";
        Controls.Add(status);
        Controls.Add(bar);
        AdjustDpi(scale, area);
        BuildRecovery();
        Activated += delegate { Flash(false); WakeMonitor(); };
        Resize+=delegate{CheckMinimizedAudio();if(WindowState==FormWindowState.Minimized)SetCadence();else if(!fullscreen)lastVisible=WindowState;};
        Shown += async delegate
        {
            int dark = 1, color = ColorTranslator.ToWin32(Ink);
            DwmSetWindowAttribute(Handle, 20, ref dark, sizeof(int));
            DwmSetWindowAttribute(Handle, 35, ref color, sizeof(int));
            AdjustDpi(Screens.Ratio(Handle, Location), Screen.FromControl(this).WorkingArea);
            try
            {
                if (Desk.Option("space", true) && new DriveInfo(Path.GetPathRoot(Program.Root)).AvailableFreeSpace < 1073741824)
                    Notice.Show(this, "游戏所在磁盘可用空间不足 1 GB。请在「设置 → 历史版本」核对占用后再更新游戏。", Text);
            }
            catch (IOException) { }
            if(Program.Repair) { await RepairGame(); return; }
            if(File.Exists(Migration.Pending)) {
                busy=true;
                try { await RecoverTransfer(); }
                catch(Exception ex) {
                    Notice.Show(this,"未完成的迁移暂时无法恢复。请保留「备份 / 迁移」和迁移记录，关闭其他游戏后重试。\n"+ex.Message,Text);
                    closing=true; Close(); return;
                }
                finally { busy=false; }
            }
            await SwitchTo(null, null);
            if(launchFull && !faulted && !closing && !exitRequested)SetFullScreen(true);
            if (Program.UpdateRequest!=null && !closing)
                BeginInvoke(new Action(delegate { if(!closing)OpenSettings(3); }));
        };
        watch.Tick += MonitorHealth;
        FormClosing += OnClosingGame;
        FormClosed += delegate { watch.Dispose(); zoomHint.Dispose(); };
    }

    async Task RepairGame()
    {
        GameUpdate plan=null;
        string detail=null;
        Loading("正在准备游戏修复…");
        try {
            bool recover=File.Exists(Migration.Pending);
            if(!Directory.Exists(Program.Game))throw new IOException("找不到原游戏目录，请解压完整客户端后恢复备份。");
            string file=Program.UpdateRequest;
            if(string.IsNullOrEmpty(file))using(var picker=new OpenFileDialog {
                Title="选择可信的电脑版游戏原包",Filter="游戏原包|*.zip",
                InitialDirectory=Path.Combine(Program.Root,"安装包","游戏原包"),RestoreDirectory=true
            }) {
                if(picker.ShowDialog(this)!=DialogResult.OK)return;
                file=picker.FileName;
            }
            status.Text="正在核对原包和所需空间…";
            plan=await Task.Run(()=>GameUpdate.Inspect(file,true));
            if(!plan.Enough)throw new IOException(plan.SpaceText);
            string existing=UpdatePage.VersionOf(Program.Game);
            GameUpdate.Release installed=null;
            try { installed=GameUpdate.ReadVersion(Program.Game); } catch(Exception) {}
            if(installed!=null && (plan.Next.Game<installed.Game ||
                (plan.Next.Game==installed.Game && plan.Next.Companion>0 && plan.Next.Companion<installed.Companion)))
                throw new IOException("原包 "+plan.Next+" 早于本机 "+existing+"。为保护存档，请选择相同或更新的原包。");
            if(Notice.Show(this,"来源  "+Path.GetFileName(file)+"\n本机  "+existing+"\n修复为  "+plan.Next+"\n"+plan.SpaceText+
                "\n\n请关闭旧服务，仅使用可信的相同或更新版本原包。将保留旧目录和存档，启动验证后才会完成。确认修复吗？",
                "独立修复游戏",MessageBoxButtons.OKCancel,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)!=DialogResult.OK)return;
            if(System.Net.NetworkInformation.IPGlobalProperties.GetIPGlobalProperties().GetActiveTcpListeners()
                .Any(p=>p.Port==3000))throw new IOException(Program.PortConflict());
            status.Text="正在校验和解压游戏原包…";
            await plan.PrepareAsync();
            await plan.ApplyAsync(((IProgress<string>)new Progress<string>(s=>status.Text=s)).Report);
            RoomBackup.RecoverRestore();
            if(recover)await RecoverTransfer(true);
            status.Text="正在验证修复后的棋桌…";
            origin=local;
            await StartCurrent();
            await VerifyNewGame();
            GameUpdate.Commit();
            if(recover)Migration.Complete();
            Program.ConfirmClient();
            Program.Repair=false; Program.UpdateRequest=null;
        } catch(Exception ex) { detail=ex.GetBaseException().Message; }
        finally {
            if(plan!=null)plan.ReleaseStage();
            if(detail==null && Program.Repair) { closing=true; Close(); }
        }
        if(detail!=null) {
            try {
                watch.Stop(); DropView();
                if(server!=null)await server.StopAsync();
                server=null;
                if(plan!=null)await plan.RollbackAsync();
            } catch(Exception) { detail+="\n自动回退未完成。请保留备份并重新启动。"; }
            FaultLog.Add("REPAIR_FAILED");
            Notice.Show(this,detail,"修复未完成",MessageBoxButtons.OK,MessageBoxIcon.Warning);
            closing=true; Close();
        } else Finish();
    }

    // The desktop board needs space for the hand, supply and action panels.
    // Keep the OS's normal font size whenever the viewport is already large enough.
    internal static readonly string[] ZoomChoices={"自动适配","80%","90%","100%","110%","125%"};
    static readonly double[] ZoomFactors={0,.80,.90,1,1.10,1.25};
    int zoomChoice;
    internal void SetGameZoom(int index)
    {
        zoomChoice=index;
        FitGame();
    }

    readonly ToolTip zoomHint = new ToolTip();
    bool zoomClipped;
    internal static int StepZoom(double zoom,int delta)
    {
        if(delta==0)return 0;
        if(delta>0){
            for(int i=1;i<ZoomFactors.Length;i++)if(ZoomFactors[i]>zoom+.005)return i;
            return ZoomFactors.Length-1;
        }
        for(int i=ZoomFactors.Length-1;i>0;i--)if(ZoomFactors[i]<zoom-.005)return i;
        return zoom<ZoomFactors[1]-.005?0:1;
    }
    internal async Task ZoomShortcut(int delta)
    {
        var target=view;
        if(target==null||faulted||closing||busy||settings!=null||target.IsDisposed)return;
        try{
            string editing=await target.CoreWebView2.ExecuteScriptAsync(
                "!!document.activeElement?.closest('input,textarea,select,[contenteditable],[role=textbox],iframe')");
            if(editing!="false"||target!=view||closing||target.IsDisposed||settings!=null)return;
            int index=StepZoom(target.ZoomFactor,delta);
            if(!SaveChoice(DisplayZoomKey,index.ToString())){ZoomTip("无法保存缩放设置");return;}
            SetGameZoom(index);
            ZoomTip("界面缩放  "+ZoomChoices[index]+(zoomClipped?"  ·  画面可能不完整，Ctrl+0 自动适配":""));
        }catch(Exception){Record("ZOOM_SHORTCUT_UNAVAILABLE");}
    }
    void ZoomTip(string message)
    {
        if(IsHandleCreated && Visible && !closing)
            zoomHint.Show(message,this,16,bar.Visible?bar.Height+8:16,3300);
    }

    void FitGame()
    {
        if (faulted || brokenView || closing || view == null || view.IsDisposed || view.CoreWebView2 == null || WindowState == FormWindowState.Minimized) return;
        double fit = Math.Min(view.ClientSize.Width / 1280.0, view.ClientSize.Height / 760.0) / scale;
        double zoom = zoomChoice==0 ? Math.Max(0.55, Math.Min(1.0, fit)) : ZoomFactors[zoomChoice];
        bool clipped=zoomChoice!=0 && fit+.005<zoom;
        if(clipped && !zoomClipped && !busy)ZoomTip("画面可能不完整，按 Ctrl+0 自动适配");
        zoomClipped=clipped;
        if(!clipped && zoomChoice==0)zoomHint.Hide(this);
        if (Math.Abs(view.ZoomFactor - zoom) > .005) view.ZoomFactor = zoom;
    }

    [ComImport,Guid("56FDF344-FD6D-11D0-958A-006097C9A090")]
    class TaskbarList {}
    [ComImport,Guid("EA1AFB91-9E28-4B86-90E9-9E9F8A5EEFAF"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface ITaskbarList3 {
        void HrInit();
        void AddTab(IntPtr hwnd);
        void DeleteTab(IntPtr hwnd);
        void ActivateTab(IntPtr hwnd);
        void SetActiveAlt(IntPtr hwnd);
        void MarkFullscreenWindow(IntPtr hwnd,[MarshalAs(UnmanagedType.Bool)]bool full);
        void SetProgressValue(IntPtr hwnd,ulong done,ulong total);
        void SetProgressState(IntPtr hwnd,int state);
    }
    ITaskbarList3 shellBar;
    readonly Timer progressTick=new Timer{Interval=350};
    ToolStripButton transferLink;
    string transferResult="";
    int activeExports;
    DateTime showUntil;
    void SetupProgress(){
        LoadTransferHistory();
        transferLink=ButtonFor("",ShowTransfers,true);
        transferLink.Visible=false;
        progressTick.Tick+=delegate{DrawProgress();};
        FormClosed+=delegate{
            progressTick.Dispose();
            if(shellBar!=null)Marshal.ReleaseComObject(shellBar);
        };
    }
    void DrawProgress(){
        if(closing||IsDisposed||!IsHandleCreated)return;
        bool pending=activeExports>0,unknown=pending;
        ulong total=0,done=0;
        foreach(var x in downloads.Where(x=>x.Pending)){
            pending=true;
            try {
                var n=x.Op.TotalBytesToReceive;
                if(!(n>0))unknown=true;
                else {total+=n.Value;done+=(ulong)Math.Max(0,x.Op.BytesReceived);}
            }catch(Exception){unknown=true;}
        }
        if(pending)transferLink.Text=unknown?"正在传输…":"正在下载 "+Math.Min(100,100d*done/total).ToString("0")+"%";
        else transferLink.Text=transferResult;
        transferLink.Visible=pending || DateTime.UtcNow<showUntil;
        progressTick.Enabled=transferLink.Available;
        try{
            if(shellBar==null){shellBar=(ITaskbarList3)new TaskbarList();shellBar.HrInit();}
            shellBar.SetProgressState(Handle,!pending?0:unknown?1:2);
            if(pending&&!unknown)shellBar.SetProgressValue(Handle,Math.Min(done,total),total);
        }catch(COMException){}catch(InvalidCastException){}
    }
    void TransferNotice(string text)
    {
        if(IsDisposed||closing)return;
        transferResult=text;
        SaveTransferHistory();
        showUntil=DateTime.UtcNow.AddSeconds(12);
        DrawProgress();
    }
    internal async Task TrackExport(string path, Func<Task> work){
        activeExports++;DrawProgress();
        try{await work();Exported(path);}
        catch(OperationCanceledException){TransferNotice("已取消");throw;}
        catch(Exception e){
            downloads.Insert(0,new Transfer{FileName=path,State="导出失败 · "+e.GetBaseException().Message});
            TransferNotice("导出失败 · 查看详情");throw;
        }
        finally{activeExports--;if(!closing)DrawProgress();}
    }

    ToolStripButton ButtonFor(string text, Action action, bool right)
    {
        var button = new ToolStripButton(text) {
            DisplayStyle = ToolStripItemDisplayStyle.Text,
            Padding = new Padding(8, 2, 8, 2),
            AutoToolTip = false,
            Alignment = right ? ToolStripItemAlignment.Right : ToolStripItemAlignment.Left
        };
        if(text=="联机大厅"||text=="全屏  F11"||text=="设置  F10"){
            int icon=text=="联机大厅"?1:text=="设置  F10"?8:0;
            var glyph=new Bitmap(24,24);
            using(var g=Graphics.FromImage(glyph))Frontier.Icon(g,icon,1,1,22,Gold);
            button.DisplayStyle=ToolStripItemDisplayStyle.ImageAndText;
            button.Image=glyph;
            button.Disposed+=delegate{glyph.Dispose();};
        }
        button.Click += delegate { if (!busy) action(); };
        bar.Items.Add(button);
        return button;
    }

    sealed class StripRenderer : ToolStripSystemRenderer
    {
        protected override void OnRenderToolStripBorder(ToolStripRenderEventArgs e) {
            int y=e.ToolStrip.Height-1;
            using(var p=new Pen(Frontier.Hover))e.Graphics.DrawLine(p,0,y,e.ToolStrip.Width,y);
        }
        protected override void OnRenderButtonBackground(ToolStripItemRenderEventArgs e)
        {
            if (!e.Item.Selected && !e.Item.Pressed) return;
            using (var brush = new SolidBrush(e.Item.Pressed?Frontier.Red:Frontier.Hover))
                e.Graphics.FillRectangle(brush, new Rectangle(Point.Empty, e.Item.Size));
        }
    }

    internal void OldGames()
    {
        if (IsGuest) return;
        string oldUrl = IsLan ? InviteAddress : local;
        if (Notice.Show(settings ?? (IWin32Window)this, "请使用原浏览器和建房时的地址，进入「开始拓荒 → 我的对局」。\n\n"
            + oldUrl + "\n工坊草稿可先导出备份，再到客户端导入。\n\n"
            + "游玩时请保持本窗口开启。现在用默认浏览器打开吗？",
            "浏览器旧对局", MessageBoxButtons.YesNo, MessageBoxIcon.Information) == DialogResult.Yes)
            Program.OpenBrowser(oldUrl);
    }

    protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
    {
        if (keyData == Keys.F10) { OpenSettings(0); return true; }
        if (keyData == Keys.F11) { ToggleFullScreen(); return true; }
        return base.ProcessCmdKey(ref msg, keyData);
    }

    internal void ToggleFullScreen()
    {
        if (busy || faulted || view == null || view.IsDisposed || view.CoreWebView2 == null) return;
        if (view.CoreWebView2.ContainsFullScreenElement)
            view.CoreWebView2.ExecuteScriptAsync("document.exitFullscreen()");
        else SetFullScreen(!fullscreen);
    }

    void SetFullScreen(bool on)
    {
        if (fullscreen == on || (busy && on)) return;
        fullscreen = on;
        if (on)
        {
            previousState = WindowState;
            previousBounds = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
            var screen = Screen.FromControl(this);
            WindowState = FormWindowState.Normal;
            FormBorderStyle = FormBorderStyle.None;
            bar.Visible = false;
            Bounds = screen.Bounds;
        }
        else
        {
            FormBorderStyle = FormBorderStyle.Sizable;
            Bounds = Screens.Fit(previousBounds, Screen.FromRectangle(previousBounds).WorkingArea);
            WindowState = previousState;
            bar.Visible = true;
        }
        if (!brokenView && view != null && !view.IsDisposed) view.Focus();
    }

    // A native WebView disposal bypasses the page's normal beforeunload guard.
    async Task<bool> CanLeave(bool changingRoom=false)
    {
        if(!changingRoom && IsLan && server!=null && server.Running){
            var impact=await HostImpact();
            if(Notice.Show(settings??(IWin32Window)this,impact+"\n\n停止房主服务会断开联机，确认继续吗？",Text,
                MessageBoxButtons.OKCancel,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)!=DialogResult.OK)return false;
        }
        if (downloads.Exists(x=>x.Pending) && Notice.Show(settings ?? (IWin32Window)this,
            "仍有下载未完成。离开可能中断文件保存，确认离开吗？",Text,MessageBoxButtons.YesNo,
            MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)!=DialogResult.Yes) return false;
        if (view == null || view.IsDisposed || brokenView) return true;
        try
        {
            Task<string> check = view.CoreWebView2.ExecuteScriptAsync(
                "window.dispatchEvent(new Event('beforeunload', {cancelable:true}))");
            string safe = await Task.WhenAny(check, Task.Delay(2000)) == check ? await check : "false";
            if (safe == "true") return true;
        }
        catch (Exception) { }
        bool leave = Notice.Show(settings ?? (IWin32Window)this, stalled ?
            "无法确认原页面的保存状态。放弃未保存的编辑并离开吗？选择「否」可继续等待。" :
            "可能有草稿还没有保存。仍要离开吗？", Text, MessageBoxButtons.YesNo,
            MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) == DialogResult.Yes;
        if (!leave && faulted && !stalled && !brokenView && view != null && !view.IsDisposed)
        {
            // Keep a still-live editor accessible so the player can export a draft.
            recovery.Visible = false;
            mode.Text = "●  已断开 · F10 排查";
            view.Visible = true;
            view.Focus();
        }
        return leave;
    }

    async void OnClosingGame(object sender, FormClosingEventArgs e)
    {
        if (closing) return;
        e.Cancel = true;
        if (busy) { exitRequested = true; return; }
        busy = true;
        if (!await CanLeave()) { busy = false; exitRequested = false; return; }
        await ShutDown();
    }

    async Task ShutDown()
    {
        if(!faulted)RememberWindow();
        watch.Stop();
        EndSeat("LEFT");
        StopInvitations();
        bool snapshot=!IsGuest && server!=null && server.Running;
        Loading("正在保存并退出…");
        await StopServer();
        if(snapshot) {
            try { await SavingStage("正在核对退出快照",()=>Task.Run(()=>RoomBackup.SaveExit())); }
            catch(Exception) {
                FaultLog.Add("BACKUP_FAILED");
                Notice.Show(this,"最近退出备份未能更新。请检查磁盘空间和备份目录权限。","游城拓荒",MessageBoxButtons.OK,MessageBoxIcon.Warning);
            }
        }
        closing=true;
        BeginInvoke(new Action(Close));
    }
}
