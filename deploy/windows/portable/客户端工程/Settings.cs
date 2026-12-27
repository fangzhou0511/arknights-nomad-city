using System;
using System.Linq;
using System.Drawing;
using System.IO;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

// Navigation is native. No scripts or messages from joined rooms can open
// local maintenance dialogs or choose files on a player's behalf.
internal sealed class Preparation {
    int state;
    readonly Action<string> notify;
    internal Preparation(Action<string> report){notify=report;}
    internal bool Cancel(){return System.Threading.Interlocked.CompareExchange(ref state,1,0)==0;}
    internal void Check(string text=null){
        if(System.Threading.Volatile.Read(ref state)==1)throw new OperationCanceledException("已取消，未提交更改。");
        if(text!=null)notify(text);
    }
    internal static byte[] Digest(Stream input,Preparation job){
        using(var hash=System.Security.Cryptography.SHA256.Create()){
            var buf=new byte[131072];int n;
            while((n=input.Read(buf,0,buf.Length))>0){
                if(job!=null)job.Check();
                hash.TransformBlock(buf,0,n,null,0);
            }
            hash.TransformFinalBlock(buf,0,0);return hash.Hash;
        }
    }
    internal void Seal(){
        if(System.Threading.Interlocked.CompareExchange(ref state,2,0)==1)Check();
        notify(null);
    }
}
internal sealed class SettingsWindow : Form
{
    static Color Paper {get{return Frontier.Paper;}}
    static readonly Color Ink = Frontier.Ink;
    static readonly Color Gold = Frontier.Gold;
    static readonly string[] Pages = { "显示与启动", "联机大厅", "存档管理", "游戏更新", "历史版本", "故障排查", "换机迁移", "后台提醒" };
    readonly GameWindow game;
    readonly Panel content = new Panel { Dock = DockStyle.Fill };
    readonly Panel rail = new Panel { Dock = DockStyle.Left, BackColor = Ink };
    readonly Label progress = new Label { Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleLeft };
    readonly ProgressBar progressBar = new ProgressBar { Dock = DockStyle.Bottom, Height = 4, Style = ProgressBarStyle.Marquee };
    readonly Button[] nav = new Button[Pages.Length];
    // Retain controls and their scroll/selection state only for this F10 session.
    readonly Control[] cachedPages=new Control[Pages.Length];
    readonly Point[] scrollPosition=new Point[Pages.Length];
    internal void InvalidateDataPages() {
        foreach(int p in new[]{0,1,2,4,7}) {
            if(index==p || cachedPages[p]==null)continue;
            cachedPages[p].Dispose();cachedPages[p]=null;scrollPosition[p]=Point.Empty;
        }
    }
    readonly Label heading = new Label { Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleLeft };
    readonly ToolTip tips = new ToolTip();
    readonly int initial;
    bool locked;
    int index = -1;
    float factor;
    internal Action Pending;

