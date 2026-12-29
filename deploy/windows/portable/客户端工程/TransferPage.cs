using System;
using System.Drawing;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;

internal sealed class TransferPage : UserControl
{
    const string PackageFilter = "游城拓荒迁移包 (*.nomadmove)|*.nomadmove";
    const string ReloadNotice = "导入和导出都会重载游戏页面，联机玩家将断开连接。";
    static readonly string[] Categories = { "rooms", "player", "creator", "mods", "settings", "memos", "startup","favorites","pin","assist" };
    static readonly string[] Names = { "对局", "玩家资料和身份", "工坊", "模组", "游戏设置、手动静音及后台提醒", "房间备注（按对局创建时间匹配）","启动方式、首页续局显示和后台静音","收藏主机（含局域网地址及别名，替换本机收藏）","固定局和默认顺序（最多五局，需有效席位）","自动填充总开关及分栏开关（不含输入记录）" };
    readonly GameWindow owner;
    readonly RadioButton import = new RadioButton { Text = "导入到本机", AutoSize = true };
    readonly CheckBox[] choices = new CheckBox[Categories.Length];
    readonly Button browse = Desk.Button("选择迁移包…", null);
    readonly Button start = Desk.Button("导出迁移包…", null);
    readonly Label source = new Label { AutoEllipsis = true, Height = 31,
        TextAlign = ContentAlignment.MiddleLeft, Dock = DockStyle.Top, UseMnemonic = false };
    readonly Label status = new Label();
    string package;
    string checkedPackage,workId;
    sealed class Snapshot {
        public object[][] drafts {get;set;}
    }
    static readonly Dictionary<string,Tuple<long,long,string[][]>> cache=new Dictionary<string,Tuple<long,long,string[][]>>();
    static string[][] Timeline(){return IndexWorks(null);}
    static string[][] IndexWorks(Preparation job){
        var json=new System.Web.Script.Serialization.JavaScriptSerializer{MaxJsonLength=int.MaxValue};
        var rows=new System.Collections.Generic.List<string[]>();
        var files=GameWindow.WorkshopFiles();
        var live=new HashSet<string>(files.Select(x=>x.FullName));
        lock(cache)foreach(var old in cache.Keys.Where(k=>!live.Contains(k)).ToArray())cache.Remove(old);
        int i=0;
        foreach(var file in files){
            if(job!=null)job.Check("工坊时间轴 · "+(++i)+" / "+files.Length);
            try{
                long ticks=file.LastWriteTimeUtc.Ticks,size=file.Length;
                lock(cache){
                    Tuple<long,long,string[][]> entry;
                    if(cache.TryGetValue(file.FullName,out entry)&&entry.Item1==ticks&&entry.Item2==size){
                        rows.AddRange(entry.Item3);continue;
                    }
                    cache.Remove(file.FullName);
                }
                var found=new List<string[]>();
                using(var data=new Migration(new[]{"creator"}){Job=job}){
                    data.Load(file.FullName,true);
                    using(var stream=new MemoryStream(System.Text.Encoding.UTF8.GetBytes(data.Data["creator"]))){
                        var digest=BitConverter.ToString(Preparation.Digest(stream,job)).Replace("-","");
                        if(!file.Name.EndsWith(digest+".nomadmove"))continue;
                    }
                    foreach(var pair in json.Deserialize<Snapshot>(data.Data["creator"]).drafts){
                        var d=(System.Collections.IDictionary)pair[1];
                        var p=(System.Collections.IDictionary)d["pack"];
                        found.Add(new[]{(string)p["name"],file.LastWriteTime.ToString("yyyy-MM-dd HH:mm:ss"),CreatorPlan.When(Convert.ToDouble(d["updated"])),((System.Collections.ICollection)p["cards"]).Count.ToString(),(string)pair[0],file.FullName});
                    }
                }
                file.Refresh();
                if(!file.Exists||file.Length!=size||file.LastWriteTimeUtc.Ticks!=ticks)continue;
                lock(cache)cache[file.FullName]=Tuple.Create(ticks,size,found.ToArray());
                rows.AddRange(found);
            }catch(OperationCanceledException){throw;}
            catch(Exception e){System.Diagnostics.Debug.WriteLine(e.Message);}
        }
        return rows.ToArray();
    }
    string[] PickWork(string[][] rows){
        using(var box=new Form{Text="工坊时间轴 · 搜索作品名或 ID",Font=Font,StartPosition=FormStartPosition.CenterParent,Size=new Size(820,450)}){
            var q=new TextBox{Dock=DockStyle.Top};
            var list=new ListView{Dock=DockStyle.Fill,View=View.Details,FullRowSelect=true,MultiSelect=false,HideSelection=false};
            foreach(var t in new[]{"作品","备份日期","作品修改日期","卡牌数","作品 ID"})list.Columns.Add(t,t=="卡牌数"?65:175);
            var open=Desk.Button("选择此版本，下一步预览与本机差异",null);open.Dock=DockStyle.Bottom;open.DialogResult=DialogResult.OK;
            Action refresh=delegate{
                list.BeginUpdate();list.Items.Clear();
                foreach(var r in rows)if((r[0]+" "+r[4]).IndexOf(q.Text.Trim(),StringComparison.OrdinalIgnoreCase)>=0)
                    list.Items.Add(new ListViewItem(r.Take(5).ToArray()){Tag=r});
                list.EndUpdate();open.Enabled=false;
            };
            q.TextChanged+=delegate{refresh();};list.SelectedIndexChanged+=delegate{open.Enabled=list.SelectedItems.Count==1;};
            box.Controls.Add(list);box.Controls.Add(q);box.Controls.Add(open);refresh();
            Frontier.Window(box);
            return box.ShowDialog(this)==DialogResult.OK&&list.SelectedItems.Count==1?(string[])list.SelectedItems[0].Tag:null;
        }
    }
    static string Identify(string path,Preparation job=null) {
        using(var f=File.OpenRead(path))
        return Convert.ToBase64String(Preparation.Digest(f,job));
    }
    bool busy;

