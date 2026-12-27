using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

internal sealed class LobbyPage : UserControl
{
    static Color Paper {get{return Frontier.Paper;}}
    static Color Brown {get{return Frontier.Muted;}}
    readonly GameWindow owner;
    readonly ComboBox adapter = new DeskSelect { DropDownStyle = ComboBoxStyle.DropDownList };
    readonly ComboBox address = new ComboBox { MaxLength = 128, MaxDropDownItems = 6 };
    readonly Panel beacon=new Panel{BackColor=Frontier.Surface,Height=92,Width=270,Enabled=false};
    readonly ListView found = new ListView {
        View = View.Details, FullRowSelect = true, MultiSelect = false, HideSelection = false,
        BorderStyle = BorderStyle.FixedSingle, HeaderStyle = ColumnHeaderStyle.Nonclickable
    };
    readonly Label notice = Caption("");
    readonly Button host, search, clear, join;
    readonly CancellationTokenSource cancel = new CancellationTokenSource();
    CancellationTokenSource joining;
    internal void CancelJoin() {
        var old=joining;
        if(old==null)return;
        joining=null; old.Cancel(); old.Dispose();
        if(!IsDisposed && !Disposing) {
            join.Enabled=true;
            notice.Text="已取消上次加入，地址已保留。";
        }
    }

    internal LobbyPage(GameWindow owner)
    {
        this.owner = owner;
        Frontier.Table(found,31);
        BackColor = Paper;
        ForeColor = Color.FromArgb(55, 53, 49);
        AutoScaleMode = AutoScaleMode.None;
        var grid = new TableLayoutPanel {
            Dock = DockStyle.Fill, BackColor = Paper, RowCount = 9, ColumnCount = 3, Padding = new Padding(4)
        };
        grid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        grid.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        grid.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        for (int i = 0; i < grid.RowCount; i++)
            grid.RowStyles.Add(i == 4 ? new RowStyle(SizeType.Percent, 100) : new RowStyle(SizeType.AutoSize));
        Size = new Size(600, 440);
        grid.SuspendLayout();
        Controls.Add(grid);

        var state = Caption(owner.IsGuest ? "正在做客" :
            owner.IsLan ? "正在主持   " + owner.HostAddress + ":3000" : "当前为单机模式");
        bool connected=owner.IsLan||owner.IsGuest;
        state.Font=new Font("Microsoft YaHei UI",10,FontStyle.Bold);
        state.ForeColor=Frontier.White;
        state.BackColor=Frontier.Ink;
        state.Margin=new Padding(3);
        state.Padding=new Padding(31,5,8,5);
        state.Paint+=delegate(object sender,PaintEventArgs e){
            int d=Math.Max(7,state.Padding.Left/4);
            e.Graphics.SmoothingMode=System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
            using(var dot=new SolidBrush(connected?Color.FromArgb(140,215,172):Frontier.Gold))
                e.Graphics.FillEllipse(dot,(state.Padding.Left-d)/2,(state.Height-d)/2,d,d);
        };
        Place(grid, state, 0, 0, owner.IsLan?1:owner.IsGuest?2:3);
        if(owner.IsLan) {
            var qr=ButtonFor("手机扫码",true,delegate{});
            qr.Click+=async delegate {
                qr.Enabled=false;
                try { await owner.ShowQr(this,notice); }
                catch(Exception) { if(!IsDisposed)notice.Text="无法显示二维码，请核对当前房间或复制邀请链接。"; }
                finally { if(!IsDisposed)qr.Enabled=true; }
            };
            Place(grid,qr,1,0);
        }
        var leave = ButtonFor(owner.IsGuest ? "断开并返回单机" : "切回单机", false, delegate { owner.RequestHost(null); });
        leave.Enabled = owner.IsGuest || owner.IsLan;
        if(connected)Place(grid, leave, 2, 0);
        else leave.Dispose();
        if(owner.IsLan)Place(grid,ButtonFor("在线玩家与房间动态",false,delegate{owner.OnlinePanel(this);}),0,1,3);
        else Place(grid, Caption("与朋友连接同一网络。要当房主，请开启联机，再点「开始拓荒」。"), 0, 1, 3);
        adapter.AccessibleName = "局域网网卡";
        Place(grid, adapter, 0, 2);
        host = ButtonFor(owner.IsLan ? "切换网卡" : "开启联机", false, delegate {
            var selected = adapter.SelectedItem as LobbyNetwork;
            if (selected != null) owner.RequestHost(selected.Local.ToString());
        });
        search = ButtonFor("搜索房间", true, Search);
        Place(grid, host, 1, 2);
        Place(grid, search, 2, 2);
        notice.ForeColor = Brown;
        Place(grid, notice, 0, 3, 3);
        found.AccessibleName = "发现的房间和主机";
        found.Columns.Add("房主地址");
        found.Columns.Add("房间码");
        found.Columns.Add("玩法");
        found.Columns.Add("入座");
        found.Resize += delegate {
            int w = Math.Max(0, found.ClientSize.Width - SystemInformation.VerticalScrollBarWidth - 4);
            int[] percent = { 32, 21, 33, 14 };
            for (int i = 0; i < percent.Length; i++) found.Columns[i].Width = w * percent[i] / 100;
        };
        found.SelectedIndexChanged += delegate {
            if (found.SelectedItems.Count == 1) address.Text = (string)found.SelectedItems[0].Tag;
        };
        found.ItemActivate += delegate {
            if (found.SelectedItems.Count == 1) {
                address.Text = (string)found.SelectedItems[0].Tag;
                Join();
            }
        };
        found.Controls.Add(beacon);
        found.Resize+=delegate{beacon.Location=new Point((found.Width-beacon.Width)/2,(found.Height-beacon.Height+20)/2);};
        beacon.Paint+=delegate(object sender,PaintEventArgs e){
            var g=e.Graphics;g.SmoothingMode=System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
            int x=beacon.Width/2;
            using(var pen=new Pen(Frontier.TextInk,2))
            using(var line=new Pen(Frontier.Brass))
            using(var tip=new SolidBrush(Frontier.TextInk)){
                g.FillEllipse(tip,x-3,20,6,6);
                for(int r=10;r<30;r+=7){
                    g.DrawArc(line,x-r,23-r,2*r,2*r,-47,94);g.DrawArc(line,x-r,23-r,2*r,2*r,133,94);
                }
                g.DrawLines(pen,new[]{new Point(x-8,51),new Point(x,23),new Point(x+8,51)});
                g.DrawLine(pen,x-5,42,x+5,42);g.DrawLine(line,x-70,52,x+70,52);
            }
            TextRenderer.DrawText(g,search.Enabled?"搜索房间，或在下方输入邀请链接":"可在下方输入房主地址",Font,
                new Rectangle(0,56,beacon.Width,beacon.Height-56),Brown,TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter);
        };
        Place(grid, found, 0, 4, 3);
        var direct=Caption("直接加入    /    输入地址、粘贴邀请链接或选择最近连接");
        direct.ForeColor=Frontier.Red;
        direct.Font=new Font("Microsoft YaHei UI",9,FontStyle.Bold);
        Place(grid,direct,0,5,3);
        address.AccessibleName = "房主地址、邀请链接或最近连接";
        address.KeyDown += delegate(object sender, KeyEventArgs e) {
            if (e.KeyCode == Keys.Enter && !address.DroppedDown) { e.SuppressKeyPress = true; Join(); }
        };
        Place(grid, address, 0, 6);
        clear = ButtonFor("常用主机", false, ManageHosts);
        Place(grid, clear, 1, 6);
        join=ButtonFor("加入", true, Join);
        Place(grid, join, 2, 6);
        Place(grid, Caption("例如 192.168.1.8 或 http://192.168.1.8:3000/room/ABC123"), 0, 7, 3);
        address.DrawMode=DrawMode.OwnerDrawFixed;
        address.ItemHeight=address.Font.Height+5;
        address.DrawItem+=delegate(object sender,DrawItemEventArgs e){
            if(e.Index<0)return;
            e.DrawBackground();
            TextRenderer.DrawText(e.Graphics,HostLabel((string)address.Items[e.Index]),e.Font,e.Bounds,e.ForeColor,
                TextFormatFlags.VerticalCenter|TextFormatFlags.EndEllipsis|TextFormatFlags.NoPrefix);
            e.DrawFocusRectangle();
        };
        LoadHosts();
        foreach (var item in LobbyNetwork.Available().OrderByDescending(n => n.Local.ToString() == owner.HostAddress)
            .ThenByDescending(n => n.Gateway)) adapter.Items.Add(item);
        adapter.SelectedIndexChanged += delegate { ResetList(); };
        if (adapter.Items.Count > 0) adapter.SelectedIndex = 0;
        else ResetList();
        if (owner.LastInvite!=null) {
            address.Text=owner.LastInvite;
            beacon.Visible=owner.LastSearch.Count==0;
            foreach(var hit in owner.LastSearch) found.Items.Add(new ListViewItem(hit.Cells){Tag=hit.Address});
        }
        var incoming=new DeskSelect{DropDownStyle=ComboBoxStyle.DropDownList,AccessibleName="邀请 · 房主、房间和剩余时间",Width=247};
        var box=new FlowLayoutPanel{AutoSize=true,Dock=DockStyle.Fill,WrapContents=true,Margin=Padding.Empty};
        var accept=ButtonFor("接受",true,delegate{
            var item=incoming.SelectedItem as GameWindow.Invite;
            if(item!=null)JoinInvite(item);
        });
        var ignore=ButtonFor("拒绝",false,delegate{owner.IgnoreInvite(incoming.SelectedItem as GameWindow.Invite);});
        var clearAll=ButtonFor("清空邀请",false,owner.ClearInvitation);
        var title=Caption("邀请");
        box.Controls.AddRange(new Control[]{title,incoming,accept,ignore,clearAll});
        Place(grid,box,0,8,3);
        var refresh=new System.Windows.Forms.Timer{Interval=1000};
        Action draw=delegate {
            owner.PruneInvites();
            if(incoming.DroppedDown)return;
            var prior=incoming.SelectedItem as GameWindow.Invite;
            box.Visible=owner.Inbox.Count>0;
            if(owner.Inbox.Count==0)return;
            title.Text="邀请 "+owner.Inbox.Count;
            incoming.BeginUpdate();
            incoming.Items.Clear();
            foreach(var invitation in owner.Inbox)incoming.Items.Add(invitation);
            incoming.SelectedIndex=Math.Max(0,owner.Inbox.IndexOf(prior));
            incoming.EndUpdate();
            accept.Enabled=join.Enabled;
        };
        ignore.Click+=delegate {draw();};clearAll.Click+=delegate{draw();};
        refresh.Tick+=delegate{if(Visible)draw();};
        VisibleChanged+=delegate{if(Visible && !IsDisposed)draw();else CancelJoin();};
        Disposed+=delegate{refresh.Dispose();};
        draw();refresh.Start();
        grid.ResumeLayout();
    }