    readonly Button retry=Desk.Button("备份失败 · 重试",null);
    internal void RefreshBackup(){
        retry.Visible=game.BackupWarning!="";
        retry.Enabled=!game.IsGuest&&!locked;
        tips.SetToolTip(retry,game.BackupWarning);
        if(!locked)SetProgress(null);
    }
    readonly TextBox query=new TextBox{AccessibleName="搜索设置 Ctrl+F"};
    readonly Timer glow=new Timer{Interval=2100};
    Control marked;
    Color previous;
    static readonly string[] keywords={
        "客户端外观 自动填充 清空输入记录 界面缩放 窗口启动方式 首页续局 跨启动保留 隐私 隐藏 启动时静音 后台静音 全屏 主屏幕 浏览器旧对局 磁盘空间 提醒磁盘 本机版本 WebView2",
        "局域网 常用主机 检测收藏 重测选中 重测失败 只看在线 按延迟排序 房主 加入 邀请 房间 地址 联机 在线 扫描 连接码",
        "备份日历 搜索备份 检查全部 检查选中 检查筛选结果 仅查待检 空间统计 编辑说明 每日保留 保留7份 保留14份 保留30份 长期保留 备份分类 备份排序 继续此局 只看可继续 立即备份 导出整库 导出备份 备注 导出一间 搜索 玩家 更新 清除筛选 试开备份 试开文件 时间轴 恢复一间 恢复整库 从文件恢复 撤销恢复 刷新",
        "选择游戏原包 ZIP 确认更新 客户端更新日志 打开安装包目录 升级",
        "建议清理 保留 取消保留 移至回收站 打开目录 仅选更新残留 空间管理",
        "检查连接 重新连接 故障 重启游戏服务 恢复原模式 导出报告 诊断",
        "找回工坊作品 模组 MOD 换机 导入到本机 从本机导出 房间备注 玩家资料和身份 迁移包 固定局 收藏主机 启动方式",
        "任务栏闪烁 轮到我行动 收到局域网邀请 全员准备完成 席位接管 投票 需要选择或确认 通知"
    };
    static Control FindChoice(Control root,string key){
        foreach(Control c in root.Controls){
            if(!c.Visible)continue;
            if(c is ComboBox&&c.AccessibleName==key)return c;
            var found=FindChoice(c,key);if(found!=null)return found;
        }
        return null;
    }
    static Control Locate(Control root,string key){
        foreach(Control c in root.Controls){
            if(!c.Visible)continue;
            if(c.AccessibleName==key)return c;
            if((c is ButtonBase||c is Label)&&c.Text.IndexOf(key,StringComparison.OrdinalIgnoreCase)>=0)return c;
            var found=Locate(c,key);if(found!=null)return found;
        }
        return null;
    }
    void ClearGlow(){
        glow.Stop();if(marked!=null&&!marked.IsDisposed)marked.BackColor=previous;marked=null;
    }
    readonly ListBox matches=new ListBox{Visible=false,TabStop=false,IntegralHeight=false,AccessibleName="设置搜索结果"};
    sealed class Match {
        internal int Page;
        internal string Key;
        public override string ToString(){return Page<0?"下载与导出    ›    打开下载管理":Pages[Page]+"    ›    "+Key;}
    }
    static readonly string[][] aliases={
        new[]{"客户端外观","字号","字体","外观","主题","夜间","紧凑","舒适","间距"},new[]{"常用主机","收藏","别名","收藏主机"},new[]{"试开备份","备份试开","试开"},
        new[]{"跨启动保留","下载历史","保留下载记录"},new[]{"首页续局","隐私","隐藏入口"},
        new[]{"静音","声音","音量","关声音","无声","mute"},new[]{"主屏幕","主显示器","窗口找回"},
        new[]{"界面缩放","大小","放大","缩小","比例","自动适配","zoom"},new[]{"窗口启动方式","记住窗口","最大化","窗口模式","启动模式"},new[]{"全屏","F11"},new[]{"立即备份","存档备份","备份存档","保存进度"},
        new[]{"恢复一间","读档","回档"},new[]{"重新连接","重连","掉线","断线"},
        new[]{"模组","mod","插件"},new[]{"找回工坊作品","草稿","工坊备份","找回作品"},
        new[]{"选择游戏原包","升级","更新包"},new[]{"在线","房主面板","玩家列表"},
        new[]{"导入到本机","导入迁移包","搬家"},new[]{"检查连接","诊断","网络检测"},
        new[]{"任务栏闪烁","消息提示"},new[]{"下载管理","下载记录","导出记录","下载文件","download"}
    };
    void DrawMatch(object sender,DrawItemEventArgs e){
        if(e.Index<0||e.Index>=matches.Items.Count)return;
        var r=e.Bounds;
        var hit=matches.Items[e.Index] as Match;
        bool selected=hit!=null&&(e.State&DrawItemState.Selected)!=0;
        using(var fill=new SolidBrush(selected?Frontier.Red:e.Index%2==0?Frontier.Surface:Paper))e.Graphics.FillRectangle(fill,r);
        var flags=TextFormatFlags.VerticalCenter|TextFormatFlags.SingleLine|TextFormatFlags.EndEllipsis|TextFormatFlags.NoPrefix;
        r.Inflate(-Px(12),0);
        if(hit==null){
            TextRenderer.DrawText(e.Graphics,matches.Items[e.Index].ToString(),Font,r,Frontier.TextInk,flags);
            return;
        }
        int width=Px(132);
        Frontier.Icon(e.Graphics,hit.Page<0?6:hit.Page,r.Left,r.Top+(r.Height-Px(16))/2,Px(16),selected?Frontier.White:Frontier.TextInk);
        TextRenderer.DrawText(e.Graphics,hit.Page<0?"下载与导出":Pages[hit.Page],Font,
            new Rectangle(r.Left+Px(24),r.Top,width-Px(24),r.Height),selected?Frontier.White:Desk.Brown,flags);
        r.X+=width;r.Width-=width;
        TextRenderer.DrawText(e.Graphics,hit.Key,Font,r,selected?Frontier.White:Frontier.TextInk,flags);
    }
    void Suggest(){
        matches.Visible=false;matches.Items.Clear();
        var q=String.Concat(query.Text.Where(c=>!Char.IsWhiteSpace(c)));
        if(locked||q.Length==0)return;
        foreach(var group in aliases)
            if(Array.Exists(group,x=>x.Equals(q,StringComparison.OrdinalIgnoreCase))){q=group[0];break;}
        if("下载管理 下载记录 导出记录 download".IndexOf(q,StringComparison.OrdinalIgnoreCase)>=0&&q!="导出")
            matches.Items.Add(new Match{Page=-1,Key="下载管理"});
        for(int i=0;i<Pages.Length;i++){
            bool found=false;
            foreach(string word in keywords[i].Split(' ')){
                if(word=="MOD"||word=="升级"||word=="诊断"||word.IndexOf(q,StringComparison.OrdinalIgnoreCase)<0)continue;
                matches.Items.Add(new Match{Page=i,Key=word});found=true;
            }
            if(!found&&Pages[i].IndexOf(q,StringComparison.OrdinalIgnoreCase)>=0)matches.Items.Add(new Match{Page=i,Key=Pages[i]});
        }
        if(matches.Items.Count==0)matches.Items.Add("没有匹配项，试试「备份」「工坊」「静音」");
        matches.SelectedIndex=0;
        matches.Height=matches.ItemHeight*Math.Min(7,matches.Items.Count)+4;
        matches.Visible=true;
    }
    void SearchSettings(){
        if(locked||query.Text.Trim()=="")return;
        if(matches.Items.Count==0)Suggest();
        var hit=matches.SelectedItem as Match;
        if(hit==null)return;
        Jump(hit);
        if(matches.Items.Count>0)matches.SelectedIndex=(matches.SelectedIndex+1)%matches.Items.Count;
    }
    void Jump(Match hit){
        if(locked)return;
        matches.Visible=false;ClearGlow();
        if(hit.Page<0){AfterClose(game.ShowTransfers);return;}
        SelectPage(hit.Page);
        if(hit.Page==2 && cachedPages[2] is SavesPage){
            var tabs=((SavesPage)cachedPages[2]).tabs;
            tabs.SelectedIndex=(" 备份日历 搜索备份 检查全部 检查选中 检查筛选结果 仅查待检 空间统计 编辑说明 每日保留 保留7份 保留14份 保留30份 长期保留 备份分类 备份排序 导出备份 试开备份 试开文件 恢复一间 恢复整库 从文件恢复 撤销恢复 ").Contains(" "+hit.Key+" ")?1:0;
        }
        if((hit.Key=="检测收藏"||hit.Key=="重测选中"||hit.Key=="重测失败"||hit.Key=="只看在线"||hit.Key=="按延迟排序")&&cachedPages[1] is LobbyPage){
            ((LobbyPage)cachedPages[1]).ManageHosts(true,hit.Key);
            return;
        }
        var key=hit.Key=="只看可继续"?"进度筛选":hit.Key.StartsWith("保留")&&hit.Key.EndsWith("份")?"每日保留":hit.Key;
        if(key=="清空输入记录")key="自动填充";
        if(key=="检查选中"||key=="检查筛选结果"||key=="仅查待检")key="检查全部";
        var target=FindChoice(cachedPages[hit.Page],key)??Locate(cachedPages[hit.Page],key)??heading;
        if(target is ComboBox)target.Focus();
        marked=target;previous=target.BackColor;target.BackColor=Frontier.Highlight;
        for(Control p=target.Parent;p!=null;p=p.Parent)if(p is ScrollableControl)((ScrollableControl)p).ScrollControlIntoView(target);
        glow.Start();SetProgress("已定位到"+Pages[hit.Page]+" · "+hit.Key+"。按 Ctrl+F 重新搜索。");
    }
    internal Preparation Job;
    readonly Button cancelJob=Desk.Button("取消操作",null);
    internal Preparation BeginJob(string title){
        LockPage(true);cancelJob.Visible=cancelJob.Enabled=true;SetProgress(title);
        Preparation job=null;
        IProgress<string> progress=new Progress<string>(s=>{
            if(IsDisposed||job!=Job)return;
            if(s==null)cancelJob.Visible=false;
            else if(cancelJob.Enabled)SetProgress(s);
        });
        Job=job=new Preparation(progress.Report);return job;
    }
    internal SettingsWindow(GameWindow owner, int page)
    {
        game = owner;
        initial = page;
        Text = "游城拓荒  ·  客户端设置";
        Icon = owner.Icon;
        StartPosition = FormStartPosition.CenterParent;
        ShowInTaskbar = false;
        MinimizeBox = false;
        BackColor = Paper;
        ForeColor = Frontier.TextInk;
        AutoScaleMode = AutoScaleMode.None;
        Font = new Font("Microsoft YaHei UI", Frontier.Points);
        factor = (float)owner.ScaleRatio;
        var area = Screen.FromControl(owner).WorkingArea;
        ClientSize = new Size(Math.Min((int)((884+Frontier.FontStep*44) * factor), area.Width - 32),
            Math.Min((int)((585+Frontier.FontStep*31+(Frontier.Roomy?64:0)) * factor), area.Height - (int)(58 * factor)));
        MinimumSize = new Size(Math.Min(Width, (int)(800 * factor)), Math.Min(Height, (int)(548 * factor)));
        rail.Width = Px(156);
        var badge=new Panel{Bounds=new Rectangle(0,0,rail.Width,Px(77)),AccessibleName="游城拓荒"};
        badge.Paint+=(sender,e)=>{
            var g=e.Graphics;
            var state=g.Save();
            g.ScaleTransform(badge.Width/156f,badge.Height/77f);
            g.SmoothingMode=System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
            using(var brick=new SolidBrush(Frontier.Red))
            using(var cream=new SolidBrush(Frontier.Cream)){
                g.FillPolygon(cream,new[]{new Point(13,52),new Point(30,19),new Point(35,29),new Point(23,52)});
                g.FillPolygon(brick,new[]{new Point(28,52),new Point(38,34),new Point(47,52)});
            }
            g.Restore(state);
            using(var brand=new Font(Font.FontFamily,14,FontStyle.Bold))
            using(var sub=new Font("Consolas",8,FontStyle.Bold)){
                TextRenderer.DrawText(g,"游城拓荒",brand,new Point(Px(53),Px(15)),Frontier.White);
                TextRenderer.DrawText(g,"NOMAD  /  105",sub,new Point(Px(54),Px(42)),Gold);
            }
        };
        rail.Controls.Add(badge);
        var digits=new Font("Consolas",8,FontStyle.Bold);
        var navFont=new Font(Font.FontFamily,9.5f,FontStyle.Bold);
        rail.Disposed+=delegate{digits.Dispose();navFont.Dispose();};
        for (int n = 0; n < nav.Length; n++)
        {
            int number = n;
            var b = new Button {
                Text = Pages[n], Font=navFont, FlatStyle = FlatStyle.Flat, TextAlign = ContentAlignment.MiddleLeft,
                Padding = new Padding(Px(45), 0, 0, 0),
                Bounds = new Rectangle(0, Px(78 + n * 48), rail.Width, Px(44)), TabIndex = n,
                BackColor = Ink, ForeColor = Frontier.Cream, UseVisualStyleBackColor = false
            };
            b.FlatAppearance.BorderSize = 0;
            b.FlatAppearance.MouseOverBackColor = Frontier.Hover;
            b.Paint+=delegate(object sender,PaintEventArgs e){
                bool on=b.BackColor==Frontier.White;

                if(on)using(var brush=new SolidBrush(Frontier.Red))e.Graphics.FillRectangle(brush,0,0,Px(4),b.Height);
                TextRenderer.DrawText(e.Graphics,(number+1).ToString("00"),digits,
                    new Rectangle(b.Width-Px(30),0,Px(26),b.Height),on?Ink:Color.FromArgb(194,173,134),
                    TextFormatFlags.VerticalCenter|TextFormatFlags.HorizontalCenter|TextFormatFlags.SingleLine);
                Frontier.Icon(e.Graphics,number,Px(16),(b.Height-Px(20))/2,Px(20),on?Frontier.Red:Gold);
            };
            b.Click += delegate { SelectPage(number); };
            nav[n] = b;
            rail.Controls.Add(b);
        }
        var favorites=Desk.Button("★   常用设置",null);
        favorites.Dock=DockStyle.Bottom;favorites.AutoSize=false;favorites.Height=Px(40);
        favorites.BackColor=Frontier.Umber;favorites.ForeColor=Gold;favorites.FlatAppearance.BorderSize=0;
        favorites.FlatAppearance.MouseOverBackColor=Frontier.Hover;
        favorites.FlatAppearance.MouseDownBackColor=Ink;
        var menu=new ContextMenuStrip();
        favorites.ContextMenuStrip=menu;
        favorites.Disposed+=delegate{menu.Dispose();};
        favorites.Click+=delegate{menu.Show(favorites,new Point(0,0),ToolStripDropDownDirection.AboveRight);};
        menu.Opening+=delegate(object sender,System.ComponentModel.CancelEventArgs args){
            args.Cancel=true;
            while(menu.Items.Count>0)menu.Items[0].Dispose();
            var add=new ToolStripMenuItem("添加到常用");
            var remove=new ToolStripMenuItem("从常用移除");
            string path=Path.Combine(Program.Profile,"desk-stars.txt");
            var saved=new System.Collections.Generic.List<string>();
            try{if(File.Exists(path)&&new FileInfo(path).Length<=4096)saved.AddRange(File.ReadAllLines(path).Distinct());}
            catch(IOException){SetProgress("无法读取常用设置。");return;}
            catch(UnauthorizedAccessException){SetProgress("无法读取常用设置。");return;}
            Action<string,bool> change=(key,include)=>{
                if(include)saved.Add(key);else saved.Remove(key);
                try{Desk.AtomicLines(path,saved);SetProgress((include?"已收藏 · ":"已移除 · ")+key);}
                catch(Exception){SetProgress("常用设置无法写入，请检查目录权限。");}
            };
            // Only navigate to visible controls. Never invoke actions from a saved file.
            foreach(var key in new[]{"客户端外观","界面缩放","窗口启动方式","首页续局","后台静音","启动时静音","自动填充","常用主机","进度筛选","每日保留","备份分类","备份排序","轮到我行动","收到局域网邀请"}){
                int favoritePage=key=="常用主机"?1:key.StartsWith("备份")||key=="每日保留"||key=="进度筛选"?2:key=="轮到我行动"||key=="收到局域网邀请"?7:0;
                if(saved.Contains(key)){
                    menu.Items.Add(key,null,delegate{Jump(new Match{Key=key,Page=favoritePage});});
                    remove.DropDownItems.Add(key,null,delegate{change(key,false);});
                }else add.DropDownItems.Add(key,null,delegate{change(key,true);});
            }
            add.Enabled=add.DropDownItems.Count>0;remove.Enabled=remove.DropDownItems.Count>0;
            if(menu.Items.Count>0)menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(add);menu.Items.Add(remove);
            args.Cancel=false;
        };
        rail.Controls.Add(favorites);
        var body = new Panel { Dock = DockStyle.Fill, Padding = new Padding(Px(19), 0, Px(19), Px(5)) };
        var top = new Panel { Dock = DockStyle.Top, Height = Px(62) };
        heading.Font=new Font(Font.FontFamily,16,FontStyle.Bold);
        heading.Paint+=delegate(object sender,PaintEventArgs e){
            if(index<0)return;
            var g=e.Graphics;
            g.Clear(Paper);
            int y=heading.Height/2;
            using(var accent=new SolidBrush(Frontier.Night?Gold:Frontier.Red))g.FillRectangle(accent,0,y-Px(19),Px(5),Px(38));
            var names=new[]{"DISPLAY","NETWORK","ARCHIVE","UPDATE","HISTORY","DIAGNOSTICS","TRANSFER","ALERTS"};
            TextRenderer.DrawText(g,heading.Text,heading.Font,new Rectangle(Px(12),y-Px(23),heading.Width-Px(14),Px(31)),ForeColor,TextFormatFlags.VerticalCenter|TextFormatFlags.SingleLine);
            TextRenderer.DrawText(g,"SYS  /  "+(index+1).ToString("00")+"    "+names[index],digits,new Point(Px(15),y+Px(7)),Desk.Brown);
        };
        heading.SizeChanged+=delegate{heading.Invalidate();};
        var close = Desk.Button("返回游戏", delegate { Close(); });
        Frontier.ActionStyle(close,true);
        close.AutoSize = false;
        var actions=new Panel{Dock=DockStyle.Right,Width=Px(342)};
        close.Bounds=new Rectangle(Px(244),Px(15),Px(98),Px(32));
        var find=Desk.Button("搜索",SearchSettings);
        find.AutoSize=false;find.MinimumSize=Size.Empty;
        find.Bounds=new Rectangle(Px(174),Px(15),Px(62),Px(32));
        query.Bounds=new Rectangle(Px(4),Px(19),Px(160),Px(27));
        actions.Controls.AddRange(new Control[]{query,find,close});
        Frontier.Skin(actions);
        top.Controls.Add(heading);top.Controls.Add(actions);
        tips.SetToolTip(query,"Ctrl+F 搜索设置，上下选择，回车定位");
        SuggestBox.Cue(query,"搜索设置    Ctrl+F");
        matches.Dock=DockStyle.Top;
        if(!SystemInformation.HighContrast){
            matches.DrawMode=DrawMode.OwnerDrawFixed;
            matches.ItemHeight=Math.Max(Px(Frontier.Roomy?38:30),Font.Height+6);
            matches.BorderStyle=BorderStyle.None;
            matches.BackColor=Frontier.Surface;
            matches.DrawItem+=DrawMatch;
        }
        query.TextChanged+=delegate{Suggest();};query.Click+=delegate{Suggest();};
        matches.MouseClick+=(s,e)=>{if(matches.IndexFromPoint(e.Location)>=0){query.Focus();SearchSettings();}};
        EventHandler dismiss=delegate{if(IsHandleCreated)BeginInvoke(new Action(delegate{
            if(!IsDisposed&&!matches.Focused&&!query.Focused)matches.Hide();
        }));};
        query.Leave+=dismiss;matches.Leave+=dismiss;
        query.KeyDown+=(s,e)=>{if(e.KeyCode==Keys.Enter){e.SuppressKeyPress=true;SearchSettings();}};
        glow.Tick+=delegate{ClearGlow();};FormClosed+=delegate{glow.Dispose();};
        var footer = new Panel { Dock = DockStyle.Bottom, Height = Px(41) };
        footer.Padding=new Padding(0,Px(2),0,0);
        footer.Paint+=(sender,e)=>{using(var pen=new Pen(Frontier.Edge))e.Graphics.DrawLine(pen,0,0,footer.Width,0);};
        progress.ForeColor = Desk.Brown;
        progress.AutoEllipsis = true;
        footer.Controls.Add(progress);
        retry.Dock=DockStyle.Right;
        retry.ForeColor=Color.Firebrick;
        retry.Click+=async delegate{
            if(locked)return;
            LockPage(true);SetProgress("正在重试自动备份…");
            try{await game.RetryBackup();}
            finally{if(!IsDisposed){LockPage(false);RefreshBackup();}}
        };
        footer.Controls.Add(retry);
        cancelJob.Dock=DockStyle.Right;cancelJob.Visible=false;
        cancelJob.Click+=delegate{
            if(Job!=null&&Job.Cancel()){cancelJob.Enabled=false;SetProgress("正在取消，等待当前检查结束…");}
        };
        footer.Controls.Add(cancelJob);
        footer.Controls.Add(progressBar);
        RefreshBackup();
        progressBar.Visible = false;
        body.Controls.Add(content);
        body.Controls.Add(matches);
        body.Controls.Add(top);
        body.Controls.Add(footer);
        Controls.Add(body);
        Controls.Add(rail);
        FormClosing += delegate(object s, FormClosingEventArgs e) { if (locked) e.Cancel = true; };
        Shown += delegate { SelectPage(initial); KeepVisible(); };
        toast.Tick+=delegate{SetProgress(null);};
        Disposed+=delegate{toast.Dispose();};
        FormClosed += delegate { tips.Dispose(); };
    }