    internal TransferPage(GameWindow owner)
    {
        this.owner = owner;
        AutoScroll = true;
        AutoScaleMode = AutoScaleMode.None;
        var layout = new TableLayoutPanel { Dock = DockStyle.Top, AutoSize = true, ColumnCount = 1 };
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        Controls.Add(layout);
        var modes = new FlowLayoutPanel { AutoSize = true, Dock = DockStyle.Top, WrapContents = false };
        var export = new RadioButton { Text = "从本机导出", AutoSize = true, Checked = true };
        export.Margin = import.Margin = new Padding(1, 10, 21, 7);
        modes.Controls.AddRange(new Control[] { export, import, browse });
        layout.Controls.Add(modes);
        var workshop=Desk.Button("找回工坊作品…",null);
        workshop.Enabled=!owner.IsGuest;
        workshop.Click+=delegate{import.Checked=true;SelectPackage(workshop,EventArgs.Empty);};
        modes.Controls.Add(workshop);
        layout.Controls.Add(new Label{Text=GameWindow.WorkshopStatus,AutoSize=true});
        layout.Controls.Add(source);
        for (int i = 0; i < choices.Length; i++)
        {
            var option = new CheckBox {
                Text = Names[i] + (Categories[i] == "player" ? "（敏感，仅限本人可信设备）" : ""),
                BackColor = Color.White, AutoSize = true, Dock = DockStyle.Fill,
                Padding = new Padding(12, 3, 8, 3), Margin = new Padding(3, 1, 3, 1)
            };
            choices[i] = option;
            option.CheckedChanged += delegate { UpdateAction(); };
            layout.Controls.Add(option);
        }
        var note = new Label { Text = "迁移包未加密，请勿分享。包内不含浏览器数据、联机客人资料和 AI 收件箱。\r\n" +
            ReloadNotice, AutoSize = true, Dock = DockStyle.Top, ForeColor = Desk.Brown,
            Margin = new Padding(3, 12, 3, 9) };
        layout.Controls.Add(note);
        start.Anchor = AnchorStyles.Left;
        start.BackColor = Desk.Brown;
        start.ForeColor = Color.White;
        start.FlatAppearance.MouseOverBackColor = Color.FromArgb(148, 96, 45);
        layout.Controls.Add(start);
        status.AutoSize = true;
        status.UseMnemonic = false;
        status.Dock = DockStyle.Top;
        status.Margin = new Padding(3, 9, 3, 6);
        layout.Controls.Add(status);
        import.CheckedChanged += delegate { ResetPackage(); };
        browse.Click += SelectPackage;
        start.Click += Transfer;
        ResetPackage();
        if (owner.IsGuest)
        {
            modes.Enabled = false;
            source.ForeColor = Desk.Brown;
            source.Text = "客人模式无法迁移。请先在联机大厅切回单机。";
        }
    }