    static Label Caption(string text)
    {
        return new Label { AutoSize = true, Text = text, UseMnemonic = false,
            TextAlign = ContentAlignment.MiddleLeft, Margin = new Padding(3, 6, 3, 6) };
    }

    static Button ButtonFor(string text, bool primary, Action action)
    {
        var b = new Button { Text = text, AutoSize = true, FlatStyle = FlatStyle.Flat, Padding = new Padding(6, 2, 6, 2),
            BackColor = primary ? Brown : Color.White, ForeColor = primary ? Color.White : Brown };
        Frontier.ActionStyle(b,primary);
        b.Click += delegate { action(); };
        return b;
    }

    static void Place(TableLayoutPanel grid, Control control, int col, int row, int span = 1)
    {
        if (control is ComboBox) control.Anchor = AnchorStyles.Left | AnchorStyles.Right;
        else control.Dock = DockStyle.Fill;
        grid.Controls.Add(control, col, row);
        grid.SetColumnSpan(control, span);
    }

    void ResetList()
    {
        found.Items.Clear();beacon.Visible=true;
        var selected = adapter.SelectedItem as LobbyNetwork;
        host.Enabled = selected != null && selected.Local.ToString() != owner.HostAddress;
        adapter.Enabled = search.Enabled = selected != null;
        notice.Text = selected == null ? "未找到可用的内网网卡，仍可输入地址加入。" :
            "搜索同一网络的房间。私人房间需向房主索取房间码。";
    }

    async void Search()
    {
        var link = adapter.SelectedItem as LobbyNetwork;
        if (link == null || !search.Enabled) return;
        adapter.Enabled = search.Enabled = false;
        found.Items.Clear();beacon.Visible=false;
        notice.Text = "正在搜索同一局域网里的房主…";
        var token = cancel.Token;
        try
        {
            var results = await Task.Run(() => LobbyBeacon.Find(link, token));
            if (token.IsCancellationRequested) return;
            foreach (var result in results)
                found.Items.Add(new ListViewItem(result.Cells) { Tag = result.Address });
            notice.Text = results.Count == 0 ? "没有找到房主。可确认网络后重试，或直接输入邀请链接。" :
                "选中后点「加入」或双击。持有私人房间码时，请选择「进入主机」。";
        }
        catch (Exception)
        {
            if (!token.IsCancellationRequested) notice.Text = "此网络无法搜索，请直接输入房主地址或邀请链接。";
        }
        finally { if (!token.IsCancellationRequested){adapter.Enabled=search.Enabled=true;beacon.Visible=found.Items.Count==0;} }
    }