    int Px(int units) { return (int)Math.Round(units * factor); }

    void KeepVisible()
    {
        var bounds = Screen.FromControl(this).WorkingArea;
        if (WindowState == FormWindowState.Normal)
            Bounds = Screens.Fit(Bounds, bounds);
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == 0x02E0 && factor > 0)
        {
            float next = (m.WParam.ToInt64() & 65535) / 96f;
            if (next > 0 && Math.Abs(next - factor) > .01)
            {
                var target = Screens.Suggested(m.LParam);
                var ratio = next / factor;
                factor = next;
                MinimumSize = Size.Empty;
                Scale(new SizeF(ratio, ratio));
                var bounds = Screen.FromRectangle(target).WorkingArea;
                MinimumSize = new Size(Math.Min(bounds.Width, Px(800)), Math.Min(bounds.Height, Px(548)));
                Bounds = Screens.Fit(target, bounds);
                return;
            }
        }
        base.WndProc(ref m);
        if (m.Msg == 0x007E && Visible) BeginInvoke(new Action(KeepVisible));
    }

    protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
    {
        if(keyData==(Keys.Control|Keys.F)&&!locked){query.Focus();query.SelectAll();Suggest();return true;}
        if(!locked&&(query.Focused||matches.Focused)){
            if(keyData==Keys.Escape&&matches.Visible){matches.Hide();query.Focus();return true;}
            if(keyData==Keys.Enter){SearchSettings();return true;}
            if((keyData==Keys.Up||keyData==Keys.Down)&&query.Text.Trim()!=""){
                if(!matches.Visible){Suggest();return true;}
                int count=matches.Items.Count;
                matches.SelectedIndex=(matches.SelectedIndex+(keyData==Keys.Up?-1:1)+count)%count;
                return true;
            }}
        if (keyData == Keys.Escape) { if (!locked) Close(); return true; }
        if ((keyData == (Keys.Control | Keys.Tab) || keyData == (Keys.Control | Keys.Shift | Keys.Tab)) && index >= 0)
        {
            SelectPage((index + (keyData.HasFlag(Keys.Shift) ? Pages.Length - 1 : 1)) % Pages.Length);
            return true;
        }
        return base.ProcessCmdKey(ref msg, keyData);
    }

    void SelectPage(int n)
    {
        matches.Hide();
        if (locked || index == n) return;
        if(index>=0 && cachedPages[index]!=null) {
            var scroll=cachedPages[index] as ScrollableControl;
            if(scroll!=null)scrollPosition[index]=new Point(-scroll.AutoScrollPosition.X,-scroll.AutoScrollPosition.Y);
            var lobby=cachedPages[index] as LobbyPage;
            if(lobby!=null)lobby.CancelJoin();
            cachedPages[index].Visible=false;
        }
        index = n;
        heading.Text = Pages[n];
        for (int i = 0; i < nav.Length; i++)
        {
            nav[i].FlatAppearance.MouseOverBackColor=i==n?Frontier.Cream:Frontier.Hover;
            nav[i].BackColor = i == n ? Frontier.White : Ink;
            nav[i].ForeColor = i == n ? Ink : Frontier.Cream;
        }
        content.SuspendLayout();
        try
        {
            if(cachedPages[n]!=null) {
                var cached=cachedPages[n];
                cached.Visible=true;cached.BringToFront();
                var scroll=cached as ScrollableControl;
                if(scroll!=null)scroll.AutoScrollPosition=scrollPosition[n];
                SetProgress(null);return;
            }
            Control page;
            switch (n)
            {
                case 1: page = new LobbyPage(game); break;
                case 2: page = new SavesPage(game); break;
                case 3: page = new UpdatePage(game); break;
                case 4: page = new HistoryPage(); break;
                case 5: page = Diagnostics(); break;
                case 6: page = new TransferPage(game); break;
                case 7: page = Alerts(); break;
                default: page = Startup(); break;
            }
            var pane = page as UserControl;
            if (pane != null) pane.AutoScaleMode = AutoScaleMode.None;
            page.Size = new Size((int)(content.Width / factor), (int)(content.Height / factor));
            page.Font = Font;
            page.BackColor = Paper;
            if (factor != 1) page.Scale(new SizeF(factor, factor));
            Frontier.Skin(page);
            page.Dock = DockStyle.Fill;
            cachedPages[n]=page;
            content.Controls.Add(page);
            SetProgress(null);
        }
        catch (Exception)
        {
            cachedPages[n]=new Label { Text = "页面加载失败，请检查目录权限后重新打开设置。", Dock = DockStyle.Fill };
            content.Controls.Add(cachedPages[n]);
        }
        finally { content.ResumeLayout(true); }
    }

    readonly Timer toast=new Timer{Interval=2600};
    internal void SetProgress(string message)
    {
        toast.Stop();
        bool success=message!=null&&!locked&&(message.StartsWith("已保存")||message.StartsWith("已收藏")||message.StartsWith("已移除"));
        progress.BackColor=success?Frontier.Ink:Paper;
        progress.ForeColor=success?Gold:Desk.Brown;
        if(success)toast.Start();
        progress.Text = success?"    ✓    "+message:message ?? (game.BackupWarning!=""?game.BackupWarning:game.ModeName + "     /     " + Desk.VersionText() + "     ·     Ctrl + Tab 切换栏目");
        tips.SetToolTip(progress, progress.Text);
    }

    internal void LockPage(bool value)
    {
        if(value)matches.Hide();
        locked = value;
        if(!value){Job=null;cancelJob.Visible=false;}
        query.Enabled=!value;
        content.Enabled = rail.Enabled = !value;
        progressBar.Visible = value;
        retry.Enabled=!value&&!game.IsGuest;
        UseWaitCursor = value;
        if (!locked) SetProgress(null);
    }

    internal void AfterClose(Action action)
    {
        if (locked) return;
        Pending = action;
        Close();
    }

    void Appearance(){
        using(var dlg=new Form{Text="客户端外观",StartPosition=FormStartPosition.CenterParent,
            ClientSize=new Size(426,244),Font=Font,MaximizeBox=false,MinimizeBox=false,
            FormBorderStyle=FormBorderStyle.FixedDialog,ShowInTaskbar=false,AutoScaleMode=AutoScaleMode.None}){
            Func<int,string,string[],int,ComboBox> choice=(n,label,items,selected)=>{
                int y=20+40*n;
                var box=new DeskSelect{DropDownStyle=ComboBoxStyle.DropDownList,AccessibleName=label,Bounds=new Rectangle(152,y,248,30)};
                box.Items.AddRange(items);box.SelectedIndex=selected;
                dlg.Controls.Add(new Label{Text=label,Left=24,Top=y+3,Width=122,Height=29});
                dlg.Controls.Add(box);
                return box;
            };
            var size=choice(0,"设置字号",new[]{"标准   /   9 pt","中号   /   9.75 pt","大号   /   10.5 pt"},Frontier.FontStep);
            var theme=choice(1,"界面主题",new[]{"日间   /   DAY","夜间   /   NIGHT"},Frontier.Look/3%2);
            var spacing=choice(2,"布局间距",new[]{"紧凑   /   COMPACT","舒适   /   RELAXED"},Frontier.Roomy?1:0);
            dlg.Controls.Add(new Label{Text="应用后重新打开设置，游戏缩放保持不变。",AutoSize=true,Top=147,Left=24});
            var ok=Desk.Button("应用",null);ok.Location=new Point(298,188);
            var cancel=Desk.Button("取消",null);cancel.Location=new Point(188,188);
            cancel.DialogResult=DialogResult.Cancel;ok.DialogResult=DialogResult.OK;
            dlg.Controls.AddRange(new Control[]{ok,cancel});dlg.AcceptButton=ok;dlg.CancelButton=cancel;
            Frontier.Window(dlg);
            int inset=dlg.ClientSize.Height-244;
            foreach(Control c in dlg.Controls)if(c.Dock==DockStyle.None)c.Top+=inset;
            if(dlg.ShowDialog(this)!=DialogResult.OK)return;
            int look=size.SelectedIndex+3*theme.SelectedIndex+6*spacing.SelectedIndex;
            if(look==Frontier.Look)return;
            if(!GameWindow.SaveChoice("desk-look",look.ToString())){SetProgress("外观保存失败，请检查目录权限。");return;}
            Frontier.Look=look;
            AfterClose(delegate{game.OpenSettings(0);});
        }
    }

    Panel Startup()
    {
        var pane = Desk.Stack();
        Desk.Title(pane, "当前显示");
        Desk.Line(pane, game.DisplayInfo);
        Desk.Row(pane, Desk.Button(game.IsFull ? "退出全屏" : "进入全屏", delegate { AfterClose(game.ToggleFullScreen); }),
            Desk.Button("移回主屏幕", delegate { AfterClose(game.MoveToPrimary); }),Desk.Button("客户端外观",Appearance));
        DisplayChoice(pane,"界面缩放",game.DisplayZoomKey,GameWindow.ZoomChoices,game.SetGameZoom);
        Desk.Line(pane,"快捷键    Ctrl + 加减键调整缩放，Ctrl + 0 自动适配。").ForeColor=Desk.Brown;
        Desk.Title(pane, "启动与首页");
        DisplayChoice(pane,"窗口启动方式","window-mode",GameWindow.LaunchModes,null);
        DisplayChoice(pane,"首页续局","resume-privacy",new[]{"显示对局信息","只显示按钮","隐藏入口"},game.SetResumePrivacy);
        DisplayChoice(pane,"后台静音","background-mute",new[]{"关闭","仅最小化时","切出游戏或最小化时"},delegate{game.ApplyAudio();});
        StartupChoice(pane, "启动时静音", "mute", false);
        StartupChoice(pane, "启动时提醒磁盘空间不足（少于 1 GB）", "space", true);
        Desk.Title(pane, "下载与旧对局");
        var download=Desk.Button("下载记录",delegate { AfterClose(game.ShowTransfers); });
        if(game.IsGuest)Desk.Row(pane,download);
        else Desk.Row(pane,download,Desk.Button("浏览器旧对局",game.OldGames));
        var tools=(FlowLayoutPanel)pane.Controls[pane.Controls.Count-1];
        tools.Controls.Add(Desk.Button("自动填充",delegate{
            InputHistory.Manage(this,factor);
        }));
        StartupChoice(pane,"跨启动保留最近 30 条成功记录（含本机文件路径）","download-history",false);
        var versions=Desk.Line(pane,"游戏 "+Desk.VersionText()+"    ·    客户端 "+Program.Edition+"    ·    WebView2 "+Desk.Runtime());
        versions.ForeColor=Desk.Brown;
        var titles=pane.Controls.OfType<Label>().Where(x=>x.Font.Bold).ToArray();
        var selectors=pane.Controls.OfType<FlowLayoutPanel>().Where(x=>x.Controls.OfType<ComboBox>().Any()).ToArray();
        var comments=new[]{"每台显示器单独保存","下次启动时生效","控制首页对局信息","切换窗口时的声音"};
        foreach(Control c in pane.Controls){
            bool title=c is Label&&c.Font.Bold;
            c.Margin=title?new Padding(40,Frontier.Roomy?18:12,0,2):new Padding(16,Frontier.Roomy?5:2,0,Frontier.Roomy?5:2);
            c.BackColor=Frontier.Surface;
            if(c is FlowLayoutPanel)foreach(Control child in c.Controls)
                if(child is Label)child.BackColor=Frontier.Surface;
        }
        pane.SizeChanged+=delegate{pane.Invalidate();};
        pane.Scroll+=delegate{pane.Invalidate();};
        pane.Paint+=(sender,e)=>{
            int w=pane.ClientSize.Width-Px(2);
            using(var paper=new SolidBrush(Frontier.Surface))
            using(var edge=new Pen(Frontier.Edge))
            using(var accent=new SolidBrush(Frontier.Night?Gold:Frontier.Red)){
                for(int i=0;i<titles.Length;i++){
                    var title=titles[i];
                    int top=title.Top-Px(6);
                    int bottom=i+1<titles.Length?titles[i+1].Top-Px(11):versions.Bottom+Px(3);
                    if(bottom<=top||w<1)continue;
                    e.Graphics.FillRectangle(paper,0,top,w,bottom-top);
                    e.Graphics.DrawLine(edge,0,bottom,w,bottom);
                    e.Graphics.FillRectangle(accent,0,top,Px(3),title.Height+Px(10));
                    Frontier.Icon(e.Graphics,i==0?0:i==1?8:6,Px(15),title.Top+(title.Height-Px(17))/2,Px(17),Frontier.TextInk);
                    if(w>title.Right+Px(20))e.Graphics.DrawLine(edge,title.Right+Px(10),title.Top+title.Height/2,w-Px(16),title.Top+title.Height/2);
                }
                for(int i=0;i<selectors.Length&&i<comments.Length;i++){
                    var row=selectors[i];
                    var rect=new Rectangle(row.Right+Px(13),row.Top,w-row.Right-Px(25),row.Height);
                    if(rect.Width>=TextRenderer.MeasureText(comments[i],Font).Width)
                        TextRenderer.DrawText(e.Graphics,comments[i],Font,rect,Desk.Brown,TextFormatFlags.VerticalCenter|TextFormatFlags.SingleLine);
                }
            }
        };
        return pane;
    }

    void DisplayChoice(FlowLayoutPanel panel,string title,string key,string[] items,Action<int> apply)
    {
        var row=new FlowLayoutPanel{AutoSize=true,AutoSizeMode=AutoSizeMode.GrowAndShrink,WrapContents=false};
        row.Controls.Add(new Label{Text=title,AutoSize=false,Width=114,Height=25,TextAlign=ContentAlignment.MiddleLeft,Margin=new Padding(1,2,4,0)});
        var box=new DeskSelect{AccessibleName=title,DropDownStyle=ComboBoxStyle.DropDownList,Width=238};
        box.Items.AddRange(items);
        int saved=box.SelectedIndex=GameWindow.ReadChoice(key,items.Length);
        box.SelectedIndexChanged+=delegate{
            if(box.SelectedIndex==saved)return;
            if(!GameWindow.SaveChoice(title=="界面缩放"?game.DisplayZoomKey:key,box.SelectedIndex.ToString())){
                box.SelectedIndex=saved;
                SetProgress("设置写入失败，请检查客户端数据目录权限。");return;
            }
            saved=box.SelectedIndex;
            if(apply!=null)apply(saved);
            SetProgress(apply==null?"已保存，下次启动生效":"已保存并应用");
        };
        row.Controls.Add(box);panel.Controls.Add(row);
    }

    void StartupChoice(FlowLayoutPanel panel, string title, string key, bool fallback)
    {
        var box = new SlideSwitch { Text = title, Checked = Desk.Option(key, fallback), AutoSize = true, Margin = new Padding(4, 6, 0, 6) };
        bool reverting=false;
        box.CheckedChanged += delegate
        {
            if(reverting)return;
            if (Desk.SetOption(key, box.Checked)) {
                if(key=="download-history" && !game.SaveTransferHistory()){Desk.SetOption(key,!box.Checked);reverting=true;box.Checked=!box.Checked;reverting=false;SetProgress("历史文件无法更新，请检查数据目录权限。");return;}
                if (key == "mute") game.ApplyAudio();
                if(key.StartsWith("notify-"))game.RefreshAlerts();
                SetProgress("已保存设置");
            } else {reverting=true;box.Checked=!box.Checked;reverting=false;SetProgress("设置写入失败，请检查客户端数据目录权限。");}
        };
        panel.Controls.Add(box);
    }

    Panel Alerts()
    {
        var pane=Desk.Stack();
        Desk.Title(pane,"任务栏闪烁");
        Desk.Line(pane,"只在游戏位于后台时提醒。保持棋桌打开，才能检测轮到行动和待处理选择。");
        StartupChoice(pane,"轮到我行动","notify-turn",false);
        StartupChoice(pane,"需要选择或确认","notify-decision",false);
        StartupChoice(pane,"全员准备完成（房主）","notify-ready",false);
        StartupChoice(pane,"收到席位接管申请","notify-claim",false);
        StartupChoice(pane,"读档或结束对局投票","notify-vote",false);
        StartupChoice(pane,"收到局域网邀请","notify-invite",false);
        game.InvitationControls(pane);
        return pane;
    }

    Panel Diagnostics()
    {
        var pane = Desk.Stack();
        Desk.Title(pane, "运行与连接");
        var health = Desk.Line(pane, game.ReportStatus + "\n" + game.Performance);
        var check = Desk.Button("检查连接", null);
        var sample=new Timer {Interval=3000};
        sample.Tick+=delegate { if(pane.Visible && !pane.IsDisposed && check.Enabled && !locked) health.Text=game.ReportStatus+"\n"+game.Performance; };
        pane.Disposed+=delegate {sample.Dispose();};
        sample.Start();
        check.Click += async delegate
        {
            check.Enabled = false;
            string result = await game.CheckConnection();
            if (check.IsDisposed) return;
            health.Text = result;
            check.Enabled = true;
        };
        Desk.Row(pane, check, Desk.Button("重新连接", delegate { AfterClose(game.Reconnect); }),
            Desk.Button(game.IsGuest ? "返回单机" : "重启游戏服务", delegate { AfterClose(game.Restart); }));
        var prior=Desk.Button("恢复原模式",game.ReturnMode);
        prior.Visible=game.CanReturnMode;
        pane.Controls.Add(prior);
        sample.Tick+=delegate{if(!prior.IsDisposed)prior.Visible=game.CanReturnMode;};
        Desk.Title(pane, "故障报告");
        Desk.Line(pane, "内存为进程工作集，可能包含共享内存。报告不含姓名、地址、房号、存档或聊天。");
        Desk.Row(pane, Desk.Button("导出报告", delegate { game.ExportReport(this); }));
        Desk.Title(pane, "历史故障 · 最近五次");
        var log=Desk.Line(pane,FaultLog.Summary(5));
        Desk.Line(pane,"时间为检测时间。异常退出在下次启动时记录。导出报告最多保留 20 次。");
        pane.VisibleChanged+=delegate { if(pane.Visible)log.Text=FaultLog.Summary(5); };
        check.Click+=delegate {log.Text=FaultLog.Summary(5);};
        Desk.Title(pane, "浏览器里的旧对局");
        Desk.Line(pane, "用原浏览器及原来的地址继续旧对局。旧工坊草稿可通过工坊备份导入。");
        if (!game.IsGuest) Desk.Row(pane, Desk.Button("浏览器旧对局", game.OldGames));
        return pane;
    }
}

