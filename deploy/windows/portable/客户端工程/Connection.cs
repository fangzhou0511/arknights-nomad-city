using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal sealed partial class GameWindow
{
    SettingsWindow settings;
    LobbyBeacon beacon;
    Panel recovery;
    Label failureText;
    Button waitEditor, retryEditor, restartButton;
    bool stalled, checkingEditor;
    int reconnectGeneration;
    Button cancelRetries;
    bool busyCheck, faulted, brokenView, beaconUnavailable;
    int misses;
    string lastRoute = "/", lastIssue = "无";
    internal sealed class HealthHistory
    {
        internal DateTime Checked, Service, Seat;
        internal string Advice="";
        internal void Sample(bool connected,bool ready,string state,DateTime now)
        {
            Checked=now;
            if(connected)Service=now;
            if(connected && ready && state=="online")Seat=now;
            Advice=!connected ? "请检查房主地址或重启本机服务。" :
                !ready ? "页面未响应，请检查原页面，再尝试重新加载。" :
                state=="replaced" ? "请关闭另一处打开的席位，再重新连接。" :
                state=="invalid" ? "请向房主核实房间并重新加入。" :
                state=="offline" ? "服务可达，席位已断开，请尝试重连。" :
                state=="unknown" ? "无法确认席位，请检查棋桌页面。" : "";
        }
        static string Stamp(DateTime t){return t==default(DateTime)?"—":t.ToString("MM-dd HH:mm:ss");}
        public override string ToString(){
            return "\n最近检测 "+Stamp(Checked)+"    上次服务可达 "+Stamp(Service)+"    上次正常在桌 "+Stamp(Seat)+
                (Advice==""?"":"\n"+Advice);
        }
    }
    HealthHistory history=new HealthHistory();
    long requestMs = -1;
    string connectionState = "等待检测";
    int roomFailures;
    string roomIssue="";
    sealed class PreviousMode { internal string Host, Route; internal Uri Guest; }
    PreviousMode priorMode;
    Button returnMode;
    internal bool CanReturnMode {get{return priorMode!=null && (faulted||roomIssue!="");}}
    internal async void ReturnMode()
    {
        if(settings!=null){settings.AfterClose(ReturnMode);return;}
        if(busy || closing || !CanReturnMode)return;
        var prior=priorMode;
        if(prior.Host!=null && !LobbyNetwork.Available().Exists(n=>n.Local.ToString()==prior.Host)) {
            Notice.Show(this,"原网卡已不可用，请在联机大厅选择当前网卡。",Text);
            OpenSettings(1);return;
        }
        string prompt=prior.Host!=null?"将恢复房主模式，在所选网卡和回环地址开放 3000 端口，请确认网络可信。":
            prior.Guest!=null?"将重新加入之前的房主 "+prior.Guest.GetLeftPart(UriPartial.Authority)+"。":"将恢复之前的单机模式。";
        if(IsLan)prompt+="\n当前联机玩家将断开。";
        if(Notice.Show(this,prompt+"\n确定恢复吗？",Text,MessageBoxButtons.OKCancel,
            MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)!=DialogResult.OK)return;
        busy=true;
        if(!await CanLeave()){Finish();return;}
        await SwitchTo(prior.Host,prior.Guest,prior.Route);
        if(!faulted)priorMode=null;
    }
    void ObserveRoom(string state)
    {
        string issue="";
        if(state=="replaced" || state=="invalid")issue=StateText(state);
        else if((state=="offline" || state=="connecting") && lastRoute!="/") {
            if(++roomFailures>=3)issue="房间持续未连接";
        } else roomFailures=0;
        if(issue==roomIssue)return;
        roomIssue=issue;
        if(faulted || busy || closing)return;
        mode.Text="●  "+ModeName+(IsLan?"   "+HostAddress+":3000":"")+(issue==""?"":" · "+issue+" · F10 排查");
        if(issue!="")Record(state=="invalid"?"ROOM_INVALID":state=="replaced"?"ROOM_REPLACED":"ROOM_OFFLINE");
    }
    bool measured, pageHealthy, serviceHealthy;

    static string MiB(long size)
    {
        return size<=0 ? "—" : (size / 1048576d).ToString("0.0") + " MiB";
    }
    internal static string StateText(string state)
    {
        switch(state) {
            case "online": return "已连接";
            case "offline": return "已断开";
            case "invalid": return "房间或席位凭证失效";
            case "connecting": return "连接中";
            case "replaced": return "席位已在其他页面打开";
            case "practice": return "本地练习";
            case "lobby": return "未进入房间";
            default: return "无法读取";
        }
    }
    internal string Performance
    {
        get {
            long client=0, browser=0;
            try {using(var p=System.Diagnostics.Process.GetCurrentProcess())client=p.WorkingSet64;}catch(Exception){}
            try {
                if(!brokenView && view!=null && view.CoreWebView2!=null)
                    foreach(var item in view.CoreWebView2.Environment.GetProcessInfos())
                        try {using(var p=System.Diagnostics.Process.GetProcessById(item.ProcessId))browser+=p.WorkingSet64;}catch(Exception){}
            }catch(Exception){}
            string startup=Program.Launch.IsRunning ? "等待首次就绪" : (Program.Launch.ElapsedMilliseconds/1000d).ToString("0.00")+" 秒";
            string response=requestMs<0 ? "—" : requestMs+" ms";
            return "启动到棋桌   "+startup+"       服务响应   "+response+"\n"+
                "客户端   "+MiB(client)+"      WebView2   "+MiB(browser)+"      本机服务   "+
                (IsGuest?"未启动":MiB(server==null?0:server.Memory))+"\n"+
                (measured ? "服务   "+(serviceHealthy?"在线":"未连接")+"      页面   "+(pageHealthy?"正常":"未响应")+
                    "      房间   "+connectionState : "正在检测服务与房间…");
        }
    }

    async Task<bool> Measure(WebView2 current,bool ready,string observed=null)
    {
        var endpoint=origin;
        var clock=System.Diagnostics.Stopwatch.StartNew();
        bool connected=(IsGuest || server!=null && server.Running) && await Healthy(endpoint);
        clock.Stop();
        string state=ready ? (observed ?? await RoomState(current)) : "unknown";
        if(current==view && !closing && endpoint==origin) {
            history.Sample(connected,ready,state,DateTime.Now); measured=true;
            requestMs=connected?clock.ElapsedMilliseconds:-1;
            connectionState=StateText(state);
            if(ready && connected)ObserveRoom(state);
            serviceHealthy=connected;
            pageHealthy=ready;

        }
        return connected;
    }
    readonly Queue<string> events = new Queue<string>();
    internal string HostAddress { get; private set; }
    internal bool IsGuest { get; private set; }
    internal bool IsLan { get { return HostAddress != null; } }
    internal string ModeName { get { return IsGuest ? "联机客人" : IsLan ? "局域网房主" : "单机模式"; } }
    string InviteAddress { get { return IsLan ? "http://" + HostAddress + ":3000" : local; } }

    internal async Task<bool> ResumeLocal(string key)
    {
        var target=view;
        Func<bool> ready=()=>!busy&&!faulted&&!IsGuest&&origin==local&&!closing&&!exitRequested&&
            target!=null&&target==view&&!target.IsDisposed&&target.CoreWebView2!=null;
        if(!ready()||!Regex.IsMatch(key??"",@"\A[A-Z0-9]{6}-[0-9a-f]{24}\z"))return false;
        var web=target.CoreWebView2;
        string source=web.Source;
        if(!source.StartsWith(local+"/",StringComparison.OrdinalIgnoreCase))return false;
        if(!await CanLeave(true)||!ready()||web.Source!=source||!await PinMatches(web,key))return false;
        if(!ready()||web.Source!=source)return false;
        web.Navigate(local+"/room/"+key.Substring(0,6));
        return true;
    }

    internal void OpenSettings(int page)
    {
        if (closing || busy || settings != null) return;
        using (var panel = new SettingsWindow(this, page))
        {
            settings = panel;
            try { panel.ShowDialog(this); } finally { settings = null; if(lastRoute=="/")RefreshResumeNotes(); }
            if (panel.Pending != null) BeginInvoke(panel.Pending);
            else if (!faulted && view != null) view.Focus();
        }
    }

    void BuildRecovery()
    {
        recovery = new Panel { Dock = DockStyle.Fill, BackColor = Ink, Visible = false };
        failureText = new Label { ForeColor = Gold, Font = new Font(Font.FontFamily, 12),
            TextAlign = ContentAlignment.BottomCenter, Dock = DockStyle.Top, Padding = new Padding(10) };
        var row = new FlowLayoutPanel { AutoSize = true, WrapContents = false, AutoSizeMode = AutoSizeMode.GrowAndShrink };
        waitEditor = Desk.Button("再等 10 秒", delegate { ProbeEditor(true); });
        retryEditor = Desk.Button("检查原页面", delegate { ProbeEditor(false); });
        restartButton = Desk.Button("重启本机服务", Restart);
        returnMode=Desk.Button("恢复原模式",ReturnMode);
        cancelRetries = Desk.Button("停止重试", delegate {
            reconnectGeneration++;
            cancelRetries.Visible = false;
            failureText.Text = "已停止自动重试。原页面仍保留，可以手动重新连接或返回单机。";
        });
        row.Controls.AddRange(new Control[] {
            waitEditor, retryEditor, returnMode, cancelRetries, Desk.Button("重新连接", Reconnect), restartButton,
            Desk.Button("导出报告", delegate { ExportReport(this); }),
            Desk.Button("设置", delegate { OpenSettings(5); }) });
        recovery.Controls.Add(failureText);
        recovery.Controls.Add(row);
        recovery.Resize += delegate {
            failureText.Height = Math.Max(110, recovery.Height / 2);
            row.Location = new Point(Math.Max(0, (recovery.Width - row.Width) / 2), failureText.Height + 8);
        };
        Controls.Add(recovery);
        recovery.BringToFront();
    }

    void Record(string code)
    {
        FaultLog.Add(code);
        if (events.Count >= 15) events.Dequeue();
        events.Enqueue(DateTime.Now.ToString("HH:mm:ss") + "   " + code);
    }

    void Problem(string code, string text)
    {
        if (closing) return;
        if(!Regex.IsMatch(code,@"\A[A-Z_]+\z"))FaultLog.Add("PAGE_FAILED");
        if(IsGuest)EndSeat("FAIL");
        lastIssue = code;
        Record(code);
        resumeUntil=DateTime.MinValue;
        watch.Stop();
        if (fullscreen) SetFullScreen(false);
        faulted = true;
        if (view != null) view.Visible = false;
        status.Visible = false;
        bar.Visible = true;
        mode.Text = "●  连接中断";
        failureText.Text = text;
        recovery.Visible = true;
        bar.SendToBack();
        copy.Visible = false;
        restartButton.Text = IsGuest ? "返回单机" : "重启本机服务";
        waitEditor.Visible = retryEditor.Visible = stalled && !brokenView;
        restartButton.Visible = !stalled;
        returnMode.Visible=CanReturnMode;
        reconnectGeneration++;
        cancelRetries.Visible = IsGuest && code=="HEALTH_TIMEOUT" && !brokenView && !stalled;
        if (cancelRetries.Visible) RetryGuest(reconnectGeneration);
    }

    internal const string RoomProbe=@"(()=>{
        const b=document.querySelector('span.connection');
        const error=Array.from(document.querySelectorAll('.connection-screen p,[role=alert],.error-message,.error-banner')).map(x=>x.textContent).join(' ');
        if(error.includes('房间或席位凭证失效'))return 'invalid';
        if(error.includes('此席位已在另一个标签页打开'))return 'replaced';
        if(b)return ['online','connecting','offline','replaced'].find(k=>b.classList.contains(k))||'unknown';
        const lobby=document.querySelector('main.assembly-lobby');
        if(lobby){
            if(lobby.querySelector('.assembly-readiness')?.textContent.includes('正在恢复连接'))return 'connecting';
            if(lobby.querySelector('.assembly-seat.is-mine .assembly-signal.connected'))return 'online';
        }
        if(document.querySelector('.practice-status'))return 'practice';
        return location.pathname.startsWith('/room/') && document.querySelector('.connection-screen')?'connecting':'lobby';
    })()";
    internal static async Task<string> RoomState(WebView2 target)
    {
        try {
            if (target == null || target.IsDisposed || target.CoreWebView2 == null) return "unknown";
            var task = target.CoreWebView2.ExecuteScriptAsync(
                RoomProbe);
            if (await Task.WhenAny(task,Task.Delay(1800))==task) return (await task).Trim('"');
        } catch (Exception) { }
        return "unknown";
    }

    async void RetryGuest(int generation)
    {
        var original = view;
        var endpoint = origin;
        Func<bool> active = () => generation==reconnectGeneration && !closing && !busy && faulted &&
            IsGuest && view==original && original!=null && !original.IsDisposed;
        for(int i=1;i<=5;i++) {
            if(!active()) return;
            failureText.Text = "与房主的连接中断，正在重试  " + i + " / 5  ·  原页面已保留";
            await Task.Delay(i * 1000);
            if (!active()) return;
            bool ready=await PageReady(original);
            if(!active())return;
            string state=ready ? await RoomState(original) : "unknown";
            if(!active() || !await Measure(original,ready,state) || !ready)continue;
            if (!active()) return;
            if (state=="replaced" || state=="invalid") {
                cancelRetries.Visible=false;
                failureText.Text=StateText(state)+(state=="invalid"?"，请向房主核实并重新加入。":"，请关闭另一页再重连。");return;
            }
            if (state!="online" && !(state=="lobby" && lastRoute=="/")) continue;
            cancelRetries.Visible = false;
            recovery.Visible = false;
            faulted = false;
            original.Visible = true;
            mode.Text = "●  " + ModeName;
            misses = 0;
            FitGame(); if (settings==null) original.Focus();
            Record("GUEST_RESUMED"); watch.Start();
            return;
        }
        if (!active()) return;
        cancelRetries.Visible=false;
        failureText.Text = "未能自动回到原房间。请核对房主和席位状态，再手动连接或返回单机。";
    }

    async void ProbeEditor(bool wait)
    {
        var current = view;
        if (!stalled || brokenView || checkingEditor || busy || closing || current == null) return;
        checkingEditor = true;
        failureText.Text = wait ? "保留原页面，10 秒后再次检查…" : "正在检查原页面…";
        try {
            if (wait) await Task.Delay(10000);
            if (current != view || busy || closing || !stalled || brokenView) return;
            bool ok = await PageReady(current);
            if (current != view || busy || closing || !stalled || brokenView) return;
            if (!ok) { failureText.Text = "原页面仍未响应。可以继续等待，重新连接可能丢失未保存的草稿。"; return; }
            stalled = faulted = false;
            recovery.Visible = false;
            mode.Text = "●  " + ModeName + (IsLan ? "   " + HostAddress + ":3000" : "");
            copy.Visible = IsLan;
            current.Visible = true;
            misses = 0;
            FitGame(); current.Focus(); watch.Start();
            Record("EDITOR_RESUMED");
        } finally { checkingEditor = false; }
    }

    internal string ReportStatus
    {
        get
        {
            return ModeName + "   ·   " + (faulted ? "连接中断" : roomIssue!=""?roomIssue:"运行中") +
                history.ToString() +
                (beaconUnavailable ? "\n自动发现不可用，仍可使用邀请链接。" : "") +
                (lastIssue == "无" ? "" : "\n上次异常   " + lastIssue);
        }
    }

    sealed class Transfer
    {
        internal string FileName, State;
        internal string Stamp=DateTime.Now.ToString("yyyy-MM-dd HH:mm");
        internal long Bytes=-1;
        internal bool Success {get{return State=="已完成"||State=="已导出";}}
        internal void Measure(){
            try{Bytes=new FileInfo(FileName).Length;}catch(Exception){Bytes=-1;}
        }
        string FileStatus(){
            if(!Success||!LocalTransfer(FileName))return State;
            try{
                if(!new DriveInfo(Path.GetPathRoot(FileName)).IsReady)return "磁盘离线";
                File.GetAttributes(FileName);return State;
            }catch(FileNotFoundException){return "文件已移动或删除";}
            catch(DirectoryNotFoundException){return "文件已移动或删除";}
            catch(UnauthorizedAccessException){return "无读取权限";}
            catch(Exception){return "位置不可用";}
        }
        internal bool Missing(){return !Pending&&Success&&FileStatus()=="文件已移动或删除";}
        internal bool Paused;
        internal bool Pending,FromHistory;
        internal CoreWebView2DownloadOperation Op;
        internal string Display(){
            if(!Pending)return FileStatus();
            if(Paused)return "已暂停 · 可继续";
            try{
                long n=Op.BytesReceived;ulong? total=Op.TotalBytesToReceive;
                return (n/1048576d).ToString("0.00")+(total>0?" / "+(total.Value/1048576d).ToString("0.00"):"")+" MB";
            }catch{Pending=false;return State="下载已中断";}
        }
        internal static string Reason(string code){
            switch(code){
                case "UserCanceled":return "已取消";
                case "FileNoSpace":return "磁盘空间不足";
                case "FileAccessDenied":return "没有保存权限";
                case "NetworkDisconnected":return "网络已断开";
                case "NetworkTimeout":return "网络超时";
                case "ServerFailed":return "服务器未响应";
                default:return "下载中断 · "+code;
            }
        }
    }
    readonly List<Transfer> downloads = new List<Transfer>();
    void BeginDownload(object sender, CoreWebView2DownloadStartingEventArgs e)
    {
        if (closing || busy) { e.Cancel=true; return; }
        var op = e.DownloadOperation;
        var item = new Transfer { Op=op, FileName=e.ResultFilePath, State="正在下载", Pending=true };
        downloads.Insert(0,item);
        EventHandler<object> change = null;
        change = delegate {
            try {
                item.FileName = op.ResultFilePath;
                item.Paused=op.State==CoreWebView2DownloadState.Interrupted && op.CanResume && op.InterruptReason.ToString()!="UserCanceled";
                item.Pending = item.Paused||op.State == CoreWebView2DownloadState.InProgress;
                item.State = item.Pending ? "正在下载" : op.State==CoreWebView2DownloadState.Completed ?
                    "已完成" : Transfer.Reason(op.InterruptReason.ToString());
                if (!item.Pending){op.StateChanged -= change;item.Op=null;if(item.Success)item.Measure();}
            } catch (Exception) { item.Pending=false; item.State="下载中断"; }
            if(!item.Pending)TransferNotice(item.State=="已完成"?"下载完成 · 查看":"下载中断 · 详情");
            else DrawProgress();
        };
        op.StateChanged += change;change(null,null);
        if(transfersChanged!=null)transfersChanged();
    }

    internal void Exported(string path)
    {
        var item=new Transfer { FileName=path,State="已导出" };item.Measure();downloads.Insert(0,item);
        TransferNotice("导出完成 · 查看");
        if(transfersChanged!=null)transfersChanged();
    }

    internal static string TransferFile { get { return Path.Combine(Program.Profile,"transfer-history.json"); } }
    static bool LocalTransfer(string path){
        return !String.IsNullOrEmpty(path) && path.Length<1024 && Regex.IsMatch(path,@"\A[A-Za-z]:\\") &&
            path.IndexOfAny(Path.GetInvalidPathChars())<0 && !path.Substring(2).Contains(":") && Path.GetFullPath(path)==path;
    }
    internal bool SaveTransferHistory(){
        try{
            if(!Desk.Option("download-history",false)){
                File.Delete(TransferFile);
                downloads.RemoveAll(x=>x.FromHistory);
                return true;
            }
            var items=downloads.Where(x=>!x.Pending&&(x.State=="已完成"||x.State=="已导出")&&LocalTransfer(x.FileName))
                .Take(30).Select(x=>new[]{x.State,x.FileName,x.Stamp,x.Bytes.ToString()}).ToArray();
            if(items.Length==0)File.Delete(TransferFile);
            else Desk.AtomicText(TransferFile,new JavaScriptSerializer().Serialize(items));
            return true;
        }catch(Exception){return false;}
    }
    void LoadTransferHistory(){
        try{
            if(!Desk.Option("download-history",false)){File.Delete(TransferFile);return;}
            var f=new FileInfo(TransferFile);
            if(!f.Exists||f.Length>256*1024)return;
            foreach(var pair in new JavaScriptSerializer().Deserialize<string[][]>(File.ReadAllText(f.FullName)).Take(30))
                if(pair!=null&&(pair.Length==2||pair.Length==4)&&(pair[0]=="已完成"||pair[0]=="已导出")&&LocalTransfer(pair[1]))
                {
                    long size;
                    var saved=new Transfer{State=pair[0],FileName=pair[1],FromHistory=true,
                        Stamp=pair.Length==4?pair[2]:"—",Bytes=pair.Length==4&&long.TryParse(pair[3],out size)?size:-1};
                    if(saved.Bytes<0)saved.Measure();
                    downloads.Add(saved);
                }
        }catch(Exception){Record("TRANSFER_HISTORY_UNAVAILABLE");}
    }

    event Action transfersChanged;
    internal void ShowTransfers()
    {
        using(var dlg = new Form { Text=Desk.Option("download-history",false)?"下载与导出 · 保留最近 30 条成功记录":"下载与导出 · 本次运行",StartPosition=FormStartPosition.CenterParent,
            Font=Font, ShowInTaskbar=false, Size=new Size((int)(710*scale),(int)(400*scale)), BackColor=Frontier.Paper })
        using(var refresh=new Timer{ Interval=450 }) {
            var grid=new ListView{ Dock=DockStyle.Fill,FullRowSelect=true,View=View.Details,MultiSelect=false,HideSelection=false,ShowItemToolTips=true };
            Frontier.Table(grid,30);
            var find=new TextBox{Dock=DockStyle.Top,AccessibleName="搜索文件名或路径"};
            var hint=new Label{Text="搜索文件名或路径    ·    移除记录不会删除文件",Dock=DockStyle.Top,Height=(int)(25*scale)};
            foreach(var col in new[]{new{X="时间",W=135},new{X="状态 / 已下载",W=126},new{X="大小",W=82},new{X="文件名",W=154},new{X="保存位置",W=160}})
                grid.Columns.Add(col.X,(int)(col.W*scale));
            var bottom=new FlowLayoutPanel{Dock=DockStyle.Bottom,AutoSize=true};
            var folder=Desk.Button("打开所在文件夹",delegate{
                if(grid.SelectedItems.Count==0)return;
                var transfer=(Transfer)grid.SelectedItems[0].Tag;
                if(transfer==null || transfer.Pending || !File.Exists(transfer.FileName)) { Notice.Show(dlg,"文件未保存完成或已移动。");return; }
                try { System.Diagnostics.Process.Start("explorer.exe","/select,\""+Path.GetFullPath(transfer.FileName)+"\""); }
                catch { Notice.Show(dlg,"无法打开目录，请检查文件位置。"); }
            });
            grid.DoubleClick+=delegate{
                if(grid.SelectedItems.Count==0)return;
                var item=grid.SelectedItems[0].Tag as Transfer;
                if(item==null)return;
                if(folder.Enabled)folder.PerformClick();
                else Notice.Show(dlg,item.Display()+"\n"+item.FileName,"传输详情");
            };
            var history=Desk.Button("浏览器下载记录",delegate{dlg.Close();if(!faulted && view!=null)view.CoreWebView2.OpenDefaultDownloadDialog();});
            history.Enabled=!faulted;
            var cancel=Desk.Button("取消下载",delegate{
                if(grid.SelectedItems.Count==0)return;
                var x=grid.SelectedItems[0].Tag as Transfer;
                if(x!=null&&x.Pending)try{x.Op.Cancel();}catch{Notice.Show(dlg,"下载已结束或不可取消。");}
            });
            var pause=Desk.Button("暂停下载",delegate{
                var x=grid.SelectedItems.Count==1?grid.SelectedItems[0].Tag as Transfer:null;
                if(x==null||!x.Pending||x.Op==null)return;
                try{
                    if(x.Paused){
                        if(!x.Op.CanResume){hint.Text="此下载暂不能继续，请检查连接。";return;}
                        x.Op.Resume();
                    }else x.Op.Pause();
                }catch(Exception){hint.Text="此下载暂不支持暂停或继续。";}
            });
            var copyPath=Desk.Button("复制路径",delegate{
                var x=grid.SelectedItems.Count==1?grid.SelectedItems[0].Tag as Transfer:null;
                if(x==null||String.IsNullOrEmpty(x.FileName))return;
                try{Clipboard.SetText(x.FileName);hint.Text="路径已复制。";}catch{hint.Text="剪贴板暂不可用。";}
            });
            Func<Predicate<Transfer>,int> discard=filter=>{
                var before=downloads.ToArray();
                int count=downloads.RemoveAll(filter);
                if(SaveTransferHistory())return count;
                downloads.Clear();downloads.AddRange(before);
                Notice.Show(dlg,"未能更新磁盘上的历史记录，已还原列表。");return 0;
            };
            var remove=Desk.Button("移除此条",delegate{
                var item=grid.SelectedItems.Count==1?grid.SelectedItems[0].Tag as Transfer:null;
                if(item!=null&&!item.Pending){discard(x=>x==item);}
            });
            var prune=Desk.Button("清理失效",delegate{
                int count=discard(x=>x.Missing());
                hint.Text="已清理 "+count+" 条失效记录，保留原文件。";
            });
            var clear=Desk.Button("清除全部已结束",delegate{
                if(Notice.Show(dlg,"清除全部已结束记录（包括未显示的项）？文件将保留。","下载与导出",
                    MessageBoxButtons.OKCancel,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)!=DialogResult.OK)return;
                discard(x=>!x.Pending);
            });
            Frontier.ActionStyle(folder,true);
            bottom.Controls.AddRange(new Control[]{folder,copyPath,pause,cancel,remove,prune,clear,history,Desk.Button("返回游戏",delegate{dlg.Close();})});
            dlg.Controls.AddRange(new Control[]{grid,find,hint,bottom});
            Action updateButtons=delegate{
                var x=grid.SelectedItems.Count==1?grid.SelectedItems[0].Tag as Transfer:null;
                remove.Enabled=x!=null&&!x.Pending;
                pause.Enabled=cancel.Enabled=x!=null&&x.Pending&&x.Op!=null;
                pause.Text=x!=null&&x.Paused?"继续下载":"暂停下载";
                copyPath.Enabled=x!=null&&!String.IsNullOrEmpty(x.FileName);
                folder.Enabled=remove.Enabled&&x.Success&&File.Exists(x.FileName);
            };
            bool rendering=false;
            Action draw = delegate {
                if(rendering||dlg.IsDisposed)return;
                rendering=true;
                try{
                refresh.Enabled=downloads.Any(x=>x.Pending);
                copyPath.Enabled=pause.Enabled=cancel.Enabled=folder.Enabled=remove.Enabled=false;
                clear.Enabled=downloads.Any(x=>!x.Pending);
                string q=find.Text.Trim();
                var visible=downloads.Where(x=>(x.FileName??"").IndexOf(q,StringComparison.OrdinalIgnoreCase)>=0).ToList();
                if(visible.Count==0){
                    var msg=q==""?"暂无记录":"没有匹配的文件";
                    if(grid.Items.Count!=1||grid.Items[0].Tag!=null||grid.Items[0].Text!=msg){grid.Items.Clear();grid.Items.Add(msg);}
                    return;
                }
                if(!grid.Items.Cast<ListViewItem>().Select(x=>x.Tag as Transfer).SequenceEqual(visible)){
                    var prior=grid.SelectedItems.Count>0?grid.SelectedItems[0].Tag:null;
                    grid.Items.Clear();
                    foreach(var x in visible)grid.Items.Add(new ListViewItem(new[]{"","","","",""}){Tag=x});
                    (grid.Items.Cast<ListViewItem>().FirstOrDefault(x=>x.Tag==prior)??grid.Items[0]).Selected=true;
                }
                foreach(ListViewItem r in grid.Items) {
                    var x=(Transfer)r.Tag;
                    r.Text=x.Stamp;r.SubItems[1].Text=x.Display();
                    r.SubItems[2].Text=x.Bytes<0?"—":x.Bytes<1024?x.Bytes+" B":x.Bytes<1048576?(x.Bytes/1024d).ToString("0.#")+" KB":(x.Bytes/1048576d).ToString("0.##")+" MB";
                    r.SubItems[3].Text=Path.GetFileName(x.FileName);
                    r.SubItems[4].Text=x.FileName;
                    r.ToolTipText=x.State+"  "+x.FileName;
                }
                updateButtons();
                }finally{rendering=false;}
            };
            find.TextChanged+=delegate{draw();};
            grid.SelectedIndexChanged+=delegate{if(!rendering&&!dlg.Disposing&&dlg.Visible)updateButtons();};
            bottom.Click+=delegate{draw();};
            foreach(Control button in bottom.Controls)if(button!=history)button.Click+=delegate{if(!dlg.IsDisposed&&dlg.Visible)draw();};
            refresh.Tick+=delegate {draw();};
            transfersChanged+=draw;
            Frontier.Window(dlg);
            try{dlg.Shown+=delegate{draw();};dlg.ShowDialog(this);}
            finally{transfersChanged-=draw;refresh.Stop();}
        }
    }

    internal void ExportReport(IWin32Window owner)
    {
        using (var dialog = new SaveFileDialog {
            Title = "导出故障报告", Filter = "文本文件 (*.txt)|*.txt", RestoreDirectory = true,
            FileName = "游城拓荒-故障报告-" + DateTime.Now.ToString("yyyyMMdd-HHmmss") + ".txt"
        })
        {
            if (dialog.ShowDialog(owner) != DialogResult.OK) return;
            try
            {
                // Allowlist only. Never include arbitrary stderr, exception text, file paths or URLs.
                var report = new StringBuilder("游城拓荒  /  Windows  " + Program.Edition + "\r\n");
                report.AppendLine(DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss"));
                report.AppendLine("游戏   " + Desk.VersionText());
                report.AppendLine("WebView2   " + Desk.Runtime());
                report.AppendLine(DisplayInfo);
                report.AppendLine(ReportStatus);
                report.AppendLine(Performance);
                report.AppendLine("本机服务   " + (server != null && server.Running ? "运行中" : "未运行"));
                report.AppendLine("历史故障（最近 20 次，时间为发现时间）");
                report.AppendLine(FaultLog.Summary(20));
                report.AppendLine("本次运行事件");
                foreach (var entry in events) report.AppendLine(entry);
                File.WriteAllText(dialog.FileName, report.ToString(), new UTF8Encoding(true));
                Exported(dialog.FileName);
            }
            catch (Exception) { Notice.Show(owner, "无法写入报告，请换一个可写的目录。", Text); }
        }
    }

    static async Task<bool> Healthy(string url)
    {
        return await RulesAt(url) != null;
    }

    internal sealed class PublicRoom {
        public string id { get;set; }
        public string rulesVersion { get;set; }
        public string phase { get;set; }
        public int? round { get;set; }
        public bool oripathy { get;set; }
        public bool expert { get;set; }
        public bool expansion { get;set; }
        public object ended { get;set; }
        public object[] fanCards { get;set; }
        public object[] seats { get;set; }
        public int? targetPlayers { get;set; }
    }

    internal static string DescribeRoom(string json,string code) {
        var room=new JavaScriptSerializer().Deserialize<PublicRoom>(json);
        if(room==null || room.id!=code || room.seats==null || room.seats.Length>6 ||
           string.IsNullOrEmpty(room.phase) || !Regex.IsMatch(room.rulesVersion??"", @"\A[A-Za-z0-9_.-]{1,64}\z"))
            throw new IOException("房间信息不完整。");
        if(room.ended!=null || room.phase=="finished")return null;
        return code+" · "+(room.round.HasValue?"第 "+room.round+" 回合":"等待开局")+" · "+room.seats.Length+
            (room.targetPlayers.HasValue?"/"+room.targetPlayers:"")+" 席 · "+(room.oripathy?(room.expert?"感染者 · 企业家抉择":"感染者 · 常规玩法"):
            (room.expansion?"铸基者 · 企业扩展":"铸基者 · 基础版"))+
            (room.fanCards!=null && room.fanCards.Length>0?" · 同人卡 "+room.fanCards.Length:"")+" · 房间规则 "+room.rulesVersion;
    }

    internal static async Task<string> ProbeRoom(Uri uri,System.Threading.CancellationToken token=default(System.Threading.CancellationToken)) {
        return DescribeRoom(await PublicJson(uri,token),uri.AbsolutePath.Substring(6));
    }
    static Task<string> PublicJson(Uri uri,System.Threading.CancellationToken token){
        return ReadLobbyJson(new Uri(uri,"/api/rooms/"+uri.AbsolutePath.Substring(6)),token);
    }

    internal sealed class LanProfile {
        public Build build {get;set;}
        public Build platform {get;set;}
        public RoomInfo room {get;set;}
        public class Build {
            public int protocol {get;set;}
            public int stateSync {get;set;}
            public string version {get;set;}
            public string fingerprint {get;set;}
            public Rules rules {get;set;}
            public Media resources {get;set;}
        }
        public class Rules {
            public string founders {get;set;}
            public string oripathy {get;set;}
            public string digest {get;set;}
        }
        public class Media {
            public int files {get;set;}
            public string archive {get;set;}
            public string digest {get;set;}
        }
        public class RoomInfo {
            public string id {get;set;}
            public bool? oripathy {get;set;}
            public string rulesVersion {get;set;}
            public string[] fanCards {get;set;}
        }
        static bool Digest(string a,string b) { return a==b && a!=null && Regex.IsMatch(a,@"\A[a-f0-9]{64}\z"); }
        internal bool Matches(Build local,string code) {
            var b=build;
            if(local==null || b==null || local.protocol!=1 || b.protocol!=local.protocol ||
                String.IsNullOrEmpty(local.version) || local.version!=b.version || local.stateSync!=b.stateSync ||
                local.rules==null || b.rules==null || local.rules.founders!=b.rules.founders ||
                local.rules.oripathy!=b.rules.oripathy || !Digest(local.rules.digest,b.rules.digest) ||
                b.resources==null || local.resources==null || local.resources.files<=0 ||
                local.resources.files!=b.resources.files || !Digest(local.resources.digest,b.resources.digest) ||
                !Digest(local.resources.archive,b.resources.archive) || !Digest(local.fingerprint,b.fingerprint))return false;
            return code==null || (room!=null && room.id==code && room.oripathy.HasValue && room.fanCards!=null &&
                room.fanCards.All(v=>!String.IsNullOrEmpty(v)) &&
                room.rulesVersion==(room.oripathy.Value?local.rules.oripathy:local.rules.founders));
        }
    }

    internal static async Task<bool> Compatible(Uri uri,System.Threading.CancellationToken token=default(System.Threading.CancellationToken)) {
        try {
            var json=new JavaScriptSerializer();
            var local=json.Deserialize<LanProfile>(File.ReadAllText(Path.Combine(Program.Game,"portable-runtime.json"))).platform;
            string code=uri.AbsolutePath=="/"?null:uri.AbsolutePath.Substring(6);
            var endpoint=new Uri(uri,"/api/platform"+(code==null?"":"/rooms/"+code));
            var profile=json.Deserialize<LanProfile>(await ReadLobbyJson(endpoint,token));
            return profile.Matches(local,code);
        } catch(Exception) { return false; }
    }

    static async Task<string> ReadLobbyJson(Uri uri,System.Threading.CancellationToken token){
        var req=(HttpWebRequest)WebRequest.Create(uri);
        req.Proxy=null; req.KeepAlive=false; req.AllowAutoRedirect=false;
        using(token.Register(req.Abort))
        using(var timeout=new System.Threading.Timer(delegate { req.Abort(); },null,4000,-1))
        using(var res=(HttpWebResponse)await req.GetResponseAsync())
        using(var reader=new StreamReader(res.GetResponseStream())) {
            if(res.StatusCode!=HttpStatusCode.OK || res.ContentLength>131072)throw new IOException();
            var buf=new char[131073];
            int n=await reader.ReadBlockAsync(buf,0,buf.Length);
            if(n==buf.Length)throw new IOException();
            return new string(buf,0,n);
        }
    }

    internal sealed class Presence {
        public bool? connected {get;set;}
        public bool bot {get;set;}
        public string name {get;set;}
    }
    internal static string Impact(string json,string id,bool mine){
        var parser=new JavaScriptSerializer();
        var room=parser.Deserialize<PublicRoom>(json);
        if(room==null||room.id!=id||room.seats==null||room.seats.Length>6)throw new IOException();
        int count=0;
        foreach(var value in room.seats){
            var seat=parser.ConvertToType<Presence>(value);
            if(!seat.connected.HasValue)throw new IOException();
            if(seat.connected.Value && !seat.bot)count++;
        }
        // Only subtract a seat when this WebView reports a live room connection.
        if(mine && --count<0)throw new IOException();
        if(count==0 && !mine)return "";
        return id+" · "+(room.round.HasValue?"第 "+room.round+" 回合":"等待开局")+" · 其他在线真人 "+count+" 人";
    }
    readonly HashSet<string> activeRooms=new HashSet<string>();
    internal sealed class Attendance {
        internal string[] People=new string[0];
        internal string Round,Changes="—";
        internal bool Unknown;
        internal DateTime Verified,Offline;
        internal void Observe(string[] people,string round,DateTime now){
            var left=new List<string>(People);
            var entered=new List<string>();
            foreach(var person in people)if(!left.Remove(person))entered.Add(person);
            if(entered.Count+left.Count>0){
                Changes=now.ToString("HH:mm:ss")+"  "+string.Join("  ",entered.Select(x=>"进入 "+x).Concat(left.Select(x=>"离开 "+x)));
            }
            if(people.Length==0 && (People.Length>0||Verified==default(DateTime)))Offline=now;
            People=people;Round=round;Verified=now;Unknown=false;
        }
        internal bool Online{get{return !Unknown&&People.Length>0;}}
        internal string[] Row(string id,DateTime now){
            var names=People.Length==0?"无人在线":string.Join("、",People);
            var duration=now-Offline;
            return new[]{id,Round,Unknown?"待核实（上次 "+names+"）":names,
                Verified.ToString("HH:mm:ss"),Unknown||Online?"—":Math.Max(0,(int)duration.TotalMinutes)+" 分 "+Math.Max(0,duration.Seconds)+" 秒",Changes};
        }
    }
    internal void OnlinePanel(IWin32Window owner){
        using(var dialog=new Form{Text="房主 · 在线真人",Size=new Size(945,490),Font=Font,StartPosition=FormStartPosition.CenterParent})
        using(var timer=new System.Windows.Forms.Timer{Interval=5000})
        using(var cancel=new System.Threading.CancellationTokenSource()){
            var label=new Label{Dock=DockStyle.Top,Height=36,Text="正在核对房间…"};
            var table=new ListView{Dock=DockStyle.Fill,View=View.Details,FullRowSelect=true};
            var bar=new FlowLayoutPanel{Dock=DockStyle.Top,AutoSize=true};
            var search=new TextBox{Width=220,AccessibleName="房号或玩家"};
            var only=new CheckBox{Text="只看在线",AutoSize=true};
            bar.Controls.AddRange(new Control[]{new Label{AutoSize=true,Text="房号或玩家"},search,only});
            foreach(string name in new[]{"房号","回合","在线真人（含自己）","最近核实","离线时长","最近进出"})
                table.Columns.Add(name,name.StartsWith("在线")?205:name=="最近进出"?265:105);
            table.ShowItemToolTips=true;
            dialog.Controls.Add(table);dialog.Controls.Add(bar);dialog.Controls.Add(label);
            var known=new Dictionary<string,Attendance>();
            Action redraw=delegate{
                table.BeginUpdate();table.Items.Clear();
                foreach(var pair in known.OrderByDescending(p=>p.Value.Online).ThenBy(p=>p.Key)){
                    var state=pair.Value;
                    if(only.Checked&&!state.Online)continue;
                    var row=state.Row(pair.Key,DateTime.Now);
                    if((pair.Key+" "+row[2]+" "+row[5]).IndexOf(search.Text.Trim(),StringComparison.OrdinalIgnoreCase)<0)continue;
                    table.Items.Add(new ListViewItem(row){ToolTipText=string.Join(" · ",row),ForeColor=state.Unknown?Color.SaddleBrown:state.Online?Color.Black:Color.DimGray});
                }
                table.EndUpdate();
            };
            search.TextChanged+=delegate{redraw();};only.CheckedChanged+=delegate{redraw();};
            bool working=false;
            int cursor=0;
            EventHandler update=async delegate{
                if(working||cancel.IsCancellationRequested)return;
                working=true;
                try{
                    var rooms=await Task.Run(()=>RoomBackup.Rooms("ids"));
                    if(cancel.IsCancellationRequested)return;
                    var ids=rooms.Select(x=>x.id).Where(x=>Regex.IsMatch(x,@"^[A-Z0-9]{6}$")).ToArray();
                    foreach(var old in known.Keys.Except(ids).ToArray()){known.Remove(old);activeRooms.Remove(old);}
                    var batch=ids.OrderByDescending(id=>lastRoute=="/room/"+id).ThenByDescending(activeRooms.Contains).Take(12)
                        .Concat(ids.Skip(cursor).Take(20)).Distinct().ToArray();
                    cursor=cursor+20>=ids.Length?0:cursor+20;
                    int errors=0;
                    using(var timeout=System.Threading.CancellationTokenSource.CreateLinkedTokenSource(cancel.Token)){
                        timeout.CancelAfter(4000);
                        for(int i=0;i<batch.Length;i+=4){
                            await Task.WhenAll(batch.Skip(i).Take(4).Select(async id=>{
                                try{
                                    var json=await PublicJson(new Uri(local+"/room/"+id),timeout.Token);
                                    var parser=new JavaScriptSerializer();
                                    var room=parser.Deserialize<PublicRoom>(json);
                                    if(room.id!=id || room.seats==null || room.seats.Length>6)throw new IOException();
                                    var people=room.seats.Select(x=>parser.ConvertToType<Presence>(x)).Where(x=>x.connected==true&&!x.bot)
                                        .Select(x=>x.name??"玩家").ToArray();
                                    if(people.Length>0)activeRooms.Add(id);else activeRooms.Remove(id);
                                    Attendance state;
                                    if(!known.TryGetValue(id,out state)){
                                        if(people.Length==0)return;
                                        known[id]=state=new Attendance();
                                    }
                                    state.Observe(people,room.round.HasValue?"第 "+room.round+" 回合":"等待开局",DateTime.Now);
                                }catch(Exception){errors++;if(known.ContainsKey(id))known[id].Unknown=true;}
                            }));
                            if(cancel.IsCancellationRequested)return;
                        }
                    }
                    redraw();
                    label.Text="每 5 秒刷新 · 本轮 "+batch.Length+" / "+ids.Length+" 间 · 未核实 "+errors+" · 优先活跃，其余轮询";
                }catch(Exception){if(!cancel.IsCancellationRequested){
                    foreach(var state in known.Values)state.Unknown=true;
                    redraw();label.Text="暂时无法读取房间，下轮重试。";
                }}
                finally{working=false;}
            };
            Frontier.Window(dialog);
            dialog.Shown+=update;timer.Tick+=update;timer.Start();dialog.ShowDialog(owner);timer.Stop();cancel.Cancel();
        }
    }
    async Task<string> HostImpact(){
        const string unknown="部分房间或席位无法确认，仍可能有其他玩家在线。";
        try{
            var state=await RoomState(view);
            var rooms=await Task.Run(()=>RoomBackup.Rooms("ids"));
            var notes=new List<string>();
            bool uncertain=rooms.Length>40 || state=="unknown" || state=="connecting";
            var route=lastRoute;
            using(var timeout=new System.Threading.CancellationTokenSource(3500)){
                var ids=rooms.Select(x=>x.id).OrderByDescending(id=>route=="/room/"+id).ThenByDescending(activeRooms.Contains).Take(40).ToArray();
                for(int i=0;i<ids.Length;i+=4){
                    var lines=await Task.WhenAll(ids.Skip(i).Take(4).Select(async id=>{
                        if(!Regex.IsMatch(id,@"\A[A-Z0-9]{6}\z"))return null;
                        try{
                            bool here=route=="/room/"+id;
                            if(here && state!="online" && state!="replaced" && state!="invalid")return null;
                            string json=await PublicJson(new Uri(local+"/room/"+id),timeout.Token);
                            return Impact(json,id,here && state=="online");
                        }catch(Exception){return null;}
                    }));
                    if(lines.Any(x=>x==null))uncertain=true;
                    notes.AddRange(lines.Where(x=>!string.IsNullOrEmpty(x)));
                    if(timeout.IsCancellationRequested){uncertain=true;break;}
                }
            }
            if(route!=lastRoute || state=="online" && !rooms.Any(r=>route=="/room/"+r.id))uncertain=true;
            if(uncertain)notes.Insert(0,unknown);
            return notes.Count==0?"未检测到其他在线真人。":string.Join("\n",notes.Take(10))+(notes.Count>10?"\n另有 "+(notes.Count-10)+" 间受影响。":"");
        }catch(Exception){return unknown;}
    }

    internal static async Task<string> RulesAt(string url,System.Threading.CancellationToken token=default(System.Threading.CancellationToken),Action<string> report=null,Action<string> failure=null)
    {
        bool timedOut=false;
        // Only the explicitly entered game host or our own loopback server.
        try
        {
            var req = (HttpWebRequest)WebRequest.Create(url + "/api/health");
            req.Proxy = null;
            req.AllowAutoRedirect = false;
            req.KeepAlive = false;
            using(token.Register(req.Abort))
            using (var timeout = new System.Threading.Timer(delegate { timedOut=true;req.Abort(); }, null, 3500, -1))
            using (var res = (HttpWebResponse)await req.GetResponseAsync())
            using (var reader = new StreamReader(res.GetResponseStream()))
            {
                if (res.StatusCode != HttpStatusCode.OK || res.ContentLength > 8192) return null;
                var buffer = new char[8193];
                int n = await reader.ReadBlockAsync(buffer, 0, buffer.Length);
                if (n == buffer.Length) return null;
                var data = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(new string(buffer, 0, n));
                object rules;
                if ((data["status"] as string) != "ok" || !data.TryGetValue("rulesVersion",out rules)) return null;
                string value=rules as string;
                string version=res.Headers["X-Nomad-Game"];
                if(report!=null && version!=null && Regex.IsMatch(version,@"\A\d{1,5}\.\d{1,5}\.\d{1,5}\z"))report(version);
                return value!=null && Regex.IsMatch(value,@"\A[A-Za-z0-9_.-]{1,64}\z") ? value : null;
            }
        }
        catch (WebException error) {
            if(failure!=null)failure(timedOut||error.Status==WebExceptionStatus.Timeout?"响应超时":
                error.Status==WebExceptionStatus.ProtocolError?"服务响应异常":"连接失败");
            if(error.Response!=null)error.Response.Dispose();
            return null;
        }
        catch (Exception) {if(failure!=null)failure(timedOut?"响应超时":"未识别游戏服务");return null;}
    }

    internal const string ReadyProbe =  @"(()=>{
        const root=document.getElementById('root');
        if (!root || !root.querySelector(':scope > :not(.initial-entry)') ||
            root.querySelector('.connection-screen[role=alert], .connection-screen[role=status], :scope > .error-page[role=alert]')) return false;
        return !!root.querySelector('main,button,[role=button],.home-scene,form');
    })()";
    static async Task<bool> PageReady(WebView2 target)
    {
        try
        {
            if (target == null || target.IsDisposed || target.CoreWebView2 == null) return false;
            var probe = target.CoreWebView2.ExecuteScriptAsync(ReadyProbe);
            return await Task.WhenAny(probe, Task.Delay(2500)) == probe && await probe == "true";
        }
        catch (Exception) { return false; }
    }

    internal async Task<string> CheckConnection()
    {
        var target=view;
        await Measure(target, !brokenView && await PageReady(target));
        return ReportStatus + "\n" + Performance;
    }

    DateTime idleSince=DateTime.UtcNow;
    internal static int PollInterval(bool problem,bool playing,bool minimized,bool reminders,bool idle)
    {
        if(problem || reminders || playing && !minimized)return 2600;
        return minimized||idle?10400:2600;
    }
    void SetCadence()
    {
        if(closing || IsDisposed)return;
        int interval=PollInterval(DateTime.UtcNow<resumeUntil || misses>0 || roomFailures>0 || roomIssue!="" || IsGuest || IsLan,lastRoute!="/",
            WindowState==FormWindowState.Minimized,AnyBoardAlert,
            DateTime.UtcNow-idleSince>TimeSpan.FromSeconds(30));
        if(watch.Interval!=interval)watch.Interval=interval;
    }
    void WakeMonitor()
    {
        idleSince=DateTime.UtcNow;
        if(closing || busy || faulted || !watch.Enabled || !IsHandleCreated)return;
        SetCadence();
        BeginInvoke(new Action(delegate{if(!closing && watch.Enabled)MonitorHealth(this,EventArgs.Empty);}));
    }
    internal static string FrameScript(bool actions) {
        return "(()=>{if(!("+ReadyProbe+"))return '';return ("+RoomProbe+")+'|'+"+(actions?"("+ActionProbe+")":"''")+";})()";
    }
    async Task<string[]> ReadFrame(WebView2 target) {
        if(target==null||target.IsDisposed||target.CoreWebView2==null)return null;
        try {
            var sample=target.CoreWebView2.ExecuteScriptAsync(FrameScript(AnyBoardAlert));
            if(await Task.WhenAny(sample,Task.Delay(2500))!=sample)return null;
            var parts=(await sample).Trim('"').Split('|');
            return parts.Length==2?parts:null;
        } catch(Exception) {return null;}
    }

    string hostAdapter;
    DateTime resumeUntil, lanGrace;
    internal static bool CanRebind(string original,string current,DateTime until,DateTime now){
        return !String.IsNullOrEmpty(original)&&original==current&&now<until;
    }
    int powerEpoch;
    internal async void PowerResumed()
    {
        if(closing||IsDisposed||busy||faulted||!watch.Enabled)return;
        int epoch=++powerEpoch;
        var original=view;
        resumeUntil=DateTime.UtcNow.AddSeconds(12);
        if(IsLan)lanGrace=resumeUntil;
        misses=roomFailures=0;
        idleSince=DateTime.UtcNow;
        SetCadence();
        await Task.Delay(1500);
        if(epoch!=powerEpoch||closing||IsDisposed||busy||faulted||view!=original||!watch.Enabled)return;
        Record("POWER_RESUME");
        WakeMonitor();
    }
    async void MonitorHealth(object sender, EventArgs args)
    {
        if (busy || busyCheck || closing || faulted) return;
        busyCheck = true;
        var current = view;
        try
        {
            if (!IsGuest && DateTime.UtcNow >= nextDaily) ScheduleDaily();
            if (busy || closing || current != view || faulted) return;
            if (!IsGuest && (server == null || !server.Running))
            {
                await Measure(current,await PageReady(current));
                if(busy || closing || current!=view)return;
                Problem("SERVICE_EXIT", "本机游戏服务已停止。重启后可以回到原房间。");
                return;
            }
            if (IsLan)
            {
                if (!ValidHost() || server.LanLost)
                {
                    if(beacon!=null){beacon.Dispose();beacon=null;}
                    var link=LobbyNetwork.Available().Find(n=>n.Local.ToString()==HostAddress);
                    if(CanRebind(hostAdapter,link==null?null:link.AdapterId,lanGrace,DateTime.UtcNow))server.RebindLan();
                    if(DateTime.UtcNow<lanGrace)return;
                    if(server!=null && server.Running)await server.StopAsync();
                    Problem("LAN_CHANGED", "原联机地址已失效。请在联机大厅重新选择网卡，或切回单机。");
                    return;
                }
                if(beacon==null && DateTime.UtcNow<lanGrace){
                    try{beacon=new LobbyBeacon(HostAddress);}catch(Exception){Record("BEACON_UNAVAILABLE");}
                }
                beaconUnavailable = beacon == null || !beacon.Available;
            }
            var frame=await ReadFrame(current);
            if(busy || closing || current!=view || faulted)return;
            bool ready=frame!=null;
            if(ready)CheckAlerts(frame[1]);
            PruneInvites();
            bool connected=await Measure(current,ready,ready?frame[0]:null);
            if (busy || closing || current != view || faulted) return;
            if(pendingSeat!=null && IsGuest){
                if(pendingSeat.Until<=DateTime.UtcNow)pendingSeat=null;
                else if(pendingSeat.Address.AbsoluteUri!=origin+lastRoute)EndSeat("LEFT");
                else if(ready && (frame[0]=="replaced"||frame[0]=="invalid"||roomIssue!=""))EndSeat("FAIL");
                else if(ready && connected && !seatConfirmed && frame[0]=="online"){
                    pendingSeat.Respond("OK");seatConfirmed=true;
                }else if(ready && connected && !seatConfirmed && !seatWaiting && frame[0]=="lobby"){
                    pendingSeat.Respond("WAIT");seatWaiting=true;
                }
            }
            if (connected && ready) {
                misses = 0;
                if(DateTime.UtcNow<resumeUntil){
                    if(IsGuest&&roomFailures>=3&&(frame[0]=="offline"||frame[0]=="connecting")){
                        resumeUntil=DateTime.MinValue;
                        Problem("HEALTH_TIMEOUT","唤醒后正在恢复原房间连接。");
                    }else if(frame[0]=="online"||lastRoute=="/"||frame[0]=="invalid"||frame[0]=="replaced")
                        resumeUntil=DateTime.MinValue;
                }
            }
            else if(DateTime.UtcNow<resumeUntil)return;
            else if (++misses >= 3)
            {
                stalled = !ready;
                Problem(connected ? "EMPTY_BOARD" : "HEALTH_TIMEOUT", connected ?
                    "棋桌暂时没有响应。请重新连接以载入棋桌。" :
                    IsGuest ? "暂时联系不上房主。请确认对方仍在联机。" : "本机游戏服务没有响应。");
            }
        }
        finally { busyCheck = false; SetCadence(); }
    }

    bool appActive;
    bool? minimizedAudio;
    internal static bool ShouldMute(bool manual,int policy,bool minimized,bool active){
        return manual || (policy!=0 && minimized) || (policy==2 && !active);
    }
    void CheckMinimizedAudio(){
        bool minimized=WindowState==FormWindowState.Minimized;
        if(minimizedAudio!=minimized){minimizedAudio=minimized;ApplyAudio();}
    }
    internal void ApplyAudio()
    {
        if (!brokenView && view != null && !view.IsDisposed && view.CoreWebView2 != null)
            view.CoreWebView2.IsMuted = ShouldMute(Desk.Option("mute",false),ReadChoice("background-mute",3),
                WindowState==FormWindowState.Minimized,appActive);
    }

    void DropView()
    {
        lastAction="";
        if (view == null) return;
        foreach (var item in downloads) if (item.Pending) { item.State="已中断";item.Pending=false; }
        var previous = view;
        view = null;
        previous.Dispose();
    }

    // All host web storage stays at 127.0.0.1. Only the invitation field and
    // its copy action use the private address. No changes to the game bundle.
    internal static string InviteScript(string address)
    {
        string arg = new JavaScriptSerializer().Serialize(address);
        return @"(() => {
          if (window !== window.top || location.origin !== 'http://127.0.0.1:3000') return;
          const host = " + arg + @";
          function adjust() {
            const input = document.querySelector('input#invitation-address[readonly]');
            if (!input) return;
            const m = input.value.match(/^http:\/\/127\.0\.0\.1:3000(\/room\/[A-Z0-9]{6})$/i);
            if (m) input.value = host + m[1];
            return input;
          }
          new MutationObserver(adjust).observe(document, {childList:true,subtree:true,attributes:true,attributeFilter:['value']});
          document.addEventListener('click', async function(event) {
            const btn = event.target.closest('.invitation-controls button.primary-button');
            if (!btn) return;
            const field = adjust();
            if (!field || !btn.parentElement.contains(field) || !field.value.startsWith(host+'/room/')) return;
            event.preventDefault(); event.stopImmediatePropagation();
            let message;
            try { await navigator.clipboard.writeText(field.value); message = '邀请地址已复制，可以发送给朋友。'; }
            catch { field.focus(); field.select(); message = '地址已选中，请按 Ctrl+C 复制。'; }
            const label=btn.parentElement.querySelector('.invitation-copy-status');
            if (label) label.textContent=message;
          }, true);
        })();";
    }

    internal async void SetResumePrivacy(int mode)
    {
        var next=view;
        if(IsGuest || origin!=local || next==null || next.IsDisposed || closing)return;
        try {
            await next.CoreWebView2.ExecuteScriptAsync("window.desktopSetPrivacy?.("+mode+")");
        } catch(Exception){Record("RESUME_PRIVACY_PENDING");}
    }
    int notesRevision;
    bool notesRunning;
    async void RefreshResumeNotes()
    {
        ++notesRevision;
        if(notesRunning)return;
        notesRunning=true;
        try{
            while(!closing&&!IsDisposed){
                await Task.Delay(85);
                int revision=notesRevision;
                await SendResumeNotes(revision);
                if(revision==notesRevision)break;
            }
        }finally{notesRunning=false;}
    }
    async Task SendResumeNotes(int revision)
    {
        var target=view;
        if (IsGuest || origin!=local || target==null || target.IsDisposed || closing) return;
        try {
            string json=await Task.Run(delegate {
                var notes=SavesPage.Notes();
                var home=RoomBackup.Home();
                var rows=home.rooms.Where(x=>!String.IsNullOrEmpty(x.created)).ToArray();
                var current=rows.Where(x=>notes.ContainsKey(x.MemoKey))
                    .ToDictionary(x=>x.id,x=>notes[x.MemoKey]);
                var serializer=new JavaScriptSerializer();
                return serializer.Serialize(current)+","+serializer.Serialize(rows.ToDictionary(x=>x.id,x=>x.MemoKey))+","+serializer.Serialize(home.names);
            });
            if(revision==notesRevision && target==view && !closing && !target.IsDisposed && !IsGuest && origin==local)
                await target.CoreWebView2.ExecuteScriptAsync("if(location.origin==='http://127.0.0.1:3000')window.desktopNotes?.("+json+")");
        } catch(Exception) { Record("RESUME_NOTES_UNAVAILABLE"); }
    }

    async Task OpenBoard()
    {
        DropView();
        stalled = brokenView = false;
        var next = new WebView2 { Dock = DockStyle.Fill, AllowExternalDrop = false,
            DefaultBackgroundColor = Color.FromArgb(36, 35, 33) };
        view = next;
        Controls.Add(next);
        next.SendToBack();
        bar.SendToBack();
        next.Resize += delegate { if (next == view) FitGame(); };
        next.KeyDown += delegate(object sender, KeyEventArgs e)
        {
            if(e.Control && !e.Alt && next==view){
                int? delta=null;
                switch(e.KeyCode){
                    case Keys.Oemplus:case Keys.Add:delta=1;break;
                    case Keys.OemMinus:case Keys.Subtract:delta=-1;break;
                    case Keys.D0:case Keys.NumPad0:delta=0;break;
                }
                // Let editable elements keep their normal key events.
                if(delta.HasValue)BeginInvoke(new Action(async delegate {if(next==view)await ZoomShortcut(delta.Value);}));
            }
            if (e.KeyCode == Keys.F10 || e.KeyCode == Keys.F11 || (e.KeyCode == Keys.Escape && fullscreen))
            {
                e.Handled = true;
                if (e.KeyCode == Keys.F10) BeginInvoke(new Action(delegate { OpenSettings(0); }));
                else BeginInvoke(new Action(ToggleFullScreen));
            }
        };
        string profile = IsGuest ? Path.Combine(Program.Profile, "联机客人") : Program.Profile;
        var env = await CoreWebView2Environment.CreateAsync(null, profile);
        await next.EnsureCoreWebView2Async(env);
        var web = next.CoreWebView2;
        web.DownloadStarting += BeginDownload;
        web.Settings.AreDevToolsEnabled = false;
        web.Settings.IsStatusBarEnabled = false;
        web.Settings.AreHostObjectsAllowed = false;
        web.Settings.IsWebMessageEnabled = false;
        web.Settings.IsGeneralAutofillEnabled = false;
        web.Settings.IsPasswordAutosaveEnabled = false;
        web.Settings.IsSwipeNavigationEnabled = false;
        web.Settings.AreBrowserAcceleratorKeysEnabled = false;
        web.Settings.IsZoomControlEnabled = false;
        web.Settings.AreDefaultContextMenusEnabled = false;
        ApplyAudio(); RefreshAlerts();
        // The desktop window owns the startup mode, including native fullscreen.
        await web.AddScriptToExecuteOnDocumentCreatedAsync(
            "if (self === top) try { sessionStorage.setItem('nomad:fullscreen-prompt:1','1'); } catch {}");
        if (!IsGuest && origin == local)
        {
            using(var script=new StreamReader(typeof(GameWindow).Assembly.GetManifestResourceStream("resume.js")))
                await web.AddScriptToExecuteOnDocumentCreatedAsync(
                    "if(self===top)window.desktopPrivacy=2;"+script.ReadToEnd());
        }
        if (IsLan) await web.AddScriptToExecuteOnDocumentCreatedAsync(InviteScript(InviteAddress));
        if (IsGuest)
        {
            web.PermissionRequested += delegate(object sender, CoreWebView2PermissionRequestedEventArgs e)
            { e.State = CoreWebView2PermissionState.Deny; };
        }
        web.NewWindowRequested += delegate(object sender, CoreWebView2NewWindowRequestedEventArgs e)
        {
            e.Handled = true;
            if (e.IsUserInitiated && !IsGuest && next == view) Program.OpenBrowser(e.Uri);
        };
        web.NavigationStarting += delegate(object sender, CoreWebView2NavigationStartingEventArgs e)
        {
            const string checkUrl="http://127.0.0.1:3000/__desktop/check/";
            if(e.Uri.StartsWith(checkUrl,StringComparison.Ordinal)){
                e.Cancel=true;
                var parts=e.Uri.Substring(checkUrl.Length).Split('/');
                if(parts.Length!=2||!Regex.IsMatch(parts[0],@"\A[A-Z0-9]{6}-[0-9a-f]{24}\z")||
                    !Regex.IsMatch(parts[1],@"\A[1-9][0-9]{0,8}\z"))return;
                Func<bool> home=()=>!closing&&!busy&&!IsGuest&&origin==local&&next==view&&!next.IsDisposed&&web.Source==local+"/";
                if(home())BeginInvoke(new Action(async delegate{
                    try {
                        if(!home())return;
                        bool ok=await PinMatches(web,parts[0]);
                        if(home())await web.ExecuteScriptAsync("window.desktopChecked?.("+parts[1]+","+(ok?"true":"false")+")");
                        if(!ok && home())RefreshResumeNotes();
                    }catch(Exception){Record("RESUME_CHECK_FAILED");}
                }));
                return;
            }
            const string memoUrl="http://127.0.0.1:3000/__desktop/note/";
            if(e.Uri.StartsWith(memoUrl,StringComparison.Ordinal)){
                e.Cancel=true;
                string key=e.Uri.Substring(memoUrl.Length);
                if(!e.IsUserInitiated||IsGuest||origin!=local||next!=view||web.Source!=local+"/"||
                    !Regex.IsMatch(key,@"\A[A-Z0-9]{6}-[0-9a-f]{24}\z"))return;
                BeginInvoke(new Action(delegate{
                    if(closing||busy||settings!=null||IsGuest||next!=view||next.IsDisposed||web.Source!=local+"/"||
                        ReadChoice("resume-privacy",3)!=0)return;
                    SavesPage.EditRoomNote(this,key);
                    RefreshResumeNotes();
                }));
                return;
            }
            Uri destination;
            if (!Uri.TryCreate(e.Uri, UriKind.Absolute, out destination) ||
                destination.GetLeftPart(UriPartial.Authority) != origin || destination.UserInfo.Length != 0)
            {
                e.Cancel = true;
                if (e.IsUserInitiated && !IsGuest && next == view) Program.OpenBrowser(e.Uri);
            }
        };
        web.SourceChanged += delegate
        {
            if (next != view) return;
            Uri location;
            if (Uri.TryCreate(web.Source, UriKind.Absolute, out location) && location.GetLeftPart(UriPartial.Authority) == origin)
            {
                var route=Regex.IsMatch(location.AbsolutePath, @"^/room/[A-Za-z0-9]{6}$") ? location.AbsolutePath : "/";
                if(lastRoute!=route)RefreshResumeNotes();
                lastRoute=route;
            }
            idleSince=DateTime.UtcNow;SetCadence();
        };
        web.ContainsFullScreenElementChanged += delegate
        {
            if (next == view && !closing) SetFullScreen(web.ContainsFullScreenElement);
        };
        web.ProcessFailed += delegate(object sender, CoreWebView2ProcessFailedEventArgs e)
        {
            var kind = e.ProcessFailedKind;
            if (next != view || busy || closing) return;
            if (kind == CoreWebView2ProcessFailedKind.RenderProcessExited ||
                kind == CoreWebView2ProcessFailedKind.BrowserProcessExited ||
                kind == CoreWebView2ProcessFailedKind.RenderProcessUnresponsive)
                BeginInvoke(new Action(delegate {
                    if (next != view || busy || closing) return;
                    stalled = kind == CoreWebView2ProcessFailedKind.RenderProcessUnresponsive && !brokenView;
                    brokenView = !stalled;
                    Problem(kind.ToString(), stalled ? "页面暂时没有响应。建议先等待，保留尚未保存的工坊草稿。" :
                        "显示进程已退出。请重新连接，已保存的进度仍保留。");
                }));
        };
        var loaded = new TaskCompletionSource<bool>();
        web.NavigationCompleted += delegate(object sender, CoreWebView2NavigationCompletedEventArgs e)
        {
            if (next != view || closing || e.WebErrorStatus == CoreWebView2WebErrorStatus.OperationCanceled) return;
            if(e.IsSuccess){SetResumePrivacy(ReadChoice("resume-privacy",3));RefreshResumeNotes();}
            if (!loaded.TrySetResult(e.IsSuccess) && !e.IsSuccess && !busy)
                Problem(e.WebErrorStatus.ToString(), "未能载入棋桌。请检查连接后重试。");
        };
        web.Navigate(origin + lastRoute);
        if (await Task.WhenAny(loaded.Task, Task.Delay(14000)) != loaded.Task || !await loaded.Task)
            throw new IOException("棋桌加载失败，请重新连接。");
        var renderWait = System.Diagnostics.Stopwatch.StartNew();
        while (renderWait.ElapsedMilliseconds < 8500)
        {
            if (await PageReady(next)) return;
            if (exitRequested) throw new OperationCanceledException();
            await Task.Delay(380);
        }
        throw new IOException("没有检测到可用的棋桌。请确认游戏资源完整。");
    }

    async Task SavingStage(string text,Func<Task> action){
        var sw=System.Diagnostics.Stopwatch.StartNew();
        using(var tick=new System.Windows.Forms.Timer{Interval=500}){
            Action draw=delegate{
                string line=text+" · "+sw.Elapsed.TotalSeconds.ToString("0.0")+" 秒";
                if(settings!=null)settings.SetProgress(line);
                if(status.Visible)status.Text=line;
            };
            tick.Tick+=delegate{draw();};draw();tick.Start();
            await action();
        }
    }

    async Task StopServer()
    {
        if(server!=null)await SavingStage("正在保存工坊和对局",()=>CheckDaily(true));
        if (beacon != null) { beacon.Dispose(); beacon = null; }
        var old = server;
        server = null;
        if (old != null) await SavingStage("正在关闭本机服务",()=>old.StopAsync());
    }

    async Task VerifyNewGame()
    {
        // A navigation or a rendered error page is not a usable game.
        var candidate=view;
        int successes=0;
        for(int i=0;i<22;i++) {
            await Task.Delay(480);
            if (candidate!=view || !await PageReady(candidate) ||
                !await Healthy(origin) || server==null || !server.Running)
                throw new IOException("新版棋桌或服务未就绪。");
            var home=candidate.CoreWebView2.ExecuteScriptAsync(
                "document.readyState==='complete' && document.fonts.status==='loaded' && "+
                "[...document.querySelectorAll('link[rel=stylesheet]')].every(x=>x.sheet || x.disabled) && "+
                "[...document.images].filter(x=>x.offsetWidth && x.currentSrc && x.loading!=='lazy').every(x=>x.complete && x.naturalWidth>0) && "+
                "!!document.querySelector('#root .home-scene button:not([disabled]), #root main.game-layout button:not([disabled]), .entry-bootstrap[data-boot-phase=choice] button:not([disabled]), .entry-bootstrap[data-boot-phase=pack] button:not([disabled])')");
            if(await Task.WhenAny(home,Task.Delay(2500))!=home)break;
            successes=await home=="true"?successes+1:0;
            if(successes>=3)return;
        }
        throw new IOException("新版棋桌没有可用的入口。");
    }

    void Loading(string text)
    {
        history=new HealthHistory();measured=false;requestMs=-1;roomIssue="";roomFailures=0;
        reconnectGeneration++;
        busy = true;
        watch.Stop();
        bar.Visible = recovery.Visible = false;
        status.Text = text;
        status.Visible = true;
        status.BringToFront();
        DropView();
    }

    async Task StartCurrent()
    {
        beaconUnavailable = false;
        if (!IsGuest && (server == null || !server.Running))
        {
            await StopServer();
            server = new GameServer();
            lanGrace=DateTime.MinValue;
            hostAdapter=IsLan?LobbyNetwork.Available().Single(n=>n.Local.ToString()==HostAddress).AdapterId:null;
            await server.StartAsync(HostAddress);
            if (IsLan)
            {
                try { beacon = new LobbyBeacon(HostAddress); beaconUnavailable = !beacon.Available; }
                catch (Exception) { beaconUnavailable = true; Record("BEACON_UNAVAILABLE"); }
            }
        }
        await OpenBoard();
        if(!Program.Repair && !IsGuest && File.Exists(Program.FirstRun)){
            status.Text="正在验证升级后的棋桌、资源和服务…";
            await VerifyNewGame();
            Program.ConfirmClient();
        }
        if (IsGuest) LobbyPage.Remember(new Uri(origin));
        status.Visible = recovery.Visible = false;
        PruneInvites();UpdateInviteCount();
        mode.Text = "●  " + ModeName + (IsLan ? "   " + HostAddress + ":3000" : "");
        copy.Text = "复制联机地址";
        copy.Visible = IsLan;
        bar.Visible = !fullscreen;
        bar.SendToBack();
        faulted = false;
        misses = 0;
        Record("BOARD_READY");

        if(Program.Launch.IsRunning) Program.Launch.Stop();
        FitGame();
        view.Focus();
        watch.Start();
    }

    void Finish()
    {
        busy = false;
        if (exitRequested) { exitRequested = false; BeginInvoke(new Action(Close)); }
    }

    async Task SwitchTo(string ip, Uri address,string returnRoute=null)
    {
        if(address!=null && !await Compatible(address)){
            Notice.Show(this,"房主版本、规则或资源无法核对，请双方更新到相同版本。已保留当前棋桌。",Text);
            Finish();return;
        }
        EndSeat("LEFT");
        string route = !IsGuest && address == null && origin == local ? lastRoute : "/";
        Loading(address != null ? "正在加入朋友的棋桌…" : ip == null ? "正在准备棋桌…" : "正在开启局域网联机…");
        try
        {
            await StopServer();
            IsGuest = address != null;
            HostAddress = ip;
            origin = IsGuest ? address.GetLeftPart(UriPartial.Authority) : local;
            lastRoute = returnRoute ?? (IsGuest ? address.AbsolutePath : route);
            await StartCurrent();
        }
        catch (Exception ex)
        {
            Problem("START_FAILED", IsGuest ? "未能加入房间。请检查邀请地址，或返回单机。" : Explain(ex)+Program.RollbackHint());
        }
        Finish();
        if (beaconUnavailable && IsLan && !faulted)
            Notice.Show(this, "当前无法自动发现房间。联机服务已开启，可复制地址邀请朋友。", Text);
    }

    static string Explain(Exception error)
    {
        if (error.Message.Contains("端口 3000")) return "端口 3000 不可用。请关闭之前的游戏服务后重试。";
        if (error.Message.Contains("棋桌")) return "棋桌加载失败。请确认游戏资源完整后重新连接。";
        return "服务或显示组件未能启动。请检查文件和目录权限，或导出故障报告。";
    }

    bool ValidHost()
    {
        return !IsLan || LobbyNetwork.Available().Exists(n => n.Local.ToString() == HostAddress && n.AdapterId==hostAdapter);
    }

    internal void RequestHost(string ip)
    {
        if (ip != null && !LobbyNetwork.Available().Exists(n => n.Local.ToString() == ip))
        { Notice.Show(settings, "网卡状态已经变化，请重新打开大厅。", Text); return; }
        if (settings != null) settings.AfterClose(delegate { ChangeMode(ip, null); });
    }

    Invite pendingSeat;
    bool seatConfirmed,seatWaiting;
    void EndSeat(string code){
        if(pendingSeat!=null && pendingSeat.Until>DateTime.UtcNow)pendingSeat.Respond(code);
        pendingSeat=null;seatConfirmed=seatWaiting=false;
    }
    internal string LastInvite;
    internal readonly List<LobbyBeacon.Entry> LastSearch = new List<LobbyBeacon.Entry>();

    internal void RequestJoin(Uri uri, string version,Invite invitation=null)
    {
        Uri checkedUri;
        if (settings == null || !LobbyPage.TryAddress(uri.OriginalString, out checkedUri)) return;
        if (IsLan && checkedUri.Port == 3000 && (HostAddress == checkedUri.Host ||
            LobbyNetwork.Available().Exists(n => n.Local.ToString() == checkedUri.Host)))
        {
            Notice.Show(settings, "这是你正在主持的游戏。返回游戏即可进入本机的房间。", Text);
            return;
        }
        var panel=settings;
        if(Notice.Show(panel, "将加入 " + checkedUri.GetLeftPart(UriPartial.Authority) + "\n" + version +
           "\n仅加入可信房主，客人资料与本机分开保存。" + (IsLan ? "\n本机的朋友会断开连接。" : "") +
           "\n\n确认加入吗？", "联机大厅", MessageBoxButtons.OKCancel,MessageBoxIcon.Question,
           MessageBoxDefaultButton.Button2)!=DialogResult.OK) return;
        panel.AfterClose(delegate { ChangeMode(null, checkedUri,invitation); });
    }

    internal static bool ValidJoin(Invite invite,Uri address,bool active,bool available){
        return available && (invite==null || (active && invite.Until>DateTime.UtcNow && invite.Address==address));
    }
    async void ChangeMode(string ip, Uri address,Invite invitation=null)
    {
        if (busy) return;
        string text = address != null ? "将打开 " + address.GetLeftPart(UriPartial.Authority) +
            " 的游戏。请只加入可信房主。客人资料与本机单机、工坊分开保存。" :
            ip == null ? "回到本机单机游戏。" :
            "朋友可以使用 http://" + ip + ":3000 加入。\n仅在可信的专用网络使用，仅所选地址和本机回环开放 3000 端口。";
        if (IsLan) text += "\n当前在本机联机的朋友会断开连接。";
        if (address==null && Notice.Show(this, text + "\n\n确认切换吗？", "联机大厅", MessageBoxButtons.OKCancel,
            MessageBoxIcon.Question, MessageBoxDefaultButton.Button2) != DialogResult.OK) return;
        busy = true;
        if (!await CanLeave()) { Finish(); return; }
        if(address!=null){
            bool available=false;
            try{
                available=address.AbsolutePath=="/"?await Healthy(address.GetLeftPart(UriPartial.Authority)):await ProbeRoom(address)!=null;
            }catch(Exception){}
            if(!ValidJoin(invitation,address,Inbox.Contains(invitation),available)){
                if(invitation!=null && Inbox.Remove(invitation)){
                    invitation.Respond(invitation.Until<=DateTime.UtcNow?"END":"FAIL");UpdateInviteCount();
                }
                Notice.Show(this,"邀请已失效或房间不可用，已保留原模式。",Text);
                Finish();return;
            }
        }
        if(!faulted && roomIssue=="" && origin!=null)priorMode=new PreviousMode {
            Host=HostAddress,Route=lastRoute,Guest=IsGuest?new Uri(origin+lastRoute):null
        };
        if(invitation!=null){
            invitation.Respond("YES");Inbox.Remove(invitation);UpdateInviteCount();
        }
        await SwitchTo(ip, address);
        if(invitation!=null){
            if(faulted)invitation.Respond("FAIL");
            else pendingSeat=invitation;
        }
        if(!faulted) { LastInvite=null; LastSearch.Clear(); if(address!=null) {Inbox.RemoveAll(x=>x.Address==address);UpdateInviteCount();} }
    }

    internal async void Reconnect()
    {
        if (busy || closing) return;
        reconnectGeneration++;
        cancelRetries.Visible=false;
        if (!ValidHost()) { OpenSettings(1); return; }
        busy = true;
        if (IsGuest && !await Healthy(origin))
        {
            Notice.Show(this, "暂时联系不上房主。请检查网络，或在联机大厅使用新邀请地址、返回单机。", Text);
            Finish();
            return;
        }
        if (!await CanLeave()) { Finish(); return; }
        Loading("正在重新连接棋桌…");
        try { await StartCurrent(); }
        catch (Exception ex) { Problem("RECONNECT_FAILED", IsGuest ? "未能重新加入。请向房主确认邀请地址。" : Explain(ex)); }
        Finish();
    }

    internal async void Restart()
    {
        if (busy || closing) return;
        if (!ValidHost()) { OpenSettings(1); return; }
        if (IsGuest) { ChangeMode(null, null); return; }
        if (IsLan && Notice.Show(this, "重启本机服务，其他玩家会暂时断开。确认继续吗？", Text,
            MessageBoxButtons.OKCancel, MessageBoxIcon.Question) != DialogResult.OK) return;
        busy = true;
        if (!await CanLeave()) { Finish(); return; }
        await SwitchTo(HostAddress, null);
    }

    internal async Task<bool> MaintenanceAsync(string title, Func<Action<string>, Task> work, Func<Task> rollback, Action commit = null)
    {
        if (busy || IsGuest || settings == null || closing) return false;
        if(File.Exists(Migration.Pending)||File.Exists(RoomBackup.Pending)) {
            Notice.Show(settings,"资料恢复尚未完成，请退出并重新打开客户端以恢复资料。",Text);
            return false;
        }
        var dialog = settings;
        dialog.LockPage(true);
        busy = true;
        bool applied = false, attempted = false, checking = false;
        Exception failure = null;
        try
        {
            if (!await CanLeave()) return false;
            dialog.SetProgress("正在停止本机服务…");
            Loading(title);
            try
            {
                await StopServer();
                var progress = new Progress<string>(s => { if (!dialog.IsDisposed && busy) dialog.SetProgress(s); });
                attempted = true;
                await work(((IProgress<string>)progress).Report);
                checking = true;
                dialog.SetProgress("重新启动并检查棋桌…");
                // A restore can remove the current room. Start from the lobby.
                if (title == "恢复存档" || title == "更新游戏") lastRoute = "/";
                await StartCurrent();
                if (title=="更新游戏") await VerifyNewGame();
                if (commit != null) commit();
                applied = true;
            }
            catch (Exception ex) { failure = ex; Record("MAINTENANCE_FAILED"); }

            if (!applied)
            {
                dialog.SetProgress("正在撤销本次操作，恢复原服务…");
                bool rolledBack = false;
                try
                {
                    DropView();
                    await StopServer();
                    if (attempted && rollback != null) await rollback();
                    rolledBack = true;
                    await StartCurrent();
                }
                catch (Exception) { Problem("ROLLBACK_CHECK", "无法重新启动，请检查游戏目录和备份。"); }
                string state = !rolledBack ? "自动回退未完成，请保留备份并检查游戏目录。" :
                    faulted ? "已撤销更改，服务未能重新启动。" : "已保留原数据并重新启动。";
                string detail = checking
                    ? (title == "恢复存档" ? "恢复后的存档" : title=="更新游戏" ? "新版游戏" : "迁移后的游戏") + "未通过启动检查。" + Explain(failure)
                    : failure.Message;
                if (detail.Length > 240) detail = detail.Substring(0, 240);
                Notice.Show(dialog, title + "未完成。\n" + state + "\n\n" + detail,
                    title, MessageBoxButtons.OK, MessageBoxIcon.Warning);
            }
            return applied;
        }
        finally { if(attempted)dialog.InvalidateDataPages();dialog.LockPage(false); Finish(); }
    }
}