    void Join(){JoinInvite(null);}
    async void JoinInvite(GameWindow.Invite invitation)
    {
        if (!join.Enabled) return;
        if(invitation!=null && (invitation.Until<=DateTime.UtcNow || !owner.Inbox.Contains(invitation))) {notice.Text="邀请已失效。";return;}
        Uri uri;
        if (!TryAddress(invitation==null?address.Text:invitation.Address.AbsoluteUri, out uri))
        {
            notice.Text = "请输入内网 IPv4 地址或完整的 http 邀请链接，房间码为六位字母或数字。";
            address.Focus();
            return;
        }
        owner.LastInvite=address.Text;
        owner.LastSearch.Clear();
        foreach(ListViewItem item in found.Items)
            owner.LastSearch.Add(new LobbyBeacon.Entry {Address=(string)item.Tag, Cells=item.SubItems.Cast<ListViewItem.ListViewSubItem>().Select(x=>x.Text).ToArray()});
        if(!Visible || IsDisposed)return;
        joining=new CancellationTokenSource();
        var token=joining.Token;
        join.Enabled=false;
        notice.Text="正在检查房主服务和规则版本…";
        var t = Stopwatch.StartNew();
        var rules = await GameWindow.RulesAt(uri.GetLeftPart(UriPartial.Authority),token);
        if(token.IsCancellationRequested)return;
        string detail=null, issue=null;
        if(rules!=null && uri.AbsolutePath!="/") {
            try {
                detail=await GameWindow.ProbeRoom(uri,token);
                if(detail==null)issue="该对局已结束，请向房主索取新邀请。";
            } catch(WebException ex) {
                using(var res=ex.Response as HttpWebResponse)
                    issue=res!=null && res.StatusCode==HttpStatusCode.NotFound?"找不到房间，请核对房号或邀请。":"无法核实房间，请重试。";
            } catch(Exception) { issue="房间信息异常，已保留当前游戏。"; }
        }
        long ms = t.ElapsedMilliseconds;
        if(token.IsCancellationRequested)return;
        var mine = rules==null || issue!=null || owner.IsGuest ? null : await GameWindow.RulesAt("http://127.0.0.1:3000",token);
        if(token.IsCancellationRequested || IsDisposed || cancel.IsCancellationRequested)return;
        joining.Dispose(); joining=null;
        join.Enabled=true;
        Uri current;
        if(invitation!=null && (invitation.Until<=DateTime.UtcNow || !owner.Inbox.Contains(invitation))) {notice.Text="邀请已过期或已忽略。";return;}
        if (invitation==null && (!TryAddress(address.Text,out current) || current!=uri)) { notice.Text="地址已改变，请重新加入。";return; }
        if(issue!=null) { FaultLog.Add("JOIN_FAILED"); notice.Text=issue; join.Text="重试"; return; }
        if (rules==null) {
            FaultLog.Add("JOIN_FAILED");
            notice.Text="联系不上房主。请检查地址或等房主开启联机后重试。";
            join.Text="重试";
            return;
        }
        join.Text="加入";
        string version=(detail??"仅检查了房主服务")+"\n"+ms+" ms · 服务 "+rules+" · "+(mine==null?"本机规则未知":rules==mine?"基础规则一致":"基础规则不同，建议先更新");
        notice.Text=version;
        owner.RequestJoin(uri,version+"\n请另行核对配套版本。本机为 "+Desk.VersionText()+"。",invitation);
    }

    // Check the original text before Uri normalization can erase path segments,
    // convert octal addresses or turn backslashes into forward slashes.
    internal static bool TryAddress(string input, out Uri result)
    {
        result = null;
        if (String.IsNullOrWhiteSpace(input) || input.Length > 128) return false;
        var phone = Regex.Match(input.Trim(),
            @"\Anomadcitypreview://join\?at=([0-9.]+)(?::|%3[Aa])(3000|181(?:0[5-9]|1[0-4]))&room=([A-Za-z0-9]{6})(?:&invite=([a-f0-9]{32})?)?\z");
        if (phone.Success)
            input = phone.Groups[1].Value + ":" + phone.Groups[2].Value + "/room/" + phone.Groups[3].Value +
                (phone.Groups[4].Success ? "?invite=" + phone.Groups[4].Value : "");
        var match = Regex.Match(input.Trim(),
            @"\A(?:(?i:http)://)?((?:0|[1-9][0-9]{0,2})(?:\.(?:0|[1-9][0-9]{0,2})){3})(?::([1-9][0-9]{0,4}))?(?:/|/room/([A-Za-z0-9]{6})(\?invite=[a-f0-9]{32})?)?\z");
        IPAddress ip;
        if (!match.Success || !IPAddress.TryParse(match.Groups[1].Value, out ip) || !LobbyNetwork.Private(ip)) return false;
        int port = match.Groups[2].Success ? Int32.Parse(match.Groups[2].Value) : 3000;
        if (port > 65535 || (match.Groups[4].Success && (port < 18105 || port > 18114))) return false;
        string path = match.Groups[3].Success ? "/room/" + match.Groups[3].Value.ToUpperInvariant() + match.Groups[4].Value : "/";
        return Uri.TryCreate("http://" + ip + ":" + port + path, UriKind.Absolute, out result);
    }

    static string HistoryFile { get { return Path.Combine(Program.Profile, "lan-hosts.txt"); } }