internal static class Desk
{
    internal static Color Brown {get{return Frontier.Muted;}}
    internal static string VersionText()
    {
        try { return UpdatePage.VersionOf(Program.Game); } catch { return "版本未知"; }
    }
    internal static string Runtime()
    {
        try { return CoreWebView2Environment.GetAvailableBrowserVersionString(); } catch { return "未能读取"; }
    }
    internal static bool Option(string key, bool fallback)
    {
        try { return File.ReadAllText(Path.Combine(Program.Profile, key + ".txt")) == "1"; }
        catch { return fallback; }
    }
    internal static void AtomicText(string path,string text){
        Directory.CreateDirectory(Path.GetDirectoryName(path));
        var temp=path+"."+Guid.NewGuid().ToString("N")+".tmp";
        try{
            File.WriteAllText(temp,text);
            if(File.Exists(path))File.Replace(temp,path,null);else File.Move(temp,path);
        }finally{if(File.Exists(temp))File.Delete(temp);}
    }
    internal static void AtomicLines(string path,System.Collections.Generic.IEnumerable<string> lines){
        AtomicText(path,String.Join(Environment.NewLine,lines));
    }
    internal static bool SetOption(string key, bool value)
    {
        try { AtomicText(Path.Combine(Program.Profile, key + ".txt"), value ? "1" : "0"); return true; }
        catch { return false; }
    }
    internal static Button Button(string title, Action click)
    {
        var b = new Button { Text = title, AutoSize = true, MinimumSize = new Size(98, 32),
            Padding = new Padding(8, 3, 8, 3), FlatStyle = FlatStyle.Flat,
            ForeColor = Color.FromArgb(67, 52, 35), BackColor = Color.White, UseVisualStyleBackColor = false,
            Margin = new Padding(2, 3, 8, 3) };
        Frontier.ActionStyle(b,false);
        if (click != null) b.Click += delegate { click(); };
        return b;
    }
    internal static FlowLayoutPanel Stack()
    {
        return new FlowLayoutPanel { AutoScroll = true, FlowDirection = FlowDirection.TopDown, WrapContents = false };
    }
    internal static void Title(FlowLayoutPanel p, string text)
    {
        p.Controls.Add(new Label { AutoSize = true, Text = text, ForeColor = Frontier.Red,
            Font = new Font("Microsoft YaHei UI", Frontier.Points+1, FontStyle.Bold), Margin = new Padding(3, p.Controls.Count==0?4:16, 0, 7) });
    }
    internal static Label Line(FlowLayoutPanel p, string text)
    {
        var label = new Label { Text = text, AutoSize = true, MaximumSize = new Size(555, 0),
            Margin = new Padding(3, Frontier.Roomy?8:4, 0, Frontier.Roomy?10:6), UseMnemonic = false };
        p.Controls.Add(label);
        return label;
    }
    internal static void Row(FlowLayoutPanel p, params Button[] buttons)
    {
        var row = new FlowLayoutPanel { AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, WrapContents = false };
        row.Controls.AddRange(buttons);
        p.Controls.Add(row);
    }
}