    void ResetPackage()
    {
        package = checkedPackage = workId = null;
        browse.Visible = import.Checked;
        source.Text = import.Checked ? "选择本人可信设备导出的 .nomadmove 文件，核对内容后再导入。" :
            "勾选要带到新电脑的内容，然后另存为新的 .nomadmove 文件。";
        status.Text = "";
        ApplyCategories(import.Checked ? new string[0] : Categories);
    }

    void ApplyCategories(string[] available)
    {
        for (int i = 0; i < choices.Length; i++)
        {
            bool allowed = !owner.IsGuest && available.Contains(Categories[i]);
            choices[i].Enabled = allowed;
            choices[i].Checked = allowed && !Migration.Desktop.Contains(Categories[i]) && Categories[i] != "player" && Categories[i]!="memos";
        }
        UpdateAction();
    }

    void UpdateAction()
    {
        int count = choices.Count(c => c.Checked);
        start.Enabled = !busy && !owner.IsGuest && count > 0 && (!import.Checked || package != null);
        start.Text = import.Checked ? "校验并预览…" : "导出迁移包…";
        start.BackColor = start.Enabled ? Desk.Brown : Color.FromArgb(230, 225, 214);
    }

    async void SelectPackage(object sender, EventArgs args)
    {
        if (busy || owner.IsGuest || !import.Checked) return;
        try
        {
            bool workshop=sender!=browse && !(sender is string);
            if(workshop && !Directory.Exists(GameWindow.WorkshopDir)){status.Text="暂无工坊自动备份。";return;}
            string file;
            string[] target=null;
            if(sender is string)file=(string)sender;
            else if(workshop){
                busy=true;Enabled=false;status.Text="正在读取工坊时间轴…";
                var window=(SettingsWindow)FindForm();
                var job=window.BeginJob(status.Text);
                string[][] index;
                try{index=await Task.Run(()=>IndexWorks(job));}
                finally{if(!window.IsDisposed)window.LockPage(false);}
                if(IsDisposed)return;
                if(index.Length==0){status.Text="暂无可用的在编草稿备份。";return;}
                status.Text="";target=PickWork(index);
                if(target==null)return;
                file=target[5];
            }else using (var dialog = new OpenFileDialog { InitialDirectory=workshop?GameWindow.WorkshopDir:"",Title = workshop?"选择备份日期，再预览作品":"选择本人的迁移包", Filter = PackageFilter,
                CheckFileExists = true, RestoreDirectory = true })
            {
                if (dialog.ShowDialog(this) != DialogResult.OK) return;
                file = dialog.FileName;
            }
            ResetPackage();
            busy = true;
            Enabled = false;
            source.Text = "正在核对迁移包…";
            var host=(SettingsWindow)FindForm();
            var scan=host.BeginJob("正在核对迁移包…");
            string[] available;
            try {available = await Task.Run(delegate {
                using(var lease=File.OpenRead(file)) {
                    checkedPackage=Identify(file,scan);return Migration.Available(file);
                }
            });} finally {if(!host.IsDisposed)host.LockPage(false);}
            if (IsDisposed) return;
            if (available == null || !Categories.Intersect(available).Any())
                throw new InvalidDataException("包内没有可导入的类别。");
            package = file;
            workId=target==null?null:target[4];
            source.Text = target==null?file:target[0]+" · "+target[1];
            ApplyCategories(available);
            status.Text = "已读取类别。下一步将校验所选资料并预览覆盖范围。";
        }
        catch (OperationCanceledException){if(!IsDisposed){ResetPackage();status.Text="已取消读取。";}}
        catch (Exception ex)
        {
            if (IsDisposed) return;
            ResetPackage();
            status.Text = "无法读取迁移包。" + ex.GetBaseException().Message;
        }
        finally
        {
            busy = false;
            if (!IsDisposed) { Enabled = true; UpdateAction(); }
        }
    }