    static List<string> Recent()
    {
        var entries = new List<string>();
        try
        {
            var file = new FileInfo(HistoryFile);
            if (file.Exists && file.Length <= 2048)
                foreach (string line in File.ReadLines(file.FullName).Take(6))
                {
                    Uri uri;
                    if (TryAddress(line, out uri)) entries.Add(uri.Host + ":" + uri.Port);
                }
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
        return entries;
    }

    // Only after a successful connection. Never persist a private invitation.
    internal static void Remember(Uri uri)
    {
        Uri checkedUri;
        if (uri == null || !uri.IsAbsoluteUri || !TryAddress(uri.OriginalString, out checkedUri)) return;
        try
        {
            // The connected origin can omit an explicitly supplied :80. Only
            // the manual input box defaults a missing port to the game's 3000.
            string entry = checkedUri.Host + ":" + uri.Port;
            Directory.CreateDirectory(Program.Profile);
            Desk.AtomicLines(HistoryFile, new[] { entry }.Concat(Recent()).Distinct().Take(6));
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }

    internal static string FavoritesFile { get { return Path.Combine(Program.Profile,"lan-favorites.txt"); } }
    readonly Dictionary<string,string> favorites=new Dictionary<string,string>();
    string HostLabel(string key){return favorites.ContainsKey(key)?"★ "+favorites[key]+"    "+key:key;}
    internal static bool AliasOK(string name){
        return name.Length<=24 && !name.Any(Char.IsControl) && name.IndexOfAny(new[]{'/','\\','?','#','@'})<0;
    }
    void LoadHosts(){
        string current=address.Text;
        favorites.Clear();
        try{
            var file=new FileInfo(FavoritesFile);
            if(file.Exists && file.Length<8192)foreach(string line in File.ReadLines(file.FullName).Take(24)){
                string[] pair=line.Split('\t');Uri u;
                if(pair.Length==2 && TryAddress(pair[0],out u) && AliasOK(pair[1]))favorites[u.Host+":"+u.Port]=pair[1];
            }
        }catch(IOException){}catch(UnauthorizedAccessException){}
        address.Items.Clear();
        foreach(string key in favorites.Keys.Concat(Recent()).Distinct())address.Items.Add(key);
        address.Text=current;
    }
    internal static string FavoriteKey(string input){
        Uri u;return TryAddress(input,out u)?u.Host+":"+u.Port:null;
    }
    internal static Task ProbeQueue(string[] keys,CancellationToken token,Func<string,Task> probe){
        int next=-1;
        Func<Task> worker=async delegate{
            while(!token.IsCancellationRequested){
                int index=Interlocked.Increment(ref next);
                if(index>=keys.Length)return;
                await probe(keys[index]);
            }
        };
        return Task.WhenAll(Enumerable.Range(0,Math.Min(4,keys.Length)).Select(i=>worker()));
    }
    readonly Dictionary<string,List<long>> samples=new Dictionary<string,List<long>>();
    internal void RecordLatency(string key,long ms){
        List<long> history;
        if(!samples.TryGetValue(key,out history))samples[key]=history=new List<long>();
        history.Add(ms);
        if(history.Count>16)history.RemoveAt(0);
    }
    void PaintLatency(Graphics g,Control panel,string key){
        List<long> data;
        int h=panel.Height,w=panel.Width;
        var r=new Rectangle(h/4,0,w-h/2,h);
        var flags=TextFormatFlags.SingleLine|TextFormatFlags.VerticalCenter|TextFormatFlags.EndEllipsis;
        if(key==null||!samples.TryGetValue(key,out data)){
            TextRenderer.DrawText(g,key==null?"延迟趋势    /    请选择主机":"延迟趋势    /    暂无数据，请点击「重测选中」",panel.Font,r,Frontier.Muted,flags);
            return;
        }
        long last=data.Last(),peak=Math.Max(1,data.Max());
        string title="最近 "+data.Count+" 次    /    "+(last<0?"本次失败":last+" ms")+"    ·    失败 "+data.Count(x=>x<0);
        r.Width=w*2/5;
        TextRenderer.DrawText(g,title,panel.Font,r,Frontier.TextInk,flags);
        g.SmoothingMode=System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
        using(var line=new Pen(Frontier.Night?Frontier.Gold:Color.FromArgb(138,90,28),2))
        using(var fail=new Pen(Frontier.Night?Color.Salmon:Color.Firebrick,2))
        using(var grid=new Pen(Frontier.Edge)){
            Point? prev=null;
            int right=w-h/3,dx=(right-r.Right)/15;
            g.DrawLine(grid,r.Right,h-8,right,h-8);
            for(int i=0;i<data.Count;i++){
                int x=right-(data.Count-1-i)*dx;
                if(data[i]<0){
                    g.DrawLine(fail,x-4,h/2-4,x+4,h/2+4);g.DrawLine(fail,x-4,h/2+4,x+4,h/2-4);
                    prev=null;continue;
                }
                var p=new Point(x,h-8-(int)(data[i]*(h-16)/peak));
                if(prev.HasValue)g.DrawLine(line,prev.Value,p);
                g.DrawEllipse(line,p.X-2,p.Y-2,4,4);prev=p;
            }
        }
    }
    void ManageHosts(){ManageHosts(false);}
    internal void ManageHosts(bool focusProbe,string focusKey="检测收藏"){
        using(var dlg=new Form{Text="常用主机",AutoScaleMode=AutoScaleMode.None,Font=Font,ClientSize=new Size(812,502),
            BackColor=Frontier.Paper,ForeColor=Frontier.Ink,FormBorderStyle=FormBorderStyle.FixedDialog,
            MaximizeBox=false,MinimizeBox=false,StartPosition=FormStartPosition.CenterParent}){
            var head=Frontier.Banner("常用主机","DISTRICT 105    /    LAN DIRECTORY");
            var list=new ListView{View=View.Details,FullRowSelect=true,MultiSelect=false,HideSelection=false,Left=22,Top=146,Width=768,Height=154,AccessibleName="收藏与最近连接",ShowItemToolTips=true};
            foreach(var h in new[]{"主机别名","局域网地址","状态","版本","延迟","上次在线"})list.Columns.Add(h);
            Action resize=delegate{
                int[] widths={20,22,15,13,10,20};
                for(int i=0;i<6;i++)list.Columns[i].Width=(list.Width-SystemInformation.VerticalScrollBarWidth)*widths[i]/100;
            };
            list.Resize+=delegate{resize();};resize();
            var hostBox=new SuggestBox("host"){Left=22,Top=394,Width=244,AccessibleName="主机地址",Text=FavoriteKey(address.Text)??""};
            var alias=new SuggestBox("alias"){Left=280,Top=394,Width=181,MaxLength=24,AccessibleName="主机别名"};
            var filter=new TextBox{Left=66,Top=105,Width=174,AccessibleName="搜索主机"};
            SuggestBox.Cue(filter,"搜索别名或地址");
            var online=new CheckBox{Left=260,Top=106,AutoSize=true,Text="只看在线"};
            var fast=new CheckBox{Left=354,Top=106,AutoSize=true,Text="按延迟排序"};
            var measured=new Dictionary<string,long>();
            var results=new Dictionary<string,string>();
            var pending=new HashSet<string>();var versions=new Dictionary<string,string>();
            var seen=new Dictionary<string,string>();
            string seenFile=Path.Combine(Program.Profile,"lan-last-online.txt");
            try{
                var f=new FileInfo(seenFile);
                if(f.Exists&&f.Length<=8192)foreach(var line in File.ReadLines(seenFile).Take(24)){
                    var pair=line.Split('\t');DateTime when;
                    if(pair.Length==2&&favorites.ContainsKey(pair[0])&&DateTime.TryParseExact(pair[1],"yyyy-MM-dd HH:mm",System.Globalization.CultureInfo.InvariantCulture,System.Globalization.DateTimeStyles.None,out when))seen[pair[0]]=pair[1];
                }
            }catch{}
            string pinFile=Path.Combine(Program.Profile,"lan-pinned.txt");
            var pinned=new HashSet<string>();
            try{if(new FileInfo(pinFile).Length<4096)foreach(var k in File.ReadLines(pinFile).Take(24))if(favorites.ContainsKey(k))pinned.Add(k);}catch{}
            var visible=new List<string>();
            var trend=new Panel{Left=22,Top=306,Width=768,Height=48,BackColor=Frontier.Surface,AccessibleName="延迟趋势"};
            trend.Paint+=(s,e)=>PaintLatency(e.Graphics,trend,list.SelectedItems.Count==1?list.SelectedItems[0].SubItems[1].Text:null);
            list.SelectedIndexChanged+=delegate{trend.Invalidate();};
            bool drawing=false;
            Action refresh=delegate{
                string selected=list.SelectedIndices.Count==0?null:visible[list.SelectedIndices[0]];
                drawing=true;list.BeginUpdate();
                try{
                    list.Items.Clear();visible.Clear();
                    var items=address.Items.Cast<string>().Where(k=>!online.Checked||measured.ContainsKey(k));
                    if(fast.Checked)items=items.OrderBy(k=>measured.ContainsKey(k)?measured[k]:long.MaxValue);
                    foreach(var item in items.OrderByDescending(k=>pinned.Contains(k))){
                        if(HostLabel(item).IndexOf(filter.Text.Trim(),StringComparison.OrdinalIgnoreCase)<0)continue;
                        visible.Add(item);
                        bool ok=measured.ContainsKey(item);
                        string state=ok?"在线":results.ContainsKey(item)?results[item].Trim():"未检测";
                        var entry=new ListViewItem(new[]{favorites.ContainsKey(item)?(pinned.Contains(item)?"置顶 · ":"★  ")+(favorites[item]==""?"收藏主机":favorites[item]):"最近连接",item,state,ok?versions[item]:"—",ok?measured[item]+" ms":"—",seen.ContainsKey(item)?seen[item]:"—"});
                        entry.ToolTipText=String.Join("  ·  ",entry.SubItems.Cast<ListViewItem.ListViewSubItem>().Select(x=>x.Text));
                        list.Items.Add(entry);
                    }
                    if(selected!=null&&visible.Contains(selected))list.Items[visible.IndexOf(selected)].Selected=true;
                    var typed=FavoriteKey(hostBox.Text);
                    if(online.Checked&&typed!=null&&address.Items.Contains(typed)&&!visible.Contains(typed))hostBox.Clear();
                }finally{drawing=false;list.EndUpdate();trend.Invalidate();}
            };
            filter.TextChanged+=delegate{refresh();};
            online.CheckedChanged+=delegate{refresh();};
            fast.CheckedChanged+=delegate{refresh();};
            bool editingName=false,linking=false;
            Func<string,string> unique=name=>{
                if(String.IsNullOrWhiteSpace(name))return null;
                var matches=favorites.Where(p=>String.Equals(p.Value,name.Trim(),StringComparison.OrdinalIgnoreCase)).Take(2).ToArray();
                return matches.Length==1?matches[0].Key:null;
            };
            hostBox.Describe=k=>favorites.ContainsKey(k)&&favorites[k]!=""?favorites[k]+" · "+k:k;
            alias.Describe=name=>unique(name)==null?name:name+" · "+unique(name);
            alias.BeforePick=()=>{
                string old=hostBox.Text;bool dirty=editingName;
                return ()=>{editingName=true;hostBox.Text=old;editingName=dirty;};
            };
            alias.Picked=name=>{
                var match=unique(name);editingName=true;
                if(match!=null)hostBox.Text=match;
            };
            alias.TextChanged+=delegate{if(!linking&&alias.Focused)editingName=alias.Text.Length>0;};
            list.SelectedIndexChanged+=delegate{
                if(drawing||list.SelectedIndices.Count==0)return;
                editingName=false;hostBox.Text=visible[list.SelectedIndices[0]];
                alias.Text=favorites.ContainsKey(hostBox.Text)?favorites[hostBox.Text]:"";
            };
            hostBox.TextChanged+=delegate{
                if(editingName)return;
                linking=true;string known;
                alias.Text=favorites.TryGetValue(FavoriteKey(hostBox.Text)??"",out known)?known:"";linking=false;
            };
            if(favorites.ContainsKey(hostBox.Text))alias.Text=favorites[hostBox.Text];
            Action use=delegate{
                string key=FavoriteKey(hostBox.Text);
                if(key==null||(online.Checked&&!visible.Contains(key))){Notice.Show(dlg,"请选择列表中可用的主机地址。");return;}
                InputHistory.Change("host",key);address.Text=key;dlg.Close();
            };
            list.DoubleClick+=delegate{if(list.SelectedIndices.Count>0)use();};
            var hint=new Label{Left=22,Top=450,Width=645,Height=29,AutoEllipsis=true,TextAlign=ContentAlignment.MiddleLeft,ForeColor=Brown,AccessibleName="常用主机提示",Text="双击填入地址，右键查看更多操作。清空最近记录会保留收藏。"};
            Action persist=delegate{
                try{
                    Directory.CreateDirectory(Program.Profile);
                    Desk.AtomicLines(seenFile,seen.Where(p=>favorites.ContainsKey(p.Key)).Select(p=>p.Key+"\t"+p.Value).ToArray());
                }catch{if(!dlg.IsDisposed)hint.Text="未能保存上次在线时间。";}
            };
            Action<int> change=delegate(int mode){
                string key=FavoriteKey(hostBox.Text),name=alias.Text.Trim();
                if(mode!=2 && key==null){Notice.Show(dlg,"请填写有效的局域网主机地址。");return;}
                if(mode==0 && !AliasOK(name)){Notice.Show(dlg,"别名请使用简短的名称，不要填写链接。");return;}
                if(mode==0 && favorites.Count>=24 && !favorites.ContainsKey(key)){Notice.Show(dlg,"最多收藏 24 台主机。");return;}
                try{
                    Directory.CreateDirectory(Program.Profile);
                    if(mode==2)File.Delete(HistoryFile);
                    else{
                        var next=new Dictionary<string,string>(favorites);
                        if(mode==0)next[key]=name;else next.Remove(key);
                        Func<Dictionary<string,string>,string[]> lines=d=>d.Select(x=>x.Key+"\t"+x.Value).ToArray();
                        Desk.AtomicLines(FavoritesFile,lines(next));
                        try{if(mode==1)Desk.AtomicLines(HistoryFile,Recent().Where(x=>x!=key).ToArray());}
                        catch{Desk.AtomicLines(FavoritesFile,lines(favorites));throw;}
                    }
                    editingName=false;
                    if(mode!=0){owner.LastInvite=null;owner.LastSearch.Clear();address.Text=hostBox.Text=alias.Text="";}
                }catch(Exception){Notice.Show(dlg,"保存失败，请检查客户端数据目录的写入权限。");LoadHosts();refresh();return;}
                if(mode==0){InputHistory.Change("host",key);InputHistory.Change("alias",name);}
                if(mode==1){if(pinned.Remove(key))try{Desk.AtomicLines(pinFile,pinned.ToArray());}catch{hint.Text="置顶变更未保存。";}InputHistory.Change("host",key,true);samples.Remove(key);measured.Remove(key);versions.Remove(key);results.Remove(key);seen.Remove(key);persist();}
                LoadHosts();refresh();
            };
            var row=new Panel{Left=476,Top=388,Width=314,Height=38};
            Func<string,int,Action,Button> button=(title,left,act)=>{
                var btn=Desk.Button(title,act);btn.AutoSize=false;btn.MinimumSize=Size.Empty;
                btn.SetBounds(left,0,98,34);Frontier.ActionStyle(btn,title=="使用地址");return btn;
            };
            var save=button("保存收藏",0,()=>change(0));
            var remove=button("移除此条",108,()=>change(1));
            var apply=button("使用地址",216,use);
            row.Controls.AddRange(new Control[]{save,remove,apply});
            var clearRecent=button("清空最近",692,()=>change(2));clearRecent.Top=448;
            var probe=button("检测收藏",476,null);probe.Top=99;
            var one=button("重测选中",584,null);one.Top=99;
            var failed=button("重测失败",692,null);failed.Top=99;
            probe.BackColor=Frontier.Ink;probe.ForeColor=Frontier.White;probe.FlatAppearance.MouseOverBackColor=Brown;
            CancellationTokenSource running=null;
            dlg.FormClosed+=delegate{if(running!=null)running.Cancel();};
            Func<int,Task> scan=async mode=>{
                if(running!=null){running.Cancel();return;}
                string selected=list.SelectedIndices.Count==0?null:visible[list.SelectedIndices[0]];
                var keys=favorites.Keys.Where(x=>FavoriteKey(x)==x&&(mode==0||(mode==1?x==selected:results.ContainsKey(x)&&!measured.ContainsKey(x)))).Take(24).ToArray();
                if(mode==1&&selected!=null&&FavoriteKey(selected)==selected)keys=new[]{selected};
                if(keys.Length==0){hint.Text=mode==1?"请选择一台主机。":mode==2?"没有需要重测的失败项。":"先保存收藏，再手动检测。";return;}
                running=new CancellationTokenSource();
                var token=running.Token;
                int completed=0,passed=0;one.Enabled=failed.Enabled=false;
                probe.Text="停止检测";clearRecent.Enabled=row.Enabled=list.Enabled=hostBox.Enabled=alias.Enabled=false;
                hint.Text=mode==1?"正在检测所选主机…":"仅检测收藏中的主机，每台最多等待 3.5 秒。";
                try{
                    foreach(var target in keys){
                        pending.Add(target);results[target]="等待检测";measured.Remove(target);versions.Remove(target);
                    }
                    refresh();
                    await ProbeQueue(keys,token,async key=>{
                        results[key]="检测中…";refresh();
                        string version=null,reason="未识别游戏服务";
                        var watch=Stopwatch.StartNew();
                        string rules=await GameWindow.RulesAt("http://"+key,token,v=>version=v,e=>reason=e);
                        if(token.IsCancellationRequested||dlg.IsDisposed)return;
                        pending.Remove(key);
                        if(rules!=null){
                            passed++;versions[key]=version==null?"规则 "+rules:"v"+version;
                            measured[key]=watch.ElapsedMilliseconds;
                            seen[key]=DateTime.Now.ToString("yyyy-MM-dd HH:mm",System.Globalization.CultureInfo.InvariantCulture);
                        }else measured.Remove(key);
                        RecordLatency(key,rules==null?-1:measured[key]);
                        results[key]="    "+(rules==null?reason:"在线 "+measured[key]+" ms    "+(version==null?"规则 "+rules:"v"+version));
                        refresh();
                        hint.Text="已检测 "+(++completed)+" / "+keys.Length+"　本轮在线 "+passed;
                    });
                }finally{
                    if(!dlg.IsDisposed){
                        int skipped=pending.Count;
                        foreach(var k in pending)results.Remove(k);
                        pending.Clear();refresh();
                        hint.Text=(token.IsCancellationRequested?"已停止":"已完成")+"　检测 "+completed+" 台　在线 "+passed+" 台　未测 "+skipped+" 台";
                        probe.Text="检测收藏";clearRecent.Enabled=row.Enabled=list.Enabled=hostBox.Enabled=alias.Enabled=true;
                        one.Enabled=failed.Enabled=true;
                    }
                    persist();running.Dispose();running=null;
                }
            };
            bool joinNow=false;
            var menu=new ContextMenuStrip();
            dlg.Disposed+=delegate{menu.Dispose();};
            Func<string> chosen=()=>list.SelectedIndices.Count==1?visible[list.SelectedIndices[0]]:null;
            menu.Items.Add("加入主机",null,delegate{
                if(chosen()==null)return;
                hostBox.Text=chosen();joinNow=true;use();
            });
            var rename=menu.Items.Add("编辑别名",null,delegate{alias.Focus();alias.SelectAll();});
            menu.Items.Add("复制地址",null,delegate{
                try{Clipboard.SetText(chosen());hint.Text="已复制主机地址。";}catch{hint.Text="剪贴板暂不可用。";}
            });
            menu.Items.Add("检测此主机",null,async delegate{await scan(1);});
            var pin=menu.Items.Add("置顶",null,delegate{
                string k=chosen();if(k==null||!favorites.ContainsKey(k))return;
                var next=new HashSet<string>(pinned);if(!next.Remove(k))next.Add(k);
                try{Desk.AtomicLines(pinFile,next.ToArray());pinned=next;refresh();list.EnsureVisible(visible.IndexOf(k));}
                catch{hint.Text="置顶未保存，请检查目录权限。";}
            });
            list.MouseDown+=(sender,e)=>{
                if(e.Button!=MouseButtons.Right)return;
                var item=list.GetItemAt(e.X,e.Y);
                if(item==null){list.SelectedItems.Clear();return;}
                item.Selected=true;item.Focused=true;
            };
            list.ContextMenuStrip=menu;
            menu.Opening+=(sender,e)=>{
                if(chosen()==null||running!=null){e.Cancel=true;return;}
                editingName=false;hostBox.Text=chosen();alias.Text=favorites.ContainsKey(hostBox.Text)?favorites[hostBox.Text]:"";
                pin.Enabled=favorites.ContainsKey(hostBox.Text);pin.Text=pinned.Contains(hostBox.Text)?"取消置顶":"置顶";
                rename.Text=pin.Enabled?"编辑别名":"填写别名并收藏";
            };
            probe.Click+=async delegate{await scan(0);};
            one.Click+=async delegate{await scan(1);};
            failed.Click+=async delegate{await scan(2);};
            dlg.Controls.AddRange(new Control[]{head,list,trend,filter,hostBox,alias,row,probe,hint,online,fast,one,failed,clearRecent,
                new Label{Left=22,Top=108,AutoSize=true,Text="搜索"},
                new Label{Left=22,Top=368,AutoSize=true,Text="主机地址   /   IP 与端口"},
                new Label{Left=280,Top=368,AutoSize=true,Text="别名（可选）"},
                new Panel{Left=22,Top=436,Height=1,Width=768,BackColor=Frontier.Edge}});
            var area=Screen.FromControl(this).WorkingArea;
            float factor=Math.Min((float)owner.ScaleRatio,Math.Min((area.Width-36)/812f,(area.Height-65)/502f));
            if(factor!=1)dlg.Scale(new SizeF(factor,factor));
            Frontier.Table(list,(int)(34*factor));
            dlg.Shown+=delegate{resize();};
            if(focusProbe)dlg.Shown+=delegate{Control target=focusKey=="重测选中"?(Control)one:focusKey=="重测失败"?(Control)failed:focusKey=="只看在线"?(Control)online:focusKey=="按延迟排序"?(Control)fast:probe;target.BackColor=Color.Khaki;target.ForeColor=Frontier.Ink;target.Leave+=delegate{if(target==probe){probe.BackColor=Frontier.Ink;probe.ForeColor=Frontier.White;}else {target.BackColor=Frontier.Surface;target.ForeColor=Frontier.TextInk;}};dlg.ActiveControl=target;};
            Frontier.Skin(dlg);refresh();dlg.ShowDialog(this);if(joinNow&&!IsDisposed)Join();
        }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing && !cancel.IsCancellationRequested) { CancelJoin(); cancel.Cancel(); cancel.Dispose(); }
        base.Dispose(disposing);
    }
}

internal sealed class LobbyNetwork
{
    internal readonly IPAddress Local, Broadcast;
    internal readonly int Index;
    internal string AdapterId;
    internal readonly bool Gateway;
    readonly string name;
    readonly byte[] mask, network;