internal static class Frontier {
    internal static int Look=GameWindow.ReadChoice("desk-look",12);
    internal static int FontStep{get{return Look%3;}}
    internal static float Points{get{return 9f+FontStep*.75f;}}
    internal static bool Roomy{get{return Look>=6;}}
    internal static bool Night{get{return Look/3%2!=0&&!SystemInformation.HighContrast;}}
    // Match the game homepage (--entry-ink, --entry-paper, --entry-red)
    // and its printed panels (--print-stock, --print-muted, --print-red-hover).
    internal static readonly Color Ink=Color.FromArgb(36,35,33),
        Cream=Color.FromArgb(241,229,202), Red=Color.FromArgb(159,56,44),
        RedHover=Color.FromArgb(123,49,38), Gold=Color.FromArgb(209,177,119),
        White=Color.FromArgb(255,250,240), Umber=Color.FromArgb(60,50,42),
        Hover=Color.FromArgb(81,66,53), Brass=Color.FromArgb(165,137,92);
    internal static Color Paper{get{return Night?Color.FromArgb(31,27,24):Color.FromArgb(231,223,207);}}
    internal static Color Surface{get{return Night?Color.FromArgb(51,44,38):White;}}
    internal static Color TextInk{get{return Night?Cream:Ink;}}
    internal static Color Muted{get{return Night?Color.FromArgb(207,189,156):Color.FromArgb(91,83,72);}}
    internal static Color Edge{get{return Night?Color.FromArgb(100,83,65):Color.FromArgb(205,189,161);}}
    internal static Color Outline{get{return Night?Color.FromArgb(146,123,91):Color.FromArgb(176,154,118);}}
    internal static Color Highlight{get{return Night?Color.FromArgb(99,71,47):Color.FromArgb(244,219,172);}}
    static Color Stripe{get{return Night?Color.FromArgb(44,38,33):Color.FromArgb(245,237,221);}}
    internal static void Skin(Control root){
        if(SystemInformation.HighContrast)return;
        if(!Night){
            if(root.BackColor==SystemColors.Window||root.BackColor==Color.White)root.BackColor=Surface;
            foreach(Control c in root.Controls)Skin(c);
            return;
        }
        if(root.BackColor.GetBrightness()>.58f)root.BackColor=Surface;
        if(root.ForeColor.GetBrightness()<.55f)
            root.ForeColor=root.ForeColor.R>root.ForeColor.G+60?Color.LightSalmon:TextInk;
        var button=root as Button;
        if(button!=null){
            button.Paint-=DisabledCaption;
            button.Paint+=DisabledCaption;
            button.FlatAppearance.MouseOverBackColor=button.BackColor==Red?RedHover:Hover;
            button.FlatAppearance.MouseDownBackColor=button.BackColor==Red?Ink:Highlight;
            button.FlatAppearance.BorderColor=button.BackColor==Red?Red:Outline;
        }
        foreach(Control c in root.Controls)Skin(c);
    }
    static void DisabledCaption(object sender,PaintEventArgs e){
        var button=(Button)sender;
        if(button.Enabled||button.Image!=null||button.Width<6||button.Height<6)return;
        var area=Rectangle.Inflate(button.ClientRectangle,-1,-1);
        using(var fill=new SolidBrush(button.BackColor))e.Graphics.FillRectangle(fill,area);
        TextRenderer.DrawText(e.Graphics,button.Text,button.Font,area,Color.FromArgb(183,167,145),
            TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter|TextFormatFlags.EndEllipsis|TextFormatFlags.SingleLine);
    }
    static void ActionAccent(object sender,PaintEventArgs e){
        var b=(Button)sender;
        if(!b.Enabled||b.BackColor!=Red||b.Width<52)return;
        using(var accent=new SolidBrush(Gold))
            e.Graphics.FillPolygon(accent,new[]{new Point(b.Width-10,b.Height-1),new Point(b.Width-1,b.Height-10),new Point(b.Width-1,b.Height-1)});
    }
    internal static void ActionStyle(Button b,bool primary){
        b.FlatStyle=FlatStyle.Flat;b.UseVisualStyleBackColor=false;
        b.Cursor=Cursors.Hand;
        b.Paint-=ActionAccent;
        if(primary&&!SystemInformation.HighContrast)b.Paint+=ActionAccent;
        b.BackColor=primary?Red:White;b.ForeColor=primary?White:Ink;
        b.FlatAppearance.BorderColor=primary?Red:Outline;
        b.FlatAppearance.MouseOverBackColor=primary?RedHover:Color.FromArgb(239,224,195);
        b.FlatAppearance.MouseDownBackColor=primary?Ink:Gold;
    }
    internal static void Icon(Graphics g,int n,int x,int y,int size,Color color){
        var state=g.Save();g.TranslateTransform(x,y);g.ScaleTransform(size/20f,size/20f);
        g.SmoothingMode=System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
        using(var p=new Pen(color,1.55f)){
            switch(n){
                case 0:g.DrawRectangle(p,1,3,18,12);g.DrawLine(p,10,15,10,18);g.DrawLine(p,5,18,15,18);break;
                case 8:
                    for(int i=0;i<3;i++){
                        int cx=i==1?13:7,cy=4+6*i;
                        g.DrawLine(p,1,cy,cx-2,cy);g.DrawLine(p,cx+2,cy,19,cy);
                        g.DrawEllipse(p,cx-2,cy-2,4,4);
                    }break;
                case 1:foreach(int r in new[]{4,8})g.DrawArc(p,10-r,9-r,r*2,r*2,211,118);
                    g.DrawEllipse(p,8,7,4,4);g.DrawLine(p,10,11,6,19);g.DrawLine(p,10,11,14,19);break;
                case 2:g.DrawRectangle(p,2,2,16,16);g.DrawRectangle(p,6,2,7,5);g.DrawRectangle(p,5,11,10,7);break;
                case 3:g.DrawArc(p,2,2,16,16,-25,284);g.DrawLine(p,11,6,16,6);g.DrawLine(p,16,6,16,1);break;
                case 4:g.DrawEllipse(p,2,2,16,16);g.DrawLine(p,10,5,10,10);g.DrawLine(p,10,10,14,13);break;
                case 5:g.DrawLines(p,new[]{new Point(0,10),new Point(5,10),new Point(8,3),new Point(12,17),new Point(15,10),new Point(20,10)});break;
                case 6:g.DrawRectangle(p,2,6,16,12);g.DrawLine(p,2,6,6,2);g.DrawLine(p,6,2,14,2);g.DrawLine(p,14,2,18,6);g.DrawLine(p,7,10,13,10);break;
                default:g.DrawArc(p,4,2,12,12,180,180);g.DrawLine(p,4,8,3,15);g.DrawLine(p,16,8,17,15);g.DrawLine(p,2,15,18,15);g.DrawLine(p,8,18,12,18);break;
            }
        }
        g.Restore(state);
    }
    internal static void Window(Form form){
        if(SystemInformation.HighContrast)return;
        form.BackColor=Paper;form.ForeColor=Ink;
        Decorate(form);
        int h=form.Font.Height+22;
        if(form.Height+h<=Screen.FromControl(form).WorkingArea.Height-12)form.Height+=h;
        var title=new Label{Text="   "+form.Text,UseMnemonic=false,TextAlign=ContentAlignment.MiddleLeft,
            BackColor=Ink,ForeColor=White,AutoEllipsis=true,Dock=DockStyle.Top,Height=h};
        title.SizeChanged+=delegate{title.Invalidate();};
        title.Paint+=(s,e)=>{
            using(var b=new SolidBrush(Gold))e.Graphics.FillRectangle(b,0,0,5,h);
            Stripes(e.Graphics,title.Width,h);
        };
        form.Controls.Add(title);
        Skin(form);
    }
    static void Decorate(Control parent){
        foreach(Control c in parent.Controls){
            var list=c as ListView;
            if(list!=null){Table(list,29);continue;}
            if(c is TextBoxBase||c is ListBox){c.BackColor=White;c.ForeColor=Ink;}
            if(c is Button && ((Button)c).FlatStyle!=FlatStyle.Flat)ActionStyle((Button)c,((Button)c).DialogResult==DialogResult.OK);
            if(c is Panel||c is SplitContainer)Decorate(c);
        }
    }
    internal static void Table(ListView list,int height){
        if(SystemInformation.HighContrast||list.OwnerDraw)return;
        list.BackColor=Surface;list.ForeColor=TextInk;list.BorderStyle=BorderStyle.None;
        list.OwnerDraw=true;
        var size=new ImageList{ImageSize=new Size(1,Math.Max(height,list.Font.Height+9)+(Roomy?7:0))};
        list.SmallImageList=size;list.Disposed+=delegate{size.Dispose();};
        list.DrawColumnHeader+=delegate(object o,DrawListViewColumnHeaderEventArgs e){
            using(var brush=new SolidBrush(Umber))e.Graphics.FillRectangle(brush,e.Bounds);
            var r=e.Bounds;r.X+=7;r.Width-=8;
            TextRenderer.DrawText(e.Graphics,e.Header.Text,list.Font,r,Cream,TextFormatFlags.VerticalCenter|TextFormatFlags.SingleLine|TextFormatFlags.EndEllipsis);
        };
        list.DrawItem+=delegate(object sender,DrawListViewItemEventArgs e){if(list.View!=View.Details)e.DrawDefault=true;};
        list.DrawSubItem+=delegate(object sender,DrawListViewSubItemEventArgs e){
            if(e.ItemIndex<0)return;
            if(list.CheckBoxes&&e.ColumnIndex==0){e.DrawDefault=true;return;}
            bool active=e.Item.Selected;
            var color=active?Highlight:e.ItemIndex%2==0?Surface:Stripe;
            var r=e.Bounds;
            if(e.ColumnIndex==0)r.Width=list.Columns[0].Width;
            using(var brush=new SolidBrush(color))e.Graphics.FillRectangle(brush,r);
            if(active&&e.ColumnIndex==0)using(var brush=new SolidBrush(Night?Gold:Red))e.Graphics.FillRectangle(brush,r.Left,r.Top,4,r.Height);
            var text=e.SubItem.Text;
            var ink=text=="在线"||text=="正常"?Color.FromArgb(30,101,78):text=="损坏"||text=="文件已变"?Red:Ink;
            if(!active&&e.Item.ForeColor!=list.ForeColor)ink=e.Item.ForeColor;
            if(Night)ink=ink.R>ink.G+60?Color.LightSalmon:TextInk;
            r.X+=7;r.Width-=10;
            string column=list.Columns[e.ColumnIndex].Text;
            if(column=="健康"||column=="状态"||column=="续局状态"){
                bool ok=text=="在线"||text=="正常"||text=="可继续";
                bool warning=text=="文件已变"||text=="损坏"||text=="离线";
                bool pending=text=="未检测"||text=="待检测";
                int pad=Math.Max(4,list.Font.Height/3);
                int width=TextRenderer.MeasureText(text,list.Font).Width+pad*2;
                if((ok||warning||pending)&&width<=r.Width){
                    var tag=new Rectangle(r.Left,r.Top+2,width,r.Height-4);
                    ink=ok?Color.FromArgb(28,93,67):warning?Red:Color.FromArgb(101,76,36);
                    using(var bg=new SolidBrush(ok?Color.FromArgb(218,237,219):warning?Color.FromArgb(251,221,211):Color.FromArgb(244,231,196)))
                        e.Graphics.FillRectangle(bg,tag);
                    r.X+=pad;r.Width-=pad;
                }
            }
            TextRenderer.DrawText(e.Graphics,text,list.Font,r,ink,TextFormatFlags.VerticalCenter|TextFormatFlags.SingleLine|TextFormatFlags.NoPrefix|TextFormatFlags.EndEllipsis);
        };
    }
    static void Stripes(Graphics g,int width,int h){
        if(width<360)return;
        using(var pen=new Pen(Color.FromArgb(112,94,71),4))
        using(var tip=new Pen(Gold,4))
            for(int i=0;i<6;i++){
                int x=width-16-10*i;
                g.DrawLine(i==0?tip:pen,x,h/3,x-h/6,h*2/3);
            }
    }
    internal static Panel Banner(string title,string kicker){
        var head=new Panel{BackColor=Ink,Dock=DockStyle.Top,Height=82,AccessibleName=title};
        head.Paint+=(sender,e)=>{
            var g=e.Graphics;int h=head.Height;
            using(var large=new Font(head.Font.FontFamily,17,FontStyle.Bold))
            using(var small=new Font("Consolas",9,FontStyle.Bold)){
                TextRenderer.DrawText(g,title,large,new Point(h/4,h/6),White);
                TextRenderer.DrawText(g,kicker,small,new Point(h/4,3*h/5),Gold);
            }
            Stripes(g,head.Width,h);
        };
        return head;
    }
}