    internal static bool ShowResult(IWin32Window parent,string details,string path,bool importing){
        using(var f=new Form{Text=importing?"导入完成 · 迁移报告":"导出完成 · 迁移报告",Size=new Size(760,480),StartPosition=FormStartPosition.CenterParent,Font=new Font("Microsoft YaHei UI",9)}){
            var bar=new FlowLayoutPanel{Dock=DockStyle.Bottom,AutoSize=true};
            var close=Desk.Button("完成",null);close.DialogResult=DialogResult.Cancel;
            bar.Controls.Add(close);f.CancelButton=close;
            bar.Controls.Add(Desk.Button("打开所在目录",delegate{
                try{System.Diagnostics.Process.Start("explorer.exe","/select,\""+Path.GetFullPath(path)+"\"");}
                catch{Notice.Show(f,"无法打开目录，请查看报告中的路径。");}
            }));
            if(importing){
                var preview=Desk.Button("选择迁移前备份…",null);preview.DialogResult=DialogResult.Retry;bar.Controls.Add(preview);
            }
            var intro=importing?"迁移前备份    "+path+"\r\n选择备份后仍须预览、确认。重新导入不会自动删除新增对局。":"导出位置    "+path;
            f.Controls.Add(new TextBox{ReadOnly=true,Dock=DockStyle.Fill,Multiline=true,ScrollBars=ScrollBars.Vertical,Text=intro+"\r\n\r\n"+details});
            f.Controls.Add(bar);
            Frontier.Window(f);
            return f.ShowDialog(parent)==DialogResult.Retry;
        }
    }
    string NewPackage()
    {
        using (var dialog = new SaveFileDialog {
            Title = "另存为新的迁移包", Filter = PackageFilter, DefaultExt = "nomadmove",
            FileName = "游城拓荒迁移-" + DateTime.Now.ToString("yyyyMMdd-HHmmss") + ".nomadmove",
            RestoreDirectory = true, AddExtension = true, OverwritePrompt = false })
        {
            while (dialog.ShowDialog(this) == DialogResult.OK)
            {
                var file = dialog.FileName;
                if (string.Equals(Path.GetExtension(file), ".nomadmove", StringComparison.OrdinalIgnoreCase)
                    && !File.Exists(file) && !Directory.Exists(file)) return file;
                Notice.Show(this, "请选择尚未使用的文件名，扩展名为 .nomadmove。", "另存迁移包",
                    MessageBoxButtons.OK, MessageBoxIcon.Information);
            }
            return null;
        }
    }

    async void Transfer(object sender, EventArgs args)
    {
        if (busy || owner.IsGuest || !start.Enabled) return;
        try
        {
            bool importing = import.Checked;
            var keys = Categories.Where((key, i) => choices[i].Checked).ToArray();
            string path = importing ? package : NewPackage();
            if (path == null) return;
            if (!importing && (owner.IsLan || keys.Contains("player")))
            {
                var names = string.Join("、", Names.Where((name, i) => choices[i].Checked));
                string prompt = importing
                    ? "将先自动备份，再覆盖本机的" + names + "。未勾选的类别将保留。"
                    : "将导出" + names + "。";
                prompt += "\n\n迁移包未加密，仅限本人可信设备使用。\n" + ReloadNotice + "\n\n确定继续吗？";
                if (Notice.Show(this, prompt, importing ? "确认导入并覆盖" : "确认导出",
                    MessageBoxButtons.OKCancel, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2)
                    != DialogResult.OK) return;
            }
            busy = true;
            Enabled = false;
            status.Text = importing ? "正在校验迁移内容…" : "正在导出…";
            var panel=(SettingsWindow)FindForm();
            panel.BeginJob("正在核对迁移文件和所选类别…");
            string result;
            try {
                using(var lease=importing?File.OpenRead(path):null) {
                    if(importing && await Task.Run(()=>Identify(path,panel.Job))!=checkedPackage)
                        throw new IOException("迁移文件已变化，请重新选择。");
                    result = await owner.TransferAsync(path, keys, importing,workId);
                }
            }
            finally { if(!panel.IsDisposed)panel.LockPage(false); }
            if (!IsDisposed){
                status.Text = result;
                if(owner.RestorePackage!=null){
                    string restore=owner.RestorePackage;owner.RestorePackage=null;
                    busy=false;Enabled=true;import.Checked=true;
                    BeginInvoke(new Action(()=>SelectPackage(restore,EventArgs.Empty)));
                }
            }
        }
        catch (Exception ex)
        {
            if (!IsDisposed) status.Text = "迁移未完成。" + ex.GetBaseException().Message;
        }
        finally
        {
            busy = false;
            if (!IsDisposed) { Enabled = true; UpdateAction(); }
        }
    }
}