    internal static bool Private(IPAddress ip)
    {
        if (ip == null || ip.AddressFamily != AddressFamily.InterNetwork) return false;
        var b = ip.GetAddressBytes();
        return b[0] == 10 || (b[0] == 192 && b[1] == 168) || (b[0] == 172 && b[1] >= 16 && b[1] <= 31);
    }

    internal LobbyNetwork(string name, IPAddress local, IPAddress subnet, int index, bool gateway)
    {
        this.name = name;
        Local = local;
        Index = index;
        Gateway = gateway;
        mask = subnet.GetAddressBytes();
        network = local.GetAddressBytes();
        byte[] broadcast = local.GetAddressBytes();
        for (int i = 0; i < 4; i++) {
            network[i] &= mask[i];
            broadcast[i] |= (byte)~mask[i];
        }
        Broadcast = new IPAddress(broadcast);
    }

    public override string ToString() { return Local + "   ·   " + name; }

    internal bool Peer(IPAddress ip)
    {
        if (!Private(ip) || Local.Equals(ip) || Broadcast.Equals(ip)) return false;
        var b = ip.GetAddressBytes();
        for (int i = 0; i < 4; i++) if ((b[i] & mask[i]) != network[i]) return false;
        return !b.SequenceEqual(network);
    }

    internal static List<LobbyNetwork> Available()
    {
        var links = new List<LobbyNetwork>();
        try
        {
            foreach (var adapter in NetworkInterface.GetAllNetworkInterfaces())
            {
                try
                {
                    if (adapter.OperationalStatus != OperationalStatus.Up || adapter.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;
                    var properties = adapter.GetIPProperties();
                    var v4 = properties.GetIPv4Properties();
                    if (v4 == null) continue;
                    bool gateway = properties.GatewayAddresses.Any(g => g.Address.AddressFamily == AddressFamily.InterNetwork);
                    foreach (var addr in properties.UnicastAddresses)
                    {
                        if (!Private(addr.Address) || addr.IPv4Mask == null) continue;
                        var link = new LobbyNetwork(adapter.Name, addr.Address, addr.IPv4Mask, v4.Index, gateway){AdapterId=adapter.Id};
                        if (Private(link.Broadcast) && !link.Broadcast.Equals(link.Local) &&
                            !link.Local.GetAddressBytes().SequenceEqual(link.network)) links.Add(link);
                    }
                }
                catch (Exception) { /* A disconnected or unsupported adapter must not hide the others. */ }
            }
        }
        catch (Exception) { /* Leave manual entry available even when Windows denies enumeration. */ }
        return links;
    }
}

// Discovery is opt-in on both sides: only an active host listens, and a search
// sends one datagram per protocol on the selected subnet. No HTTP to unknown peers.
internal sealed class LobbyBeacon : IDisposable
{
    const int Port = 43856, PhonePort = 18105;
    const string PhoneQuery = "nomad-city?1", PhoneReply = "nomad-city!1\n";
    const int PacketSize = 320;
    const string Query = "NOMAD-CITY/1? ", Reply = "NOMAD-CITY/1! ";
    static readonly string[] Modes = { "base", "enterprise", "oripathy", "expert" };
    static readonly string[] Titles = { "铸基者 · 基础版", "铸基者 · 企业扩展", "感染者 · 常规玩法", "感染者 · 企业家抉择" };
    readonly LobbyNetwork link;
    readonly Socket listener, phone;
    volatile bool stopped;
    internal bool Available { get { return listener != null && !stopped; } }