internal sealed class DeskSelect:ComboBox {
    public DeskSelect(){
        if(SystemInformation.HighContrast)return;
        FlatStyle=FlatStyle.Flat;
        DrawMode=DrawMode.OwnerDrawFixed;
        ItemHeight=Font.Height+3;
        BackColor=Frontier.Surface;ForeColor=Frontier.TextInk;
    }
    protected override void OnFontChanged(EventArgs e){
        base.OnFontChanged(e);
        if(DrawMode!=DrawMode.Normal)ItemHeight=Font.Height+3;
    }
    protected override void OnDrawItem(DrawItemEventArgs e){
        if(DrawMode==DrawMode.Normal){base.OnDrawItem(e);return;}
        bool active=(e.State&DrawItemState.Selected)!=0&&(e.State&DrawItemState.ComboBoxEdit)==0;
        using(var bg=new SolidBrush(active?Frontier.Gold:BackColor))e.Graphics.FillRectangle(bg,e.Bounds);
        if(e.Index>=0&&e.Index<Items.Count)
            TextRenderer.DrawText(e.Graphics,GetItemText(Items[e.Index]),Font,Rectangle.Inflate(e.Bounds,-3,0),
                !Enabled?SystemColors.GrayText:active?Frontier.Ink:ForeColor,
                TextFormatFlags.SingleLine|TextFormatFlags.VerticalCenter|TextFormatFlags.EndEllipsis|TextFormatFlags.NoPrefix);
    }
    protected override void WndProc(ref Message m){
        base.WndProc(ref m);
        if((m.Msg!=15&&m.Msg!=791&&m.Msg!=792)||!IsHandleCreated||DrawMode==DrawMode.Normal)return;
        using(var g=m.Msg==15||m.WParam==IntPtr.Zero?Graphics.FromHwnd(Handle):Graphics.FromHdc(m.WParam)){
            int w=Width,h=Height,d=SystemInformation.VerticalScrollBarWidth;
            using(var field=new SolidBrush(Enabled?Frontier.Umber:SystemColors.GrayText))
            using(var pen=new Pen(Focused?Frontier.Gold:Frontier.Outline,Focused?3:1)){
                g.FillRectangle(field,w-d-2,0,d+2,h);
                int x=w-d/2-1,y=h/2;
                g.DrawLines(Pens.White,new[]{new Point(x-4,y-2),new Point(x,y+2),new Point(x+4,y-2)});
                g.DrawRectangle(pen,0,0,w-1,h-1);
            }
        }
    }
}