internal sealed class CreatorPlan
{
    public string stamp {get;set;}
    public string[] originals {get;set;}
    public Work[] rows {get;set;}
    public sealed class Work {
        public string id {get;set;}
        public string name {get;set;}
        public string detail {get;set;}
        public string diff {get;set;}
        public string localName {get;set;}
        public string mode {get;set;}
        public double updated {get;set;}
        public double localUpdated {get;set;}
    }
    static bool Confirm(IWin32Window owner,string message,string[] names){
        using(var f=new Form{Text=message+"（"+names.Length+"）",Size=new Size(680,360),StartPosition=FormStartPosition.CenterParent}){
            var list=new ListBox{Dock=DockStyle.Fill,HorizontalScrollbar=true};list.Items.AddRange(names);
            var ok=Desk.Button("已核对，继续",null);ok.Dock=DockStyle.Bottom;ok.DialogResult=DialogResult.OK;
            var no=Desk.Button("取消",null);no.Dock=DockStyle.Bottom;no.DialogResult=DialogResult.Cancel;
            f.Controls.Add(list);f.Controls.Add(ok);f.Controls.Add(no);f.CancelButton=no;f.AcceptButton=no;
            Frontier.Window(f);
            return f.ShowDialog(owner)==DialogResult.OK;
        }
    }
    internal static string When(double ms) {
        if(ms<=0 || ms>253402214400000)return "—";
        return new DateTime(1970,1,1,0,0,0,DateTimeKind.Utc).AddMilliseconds(ms).ToLocalTime().ToString("yyyy-MM-dd HH:mm");
    }
    internal bool Choose(IWin32Window owner,Migration migration) {
        using(var form=new Form{Text="选择工坊作品",Font=new Font("Microsoft YaHei UI",9),
            StartPosition=FormStartPosition.CenterParent,Size=new Size(970,540),ShowInTaskbar=false}) {
            var table=new DataGridView{Dock=DockStyle.Fill,RowHeadersVisible=false,AllowUserToAddRows=false,
                AllowUserToDeleteRows=false,AllowUserToOrderColumns=false,AutoSizeColumnsMode=DataGridViewAutoSizeColumnsMode.Fill,
                BackgroundColor=Color.White,SelectionMode=DataGridViewSelectionMode.CellSelect,
                EditMode=DataGridViewEditMode.EditOnEnter,RowTemplate={Height=32},BorderStyle=BorderStyle.None};
            foreach(var title in new[]{"导入作品","修改时间","本机同 ID 作品","本机修改时间","状态"})
                table.Columns.Add(new DataGridViewTextBoxColumn{HeaderText=title,ReadOnly=true,SortMode=DataGridViewColumnSortMode.NotSortable});
            table.Columns.Add(new DataGridViewComboBoxColumn{HeaderText="导入方式",SortMode=DataGridViewColumnSortMode.NotSortable});
            table.Columns[4].FillWeight=200;table.Columns[4].DefaultCellStyle.WrapMode=DataGridViewTriState.True;table.RowTemplate.Height=52;
            foreach(var item in rows) {
                var row=table.Rows[table.Rows.Add(item.name,When(item.updated),item.localName,When(item.localUpdated),
                    item.mode=="add"?"新作品":item.mode=="blocked"?"历史占用":item.diff)];
                var cell=(DataGridViewComboBoxCell)row.Cells[5];
                cell.Items.Add("跳过");
                if(item.mode=="add")cell.Items.Add("新增");
                else {
                    cell.Items.Add("保留两份");
                    if(item.mode=="conflict")cell.Items.Add("覆盖");
                }
                cell.Value=cell.Items[item.mode=="same"?0:1];
                if(migration.TargetWork!=null&&migration.TargetWork!=item.id){cell.Value="跳过";row.ReadOnly=true;}
                row.Cells[0].ToolTipText="作品 ID  "+item.id;
            }
            table.CellDoubleClick+=(s,e)=>{
                if(e.RowIndex<0||e.ColumnIndex==5)return;
                var work=rows[e.RowIndex];
                using(var box=new Form{Text="本机 → 迁入 · "+work.name,Size=new Size(740,440),StartPosition=FormStartPosition.CenterParent}){
                    box.Controls.Add(new TextBox{Dock=DockStyle.Fill,Multiline=true,ReadOnly=true,ScrollBars=ScrollBars.Both,WordWrap=false,Text=work.diff+"\r\n"+work.detail});
                    Frontier.Window(box);
                    box.ShowDialog(form);
                }
            };
            var note=new Label{Dock=DockStyle.Top,Height=64,Padding=new Padding(8),Text=rows.Length==0?
                "迁移包中没有在编草稿。按作品合并将保留本机全部作品。":
                "双击作品查看详情。同名但 ID 不同的作品会分别保留。覆盖会替换同一作品及其历史。\n保留两份会生成副本，解除原发布和 AI 关联。本机其他作品、收藏与回收站保留。"};
            var bottom=new FlowLayoutPanel{Dock=DockStyle.Bottom,Height=50,FlowDirection=FlowDirection.RightToLeft};
            var ok=Desk.Button("按选择合并",null);ok.DialogResult=DialogResult.OK;
            var all=Desk.Button("整类替换…",null);all.DialogResult=DialogResult.Yes;all.Visible=migration.TargetWork==null;
            var cancel=Desk.Button("取消",null);cancel.DialogResult=DialogResult.Cancel;form.CancelButton=cancel;
            var visible=new CheckBox{Checked=true,AutoSize=true,Text="仅处理可见项（隐藏 0）"};
            bottom.Controls.AddRange(new Control[]{ok,cancel,all,visible});
            form.Controls.Add(table);form.Controls.Add(note);form.Controls.Add(bottom);
            var tools=new FlowLayoutPanel{Dock=DockStyle.Top,AutoSize=true};
            var filter=new TextBox{Width=160};
            tools.Controls.Add(new Label{Text="作品或差异",AutoSize=true});tools.Controls.Add(filter);
            filter.TextChanged+=delegate{
                table.EndEdit();table.CurrentCell=null;
                for(int i=0;i<rows.Length;i++){
                    var item=rows[i];
                    table.Rows[i].Visible=(migration.TargetWork==null||item.id==migration.TargetWork)&&(item.name+" "+item.localName+" "+item.id+" "+table.Rows[i].Cells[4].Value).IndexOf(filter.Text.Trim(),StringComparison.OrdinalIgnoreCase)>=0;
                }
                int hidden=table.Rows.Cast<DataGridViewRow>().Count(x=>!x.Visible);
                visible.Text="仅处理可见项（隐藏 "+hidden+"）";
                all.Enabled=hidden==0;
            };
            if(migration.TargetWork!=null){
                table.CurrentCell=null;visible.Enabled=false;
                foreach(DataGridViewRow r in table.Rows)r.Visible=!r.ReadOnly;
            }
            foreach(string action in new[]{"跳过","新增","保留两份","覆盖"}){
                var btn=Desk.Button("可见项"+action,null);
                btn.Click+=delegate{
                    table.EndEdit();table.CurrentCell=null;
                    foreach(DataGridViewRow r in table.Rows)if(r.Visible){
                        var c=(DataGridViewComboBoxCell)r.Cells[5];
                        if(c.Items.Contains(action) && rows[r.Index].mode!="same")c.Value=action;
                    }
                };
                tools.Controls.Add(btn);
            }
            var tally=new Label{AutoSize=true,Margin=new Padding(6,9,0,0)};
            bool batch=false;
            Action recount=delegate{
                if(batch||form.IsDisposed)return;
                var active=table.Rows.Cast<DataGridViewRow>().Where(r=>r.Visible||!visible.Checked);
                tally.Text="将处理 "+active.Count(r=>(string)r.Cells[5].Value!="跳过")+" / "+rows.Length;
            };
            table.CurrentCellDirtyStateChanged+=delegate{if(table.IsCurrentCellDirty)table.CommitEdit(DataGridViewDataErrorContexts.Commit);};
            table.CellValueChanged+=delegate{recount();};
            visible.CheckedChanged+=delegate{recount();};filter.TextChanged+=delegate{recount();};
            foreach(var op in new[]{"全选","反选","仅新增","仅冲突"}){
                var btn=Desk.Button(op,null);
                btn.Click+=delegate{
                    table.EndEdit();table.CurrentCell=null;batch=true;
                    foreach(DataGridViewRow r in table.Rows)if(r.Visible&&!r.ReadOnly){
                        var c=(DataGridViewComboBoxCell)r.Cells[5];
                        var mode=rows[r.Index].mode;
                        bool pick=op=="全选"||op=="反选"&&(string)c.Value=="跳过"||op=="仅新增"&&mode=="add"||op=="仅冲突"&&(mode=="blocked"||mode=="conflict");
                        c.Value=pick?c.Items[1]:"跳过";
                    }
                    batch=false;recount();
                };
                tools.Controls.Add(btn);
            }
            tools.Controls.Add(tally);recount();
            form.Controls.Add(tools);tools.BringToFront();table.BringToFront();
            Frontier.Window(form);
            var result=form.ShowDialog(owner);
            if(result==DialogResult.Yes) {
                if(!Confirm(owner,"整类替换会移除以下本机作品及原有历史、收藏、回收站",originals))return false;
                migration.Record("覆盖","工坊（整类，含历史、收藏和回收站）");
                foreach(var name in originals)migration.Record("移除原记录",name);
                foreach(var row in rows)migration.Record("迁入",row.name+" · "+row.id);
                migration.Preview.AppendLine("工坊    整类替换，包含历史、收藏和回收站。");
                return true;
            }
            if(result!=DialogResult.OK)return false;
            table.EndEdit();
            var actions=rows.Select((item,i)=>{
                string choice=visible.Checked&&!table.Rows[i].Visible?"跳过":(string)table.Rows[i].Cells[5].Value;
                return new { id=item.id, action=choice=="覆盖"?"replace":choice=="保留两份"?"copy":choice=="新增"?"add":"skip" };
            }).ToArray();
            var overwrite=rows.Where((r,i)=>actions[i].action=="replace").Select(x=>x.localName+" · "+x.id+" → "+x.name).ToArray();
            if(overwrite.Length>0&&!Confirm(owner,"将覆盖以下本机作品及历史",overwrite))return false;
            for(int i=0;i<rows.Length;i++){
                var action=actions[i].action;
                migration.Record(action=="replace"?"覆盖":action=="add"?"新增":action=="copy"?"保留两份":"跳过",rows[i].name+" · "+rows[i].id);
            }
            migration.CreatorChoices=new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(new {stamp=stamp,actions=actions});
            migration.Preview.AppendLine("工坊    新增 "+actions.Count(a=>a.action=="add")+" 份，保留两份 "+actions.Count(a=>a.action=="copy")+
                " 项，覆盖 "+actions.Count(a=>a.action=="replace")+" 项，跳过 "+actions.Count(a=>a.action=="skip")+" 项。");
            return true;
        }
    }
}