    internal LobbyBeacon(string ip)
    {
        try
        {
            link = LobbyNetwork.Available().FirstOrDefault(n => n.Local.ToString() == ip);
            if (link == null) return;
            listener = ListenOn(Port);
            try { phone = ListenOn(PhonePort); }
            catch (SocketException) { /* Direct invites still work when mobile discovery is busy. */ }
        }
        catch (Exception) { Dispose(); } // Direct invitations must still work.
    }

    Socket ListenOn(int port)
    {
        var socket = new Socket(AddressFamily.InterNetwork, SocketType.Dgram, ProtocolType.Udp);
        try
        {
            socket.ExclusiveAddressUse = true;
            socket.SetSocketOption(SocketOptionLevel.IP, SocketOptionName.PacketInformation, true);
            socket.Bind(new IPEndPoint(IPAddress.Any, port));
            new Thread(() => Listen(socket, port)) { IsBackground = true, Name = "NomadLobby" }.Start();
            return socket;
        }
        catch { socket.Dispose(); throw; }
    }

    public void Dispose()
    {
        stopped = true;
        if (listener != null) listener.Close();
        if (phone != null) phone.Close();
    }

    static byte[] Request(string nonce)
    {
        // Padding caps the reply to the size of a single valid request.
        return Encoding.ASCII.GetBytes((Query + nonce).PadRight(PacketSize));
    }