internal sealed class SlideSwitch:CheckBox {
    public SlideSwitch(){
        if(SystemInformation.HighContrast)return;
        SetStyle(ControlStyles.UserPaint|ControlStyles.OptimizedDoubleBuffer|ControlStyles.ResizeRedraw,true);
        Cursor=Cursors.Hand;
    }
    public override Size GetPreferredSize(Size proposed){
        if(SystemInformation.HighContrast)return base.GetPreferredSize(proposed);
        return new Size(TextRenderer.MeasureText(Text,Font).Width+Font.Height*3,Font.Height+3);
    }
    protected override void OnPaint(PaintEventArgs e){
        if(SystemInformation.HighContrast){base.OnPaint(e);return;}
        var g=e.Graphics;
        int d=Font.Height-2,y=(Height-d)/2;
        g.SmoothingMode=System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
        using(var track=new SolidBrush(!Enabled?SystemColors.GrayText:Checked?Frontier.Gold:Color.FromArgb(137,125,109))){
            g.FillEllipse(track,1,y,d,d);
            g.FillRectangle(track,1+d/2,y,d+1,d);
            g.FillEllipse(track,1+d,y,d,d);
            g.FillEllipse(Checked?Brushes.Black:Brushes.White,3+(Checked?d:0),y+2,d-4,d-4);
        }
        TextRenderer.DrawText(g,Text,Font,new Rectangle(2*d+10,0,Width-2*d-10,Height),Enabled?ForeColor:SystemColors.GrayText,
            TextFormatFlags.VerticalCenter|TextFormatFlags.SingleLine|TextFormatFlags.NoPrefix);
        if(Focused&&ShowFocusCues)ControlPaint.DrawFocusRectangle(g,ClientRectangle,ForeColor,BackColor);
    }
}