internal static class RoomPicker {
    internal static string[] Choose(IWin32Window owner,string[][] rows,bool player){
        var data=rows.Select(d=>new[]{d[0]}.Concat(d).Concat(new[]{d[2]=="—"?"始终保留":d[1]=="—"?"新增":"覆盖"}).ToArray()).ToArray();
        return ItemPicker.Choose(owner,"选择要迁移的对局",data,r=>r[2]=="—",true,
            "覆盖会替换席位记录并清除待处理的认领。"+(player?"下一步核对身份，其他房间身份保留。":"保留本机身份，可能需要重新认领。"));
    }
}

internal static class ItemPicker {
    internal static string[] Choose(IWin32Window owner,string title,string[][] rows,Func<string[],bool> yes,bool classify=false,string warning=null){
        bool rooms=warning!=null;
        using(var f=new Form{Text=title,Size=new Size(900,500),StartPosition=FormStartPosition.CenterParent,Font=new Font("Microsoft YaHei UI",9)}){
            var list=new ListView{Dock=DockStyle.Fill,CheckBoxes=true,FullRowSelect=true,View=View.Details};
            if(rooms)foreach(var t in new[]{"房间","本机","迁入","对比","席位数","勾选后"})list.Columns.Add(t,t=="对比"?214:120);
            else {list.Columns.Add("勾选要处理的项目",450);list.Columns.Add("说明",340);}
            var bar=new FlowLayoutPanel{Dock=DockStyle.Top,AutoSize=true};
            var q=new TextBox{Width=175,AccessibleName="筛选"};
            bar.Controls.AddRange(new Control[]{new Label{Text="筛选",AutoSize=true},q});
            var chosen=new HashSet<string[]>(rows.Where(yes));
            var count=new Label{Dock=DockStyle.Bottom,Height=32,TextAlign=ContentAlignment.MiddleLeft};
            Func<string[],bool> allowed=r=>!rooms||r[3]!="—";
            Func<string[],bool> fresh=r=>rooms?r[2]=="—":r[2].StartsWith("新增");
            bool drawing=false;
            int shown=0;
            Action update=delegate{count.Text="显示 "+list.Items.Count+" / "+rows.Length+"    已选 "+chosen.Count+"（含隐藏 "+(chosen.Count-shown)+"）    批量操作只改变当前列表，确认会包含隐藏勾选项。";};
            Action redraw=delegate{
                drawing=true;list.BeginUpdate();list.Items.Clear();shown=0;
                foreach(var row in rows){
                    if(string.Join(" ",row).IndexOf(q.Text.Trim(),StringComparison.OrdinalIgnoreCase)<0)continue;
                    if(chosen.Contains(row))shown++;
                    list.Items.Add(new ListViewItem(row.Skip(1).ToArray()){Tag=row,Checked=chosen.Contains(row),ForeColor=allowed(row)?Color.Black:Color.Gray});
                }
                list.EndUpdate();drawing=false;update();
            };
            list.ItemCheck+=(s,e)=>{
                if(drawing)return;
                var row=(string[])list.Items[e.Index].Tag;
                if(!allowed(row)){e.NewValue=CheckState.Unchecked;return;}
                if(e.NewValue==CheckState.Checked){if(chosen.Add(row))shown++;}
                else if(chosen.Remove(row))shown--;
                update();
            };
            q.TextChanged+=delegate{redraw();};
            foreach(var op in new[]{"全选","反选","清空","仅新增","仅冲突"}){
                if(!classify&&op.StartsWith("仅"))continue;
                var btn=Desk.Button(op,null);
                btn.Click+=delegate{
                    foreach(ListViewItem item in list.Items){
                        var r=(string[])item.Tag;
                        if(!allowed(r))continue;
                        bool pick=op=="全选"||op=="反选"&&!chosen.Contains(r)||op=="仅新增"&&fresh(r)||op=="仅冲突"&&!fresh(r)&&(rooms?r[4]!="进度相同":!r[2].StartsWith("相同"));
                        if(pick)chosen.Add(r);else chosen.Remove(r);
                    }
                    redraw();
                };
                bar.Controls.Add(btn);
            }
            var ok=Desk.Button("确认选择",null);ok.Dock=DockStyle.Bottom;
            ok.Click+=delegate{
                if(chosen.Count>shown && Notice.Show(f,"还包含 "+(chosen.Count-shown)+" 个隐藏勾选项，继续吗？",title,MessageBoxButtons.OKCancel,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)!=DialogResult.OK)return;
                f.DialogResult=DialogResult.OK;
            };
            f.Controls.Add(list);f.Controls.Add(bar);f.Controls.Add(count);f.Controls.Add(ok);
            if(rooms)f.Controls.Add(new Label{Dock=DockStyle.Top,Height=32,Text=warning});
            redraw();
            Frontier.Window(f);
            return f.ShowDialog(owner)==DialogResult.OK?rows.Where(chosen.Contains).Select(r=>r[0]).ToArray():null;
        }
    }
    internal static string IdentityTitle(string key){return key=="nomad:nickname"?"昵称":key=="nomad:practice:1"?"练习记录":"席位 "+key.Substring(11);}
    internal static string[] Identities(IWin32Window owner,string[][] rows,string[] chosen){
        return Choose(owner,"选择身份 · 勾选冲突项将覆盖，未选保留",rows.Where(r=>!r[0].StartsWith("nomad:seat:")||chosen==null||chosen.Contains(r[0].Substring(11)))
            .Select(r=>new[]{r[0],IdentityTitle(r[0]),r[1]}).ToArray(),
            r=>r[1].StartsWith("席位") && r[2]=="新增",true);
    }
}