    static string DecodeRequest(byte[] packet, int bytes)
    {
        if (bytes != PacketSize) return null;
        string nonce = Encoding.ASCII.GetString(packet, Query.Length, 32);
        return Regex.IsMatch(nonce, @"\A[a-f0-9]{32}\z") && Request(nonce).SequenceEqual(packet) ? nonce : null;
    }

    void Listen(Socket socket, int port)
    {
        bool mobile = port == PhonePort;
        var packet = new byte[PacketSize];
        var clock = Stopwatch.StartNew();
        var recent = new Dictionary<IPAddress, long>();
        var times = new Queue<long>();
        try
        {
            while (!stopped)
            {
                try
                {
                    EndPoint sender = new IPEndPoint(IPAddress.Any, 0);
                    IPPacketInformation arrival;
                    var flags = SocketFlags.None;
                    int n = socket.ReceiveMessageFrom(packet, 0, packet.Length, ref flags, ref sender, out arrival);
                    var peer = (IPEndPoint)sender;
                    // Winsock may also report a broadcast flag. Only truncation
                    // makes the datagram or its interface metadata unusable.
                    if ((flags & (SocketFlags.Truncated | SocketFlags.ControlDataTruncated)) != 0 ||
                        arrival.Interface != link.Index ||
                        peer.Port < 1024 || peer.Port == port || !link.Peer(peer.Address)) continue;
                    if (mobile && Encoding.ASCII.GetString(packet, 0, n) != PhoneQuery) continue;
                    string nonce = mobile ? "" : DecodeRequest(packet, n);
                    if (nonce == null) continue;
                    long now = clock.ElapsedMilliseconds, last;
                    while (times.Count > 0 && now - times.Peek() >= 60000) times.Dequeue();
                    if (times.Count >= 24 || (recent.TryGetValue(peer.Address, out last) && now - last < 1800)) continue;
                    times.Enqueue(now);
                    if (recent.Count >= 48) recent.Clear();
                    recent[peer.Address] = now;
                    byte[] response = mobile ? AnswerPhone(ReadLobby) : Answer(nonce, ReadLobby);
                    if (!stopped && response != null) socket.SendTo(response, peer);
                }
                catch (SocketException e)
                {
                    if (e.SocketErrorCode != SocketError.MessageSize && e.SocketErrorCode != SocketError.ConnectionReset &&
                        e.SocketErrorCode != SocketError.NetworkUnreachable && e.SocketErrorCode != SocketError.HostUnreachable) break;
                }
            }
        }
        catch (ObjectDisposedException) { }
        finally { if (mobile) socket.Close(); else Dispose(); }
    }

    // Advertise the first public lobby only. Never send private rooms, player
    // names, invitation secrets or other information from the local profile.
    internal static byte[] AnswerPhone(Func<string,string> listing)
    {
        var publicRooms = Encoding.ASCII.GetString(Answer("", listing)).Substring(Reply.Length).Trim();
        if (publicRooms.Length < 9) return null;
        try
        {
            var json = new JavaScriptSerializer { MaxJsonLength = 4096, RecursionLimit = 4 };
            var metadata = json.Deserialize<Dictionary<string,string>>(
                File.ReadAllText(Path.Combine(Program.Game, "portable-runtime.json")));
            var card = new {
                app = "nomad-city", version = metadata["version"], at = metadata["at"], rules = metadata["rules"],
                room = publicRooms.Substring(0,6), host = "电脑房主", phase = "lobby", round = (int?)null,
                seats = publicRooms[7]-'0', most = publicRooms[8]-'0'
            };
            return Encoding.UTF8.GetBytes(PhoneReply + "3000\n" + json.Serialize(card));
        }
        catch (Exception) { return null; }
    }