internal static class Notice {
    internal static DialogResult Show(IWin32Window owner,string message,string caption="游城拓荒",
        MessageBoxButtons buttons=MessageBoxButtons.OK,MessageBoxIcon icon=MessageBoxIcon.None,
        MessageBoxDefaultButton focus=MessageBoxDefaultButton.Button1){
        if(!Application.MessageLoop||SystemInformation.HighContrast)
            return MessageBox.Show(owner,message,caption,buttons,icon,focus);
        bool yes=buttons==MessageBoxButtons.YesNo||buttons==MessageBoxButtons.YesNoCancel;
        bool cancel=buttons==MessageBoxButtons.OKCancel||buttons==MessageBoxButtons.YesNoCancel;
        bool error=icon==MessageBoxIcon.Error||caption.Contains("失败")||caption.StartsWith("无法");
        bool warn=icon==MessageBoxIcon.Warning||error;
        var control=owner as Control;
        var area=(control==null?Screen.PrimaryScreen:Screen.FromControl(control)).WorkingArea;
        using(var dlg=new Form{Text=caption,ShowInTaskbar=false,MinimizeBox=false,MaximizeBox=false,
            FormBorderStyle=FormBorderStyle.FixedDialog,StartPosition=control==null?FormStartPosition.CenterScreen:FormStartPosition.CenterParent,
            BackColor=Frontier.Paper,ForeColor=Frontier.TextInk,AutoScaleMode=AutoScaleMode.None,
            Font=new Font("Microsoft YaHei UI",Frontier.Points),ControlBox=buttons!=MessageBoxButtons.YesNo}){
            int w=Math.Min(area.Width-52,Math.Max(480,dlg.Font.Height*30));
            string text=(message??"").Replace("\r\n","\n").Replace("\n","\r\n");
            int h=Math.Min(area.Height-220,Math.Max(90,TextRenderer.MeasureText(text,dlg.Font,
                new Size(w-68,Int32.MaxValue),TextFormatFlags.WordBreak|TextFormatFlags.NoPrefix).Height+35));
            dlg.ClientSize=new Size(w,h+132);
            var title=new Label{Text="     "+(error?"错误":warn?"注意":buttons==MessageBoxButtons.OK?"提示":"确认")+"     /     "+caption,
                BackColor=Frontier.Ink,ForeColor=Frontier.White,TextAlign=ContentAlignment.MiddleLeft,
                UseMnemonic=false,Dock=DockStyle.Top,Height=46,AutoEllipsis=true};
            title.Controls.Add(new Panel{Width=6,Dock=DockStyle.Left,BackColor=error?Color.Salmon:Frontier.Gold});
            var body=new TextBox{Text=text,ReadOnly=true,Multiline=true,BorderStyle=BorderStyle.None,TabStop=true,
                BackColor=Frontier.Paper,ForeColor=Frontier.TextInk,ScrollBars=h>90?ScrollBars.Vertical:ScrollBars.None,
                AccessibleName="提示内容",Bounds=new Rectangle(24,66,w-44,h)};
            dlg.Controls.AddRange(new Control[]{title,body});
            var choices=new System.Collections.Generic.List<DialogResult>{yes?DialogResult.Yes:DialogResult.OK};
            if(yes)choices.Add(DialogResult.No);
            if(cancel)choices.Add(DialogResult.Cancel);
            int selected=Math.Min(choices.Count-1,(int)focus/256);
            for(int i=0;i<choices.Count;i++){
                var result=choices[i];
                var b=Desk.Button(result==DialogResult.OK?"确定":result==DialogResult.Yes?"是 (&Y)":result==DialogResult.No?"否 (&N)":"取消",null);
                b.DialogResult=result;b.TabIndex=i;
                b.Location=new Point(w-18-110*(choices.Count-i),h+78);
                Frontier.ActionStyle(b,i==selected);dlg.Controls.Add(b);
                if(i==selected){dlg.AcceptButton=b;dlg.ActiveControl=b;}
                if(result==DialogResult.Cancel||buttons==MessageBoxButtons.OK)dlg.CancelButton=b;
            }
            Frontier.Skin(dlg);
            dlg.FormClosing+=(s,e)=>{if(buttons==MessageBoxButtons.YesNo&&dlg.DialogResult!=DialogResult.Yes&&dlg.DialogResult!=DialogResult.No)e.Cancel=true;};
            return dlg.ShowDialog(owner);
        }
    }
}