    internal sealed class PhoneCard
    {
        public string app { get; set; }
        public string room { get; set; }
        public string rules { get; set; }
        public int seats { get; set; }
        public int most { get; set; }
    }

    internal static Entry DecodePhone(string text, IPAddress from)
    {
        if (text.Length > 4096 || !text.StartsWith(PhoneReply, StringComparison.Ordinal)) return null;
        var fields = text.Substring(PhoneReply.Length).Split(new[]{'\n'},2);
        if (fields.Length != 2 || !Regex.IsMatch(fields[0], @"\A181(?:0[5-9]|1[0-4])\z")) return null;
        try
        {
            var card = new JavaScriptSerializer { MaxJsonLength = 4096, RecursionLimit = 4 }.Deserialize<PhoneCard>(fields[1]);
            if (card == null || card.app != "nomad-city" || !Regex.IsMatch(card.room ?? "", @"\A[A-Z0-9]{6}\z") ||
                !Regex.IsMatch(card.rules ?? "", @"\A[a-f0-9]{12}\z") ||
                card.most < 2 || card.most > 6 || card.seats < 1 || card.seats > card.most) return null;
            var host = from + ":" + fields[0];
            return new Entry { Address = host + "/room/" + card.room,
                Cells = new[] { host, card.room, "手机房主", card.seats + " / " + card.most } };
        }
        catch (Exception) { return null; }
    }

    string ReadLobby(string mode)
    {
        if (stopped) return "";
        var request = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:3000/api/lobby?mode=" + mode);
        request.Proxy = null;
        request.AllowAutoRedirect = false;
        request.KeepAlive = false;
        request.Timeout = request.ReadWriteTimeout = 350;
        using (var response = (HttpWebResponse)request.GetResponse())
        using (var stream = new StreamReader(response.GetResponseStream(), Encoding.UTF8))
        {
            if (response.StatusCode != HttpStatusCode.OK) return "";
            var buffer = new char[32768];
            int count = stream.ReadBlock(buffer, 0, buffer.Length);
            return count == buffer.Length ? "" : new string(buffer, 0, count);
        }
    }

    sealed class Listing
    {
        public PublicRoom[] rooms { get; set; }
    }

    sealed class PublicRoom
    {
        public string id { get; set; }
        public string mode { get; set; }
        public int seated { get; set; }
        public int capacity { get; set; }
    }

    // Only project a small allowlist from /api/lobby. No access to room records,
    // host names, private invites, user credentials, or game state.
    static byte[] Answer(string nonce, Func<string, string> get)
    {
        var message = new StringBuilder(Reply + nonce);
        var json = new JavaScriptSerializer { MaxJsonLength = 32768, RecursionLimit = 8 };
        var seen = new HashSet<string>();
        for (int i = 0; i < Modes.Length; i++)
        {
            try
            {
                var listing = json.Deserialize<Listing>(get(Modes[i]));
                if (listing == null || listing.rooms == null) continue;
                foreach (var room in listing.rooms.Take(20))
                {
                    if (room == null || room.mode != Modes[i] || room.id == null ||
                        !Regex.IsMatch(room.id, @"\A[A-Z0-9]{6}\z") || room.capacity < 2 || room.capacity > 6 ||
                        room.seated < 1 || room.seated >= room.capacity || !seen.Add(room.id)) continue;
                    message.Append(" ").Append(room.id).Append(i).Append(room.seated).Append(room.capacity);
                    if (seen.Count == 20) return Encoding.ASCII.GetBytes(message.ToString());
                }
            }
            catch (Exception) { /* A host without a listing is still joinable by room code. */ }
        }
        return Encoding.ASCII.GetBytes(message.ToString());
    }

    internal sealed class Entry
    {
        internal string Address;
        internal string[] Cells;
    }

    static List<Entry> DecodeReply(string text, string nonce, IPAddress from)
    {
        var rows = new List<Entry>();
        string prefix = Reply + nonce;
        if (!text.StartsWith(prefix, StringComparison.Ordinal) || text.Length > PacketSize) return rows;
        string body = text.Substring(prefix.Length);
        if (!Regex.IsMatch(body, @"\A(?: [A-Z0-9]{6}[0-3][1-5][2-6]){0,20}\z")) return rows;
        string host = from + ":3000";
        foreach (string row in body.Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries))
        {
            if (row[7] >= row[8]) continue;
            string id = row.Substring(0, 6);
            rows.Add(new Entry { Address = host + "/room/" + id,
                Cells = new[] { host, id, Titles[row[6] - '0'], row[7] + " / " + row[8] } });
        }
        rows.Add(new Entry { Address = host, Cells = new[] { host, "进入主机", "可输入私人房间码", "—" } });
        return rows;
    }

    internal static List<Entry> Find(LobbyNetwork link, CancellationToken token)
    {
        var rows = new List<Entry>();
        var hosts = new HashSet<IPEndPoint>();
        string nonce = Guid.NewGuid().ToString("N");
        var packet = new byte[4096];
        using (var client = new Socket(AddressFamily.InterNetwork, SocketType.Dgram, ProtocolType.Udp))
        {
            client.EnableBroadcast = true;
            client.Ttl = 1;
            client.Bind(new IPEndPoint(link.Local, 0));
            token.ThrowIfCancellationRequested();
            client.SendTo(Request(nonce), new IPEndPoint(link.Broadcast, Port));
            client.SendTo(Encoding.ASCII.GetBytes(PhoneQuery), new IPEndPoint(link.Broadcast, PhonePort));
            var timer = Stopwatch.StartNew();
            while (!token.IsCancellationRequested && timer.ElapsedMilliseconds < 2100 && hosts.Count < 32)
            {
                if (!client.Poll(100000, SelectMode.SelectRead)) continue;
                EndPoint remote = new IPEndPoint(IPAddress.Any, 0);
                int n;
                try { n = client.ReceiveFrom(packet, ref remote); }
                catch (SocketException ex)
                {
                    if (ex.SocketErrorCode == SocketError.MessageSize || ex.SocketErrorCode == SocketError.ConnectionReset) continue;
                    throw;
                }
                var host = (IPEndPoint)remote;
                if (!link.Peer(host.Address) || hosts.Contains(host)) continue;
                if (host.Port == PhonePort)
                {
                    var phone = DecodePhone(Encoding.UTF8.GetString(packet, 0, n), host.Address);
                    if (phone != null) { hosts.Add(host); rows.Add(phone); }
                    continue;
                }
                if (host.Port != Port) continue;
                var list = DecodeReply(Encoding.ASCII.GetString(packet, 0, n), nonce, host.Address);
                if (list.Count == 0) continue;
                hosts.Add(host);
                rows.AddRange(list);
            }
        }
        return rows;
    }
}
