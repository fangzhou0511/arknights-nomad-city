using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

internal sealed class SavesPage : UserControl
{
    readonly GameWindow owner;
    internal readonly TabControl tabs=new ArchiveTabs{Dock=DockStyle.Fill,Padding=new Point(16,6)};
    readonly ListView rooms = Grid("房间号", "进度", "席位", "最后保存", "本机备注","续局状态");
    readonly ListView backups = Grid("类型", "备份时间", "大小", "名称与备注","文件名","健康");
    readonly ComboBox category=new DeskSelect{Width=96,DropDownStyle=ComboBoxStyle.DropDownList,AccessibleName="备份分类"};
    readonly ComboBox ordering=new DeskSelect{Width=128,DropDownStyle=ComboBoxStyle.DropDownList,AccessibleName="备份排序"};
    readonly TextBox findBackup=new TextBox{Width=160,AccessibleName="搜索备份"};
    readonly Button preserve=Desk.Button("长期保留",delegate{});
    readonly Button editBackup=Desk.Button("编辑说明",delegate{});
    static string DescriptionPath(string path){
        if(path==null || !System.Text.RegularExpressions.Regex.IsMatch(Path.GetFileName(path),@"\A手动-\d{8}-\d{6}-\d{3}\.zip\z") ||
            Path.GetDirectoryName(path)!=Path.GetDirectoryName(RoomBackup.NewName("手动")))return null;
        return Path.Combine(Program.Profile,"备份说明",Path.GetFileName(path)+".txt");
    }
    static string[] Description(FileInfo file){
        try{
            string path=DescriptionPath(file.FullName);
            if(path!=null && File.Exists(path) && new FileInfo(path).Length<2048){
                var data=File.ReadAllLines(path);
                if(data.Length==3 && data[0]==file.Length+"-"+file.LastWriteTimeUtc.Ticks)return data.Skip(1).ToArray();
            }
        }catch(IOException){}catch(UnauthorizedAccessException){}
        return new[]{"",""};
    }
    internal static void Describe(FileInfo file,string[] fields){
        string path=DescriptionPath(file.FullName);
        if(path==null)throw new IOException("请选中本机手动备份。");
        Directory.CreateDirectory(Path.GetDirectoryName(path));
        string temp=path+"."+Guid.NewGuid().ToString("N");
        try{
            File.WriteAllLines(temp,new[]{file.Length+"-"+file.LastWriteTimeUtc.Ticks,fields[0],fields[1]});
            if(File.Exists(path))File.Replace(temp,path,null);else File.Move(temp,path);
        }finally{if(File.Exists(temp))File.Delete(temp);}
    }
    string[] PromptBackup(string[] fields){
        using(var dlg=new Form{Font=Font,BackColor=Frontier.Paper,Text="手动备份 · 说明仅存本机",ClientSize=new Size(446,181),FormBorderStyle=FormBorderStyle.FixedDialog,
            MinimizeBox=false,MaximizeBox=false,StartPosition=FormStartPosition.CenterParent,AutoScaleMode=AutoScaleMode.None}){
            var name=new SuggestBox("backup"){Left=88,Top=16,Width=338,MaxLength=36,Text=fields[0],AccessibleName="名称"};
            var note=new SuggestBox("description"){Left=88,Top=61,Width=338,MaxLength=140,Text=fields[1],AccessibleName="备注"};
            var ok=Desk.Button("保存",()=>dlg.DialogResult=DialogResult.OK);
            var cancel=Desk.Button("取消",()=>dlg.DialogResult=DialogResult.Cancel);
            Frontier.ActionStyle(ok,true);ok.Location=new Point(180,119);cancel.Location=new Point(305,119);
            dlg.Controls.AddRange(new Control[]{new Label{Text="名称",Left=20,Top=20,AutoSize=true},
                new Label{Text="备注",Left=20,Top=65,AutoSize=true},name,note,ok,cancel,new Label{AutoSize=true,Left=16,Top=128,Text="均可留空"}});
            dlg.AcceptButton=ok;dlg.CancelButton=cancel;
            float scale=(float)owner.ScaleRatio;dlg.Scale(new SizeF(scale,scale));
            Frontier.Skin(dlg);
            return dlg.ShowDialog(this)==DialogResult.OK?new[]{name.Text.Trim(),note.Text.Trim()}:null;
        }
    }
    readonly Label roomTitle = Caption("本机对局"), backupTitle = Caption("存档备份");
    readonly Label status = Caption("");
    readonly FlowLayoutPanel actions = new FlowLayoutPanel {
        Dock = DockStyle.Fill, AutoSize = true, Margin = Padding.Empty
    };
    readonly Button export, restore;
    readonly ComboBox retention=new DeskSelect{DropDownStyle=ComboBoxStyle.DropDownList,Width=84,AccessibleName="每日保留"};
    readonly Button estimate=Desk.Button("空间统计",null);
    string usage;
    static string Units(long bytes){
        return bytes>=1073741824L?(bytes/1073741824d).ToString("0.##")+" GB":
            bytes>=1048576?(bytes/1048576d).ToString("0.##")+" MB":Math.Ceiling(bytes/1024d)+" KB";
    }
    internal static string SpaceGroup(FileInfo file){
        if(Kind(file)=="异常退出"||RoomBackup.Health(file)=="损坏")return "异常";
        if(RoomBackup.Protected(file))return "长期保留";
        return Kind(file);
    }
    FileInfo[] inventory=new FileInfo[0];
    void Estimate(){
        var sample=inventory.Where(f=>f.Name.StartsWith("auto-") && !RoomBackup.Unhealthy(f.FullName)).Take(7).ToArray();
        long total=inventory.Sum(f=>f.Length);
        var groups=inventory.ToLookup(SpaceGroup);
        long mean=sample.Length==0?0:(long)sample.Average(f=>(double)f.Length);
        string free="未能获取可用空间";bool low=false;
        try{
            long left=new DriveInfo(Path.GetPathRoot(Program.Root)).AvailableFreeSpace;
            low=left<Math.Max(512L*1024*1024,Math.Max(mean,RoomBackup.LiveSize())*2);
            free="所在盘可用 "+Units(left)+(low?"　空间偏低，请先腾出空间。":"");
        }catch(IOException){}catch(UnauthorizedAccessException){}catch(ArgumentException){}
        estimate.Text=(low?"空间偏低 · ":"占用 ")+Units(total)+" ▸";
        estimate.ForeColor=low?Color.Firebrick:ForeColor;
        usage="全部备份  "+Units(total)+"　"+inventory.Length+" 份\n"+
            String.Join("\n",new[]{"自动","长期保留","手动","异常","退出","恢复前","历史"}
                .Select(g=>g+"　"+groups[g].Count()+" 份　"+Units(groups[g].Sum(f=>f.Length))))+
            "\n\n"+free+"\n"+(mean==0?"暂无每日样本":"每日轮换预计 "+Units(mean*RoomBackup.Keep)+"（按最近最多 7 份估算）")+
            "\n按备份文件大小统计，异常优先归类，长期保留单列，未检测文件按来源计入。";
    }
    bool busy;

    readonly TextBox search=new TextBox { Width=130, AccessibleName="搜索房间号或备注" };
    readonly ComboBox filter=new DeskSelect { DropDownStyle=ComboBoxStyle.DropDownList,Width=112,AccessibleName="进度筛选" };
    readonly TextBox player=new SuggestBox("player"){Width=130,AccessibleName="玩家名称"};
    readonly ComboBox period=new DeskSelect{DropDownStyle=ComboBoxStyle.DropDownList,Width=104,AccessibleName="最近更新时间"};
    internal static bool Matches(RoomBackup.Row row,string player,int period,DateTime now){
        if(player.Length>0 && !(row.players??new string[0]).Any(n=>n.IndexOf(player,StringComparison.OrdinalIgnoreCase)>=0))return false;
        if(period<=0)return true;
        DateTime time;
        if(!DateTime.TryParse(row.updated,CultureInfo.InvariantCulture,DateTimeStyles.RoundtripKind,out time))return false;
        time=time.ToLocalTime();
        return time<=now && time>=(period==1?now.Date:now.AddDays(period==2?-7:-30));
    }
    RoomBackup.Row[] cached=new RoomBackup.Row[0];
    readonly Dictionary<string,string> notesCache=new Dictionary<string,string>();
    readonly Timer debounce=new Timer{Interval=180};
    int orderBy=3;bool descending=true;
    string Note(RoomBackup.Row r){string s;return notesCache.TryGetValue(r.MemoKey,out s)?s:"";}
    string CurrentId {get{return rooms.SelectedItems.Count==1?rooms.SelectedItems[0].Text:null;}}
    static string MemoPath(string id) {
        if(!System.Text.RegularExpressions.Regex.IsMatch(id,@"\A[A-Z0-9]{6}(?:-[0-9a-f]{24})?\z")) throw new InvalidDataException("房间号无效。");
        return Path.Combine(Program.Profile,"房间备注",id+".txt");
    }
    static string Memo(string id) {
        try {string f=MemoPath(id);return File.Exists(f)&&new FileInfo(f).Length<512?File.ReadAllText(f):"";}catch(Exception){return "";}
    }
    internal static Dictionary<string,string> Notes(string data=null,bool restore=false){
        var dir=Path.Combine(Program.Profile,"房间备注");
        if(Directory.Exists(dir)&&(File.GetAttributes(dir)&FileAttributes.ReparsePoint)!=0)throw new IOException("备注路径异常。");
        var result=data==null?new Dictionary<string,string>():new JavaScriptSerializer().Deserialize<Dictionary<string,string>>(data);
        if(result==null)throw new IOException("房间备注格式异常。");
        if(!restore && data!=null)result=result.Where(p=>p.Value!=null).ToDictionary(p=>p.Key,p=>p.Value);
        if(data==null && Directory.Exists(dir))
            foreach(string f in Directory.GetFiles(dir,"*.txt")){
                var key=Path.GetFileNameWithoutExtension(f);
                if(!System.Text.RegularExpressions.Regex.IsMatch(key,@"\A[A-Z0-9]{6}-[0-9a-f]{24}\z"))continue;
                if((File.GetAttributes(f)&FileAttributes.ReparsePoint)!=0||new FileInfo(f).Length>512)throw new IOException("备注文件异常。");
                result.Add(key,File.ReadAllText(f));
            }
        foreach(var p in result){
            if(p.Key.Length!=31||p.Value==null&&!restore||p.Value!=null&&(p.Value.Length>40||p.Value.Any(char.IsControl)))throw new IOException("房间备注格式异常。");
            string path=MemoPath(p.Key);
            if(File.Exists(path)&&(File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0)throw new IOException("备注路径异常。");
        }
        return result;
    }
    internal static void WriteNotes(Dictionary<string,string> notes){
        foreach(var p in notes){
            string file=MemoPath(p.Key);
            Directory.CreateDirectory(Path.GetDirectoryName(file));
            if(p.Value==null)File.Delete(file);else File.WriteAllText(file,p.Value);
        }
    }
    HashSet<string> seats;
    internal static string ResumeState(RoomBackup.Row row,HashSet<string> valid){
        if(row.progress=="已结束")return "已结束";
        if(row.progress=="待开局"||row.phase=="lobby")return "待开局";
        if(valid==null||String.IsNullOrEmpty(row.created)||String.IsNullOrEmpty(row.phase))return "待核验";
        return valid.Contains(row.MemoKey)?"可继续":"缺少本人席位";
    }
    readonly Label roomBadge=new Label{Dock=DockStyle.Left,Width=108,AutoEllipsis=true,UseMnemonic=false,
        TextAlign=ContentAlignment.MiddleCenter,BackColor=Frontier.Ink,ForeColor=Frontier.Gold,AccessibleName="续局摘要"};
    readonly Panel detailStrip=new Panel{Dock=DockStyle.Bottom,Visible=false,BackColor=Frontier.White,
        Padding=new Padding(0,4,0,2)};
    readonly TextBox details=new TextBox{ReadOnly=true,Multiline=true,ScrollBars=ScrollBars.Vertical,
        Dock=DockStyle.Fill,BackColor=Frontier.White,ForeColor=Frontier.Ink,BorderStyle=BorderStyle.None,
        AccessibleName="存档详情"};
    void Details(){
        var id=CurrentId;
        var r=id==null?null:cached.FirstOrDefault(x=>x.id==id);
        detailStrip.Visible=r!=null;
        if(r==null){details.Clear();return;}
        Func<string[],string> join=a=>a==null||a.Length==0?"—":String.Join("、",a);
        DateTime at;var stamp=DateTime.TryParse(r.updated,CultureInfo.InvariantCulture,DateTimeStyles.RoundtripKind,out at)?at.ToLocalTime().ToString("yyyy-MM-dd HH:mm:ss"):"未知";
        roomBadge.Text=ResumeState(r,seats)+"\r\n"+r.progress;
        details.Text="  "+id+"    "+r.progress+"    "+ResumeState(r,seats)+"    保存于 "+stamp+
            "\r\n  玩家   "+join(r.players)+"    企业家   "+join(r.roles)+
            "\r\n  模组标识   "+join(r.mods)+"    备注   "+Note(r);
    }
    void FilterRooms()
    {
        string selected=CurrentId==null?null:rooms.SelectedItems[0].Tag as string;
        string top=rooms.Items.Count==0||rooms.TopItem==null?null:rooms.TopItem.Text;
        Func<RoomBackup.Row,object> order=r=>{
            switch(orderBy){
                case 0:return r.id;
                case 1:return r.progress=="已结束"?int.MaxValue:r.round??-1;
                case 2:return r.seats;
                case 4:return Note(r);
                case 5:return ResumeState(r,seats);
                default:DateTime time;return DateTime.TryParse(r.updated,CultureInfo.InvariantCulture,DateTimeStyles.RoundtripKind,out time)?time.ToUniversalTime():DateTime.MinValue;
            }
        };
        var sorted=descending?cached.OrderByDescending(order):cached.OrderBy(order);
        ListViewItem anchor=null;
        rooms.BeginUpdate();
        try {
            rooms.Items.Clear();
            var now=DateTime.Now;
            foreach (var row in sorted) {
                if(!Matches(row,player.Text.Trim(),period.SelectedIndex,now))continue;
                string memo=Note(row);
                if((row.id+" "+memo).IndexOf(search.Text.Trim(),StringComparison.OrdinalIgnoreCase)<0)continue;
                int kind=row.progress=="待开局"?1:row.progress=="已结束"?3:2;
                string state=ResumeState(row,seats);
                if(filter.SelectedIndex==4 ? state!="可继续" : filter.SelectedIndex>0 && kind!=filter.SelectedIndex)continue;
                DateTime time;
                string updated=DateTime.TryParse(row.updated,CultureInfo.InvariantCulture,DateTimeStyles.RoundtripKind,out time)?
                    time.ToLocalTime().ToString("yyyy-MM-dd HH:mm"):"未知";
                var item=rooms.Items.Add(new ListViewItem(new[]{row.id,row.progress,row.seats.ToString(),updated,memo,state}){ToolTipText=String.Join("、",row.players??new string[0])+"  "+memo});
                item.Tag=row.MemoKey;
                if(row.MemoKey==selected)item.Selected=true;
                if(row.id==top)anchor=item;
            }
            roomTitle.Text="本机对局  "+rooms.Items.Count+" / "+cached.Length;
        } finally { rooms.EndUpdate(); }
        if(anchor!=null)rooms.TopItem=anchor;Details();
    }
    void EditMemo()
    {
        string id=CurrentId;
        if(id==null){status.Text="请先选中上方的房间。";return;}
        var key=cached.First(x=>x.id==id).MemoKey;
        if(key.EndsWith("-")){status.Text="缺少创建时间，无法安全关联备注。";return;}
        if(EditRoomNote(this,key)){
            notesCache[key]=Memo(key);FilterRooms();status.Text="备注已保存，可在换机时单独勾选迁移。";
        }
    }
    internal static bool EditRoomNote(Control parent,string key){
        string id=key.Substring(0,6);
        var text=Memo(key);
        if(!File.Exists(MemoPath(key)) && Memo(id)!="" && Notice.Show(parent,"旧备注只有房间号，确认属于当前对局并带入吗？\n"+Memo(id),"核对旧备注",MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)==DialogResult.Yes)text=Memo(id);
        using(var dlg=new Form{BackColor=Frontier.Paper,Text="房间备注 · "+id,StartPosition=FormStartPosition.CenterParent,
            ClientSize=new Size(390,100),Font=parent.Font,MinimizeBox=false,MaximizeBox=false,ShowInTaskbar=false}) {
            var input=new SuggestBox("memo"){Text=text,MaxLength=40,Dock=DockStyle.Top};
            var ok=Desk.Button("保存",null);Frontier.ActionStyle(ok,true);
            var cancel=Desk.Button("取消",null);cancel.DialogResult=DialogResult.Cancel;
            var row=new FlowLayoutPanel{Dock=DockStyle.Bottom,Height=50};
            row.Controls.AddRange(new Control[]{ok,cancel});dlg.Controls.Add(row);dlg.Controls.Add(input);
            dlg.AcceptButton=ok;dlg.CancelButton=cancel;
            Frontier.Skin(dlg);
            bool writing=false;
            dlg.FormClosing+=delegate(object sender,FormClosingEventArgs e){if(writing)e.Cancel=true;};
            ok.Click+=async delegate{
                if(writing)return;
                var value=input.Text.Trim();
                writing=true;input.Enabled=cancel.Enabled=ok.Enabled=false;ok.Text="核验中…";
                try {
                    await Task.Run(delegate{
                        if(!RoomBackup.Rooms("list").Any(r=>r.MemoKey==key))
                            throw new IOException("原对局已变化，请刷新后重试。");
                        WriteNotes(Notes(new JavaScriptSerializer().Serialize(new Dictionary<string,string>{{key,value}})));
                    });
                    InputHistory.Change("memo",value);writing=false;dlg.DialogResult=DialogResult.OK;
                }catch(Exception ex){
                    writing=false;input.Enabled=cancel.Enabled=ok.Enabled=true;ok.Text="保存";
                    Notice.Show(dlg,"备注保存失败。"+ex.GetBaseException().Message+"\n输入已保留，可重新保存。");
                    input.Focus();input.SelectionStart=input.TextLength;
                }
            };
            return dlg.ShowDialog(parent)==DialogResult.OK;
        }
    }
    async Task<string> ContinueRoom()
    {
        var row=cached.FirstOrDefault(r=>r.id==CurrentId);
        if(row==null)return "请先选择本机对局。";
        if(row.progress=="已结束"||row.progress=="待开局")return "只能继续进行中的对局。";
        var panel=FindForm() as SettingsWindow;
        if(panel==null)return "请从客户端设置中继续对局。";
        panel.LockPage(true);
        bool ok;
        try{ok=await owner.ResumeLocal(row.MemoKey);}
        finally{if(!panel.IsDisposed)panel.LockPage(false);}
        if(ok&&!panel.IsDisposed)panel.Close();
        return ok?"正在进入对局…":"未进入，请确认对局仍在进行、本人席位有效并已同意离开当前页面。";
    }
    async Task<string> ExportRoom()
    {
        string id=CurrentId;
        if(id==null)return "请先选中上方的房间。";
        string expected=rooms.SelectedItems[0].Tag as string;
        using(var picker=new SaveFileDialog{Title="导出单房间 · 不含席位身份",Filter="单房间包|*.nomadroom",DefaultExt="nomadroom",
            FileName="游城拓荒-"+id+"-"+DateTime.Now.ToString("yyyyMMdd-HHmmss")+".nomadroom",RestoreDirectory=true}) {
            if(picker.ShowDialog(this)!=DialogResult.OK)return "";
            string path=picker.FileName;
            var panel=(SettingsWindow)FindForm();
            var job=panel.BeginJob("正在提取单房间快照…");
            try{await owner.TrackExport(path,()=>Task.Run(()=>RoomBackup.ExportSingle(id,path,expected,job)));}
            finally{if(!panel.IsDisposed)panel.LockPage(false);}
            return "已导出房间 "+id+"，请妥善保管。";
        }
    }

    internal SavesPage(GameWindow owner)
    {
        this.owner = owner;
        Dock = DockStyle.Fill;
        AutoScaleMode = AutoScaleMode.None;
        BackColor = Frontier.Paper;
        ForeColor = Color.FromArgb(45, 43, 40);
        var layout = new TableLayoutPanel { Dock=DockStyle.Fill,ColumnCount=1,RowCount=3 };
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        layout.RowStyles.Add(new RowStyle(SizeType.Percent,100));
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));

        var local=new TabPage("本机对局"){BackColor=BackColor,Padding=new Padding(6)};
        var saved=new TabPage("备份与恢复"){BackColor=BackColor,Padding=new Padding(6)};
        tabs.TabPages.AddRange(new[]{local,saved});
        layout.Controls.Add(actions,0,0);layout.Controls.Add(tabs,0,1);layout.Controls.Add(status,0,2);
        filter.Items.AddRange(new object[]{"全部进度","待开局","进行中","已结束","只看可继续"});
        filter.SelectedIndex=0;
        var roomActions=new FlowLayoutPanel{AutoSize=true,Dock=DockStyle.Fill,Margin=Padding.Empty};
        var one=Desk.Button("导出一间",delegate{Run(ExportRoom,false);});
        var memo=Desk.Button("备注",EditMemo);
        one.MinimumSize=memo.MinimumSize=new Size(48,30);
        one.AutoSizeMode=memo.AutoSizeMode=AutoSizeMode.GrowAndShrink;
        search.TextChanged+=delegate{debounce.Stop();debounce.Start();};
        debounce.Tick+=delegate{debounce.Stop();FilterRooms();};
        Disposed+=delegate{debounce.Dispose();};
        rooms.ColumnClick+=(s,e)=>{
            descending=orderBy==e.Column?!descending:e.Column==3;
            orderBy=e.Column;FilterRooms();
            for(int i=0;i<rooms.Columns.Count;i++)rooms.Columns[i].Text=rooms.Columns[i].Text.TrimEnd('▲','▼')+(i==orderBy?(descending?"▼":"▲"):"");
        };
        filter.SelectedIndexChanged+=delegate{FilterRooms();};
        roomActions.Controls.AddRange(new Control[]{roomTitle,Caption("搜索"),search,filter,Caption("玩家"),player});
        period.Items.AddRange(new object[]{"全部时间","今天","最近 7 天","最近 30 天"});
        period.SelectedIndex=0;
        period.SelectedIndexChanged+=delegate{FilterRooms();};
        player.Leave+=delegate{if(player.Modified){InputHistory.Change("player",player.Text.Trim());player.Modified=false;}};
        player.TextChanged+=delegate{debounce.Stop();debounce.Start();};
        roomActions.SetFlowBreak(player,true);
        roomActions.Controls.AddRange(new Control[]{Caption("更新"),period,Desk.Button("清除筛选",delegate{
            search.Clear();player.Clear();period.SelectedIndex=filter.SelectedIndex=0;debounce.Stop();FilterRooms();
        })});
        var resume=Desk.Button("继续此局",delegate{Run(ContinueRoom,false);});
        Frontier.ActionStyle(resume,true);
        roomActions.Controls.AddRange(new Control[]{memo,one,resume});
        roomActions.Enabled=!owner.IsGuest;
        roomActions.Dock=DockStyle.Top;
        detailStrip.Height=Font.Height*3+13;
        details.FontChanged+=delegate{detailStrip.Height=details.Font.Height*3+13;};
        detailStrip.Controls.Add(details);
        detailStrip.Controls.Add(roomBadge);
        detailStrip.Paint+=(s,e)=>{using(var p=new Pen(Frontier.Gold))e.Graphics.DrawLine(p,0,0,detailStrip.Width,0);};
        rooms.SelectedIndexChanged+=delegate{Details();};
        local.Controls.Add(rooms);local.Controls.Add(detailStrip);local.Controls.Add(roomActions);
        var options=new FlowLayoutPanel{AutoSize=true,Dock=DockStyle.Top,Margin=Padding.Empty};
        retention.Items.AddRange(new object[]{"7 份","14 份","30 份"});
        retention.SelectedIndex=GameWindow.ReadChoice("daily-keep",3);
        retention.SelectionChangeCommitted+=delegate{
            int old=GameWindow.ReadChoice("daily-keep",3),next=retention.SelectedIndex;
            if(next<old && Notice.Show(this,"下次自动维护时，仅保留最近 "+retention.Text+"有效每日备份。长期保留、手动、异常和退出快照不受影响。继续吗？","缩短保留范围",MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)!=DialogResult.Yes){
                retention.SelectedIndex=old;return;
            }
            if(!GameWindow.SaveChoice("daily-keep",next.ToString())){
                retention.SelectedIndex=old;status.Text="未能保存保留设置。";return;
            }
            Estimate();status.Text=RoomBackup.DailyStatus="下次自动维护保留 "+retention.Text+"有效每日备份，长期保留和异常文件另留。";
        };
        estimate.AccessibleName="空间统计";
        estimate.Click+=delegate{Notice.Show(this,usage,"备份空间统计");};
        options.Controls.AddRange(new Control[]{backupTitle,Caption("每日保留"),retention,estimate,preserve});
        backups.MultiSelect=true;Disposed+=delegate{if(filtering!=null)filtering.Cancel();};
        preserve.Click+=delegate{
            var files=Chosen();
            if(files.Length==0||files.Any(f=>!RoomBackup.IsDaily(f.FullName)))return;
            bool keep=!files.All(RoomBackup.Protected);
            Run(()=>Batch(files,keep?"长期保留":"取消保留",file=>Task.Run(()=>{
                if(!SameBackup(file,new FileInfo(file.FullName)))throw new IOException("原件已变化，请刷新");
                if(keep!=RoomBackup.Protected(file))RoomBackup.Protect(file,keep);
            })),true);
        };
        options.SetFlowBreak(preserve,true);
        options.Controls.AddRange(new Control[]{Caption("搜索备份"),findBackup,category,ordering,editBackup});
        category.Items.AddRange(new object[]{"全部类型","手动","自动","退出","恢复前","需检查","历史","已保留"});
        ordering.Items.AddRange(new object[]{"时间从新到旧","时间从旧到新","大小从大到小","大小从小到大"});
        category.SelectedIndex=ordering.SelectedIndex=0;
        category.SelectedIndexChanged+=delegate{RenderBackups();};
        ordering.SelectedIndexChanged+=delegate{RenderBackups();};
        findBackup.TextChanged+=delegate{RenderBackups();};
        editBackup.Click+=delegate{
            if(Selected==null)return;
            var file=(FileInfo)backups.SelectedItems[0].Tag;
            var fields=PromptBackup(Description(file));
            if(fields!=null)Run(delegate{
                if(!SameBackup(file,new FileInfo(file.FullName)))throw new IOException("备份已改变，请重新选择。");
                Describe(file,fields);InputHistory.Backup(fields);return Task.FromResult("已保存本机说明，备份文件未改动。");
            },true);
        };
        var pick=new FlowLayoutPanel{AutoSize=true,Dock=DockStyle.Bottom,BackColor=Frontier.Ink};
        foreach(var b in new[]{Desk.Button("全选",()=>SelectBatch(false)),Desk.Button("反选",()=>SelectBatch(true))}){
            b.AutoSizeMode=AutoSizeMode.GrowAndShrink;b.MinimumSize=new Size(60,28);b.Padding=new Padding(5,0,5,0);
            b.Margin=new Padding(1);b.FlatAppearance.BorderSize=0;
            b.BackColor=Frontier.Ink;b.ForeColor=Frontier.White;
            b.FlatAppearance.MouseOverBackColor=Frontier.Hover;
            b.FlatAppearance.MouseDownBackColor=Frontier.Red;
            pick.Controls.Add(b);
        }
        volume.ForeColor=Frontier.Gold;volume.Margin=new Padding(14,6,0,0);
        pick.Controls.Add(volume);
        saved.Controls.Add(backups);saved.Controls.Add(options);saved.Controls.Add(pick);
        actions.EnabledChanged+=delegate{pick.Enabled=actions.Enabled;};
        actions.EnabledChanged+=delegate{options.Enabled=actions.Enabled;};
        Controls.Add(layout);
        AddAction("立即备份", delegate { Run(() => Save(false, null), true); }, true);
        AddAction("导出整库", delegate { Run(() => Save(true, null), false); });
        AddAction("时间轴",delegate {Run(Timeline,false);});
        AddAction("刷新", delegate { Run(null, true); });
        var inspect=new FlowLayoutPanel{AutoSize=true,Dock=DockStyle.Top};
        var recovery=new FlowLayoutPanel{AutoSize=true,Dock=DockStyle.Bottom};
        saved.Controls.Add(inspect);saved.Controls.Add(recovery);
        var check=AddAction("检查全部 ▾",null);
        check.AccessibleName="检查全部";
        var choices=new ContextMenuStrip();
        check.ContextMenuStrip=choices;
        check.Disposed+=delegate{choices.Dispose();};
        check.Click+=delegate{choices.Show(check,new Point(0,check.Height));};
        choices.Opening+=delegate(object sender,System.ComponentModel.CancelEventArgs args){
            while(choices.Items.Count>0)choices.Items[0].Dispose();
            Action<string,FileInfo[]> add=(name,batch)=>{
                var item=choices.Items.Add(name+" ("+batch.Length+")",null,delegate{Run(()=>CheckAll(batch),true);});
                item.Enabled=batch.Length>0;
            };
            add("检查全部",inventory.ToArray());
            add("检查选中",backups.SelectedItems.Cast<ListViewItem>().Select(x=>(FileInfo)x.Tag).ToArray());
            add("检查筛选结果",backups.Items.Cast<ListViewItem>().Select(x=>(FileInfo)x.Tag).ToArray());
            add("仅检查未检测或文件已变",inventory.Where(f=>{var h=RoomBackup.Health(f);return h=="未检测"||h=="文件已变";}).ToArray());
            args.Cancel=busy;
        };
        inspect.Controls.Add(check);
        inspect.Controls.Add(AddAction("备份日历",delegate{Calendar();}));
        inspect.Controls.Add(trial=AddAction("试开备份",delegate{Run(()=>Restore(Selected,true,null,true),false);}));
        inspect.Controls.Add(export=AddAction("导出备份", delegate { if(Chosen().Length>1)Run(ExportBatch,false);else if(Selected!=null)Run(() => Save(true, Selected), false); }));
        inspect.Controls.Add(AddAction("试开文件",delegate{Run(()=>Restore(null,true,null,true),false);}));
        recovery.Padding=new Padding(0,4,0,0);
        var recoveryTitle=Caption("恢复操作");
        recoveryTitle.ForeColor=Frontier.Red;
        recoveryTitle.Margin=new Padding(5,10,8,0);
        recovery.Controls.Add(recoveryTitle);
        recovery.Controls.Add(oneRoom=AddAction("恢复一间",delegate {if(Selected==null)status.Text="请先选择备份。";else Run(()=>Restore(Selected,true),true);}));
        recovery.Controls.Add(AddAction("从文件恢复",delegate { Run(() => Restore(null), true); }));
        recovery.Controls.Add(AddAction("撤销恢复",delegate {Run(Undo,true);}));
        recovery.Controls.Add(restore=AddAction("恢复整库", delegate { Run(() => Restore(Selected), true); }));
        restore.ForeColor=Color.DarkRed;restore.FlatAppearance.BorderColor=Color.IndianRed;
        restore.AccessibleDescription="将替换所有房间，请先核对备份内容";
        actions.EnabledChanged+=delegate{inspect.Enabled=recovery.Enabled=actions.Enabled;};
        status.ForeColor = Desk.Brown;
        backups.SelectedIndexChanged += delegate { SelectionChanged(); };
        SelectionChanged();
        Load += delegate {
            if (owner.IsGuest) {
                actions.Enabled = false;
                status.Text = "客人不能管理房主的存档。返回单机后可操作本机对局。";
            } else Run(null, true);
        };
    }

    static Label Caption(string text)
    {
        return new Label { Text = text, AutoSize = true, Dock = DockStyle.Fill, UseMnemonic = false,
            Margin = new Padding(3, 4, 3, 4), ForeColor = Color.FromArgb(72, 62, 50) };
    }

    static ListView Grid(params string[] headers)
    {
        var grid = new ListView { Dock = DockStyle.Fill, View = View.Details, BorderStyle = BorderStyle.FixedSingle,
            MultiSelect = false, FullRowSelect = true, HideSelection = false, ShowItemToolTips = true,
            HeaderStyle = ColumnHeaderStyle.Nonclickable, BackColor = Color.White, AccessibleName = headers[0] };
        foreach (string text in headers) grid.Columns.Add(text);
        grid.Resize += delegate {
            int width = Math.Max(0, grid.ClientSize.Width - SystemInformation.VerticalScrollBarWidth - 4);
            int[] weights = headers[0] == "房间号" ? new[] { 12, 14, 8, 25, 23, 18 } : new[] { 10, 24, 12, 22, 18, 14 };
            for (int i = 0; i < weights.Length; i++) grid.Columns[i].Width = width * weights[i] / 100;
        };
        Frontier.Table(grid,28);return grid;
    }

    Button AddAction(string caption, EventHandler handler, bool primary = false)
    {
        var button = new Button { Text = caption, AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink,
            Padding = new Padding(6, 3, 6, 3), FlatStyle = FlatStyle.Flat,
            BackColor = primary ? Color.FromArgb(128, 86, 39) : Color.White,
            ForeColor = primary ? Color.White : ForeColor };
        Frontier.ActionStyle(button,primary);
        button.Click += handler;
        actions.Controls.Add(button);
        return button;
    }

    string Selected { get { return backups.SelectedItems.Count == 1 ? ((FileInfo)backups.SelectedItems[0].Tag).FullName : null; } }
    internal static bool SameBackup(FileInfo prior, FileInfo file) {
        return prior!=null && file.Exists && String.Equals(prior.FullName,file.FullName,StringComparison.OrdinalIgnoreCase)
            && file.Length==prior.Length && file.LastWriteTimeUtc==prior.LastWriteTimeUtc;
    }
    void VerifySelection(string source) {
        if(source==null || Selected!=source)return;
        var prior=(FileInfo)backups.SelectedItems[0].Tag;
        var file=new FileInfo(source);
        if(!SameBackup(prior,file))
            throw new IOException("所选备份已变化，请刷新并重新选择。");
    }
    FileInfo[] Chosen(){return backups.SelectedItems.Cast<ListViewItem>().Select(x=>(FileInfo)x.Tag).ToArray();}
    Button trial,oneRoom;
    bool selecting;
    readonly Label volume=new Label{AutoSize=true,Margin=new Padding(8,10,0,0)};
    void SelectBatch(bool invert){
        selecting=true;backups.BeginUpdate();
        try{foreach(ListViewItem item in backups.Items)item.Selected=!invert||!item.Selected;}
        finally{backups.EndUpdate();selecting=false;SelectionChanged();}
    }
    void SelectionChanged(){
        if(selecting)return;
        var files=Chosen();
        double bytes=files.Sum(f=>(double)f.Length);
        volume.Text="已选 "+files.Length+" 份   ·   "+(bytes<1024?bytes+" B":bytes<1048576?(bytes/1024).ToString("0.##")+" KB":(bytes/1048576).ToString("0.##")+" MB");
        preserve.Enabled=files.Length>0&&files.All(f=>RoomBackup.IsDaily(f.FullName));
        preserve.Text=preserve.Enabled&&files.All(RoomBackup.Protected)?"取消保留":"长期保留";
        editBackup.Enabled=DescriptionPath(Selected)!=null;
        trial.Enabled=oneRoom.Enabled=restore.Enabled=files.Length==1;
        export.Enabled=files.Length>0;
        export.Text=files.Length>1?"批量导出 ("+files.Length+")":"导出备份";
    }
    async Task<string> Batch(FileInfo[] files,string title,Func<FileInfo,Task> work){
        var issues=new Dictionary<FileInfo,string>();
        var batch=files;int count=0;
        while(batch!=null){
            foreach(var file in batch){
                try{await work(file);issues.Remove(file);count++;}
                catch(OperationCanceledException){return "已停止，已完成 "+count+" 份。";}
                catch(Exception e){issues[file]=e.GetBaseException().Message;}
            }
            if(issues.Count==0||IsDisposed)break;
            var retry=ShowIssues(issues,title+"失败");
            batch=retry==null?null:files.Where(f=>retry.Any(x=>x.FullName==f.FullName)).ToArray();
        }
        return title+"完成 "+count+" 份，失败 "+issues.Count+" 份。";
    }
    internal static string Vacant(string dir,string name){
        string stem=Path.GetFileNameWithoutExtension(name);
        for(int i=1;i<=10000;i++){
            var path=Path.Combine(dir,stem+(i==1?"":" ("+i+")")+".zip");
            if(!File.Exists(path)&&!Directory.Exists(path))return path;
        }
        throw new IOException("同名文件过多，请换一个导出目录。");
    }
    async Task<string> ExportBatch(){
        var files=Chosen();
        using(var dlg=new FolderBrowserDialog{Description="选择导出目录，自动追加序号避免覆盖，不附带本机备注"}){
            if(dlg.ShowDialog(this)!=DialogResult.OK)return "";
            string dir=dlg.SelectedPath;
            var panel=(SettingsWindow)FindForm();
            var job=panel.BeginJob("批量导出中…");
            try{
                return await Batch(files,"导出",async f=>{
                    job.Check();
                    string path=Vacant(dir,f.Name);
                    await owner.TrackExport(path,()=>Task.Run(()=>{
                        if(!SameBackup(f,new FileInfo(f.FullName)))throw new IOException("原件已变化");
                        using(var copy=RoomBackup.Prepare(f.FullName,job))copy.Export(path,job,false);
                    }));
                });
            }finally{if(!panel.IsDisposed)panel.LockPage(false);}
        }
    }
    async void Run(Func<Task<string>> operation, bool refresh)
    {
        if (busy || IsDisposed || owner.IsGuest) return;
        busy = true;
        actions.Enabled = false;
        status.Text = operation == null ? "正在读取本机存档…" : "正在处理存档…";
        try {
            string message = operation == null ? "" : await operation();
            if (refresh && !IsDisposed) await Reload();
            if (!IsDisposed) status.Text = string.IsNullOrEmpty(message) ? RoomBackup.DailyStatus : message;
        } catch(OperationCanceledException){
            if(!IsDisposed)status.Text="已取消，未替换存档。";
        } catch (Exception ex) {
            if (!IsDisposed) status.Text = "存档操作未完成。" + ex.GetBaseException().Message;
        } finally {
            busy = false;
            if (!IsDisposed) actions.Enabled = !owner.IsGuest;
        }
    }

    Dictionary<string,string> descriptions=new Dictionary<string,string>();
    static string Kind(FileInfo file){
        if(file.Name.StartsWith("异常退出备份-"))return "异常退出";
        if(file.Name=="最近退出.zip")return "退出";
        if(file.Name.StartsWith("auto-"))return "自动";
        if(file.Name.StartsWith("恢复前-"))return "恢复前";
        return file.Extension.ToLowerInvariant()==".zip"?"手动":"历史";
    }
    System.Threading.CancellationTokenSource filtering;
    DateTime? backupDay;
    void Calendar(){
        using(var dlg=new Form{Text="备份日历",Font=Font,StartPosition=FormStartPosition.CenterParent,
            FormBorderStyle=FormBorderStyle.FixedDialog,ShowInTaskbar=false,MaximizeBox=false,MinimizeBox=false}){
            var cal=new MonthCalendar{Font=Font,ShowToday=false,MaxSelectionCount=1,Left=22,Top=18,AccessibleName="备份日期"};
            dlg.AutoScaleMode=AutoScaleMode.None;
            dlg.Controls.Add(cal);cal.CreateControl();
            var dates=inventory.GroupBy(x=>x.LastWriteTime.Date).ToDictionary(x=>x.Key,x=>x.Count());
            cal.BoldedDates=dates.Keys.ToArray();
            cal.SetDate(backupDay??(dates.Count==0?DateTime.Today:dates.Keys.Max()));
            int w=Math.Max(392,cal.Width+44);cal.Left=(w-cal.Width)/2;
            var count=new Label{Left=20,Width=w-40,Top=cal.Bottom+16,Height=32,TextAlign=ContentAlignment.MiddleCenter};
            Action refresh=delegate{
                int n;dates.TryGetValue(cal.SelectionStart.Date,out n);
                count.Text=cal.SelectionStart.ToString("yyyy-MM-dd")+"   /   "+n+" 份    ·    粗体表示有备份";
            };
            cal.DateChanged+=delegate{refresh();};refresh();
            var apply=Desk.Button("筛选当天",null);apply.DialogResult=DialogResult.OK;
            var all=Desk.Button("全部日期",null);all.DialogResult=DialogResult.Retry;
            var cancel=Desk.Button("取消",null);cancel.DialogResult=DialogResult.Cancel;
            apply.Location=new Point(w-122,count.Bottom+5);all.Location=new Point(22,apply.Top);cancel.Location=new Point(w/2-49,apply.Top);
            dlg.ClientSize=new Size(w,apply.Bottom+24);dlg.BackColor=Frontier.Paper;
            dlg.Controls.AddRange(new Control[]{count,all,cancel,apply});
            dlg.AcceptButton=apply;dlg.CancelButton=cancel;Frontier.ActionStyle(apply,true);Frontier.Skin(dlg);
            var result=dlg.ShowDialog(this);
            if(result!=DialogResult.OK&&result!=DialogResult.Retry)return;
            backupDay=result==DialogResult.OK?(DateTime?)cal.SelectionStart.Date:null;
            RenderBackups();
        }
    }
    async void RenderBackups(){
        if(filtering!=null)filtering.Cancel();
        var work=filtering=new System.Threading.CancellationTokenSource();
        var token=work.Token;
        var snapshot=inventory;var labels=descriptions;var day=backupDay;
        string term=findBackup.Text.Trim(),label=category.Text;
        int group=category.SelectedIndex,order=ordering.SelectedIndex;
        try{
            Func<FileInfo[]> select=()=>{
        var matches=snapshot.Where(f=>{token.ThrowIfCancellationRequested();return (!day.HasValue||f.LastWriteTime.Date==day.Value)&&(group<=0||Kind(f)==label||(label=="需检查" && (RoomBackup.Health(f)!="正常" || Kind(f)=="异常退出"))||(label=="已保留"&&RoomBackup.Protected(f)))&&
            (f.Name+" "+labels[f.FullName]).IndexOf(term,StringComparison.OrdinalIgnoreCase)>=0;});
        return (order==1?matches.OrderBy(f=>f.LastWriteTimeUtc):
            order==2?matches.OrderByDescending(f=>f.Length):
            order==3?matches.OrderBy(f=>f.Length):matches.OrderByDescending(f=>f.LastWriteTimeUtc))
            .ThenBy(f=>f.Name).ToArray();
            };
            FileInfo[] files;
            if(snapshot.Length>60){
                await Task.Delay(160,token);
                files=await Task.Run(select,token);
            }else files=select();
            if(IsDisposed||token.IsCancellationRequested)return;
        var prior=Chosen().ToDictionary(f=>f.FullName);
        selecting=true;backups.BeginUpdate();
        try {
            backups.Items.Clear();
            foreach (var file in files) {
                string type=Kind(file);
                string size = file.Length >= 1048576 ? (file.Length / 1048576.0).ToString("0.##") + " MB"
                                                    : Math.Ceiling(file.Length / 1024.0) + " KB";
                backups.Items.Add(new ListViewItem(new[] { type, file.LastWriteTime.ToString("yyyy-MM-dd HH:mm:ss"), size, (RoomBackup.Protected(file)?"【长期保留】":"")+descriptions[file.FullName],file.Name,RoomBackup.Health(file) })
                    { Tag = file, ToolTipText = descriptions[file.FullName]+"\n"+file.FullName });
            }
            backupTitle.Text = files.Length==0 && (day.HasValue||term.Length!=0||category.SelectedIndex>0)?"无匹配备份":files.Length == 0 ? "暂无备份，可点「立即备份」" : "存档备份  ·  " + files.Length + " 份";
            if(day.HasValue)backupTitle.Text+="  /  "+day.Value.ToString("yyyy-MM-dd");
            foreach(ListViewItem row in backups.Items){
                var f=(FileInfo)row.Tag;FileInfo previous;
                if(prior.TryGetValue(f.FullName,out previous)&&SameBackup(previous,f))row.Selected=true;
            }
            if(backups.SelectedItems.Count>0)backups.SelectedItems[0].EnsureVisible();
            if(backups.SelectedItems.Count<prior.Count)backupTitle.Text+=" · 部分选择已失效";
        } finally { backups.EndUpdate();selecting=false; }
        SelectionChanged();
        }catch(OperationCanceledException){}
        catch(Exception e){if(!IsDisposed)status.Text="筛选未完成 · "+e.GetBaseException().Message;}
        finally{if(filtering==work)filtering=null;work.Dispose();}
    }
    sealed class Consent{
        internal readonly Dictionary<string,string> Pending=new Dictionary<string,string>();
        internal string Path,Digest;
    }
    FileInfo[] ShowIssues(Dictionary<FileInfo,string> issues,string title="检查异常",Consent consent=null){
        using(var form=new Form{Text=title+" · "+issues.Count+" 份",ClientSize=new Size(760,390),Font=Font,StartPosition=FormStartPosition.CenterParent,BackColor=Frontier.Paper}){
            var list=new ListView{Dock=DockStyle.Fill,View=View.Details,FullRowSelect=true,HideSelection=false,ShowItemToolTips=true};
            list.Columns.Add("备份文件",307);list.Columns.Add("未通过原因",420);
            Frontier.Table(list,30);
            foreach(var p in issues)list.Items.Add(new ListViewItem(new[]{p.Key.Name,p.Value}){Tag=p.Key,ToolTipText=p.Key.FullName+"\n"+p.Value});
            var bar=new FlowLayoutPanel{Dock=DockStyle.Bottom,AutoSize=true,Padding=new Padding(10)};
            var retry=Desk.Button("重试全部",null);Frontier.ActionStyle(retry,true);
            retry.DialogResult=DialogResult.Retry;
            list.SelectedIndexChanged+=delegate{retry.Text=list.SelectedItems.Count==0?"重试全部":"重试选中";};
            bar.Controls.AddRange(new Control[]{retry,Desk.Button("定位文件",delegate{
                if(list.SelectedItems.Count==0)return;
                try{Process.Start("explorer.exe","/select,\""+((FileInfo)list.SelectedItems[0].Tag).FullName+"\"");}
                catch{Notice.Show(form,"无法打开文件位置。");}
            }),Desk.Button("关闭",form.Close)});
            if(consent!=null){
                var accept=Desk.Button("认可变化并重查",delegate{
                    if(list.SelectedItems.Count!=1)return;
                    var file=(FileInfo)list.SelectedItems[0].Tag;string digest;
                    if(!consent.Pending.TryGetValue(file.FullName,out digest))return;
                    if(Notice.Show(form,file.Name+"\r\n新 SHA-256  "+digest+
                        "\r\n只在你确认来源可信时继续。仅此文件通过结构检查后才替换旧指纹。",
                        "确认备份内容变化",MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)!=DialogResult.Yes)return;
                    consent.Path=file.FullName;consent.Digest=digest;form.DialogResult=DialogResult.Retry;
                });
                accept.Enabled=false;
                list.SelectedIndexChanged+=delegate{accept.Enabled=list.SelectedItems.Count==1&&consent.Pending.ContainsKey(((FileInfo)list.SelectedItems[0].Tag).FullName);};
                bar.Controls.Add(accept);
            }
            form.Controls.AddRange(new Control[]{list,bar});
            Frontier.Window(form);
            if(form.ShowDialog(this)!=DialogResult.Retry)return null;
            return (list.SelectedItems.Count==0?issues.Keys.AsEnumerable():list.SelectedItems.Cast<ListViewItem>().Select(x=>(FileInfo)x.Tag)).Select(f=>new FileInfo(f.FullName)).ToArray();
        }
    }
    async Task<string> CheckAll(FileInfo[] batch){
        var panel=(SettingsWindow)FindForm();
        var issues=new Dictionary<FileInfo,string>();
        var consent=new Consent();int count=batch.Length;
        while(batch!=null){
            int completed=0;
            var job=panel.BeginJob("准备检查所选范围…");
            try{
                await Task.Run(delegate{
                    try{foreach(var f in batch){
                        job.Check("检查备份 "+(completed+1)+" / "+batch.Length+"　"+f.Name);
                        string error=null;
                        try{
                            consent.Pending.Remove(f.FullName);
                            RoomBackup.InspectFile(f,job,consent.Path==f.FullName?consent.Digest:null);
                            if(RoomBackup.Health(f)=="损坏")error="文件损坏或结构校验失败";
                        }catch(OperationCanceledException){throw;}
                        catch(RoomBackup.ContentChanged ex){consent.Pending[f.FullName]=ex.Digest;error=ex.Message;}
                        catch(Exception ex){error=ex.GetBaseException().Message;}
                        var prior=issues.Keys.FirstOrDefault(x=>x.FullName==f.FullName);
                        if(prior!=null)issues.Remove(prior);
                        if(error!=null)issues[f]=error;
                        completed++;
                    }}finally{RoomBackup.SaveHealth();}
                });
            }catch(OperationCanceledException){return "已停止检查，本轮完成 "+completed+" 份。";}
            finally{if(!panel.IsDisposed)panel.LockPage(false);}
            consent.Path=consent.Digest=null;
            batch=issues.Count==0||IsDisposed?null:ShowIssues(issues,consent:consent);
        }
        return "检查 "+count+" 份，正常 "+(count-issues.Count)+" 份，异常 "+issues.Count+" 份。";
    }
    async Task Reload(){
        var files=await Task.Run(()=>RoomBackup.List());
        var labels=await Task.Run(()=>files.ToDictionary(f=>f.FullName,f=>String.Join(" · ",Description(f).Where(x=>x.Length>0))));
        if(IsDisposed)return;
        descriptions=labels;inventory=files;Estimate();RenderBackups();
        var data=await Task.Run(delegate{
            var list=RoomBackup.Rooms("players");
            return new{rows=list,notes=list.ToDictionary(x=>x.MemoKey,x=>Memo(x.MemoKey))};
        });
        if (IsDisposed) return;
        notesCache.Clear();foreach(var p in data.notes)notesCache[p.Key]=p.Value;
        seats=null;cached=data.rows;FilterRooms();
        if(cached.Length>0){
            seats=await owner.ResumeSeats();
            if(!IsDisposed)FilterRooms();
        }
    }

    async Task<string> Save(bool ask, string source)
    {
        var fields=ask?null:PromptBackup(new[]{"",""});
        if(!ask && fields==null)return "";
        string path = RoomBackup.NewName("手动");
        if (ask) using (var dialog = new SaveFileDialog {
            Title = "导出全部房间，请使用新文件名", Filter = "游城拓荒存档 (*.zip)|*.zip", OverwritePrompt = false,
            FileName = "游城拓荒-" + Path.GetFileName(path), RestoreDirectory = true
        }) {
            if (dialog.ShowDialog(this) != DialogResult.OK) return "";
            path = dialog.FileName;
        }
        VerifySelection(source);
        string[] included=null;
        if(ask&&source!=null){
            var description=Description(new FileInfo(source));
            if(description.Any(x=>x.Length>0)){
                var choice=Notice.Show(this,"同时导出备份名称与备注吗？接收者可以阅读这些内容，需要客户端 1.12.0 或更新版本。\n\n"+
                    String.Join("\n",description),"附带说明",MessageBoxButtons.YesNoCancel,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2);
                if(choice==DialogResult.Cancel)return "";
                if(choice==DialogResult.Yes)included=description;
                VerifySelection(source);
            }
        }
        var panel=(SettingsWindow)FindForm();
        var job=panel.BeginJob("正在创建一致的存档快照…");
        Func<Task> work=()=>Task.Run(delegate {
            using (var copy = RoomBackup.Prepare(source,job)) copy.Export(path,job,description:included);
        });
        try{if(ask)await owner.TrackExport(path,work);else await work();}
        finally{panel.LockPage(false);}
        if(!ask && fields.Any(x=>x.Length>0)){
            try{Describe(new FileInfo(path),fields);InputHistory.Backup(fields);}catch(Exception){return "备份已创建，说明保存失败，可稍后编辑。";}
        }
        return ask ? "已导出至 " + path : "已备份全部房间，游戏可以继续进行。";
    }

    async Task<string> Undo()
    {
        string id=null;
        var file=await Task.Run(()=>RoomBackup.LastRestore(out id));
        if(IsDisposed || owner.IsGuest)return "";
        if(file==null)return "没有可撤销的恢复记录，请查看「恢复前」备份。";
        if(id.StartsWith("+")) {
            string[] parts=id.Substring(1).Split(':');
            using(var undo=await Task.Run(()=>RoomBackup.Prepare(file.FullName))) {
                string warning=await Task.Run(()=>undo.ReviewRemoval(parts[0],parts[1]));
                if(IsDisposed || Notice.Show(this,warning+"\n只移除 "+parts[0]+" 及其关联记录，保留其他房间。继续吗？","撤销新增房间",MessageBoxButtons.OKCancel,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)!=DialogResult.OK)return "";
                return await owner.MaintenanceAsync("恢复存档",p=>Task.Run(()=>undo.RemoveAdded(parts[0],p)),()=>Task.Run(()=>undo.Rollback()),()=>undo.RecordRestore(parts[0]))?"已撤销新增房间。":"未完成撤销。";
            }
        }
        string scope=id.Length>0?"仅恢复 "+id:"将按恢复前的整库撤销，之后其他房间的进度也会受影响";
        if(Notice.Show(this,scope+"。\n"+file.Name+"\n下一步将对比当前进度，确认后才会写入。","撤销上次恢复",
            MessageBoxButtons.OKCancel,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)!=DialogResult.OK)return "";
        return await Restore(file.FullName,id.Length>0,id.Length>0?id:null);
    }

    sealed class Moment {
        internal string Id,Key,Identity,Group,Progress,Memo,Source;
        internal FileInfo File;
    }
    async Task<string> Timeline()
    {
        string target=null;
        FileInfo chosen=null;
        using(var form=new Form {BackColor=Frontier.Paper,Text="房间时间轴 · 选择记录可预览单间恢复",Font=Font,
            Size=new Size(860,520),StartPosition=FormStartPosition.CenterParent,ShowInTaskbar=false}) {
            var top=new FlowLayoutPanel{Dock=DockStyle.Top,AutoSize=true};
            var query=new TextBox {Width=180,Text=CurrentId??search.Text,AccessibleName="搜索房号、备注或备份说明"};
            var collapse=new CheckBox{AutoSize=true,Text="折叠相同快照",Checked=true,Margin=new Padding(6,6,4,0)};
            var hint=new Label{AutoSize=true,Margin=new Padding(6,6,0,0)};
            var go=Desk.Button("对比所选记录",null);
            go.Enabled=false; go.DialogResult=DialogResult.OK;
            var pair=Desk.Button("设为基准",null);Frontier.ActionStyle(pair,true);
            Moment basis=null;
            var reset=Desk.Button("重选",null);reset.Visible=false;
            reset.Click+=delegate{basis=null;pair.Text="设为基准";reset.Visible=false;};
            top.Controls.AddRange(new Control[]{Caption("房号 / 备注"),query,collapse,go,pair,reset});
            var list=new ListView{Dock=DockStyle.Fill,View=View.Details,FullRowSelect=true,MultiSelect=false,HideSelection=false,ShowItemToolTips=true};
            foreach(string title in new[]{"备份时间","房号","进度","本机备注","备份说明与来源"})list.Columns.Add(title);
            list.Resize+=delegate {
                int[] sizes={22,12,15,18,33};
                for(int i=0;i<5;i++)list.Columns[i].Width=Math.Max(70,(list.ClientSize.Width-24)*sizes[i]/100);
            };
            pair.Click+=async delegate{
                if(list.SelectedItems.Count!=1){hint.Text="请先选一条记录";return;}
                var row=(Moment)list.SelectedItems[0].Tag;
                if(basis==null){
                    basis=row;reset.Visible=true;pair.Text="对比 "+row.Id;
                    hint.Text="已选 "+row.File.Name+"，再选另一份同局记录";
                    return;
                }
                if(row.Identity!=basis.Identity||row.File.FullName==basis.File.FullName){
                    hint.Text="请选择同一对局的不同备份，可取消折叠";return;
                }
                var first=basis;
                top.Enabled=list.Enabled=false;
                var job=new Preparation(delegate{});
                FormClosingEventHandler stop=delegate{job.Cancel();};
                form.FormClosing+=stop;
                try{
                    var report=await Task.Run(()=>RoomBackup.CompareHistory(first.File,row.File,row.Identity,job));
                    if(!form.IsDisposed)Notice.Show(form,first.File.Name+"\n→ "+row.File.Name+"\n\n"+String.Join("\n",report),"历史对比 · "+row.Id+" · 只读");
                }catch(Exception ex){if(!form.IsDisposed)hint.Text=ex.GetBaseException().Message;}
                finally{form.FormClosing-=stop;if(!form.IsDisposed)top.Enabled=list.Enabled=true;}
            };
            const int limit=100;
            int page=0,total=0;
            var prev=Desk.Button("上一页",null);
            var next=Desk.Button("下一页",null);
            var position=new Label{AutoSize=true,Margin=new Padding(6,8,6,0)};
            var nav=new FlowLayoutPanel{Dock=DockStyle.Bottom,AutoSize=true};
            nav.Controls.AddRange(new Control[]{prev,position,next,hint});
            Action count=delegate{
                prev.Enabled=page>0;next.Enabled=(page+1)*limit<total;
                position.Text=(page+1)+" / "+Math.Max(1,(total+limit-1)/limit)+" 页 · "+total+" 条";
            };
            count();
            var rows=new List<Moment>();
            var buckets=new Dictionary<string,ListViewGroup>();
            var shown=new HashSet<string>();
            string term=query.Text.Trim();
            Action<Moment> display=null;
            Action<Moment> append=x=>{
                if(term.Length>0&&x.Id.IndexOf(term,StringComparison.OrdinalIgnoreCase)<0&&
                    x.Memo.IndexOf(term,StringComparison.OrdinalIgnoreCase)<0&&x.Source.IndexOf(term,StringComparison.OrdinalIgnoreCase)<0)return;
                if(collapse.Checked&&!shown.Add(x.Key))return;
                if(total++/limit!=page)return;
                display(x);
            };
            Action<Moment> displayLater=x=>{
                ListViewGroup bucket;
                if(!buckets.TryGetValue(x.Identity,out bucket)){
                    bucket=new ListViewGroup(x.Group);buckets.Add(x.Identity,bucket);list.Groups.Add(bucket);
                }
                list.Items.Add(new ListViewItem(new[]{x.File.LastWriteTime.ToString("yyyy-MM-dd HH:mm:ss"),x.Id,x.Progress,x.Memo,x.Source},bucket)
                    {Tag=x,ToolTipText=x.Source+"\n"+x.File.FullName,Name=x.Key});
            };
            display=displayLater;
            System.Threading.CancellationTokenSource queryJob=null;
            form.FormClosed+=delegate{if(queryJob!=null)queryJob.Cancel();};
            Action<int> render=async p=>{
                if(queryJob!=null)queryJob.Cancel();
                var work=queryJob=new System.Threading.CancellationTokenSource();
                var token=work.Token;
                try{
                    string text=query.Text.Trim();bool fold=collapse.Checked;
                    if(rows.Count>100)await Task.Delay(155,token);
                    var snapshot=rows.ToArray();
                    var seenKeys=new HashSet<string>();
                    var subset=new List<Moment>();int matches=0;
                    Action select=delegate{
                        foreach(var x in snapshot){
                            token.ThrowIfCancellationRequested();
                            if(text.Length>0&&x.Id.IndexOf(text,StringComparison.OrdinalIgnoreCase)<0&&
                                x.Memo.IndexOf(text,StringComparison.OrdinalIgnoreCase)<0&&x.Source.IndexOf(text,StringComparison.OrdinalIgnoreCase)<0)continue;
                            if(fold&&!seenKeys.Add(x.Key))continue;
                            if(matches++/limit==p)subset.Add(x);
                        }
                    };
                    if(snapshot.Length>100)await Task.Run(select,token);else select();
                    if(token.IsCancellationRequested||form.IsDisposed)return;
                    page=p;total=matches;term=text;shown=seenKeys;
                    list.BeginUpdate();
                    try{
                        list.Items.Clear();list.Groups.Clear();buckets.Clear();
                        foreach(var x in subset)display(x);
                        for(int i=snapshot.Length;i<rows.Count;i++)append(rows[i]);
                    }finally{list.EndUpdate();}
                    go.Enabled=false;count();
                }catch(OperationCanceledException){}
                finally{if(queryJob==work)queryJob=null;work.Dispose();}
            };
            prev.Click+=delegate{if(page>0)render(page-1);};
            next.Click+=delegate{if(next.Enabled)render(page+1);};
            query.TextChanged+=delegate{render(0);};collapse.CheckedChanged+=delegate{render(0);};
            list.SelectedIndexChanged+=delegate { go.Enabled=list.SelectedItems.Count==1; };
            form.Controls.Add(list);form.Controls.Add(top);form.Controls.Add(nav);
            var cancel=new System.Threading.CancellationTokenSource();
            var memos=new Dictionary<string,string>();
            bool stopped=false,finished=false;
            form.FormClosing+=delegate {
                if(stopped)return;
                stopped=true;cancel.Cancel();if(finished)cancel.Dispose();
                if(form.DialogResult==DialogResult.OK && list.SelectedItems.Count==1) {
                    var selected=list.SelectedItems[0];
                    chosen=((Moment)selected.Tag).File; target=selected.SubItems[1].Text;
                }
            };
            form.Shown+=async delegate {
                int skipped=0,seen=0;
                try {
                    var files=await Task.Run(()=>RoomBackup.List());
                    for(int offset=0;offset<files.Length;offset+=6){
                      if(stopped)return;
                      var batch=files.Skip(offset).Take(6).ToArray();
                      var groups=await Task.Run(()=>RoomBackup.ScanTimeline(batch,cancel.Token));
                      foreach(var file in batch) {
                        if(stopped)return;
                        hint.Text="检查 "+(++seen)+" / "+files.Length;
                        RoomBackup.Row[] items;
                        if(!groups.TryGetValue(file.FullName,out items)){skipped++;continue;}
                        if(stopped)return;
                        foreach(var item in items) {
                            if(!memos.ContainsKey(item.MemoKey))memos[item.MemoKey]=Memo(item.MemoKey);
                            string identity=String.IsNullOrEmpty(item.created)?item.id+"-"+file.FullName:item.MemoKey;
                            string label=String.IsNullOrEmpty(item.created)?"创建标识未知 · "+file.Name:"对局 "+item.created.Substring(0,8);
                            string description;
                            descriptions.TryGetValue(file.FullName,out description);
                            var row=new Moment{File=file,Id=item.id,Progress=item.progress,Memo=memos[item.MemoKey]??"",
                                Source=String.IsNullOrEmpty(description)?file.Name:description+" · "+file.Name,
                                Group=item.id+"    "+label,Identity=identity,Key=identity+"|"+(item.fingerprint??file.FullName)};
                            rows.Add(row);append(row);
                            if(rows.Count%500==0){await Task.Yield();if(stopped)return;}
                        }
                        count();
                    }
                    }
                    if(!stopped)hint.Text=rows.Count+" 条记录 · 跳过 "+skipped+" 份不可读备份";
                } catch(Exception) { if(!stopped)hint.Text="未能读取备份列表"; }
                finally{finished=true;if(stopped)cancel.Dispose();}
            };
            Frontier.Window(form);
            if(form.ShowDialog(this)!=DialogResult.OK || chosen==null)return "";
        }
        var now=new FileInfo(chosen.FullName);
        if(!now.Exists || now.Length!=chosen.Length || now.LastWriteTimeUtc!=chosen.LastWriteTimeUtc)
            return "备份已经变化，请重新选择。";
        return await Restore(now.FullName,true,target);
    }

    async Task<string> Restore(string source,bool single=false,string target=null,bool trialOnly=false)
    {
        bool external = source == null;
        if (external) using (var dialog = new OpenFileDialog {
            Title = "选择可信的房间存档", Filter = "全部存档|*.zip;*.sqlite;*.nomadroom|单房间包|*.nomadroom", RestoreDirectory = true
        }) {
            if (dialog.ShowDialog(this) != DialogResult.OK) return "";
            source = dialog.FileName;
        }
        VerifySelection(source);
        status.Text = "正在校验所选存档…";
        var panel=(SettingsWindow)FindForm();
        var job=panel.BeginJob("1/4　读取备份…");
        RoomBackup copy=null;
        string[][] changes;
        try{
            copy=await Task.Run(()=>RoomBackup.Prepare(source,job));
            changes=await Task.Run(()=>trialOnly?copy.TrialList(job):copy.Preview(job));
            job.Check();
        }catch{if(copy!=null)copy.Dispose();throw;}
        finally{if(!panel.IsDisposed)panel.LockPage(false);}
        using(copy){
            VerifySelection(source);
            if (IsDisposed || owner.IsGuest) return "";
            single=single || copy.OnlyOne;
            if(external && !single) {
                var scope=Notice.Show(this,Path.GetFileName(source)+" 包含 "+copy.Count+" 个房间。\n\n是　只选一间，保留其他房间\n否　预览整库替换，可能移除本机房间\n取消　不恢复\n\n下一步仍需核对进度并确认。",
                    "是否仅恢复一间？",MessageBoxButtons.YesNoCancel,MessageBoxIcon.Question,MessageBoxDefaultButton.Button1);
                if(scope==DialogResult.Cancel)return "";
                single=scope==DialogResult.Yes;
            }
            string roomId=null;
            if(single) {
                changes=changes.Where(x=>x[2]!="—" && (target==null || x[0]==target)).ToArray();
                if(changes.Length==0)return "备份内没有可恢复的房间。";
            }
            using (var preview = new RestorePreview(changes, Path.GetFileName(source), owner.IsLan,single,target??CurrentId,copy,trialOnly)) {
                if (preview.ShowDialog(this) != DialogResult.OK || trialOnly) return "";
                roomId=preview.Chosen;
            }
            if(single && roomId==null)return "请重新选择要恢复的房间。";
            var verify=panel.BeginJob("正在预检恢复所需空间、模组和游戏版本…");
            try{
                await Task.Run(()=>copy.CheckRestore(roomId,verify));
                verify.Check();VerifySelection(source);
            }finally{if(!panel.IsDisposed)panel.LockPage(false);}
            if(IsDisposed || owner.IsGuest)return "";
            string priorId=single?roomId:"";
            bool ok = await owner.MaintenanceAsync("恢复存档",
                report => Task.Run(() => {if(single)copy.InstallSingle(roomId,report);else copy.Install(report);}), () => Task.Run(() => copy.Rollback()),()=>copy.RecordRestore(priorId));
            if(single && ok)return "已恢复房间 "+roomId+"，其他房间不变，原库已备份。";
            return ok ? "已恢复 " + copy.Count + " 个房间。原进度已列入「恢复前」备份。" : "未完成恢复。";
        }
    }
}

// The server database is the unit of backup. No browser files, identity data
// directories or arbitrary extracted paths enter the archive.
internal sealed class RestorePreview : Form
{
    internal string Chosen;
    internal static string RiskPrompt(string[][] changes,int visibleRisks){
        var all=changes.Where(x=>RoomBackup.Risk(x[3])).ToArray();
        if(all.Length==0)return null;
        int removed=all.Count(x=>x[3].StartsWith("移除")),rollback=all.Count(x=>x[3].StartsWith("回退"));
        return "即将替换整个本机存档，筛选不会缩小恢复范围。\n\n共 "+all.Length+" 间有风险，其中 "+Math.Max(0,all.Length-visibleRisks)+" 间被筛选隐藏。"+
            "\n移除 "+removed+" 间，回退 "+rollback+" 间，身份或内容冲突 "+(all.Length-removed-rollback)+" 间。"+
            "\n"+String.Join("、",all.Take(8).Select(x=>x[0]))+(all.Length>8?"…":"")+"\n\n确认继续整库替换吗？";
    }
    internal RestorePreview(string[][] changes, string file, bool lan, bool single=false,string preferred=null,RoomBackup copy=null,bool trialOnly=false)
    {
        Text = (trialOnly?"试开备份  ·  ":"恢复前对比  ·  ") + file;
        StartPosition = FormStartPosition.CenterParent;
        Font = new Font("Microsoft YaHei UI", 9);
        BackColor = Frontier.Paper;
        var screen = Screen.FromPoint(Cursor.Position).WorkingArea;
        Size = new Size(Math.Min(screen.Width, Font.Height * 48), Math.Min(screen.Height, Font.Height * 26));
        MinimizeBox = ShowInTaskbar = false;
        var table = new ListView { Dock = DockStyle.Fill, View = View.Details, FullRowSelect = true, HeaderStyle = ColumnHeaderStyle.Nonclickable };
        foreach (var title in new[] { "房间号", "当前进度", "备份进度", "恢复影响", "备份保存时间" }) table.Columns.Add(title);
        table.Resize += delegate {
            var share = new[] { 13,16,16,27,28 };
            for (int i=0;i<5;i++) table.Columns[i].Width = Math.Max(80, (table.ClientSize.Width - 26) * share[i] / 100);
        };
        table.MultiSelect=false;table.HideSelection=false;
        var criteria=new FlowLayoutPanel{Dock=DockStyle.Top,AutoSize=true};
        var search=new TextBox{Width=86,MaxLength=6,AccessibleName="搜索房号"};
        var risks=new CheckBox{Text="只看风险",AutoSize=true,Visible=!trialOnly};
        var counts=new Label{AutoSize=true,Margin=new Padding(4,4,0,0)};
        criteria.Controls.AddRange(new Control[]{new Label{AutoSize=true,Text="房号",Margin=new Padding(0,4,0,0)},search,risks,counts});
        string summary=trialOnly?"":"　新增 "+changes.Count(c=>c[3].StartsWith("新增"))+
            "　回退 "+changes.Count(c=>c[3].StartsWith("回退"))+"　移除 "+changes.Count(c=>c[3].StartsWith("移除"))+
            "　冲突 "+changes.Count(c=>RoomBackup.Conflict(c[3])||c[3].Contains("内容不同"));
        bool initial=true;
        Action resetSelection=delegate{};
        Action render=delegate{
          table.BeginUpdate();
          try{
            table.Items.Clear();
            foreach(var change in changes) {
            if(change[0].IndexOf(search.Text.Trim(),StringComparison.OrdinalIgnoreCase)<0 ||
                (risks.Checked&&!RoomBackup.Risk(change[3])))continue;
            var row = table.Items.Add(new ListViewItem(change));
            if(initial && single && (change[0]==preferred || changes.Length==1))row.Selected=true;
            if(RoomBackup.Risk(change[3])) row.ForeColor = Color.Firebrick;
            }
            counts.Text="显示 "+table.Items.Count+" / "+changes.Length+summary;
            initial=false;
          }finally{table.EndUpdate();}
          resetSelection();
        };
        search.TextChanged+=delegate{render();};
        risks.CheckedChanged+=delegate{render();};
        render();
        var note = new Label { Text = (single?"请选择要恢复的一间。仅替换选中房间及其历史，其他房间不变，原库会先备份。":"筛选仅影响显示。将替换全部本机房间，原进度会自动备份。玩家身份与工坊草稿不随存档转移。") +
            (lan ? "\n联机将中断，朋友需要重新连接。" : ""), Dock=DockStyle.Top, Height=Font.Height*3, TextAlign=ContentAlignment.MiddleLeft };
        var bottom = new FlowLayoutPanel { Dock=DockStyle.Bottom, FlowDirection=FlowDirection.RightToLeft, Height=Font.Height*3 };
        var cancel = Desk.Button("取消", null);
        cancel.DialogResult = DialogResult.Cancel;
        var ok = Desk.Button(single?"恢复选中房间":"确认替换全部房间", null);
        if(single) {
            Action update=delegate {
                Chosen=table.SelectedItems.Count==1?table.SelectedItems[0].Text:null;
                if(Chosen!=null && RoomBackup.Conflict(table.SelectedItems[0].SubItems[3].Text)){
                    Chosen=null;ok.Enabled=false;ok.Text=table.SelectedItems[0].SubItems[3].Text+"，无法合并";return;
                }
                ok.Enabled=Chosen!=null;
                ok.Text=Chosen==null?"请选择房间":"确认恢复 "+Chosen;
            };
            ok.Enabled=false;resetSelection+=update;
            table.SelectedIndexChanged+=delegate{update();};Shown+=delegate{update();};
        }
        ok.DialogResult = DialogResult.OK;
        if(!single&&!trialOnly)FormClosing+=delegate(object sender,FormClosingEventArgs e){
            if(DialogResult!=DialogResult.OK)return;
            var warning=RiskPrompt(changes,table.Items.Cast<ListViewItem>().Count(x=>RoomBackup.Risk(x.SubItems[3].Text)));
            if(warning!=null&&Notice.Show(this,warning,"再次确认整库恢复",MessageBoxButtons.OKCancel,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)!=DialogResult.OK){
                e.Cancel=true;DialogResult=DialogResult.None;
            }
        };
        AcceptButton = CancelButton = cancel;
        bottom.Controls.Add(cancel);
        if(trialOnly){
            note.Text="选择房间后点击「试开选中房间」。只读取临时副本，不会替换存档或断开联机。";
            cancel.Text="关闭";
            table.Columns[3].Text="操作";
            table.Columns[1].Width=0;
            table.Resize+=delegate{table.Columns[1].Width=0;table.Columns[4].Width+=(table.ClientSize.Width-26)*16/100;};
        }else bottom.Controls.Add(ok);
        if(copy!=null){
            var test=Desk.Button("试开选中房间",null);
            var detail=Desk.Button("差异明细",null);
            detail.Enabled=false;
            bool opening=false;
            Action enable=delegate{detail.Enabled=!opening&&table.SelectedItems.Count==1;test.Enabled=!opening&&table.SelectedItems.Count==1&&table.SelectedItems[0].SubItems[2].Text!="—";};
            test.Enabled=false;resetSelection+=enable;
            table.SelectedIndexChanged+=delegate{enable();};
            Shown+=delegate{enable();};
            FormClosing+=delegate(object sender,FormClosingEventArgs e){if(opening)e.Cancel=true;};
            test.Click+=async delegate{
                if(!test.Enabled)return;
                var id=table.SelectedItems[0].Text;
                opening=true;criteria.Enabled=table.Enabled=bottom.Enabled=false;test.Text="正在试开…";
                try{
                    var details=await Task.Run(()=>copy.Trial(id));
                    Notice.Show(this,String.Join("\n",details)+"\n\n临时副本已关闭，当前存档未更改。","试开成功 · 只读",MessageBoxButtons.OK,MessageBoxIcon.Information);
                }catch(Exception e){Notice.Show(this,e.GetBaseException().Message,"试开失败");}
                finally{opening=false;criteria.Enabled=table.Enabled=bottom.Enabled=true;test.Text="试开选中房间";enable();}
            };
            bottom.Controls.Add(test);
            if(!trialOnly){
                bottom.Controls.Add(detail);
                detail.Click+=async delegate{
                    if(opening||table.SelectedItems.Count!=1)return;
                    var id=table.SelectedItems[0].Text;
                    opening=true;criteria.Enabled=table.Enabled=bottom.Enabled=false;
                    try{
                        var rows=await Task.Run(()=>copy.Details(id));
                        Notice.Show(this,"本机 → 备份\n\n"+String.Join("\n",rows),"差异明细 · "+id);
                    }catch(Exception e){Notice.Show(this,e.GetBaseException().Message,"无法对比");}
                    finally{opening=false;criteria.Enabled=table.Enabled=bottom.Enabled=true;enable();}
                };
            }
        }
        Controls.Add(table); Controls.Add(criteria); Controls.Add(note); Controls.Add(bottom);
        if(copy!=null&&copy.Description!=null)Controls.Add(new TextBox{ReadOnly=true,Multiline=true,
            ScrollBars=ScrollBars.Vertical,Dock=DockStyle.Top,Height=Font.Height*3,AccessibleName="随包说明",
            Text="随包说明  ·  "+String.Join("  ",copy.Description)});
        Padding = new Padding(Font.Height);
        Frontier.Window(this);
    }
}

internal sealed class RoomBackup : IDisposable
{
    const string DbName = "nomad-city.sqlite";
    const string DigestName = "sha256.txt";
    static readonly string State = Path.Combine(Program.Game, ".data", "state");
    static readonly string Live = Path.Combine(State, DbName);
    static readonly string Folder = Path.Combine(Program.Root, "备份", "存档");
    static readonly string[] Journals = { "-wal", "-shm", "-journal" };
    readonly string staged = Path.Combine(State, ".save-" + Guid.NewGuid().ToString("N") + ".tmp");
    RoomBackup previous;
    bool installed;
    internal int Count { get; private set; }

    internal sealed class Row
    {
        public string id { get; set; }
        public string updated { get; set; }
        public string progress { get; set; }
        public string created {get;set;}
        internal string MemoKey {get{return id+"-"+created;}}
        public string fingerprint {get;set;}
        public string[] roles {get;set;}
        public string[] mods {get;set;}
        public string[] players { get; set; }
        public int seats { get; set; }
        public int? round { get; set; }
        public string phase { get; set; }
    }

    internal string[][] TrialList(Preparation job=null){
        if(job!=null)job.Check("4/4　读取试开列表…");
        var rows=new JavaScriptSerializer().Deserialize<Row[]>(Node("list",staged,job:job));
        return Diff(new Row[0],rows).Select(r=>new[]{r[0],"—",r[2],"只读试开",r[4]}).ToArray();
    }
    internal string[] Trial(string id){
        CheckId(id);
        using(var temp=new RoomBackup()){
            Node("snapshot",staged,temp.staged);
            return new JavaScriptSerializer().Deserialize<string[]>(Node("trial",temp.staged,id));
        }
    }
    string reviewed;
    internal string[][] Preview(Preparation job=null)
    {
        if(job!=null)job.Check("4/4　对比本机与备份内容…");
        reviewed=Node("progress",Live,job:job);
        var current=new JavaScriptSerializer{MaxJsonLength=16777216}.Deserialize<Row[]>(Node("summary",Live,job:job));
        var incoming=new JavaScriptSerializer{MaxJsonLength=16777216}.Deserialize<Row[]>(Node("summary",staged,job:job));
        if(job!=null)job.Check("4/4　汇总 "+incoming.Length+" 个备份房间…");
        return Diff(current,incoming);
    }

    internal static string[] CompareHistory(FileInfo a,FileInfo b,string identity,Preparation job){
        if(!SavesPage.SameBackup(a,new FileInfo(a.FullName))||!SavesPage.SameBackup(b,new FileInfo(b.FullName)))
            throw new IOException("文件已变化，请重新打开时间轴。");
        using(var first=Prepare(a.FullName,job))
        using(var second=Prepare(b.FullName,job)){
            Func<RoomBackup,Row> lookup=copy=>new JavaScriptSerializer{MaxJsonLength=16777216}
                .Deserialize<Row[]>(Node("summary",copy.staged,job:job)).SingleOrDefault(x=>x.MemoKey==identity&&!String.IsNullOrEmpty(x.created));
            var before=lookup(first);var after=lookup(second);
            if(before==null||after==null)throw new IOException("无法确认同一对局。");
            var detail=new JavaScriptSerializer().Deserialize<string[]>(Node("details",second.staged,first.staged,before.id,job:job));
            return new[]{"进度　"+before.progress+" → "+after.progress}.Concat(detail).ToArray();
        }
    }
    internal string[] Details(string id){
        CheckId(id);
        var rows=new JavaScriptSerializer().Deserialize<string[]>(Node("details",staged,File.Exists(Live)?Live:"-",id));
        if(reviewed==null||reviewed!=Node("progress",Live))throw new IOException("预览后房间已变化，请重新核对。");
        return rows;
    }
    internal HashSet<string> MemoKeys(string[] ids){
        var rows=new JavaScriptSerializer().Deserialize<Row[]>(Node("summary",staged));
        return new HashSet<string>(rows.Where(r=>ids.Contains(r.id)).Select(r=>r.MemoKey));
    }
    internal string[][] MigrationPreview(){
        reviewed=Node("progress",Live);
        var local=Rooms();
        var incoming=new JavaScriptSerializer().Deserialize<Row[]>(Node("summary",staged));
        var diff=Diff(local,incoming);
        var a=local.ToDictionary(x=>x.id);
        var b=incoming.ToDictionary(x=>x.id);
        foreach(var d in diff) {
            d[4]=(a.ContainsKey(d[0])?a[d[0]].seats:0)+" → "+(b.ContainsKey(d[0])?b[d[0]].seats:0);
            if(!b.ContainsKey(d[0])){d[3]="仅本机 · 保留";d[4]="不变";}
            else if(a.ContainsKey(d[0]) && a[d[0]].fingerprint!=b[d[0]].fingerprint)d[3]+=" · 内容冲突";
        }
        return diff;
    }
    internal long Preflight(string[] ids,Preparation job=null){
        foreach(var id in ids)CheckId(id);
        return long.Parse(Node("preflight",staged,Live,extra:ids,job:job));
    }
    internal static void RequireSpace(long available,long live,long incoming,bool single){
        long need=checked(64L*1024*1024+Math.Max(3*live, single?3*(live+incoming):2*incoming));
        if(available<need)throw new IOException("恢复和回退副本需预留约 "+Math.Ceiling(need/1048576d)+" MB，空间不足，未停止服务。");
    }
    internal void CheckRestore(string id,Preparation job){
        job.Check();
        if(id!=null)CheckId(id);
        RequireSpace(new DriveInfo(Path.GetPathRoot(State)).AvailableFreeSpace,LiveSize(),new FileInfo(staged).Length,id!=null);
        if(reviewed==null || reviewed!=Node("progress",Live,job:job))throw new IOException("预览后房间已变化，请重新核对。");
        using(var temp=new RoomBackup()){
            if(id==null)Node("snapshot",staged,temp.staged,job:job);
            else{
                Preflight(new[]{id},job);
                Node("snapshot",Live,temp.staged,job:job);
                Node("merge",staged,temp.staged,id,job:job);
            }
            Node("restore-check",temp.staged,id,job:job);
        }
    }
    internal static long LiveSize(){
        return new[]{Live,Live+"-wal"}.Where(File.Exists).Sum(path=>new FileInfo(path).Length);
    }
    internal void InstallChosen(string[] ids,Action<string> report){
        RequireStopped(false);
        if(reviewed==null || reviewed!=Node("progress",Live))throw new IOException("预览后对局有变化，请重新选择。");
        using(var merged=new RoomBackup()){
            File.Copy(Live,merged.staged);
            mergeBaseline=Hash(merged.staged);
            foreach(string id in ids)CheckId(id);
            Node("merge",staged,merged.staged,extra:ids,report:report);
            File.Replace(merged.staged,staged,null);
        }
        Install(report);
    }
    internal static bool Conflict(string effect){return effect=="同号不同局" || effect=="同号缺创建标识";}
    internal static bool Risk(string effect){
        return effect.StartsWith("回退") || effect.StartsWith("移除") || Conflict(effect) || effect.Contains("内容不同");
    }
    internal static string[][] Diff(Row[] current, Row[] backup)
    {
        var a = current.ToDictionary(x => x.id);
        var b = backup.ToDictionary(x => x.id);
        return a.Keys.Union(b.Keys).Select(id => {
            Row x,y;
            a.TryGetValue(id,out x); b.TryGetValue(id,out y);
            DateTime from, to;
            bool older = x != null && y != null && DateTime.TryParse(x.updated,out from) && DateTime.TryParse(y.updated,out to) && from>to;
            string result = x == null ? "新增房间" : y == null ? "移除本机房间" :
                String.IsNullOrEmpty(x.created) || String.IsNullOrEmpty(y.created) ? "同号缺创建标识" :
                x.created!=y.created ? "同号不同局" :
                x.round.HasValue && !y.round.HasValue ? "回退到待开局" :
                x.round > y.round ? "回退 " + (x.round-y.round) + " 回合" :
                y.round > x.round ? "前进 " + (y.round-x.round) + " 回合" :
                older ? "回退到较早记录" :
                !String.IsNullOrEmpty(x.fingerprint) && x.fingerprint==y.fingerprint ? "进度相同" :
                x.fingerprint!=y.fingerprint ? (x.phase==y.phase && x.progress==y.progress?"同进度 · 内容不同":"阶段或内容不同") : "替换记录";
            DateTime time;
            return new[] { id, x==null?"—":x.progress, y==null?"—":y.progress, result,
                y!=null && DateTime.TryParse(y.updated,out time) ? time.ToLocalTime().ToString("yyyy-MM-dd HH:mm") : "—" };
        }).OrderByDescending(v=>Risk(v[3])).ToArray();
    }

    internal sealed class HomeData {
        public Row[] rooms {get;set;}
        public Dictionary<string,string> names {get;set;}
    }
    internal static HomeData Home(){return new JavaScriptSerializer().Deserialize<HomeData>(Node("home",Live));}
    internal static Row[] Rooms(string query="summary")
    {
        return new JavaScriptSerializer{MaxJsonLength=16777216}.Deserialize<Row[]>(Node(query, Live));
    }

    internal static int Keep {get{return new[]{7,14,30}[GameWindow.ReadChoice("daily-keep",3)];}}
    internal static volatile string DailyStatus = "有进度时每天自动备份一次。退出快照另存。";

    static readonly object checkLock=new object();
    static readonly Dictionary<string,string> verified=new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
    // A display hint only. Rotation must independently verify files in this process.
    static Dictionary<string,string> displayed;
    internal static string HealthFile {get{return Path.Combine(Program.Profile,"backup-health-v1.json");}}
    static string DisplayKey(FileInfo f){
        return f.FullName.StartsWith(Program.Root,StringComparison.OrdinalIgnoreCase)?f.FullName.Substring(Program.Root.Length):null;
    }
    internal static Dictionary<string,string> ReadHealth(){
        var result=new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
        try{
            var f=new FileInfo(HealthFile);
            if(f.Exists&&f.Length<=2097152){
                var entries=new JavaScriptSerializer().Deserialize<Dictionary<string,string>>(File.ReadAllText(f.FullName));
                foreach(var pair in entries.Take(4096))
                    if(pair.Key.Length<=300 && pair.Value!=null&&pair.Value.Length<=200&&System.Text.RegularExpressions.Regex.IsMatch(pair.Value,@"^[!?]?\d+(-\d+){2,8}(:[A-F0-9]{64})?$"))
                        result[pair.Key]=pair.Value;
            }
        }catch(Exception){result.Clear();}
        return result;
    }
    static bool healthDirty;
    internal static void SaveHealth(){
        lock(checkLock){
            if(!healthDirty)return;
            var temp=HealthFile+"."+Guid.NewGuid().ToString("N")+".tmp";
            try{
                Directory.CreateDirectory(Program.Profile);
                var data=displayed.OrderByDescending(p=>p.Value.StartsWith("?")).ThenByDescending(p=>p.Value.Split('-')[1],StringComparer.Ordinal).Take(2048).ToDictionary(p=>p.Key,p=>p.Value);
                File.WriteAllText(temp,new JavaScriptSerializer().Serialize(data));
                if(File.Exists(HealthFile))File.Replace(temp,HealthFile,null);else File.Move(temp,HealthFile);
                displayed=new Dictionary<string,string>(data,StringComparer.OrdinalIgnoreCase);
                healthDirty=false;
            }catch(Exception){try{File.Delete(temp);}catch{}}
        }
    }
    internal static bool Unhealthy(string path)
    {
        lock(checkLock) { string value; return verified.TryGetValue(path,out value) && (value.StartsWith("!")||value.StartsWith("?")); }
    }
    internal static string Health(FileInfo f){
        string result;
        lock(checkLock)if(!verified.TryGetValue(f.FullName,out result)){
            if(displayed==null)displayed=ReadHealth();
            var key=DisplayKey(f);
            if(key==null||!displayed.TryGetValue(key,out result))return "未检测";
        }
        if(!f.Exists || result.StartsWith("?") || result.Split(':')[0].TrimStart('!')!=Stamp(f))return "文件已变";
        return result.StartsWith("!")?"损坏":"正常";
    }
    static string ContentId(FileInfo file,Preparation job){
        var digest=Hash(file.FullName,job);
        if(!file.Extension.Equals(".sqlite",StringComparison.OrdinalIgnoreCase))return digest;
        foreach(var suffix in new[]{"-wal","-journal"})
            digest+=File.Exists(file.FullName+suffix)?Hash(file.FullName+suffix,job):"-";
        using(var sha=System.Security.Cryptography.SHA256.Create())
            return BitConverter.ToString(sha.ComputeHash(Encoding.ASCII.GetBytes(digest))).Replace("-","");
    }
    internal sealed class ContentChanged:IOException{
        internal readonly string Digest;
        internal ContentChanged(string digest):base("SHA-256 与上次检查不符，确认来源后可选中并认可变化。"){Digest=digest;}
    }
    static void VerifyContent(FileInfo file,Preparation job,string digest=null,string accepted=null){
        string key=DisplayKey(file),prior;
        if(key==null)return;
        lock(checkLock){
            if(displayed==null)displayed=ReadHealth();
            if(!displayed.TryGetValue(key,out prior)||!prior.Contains(":"))return;
        }
        string actual=digest??ContentId(file,job);
        if(prior.Split(':')[1]==actual||accepted==actual)return;
        lock(checkLock){
            verified[file.FullName]="?"+prior.TrimStart('!','?');displayed[key]=verified[file.FullName];healthDirty=true;
        }
        SaveHealth();
        throw new ContentChanged(actual);
    }
    internal static void InspectFile(FileInfo file,Preparation job,string accepted=null){
        job.Check();
        var current=new FileInfo(file.FullName);
        if(!SavesPage.SameBackup(file,current)||Stamp(file)!=Stamp(current)||(current.Attributes&FileAttributes.ReparsePoint)!=0)
            throw new IOException("文件已变化。");
        string stamp=Stamp(current),digest=ContentId(current,job);
        VerifyContent(current,job,digest,accepted);
        using(var copy=new RoomBackup()){
            bool ok;
            try{
                if(current.Extension.Equals(".sqlite",StringComparison.OrdinalIgnoreCase))CopyLegacy(current.FullName,copy.staged,job);
                else Extract(current.FullName,copy.staged,job);
                ok=Node(IsDaily(current.FullName)?"batch":"inspect",copy.staged,job:job)=="[true]";
            }catch(InvalidDataException){ok=false;}
             catch(DecoderFallbackException){ok=false;}
            job.Check();
            if(ContentId(current,job)!=digest)throw new IOException("检查期间内容变化，请重新检查。");
            if(!ok&&accepted!=null)throw new IOException("结构检查失败，旧指纹保留。");
            Remember(current,stamp,ok,digest);
        }
    }
    static string Stamp(FileInfo f) {
        string stamp=f.Length+"-"+f.LastWriteTimeUtc.Ticks+"-"+f.CreationTimeUtc.Ticks;
        if(f.Extension.Equals(".sqlite",StringComparison.OrdinalIgnoreCase))
            foreach(var suffix in new[]{"-wal","-journal"}){
                var extra=new FileInfo(f.FullName+suffix);
                stamp+=extra.Exists?"-"+Stamp(extra):"-0";
            }
        return stamp;
    }
    static void Remember(FileInfo file,string stamp,bool ok,string digest=null) {
        file.Refresh();
        if(!file.Exists || stamp!=Stamp(file))throw new IOException("备份检查时文件已变化。");
        lock(checkLock){
            verified[file.FullName]=(ok?"":"!")+stamp;
            var key=DisplayKey(file);
            if(key==null)return;
            if(displayed==null)displayed=ReadHealth();
            string previous;
            if(digest==null && displayed.TryGetValue(key,out previous) && previous.Contains(":"))return;
            displayed[key]=verified[file.FullName]+(digest==null?"":":"+digest);healthDirty=true;
        }
    }
    static void VerifyBatch(IEnumerable<FileInfo> files) {
        var pending=new List<Tuple<FileInfo,string,RoomBackup>>();
        long bytes=0;
        Action flush=delegate {
            if(pending.Count==0)return;
            var paths=pending.Select(v=>v.Item3.staged).ToArray();
            var results=new JavaScriptSerializer().Deserialize<bool[]>(Node("batch",paths[0],extra:paths.Skip(1)));
            if(results.Length!=pending.Count)throw new IOException("备份检查未完成。");
            for(int i=0;i<pending.Count;i++)Remember(pending[i].Item1,pending[i].Item2,results[i]);
            foreach(var item in pending)item.Item3.Dispose();
            pending.Clear(); bytes=0;
        };
        try {
            foreach(var file in files) {
                string stamp=Stamp(file),saved;
                // A valid ZIP can have changed without any change to its dates or size.
                // Keep it out of rotation until a manual inspection accepts the new content.
                try{VerifyContent(file,null);}
                catch(IOException){lock(checkLock)verified[file.FullName]="?"+stamp;continue;}
                lock(checkLock) if(verified.TryGetValue(file.FullName,out saved) && (saved==stamp || saved=="!"+stamp))continue;
                var copy=new RoomBackup();
                try {
                    Extract(file.FullName,copy.staged);
                    bytes+=new FileInfo(copy.staged).Length;
                    pending.Add(Tuple.Create(file,stamp,copy));
                } catch(InvalidDataException) { copy.Dispose(); Remember(file,stamp,false); }
                  catch { copy.Dispose();throw; }
                if(pending.Count>=7 || bytes>=128L*1024*1024)flush();
            }
            flush();
        } finally { foreach(var item in pending)item.Item3.Dispose();SaveHealth(); }
    }
    static bool HealthyCopy(FileInfo file) {
        VerifyBatch(new[]{file});
        return !Unhealthy(file.FullName);
    }

    internal static bool IsDaily(string path){
        return path!=null&&Path.GetDirectoryName(path)==Path.Combine(Folder,"每日自动")&&
            System.Text.RegularExpressions.Regex.IsMatch(Path.GetFileName(path),@"\Aauto-[0-9]{8}-[A-F0-9]{16}(-[0-9a-f]{8})?\.zip\z");
    }
    internal static bool Protected(FileInfo file){
        if(!IsDaily(file.FullName))return false;
        try{File.GetAttributes(file.FullName+".keep");return true;}
        catch(FileNotFoundException){return false;}
        catch(DirectoryNotFoundException){return false;}
        catch(IOException){return true;}
        catch(UnauthorizedAccessException){return true;}
    }
    internal static void Protect(FileInfo file,bool keep){
        lock(dailyGate){
            if(!IsDaily(file.FullName)||!SavesPage.SameBackup(file,new FileInfo(file.FullName)))
                throw new IOException("每日备份已变化，请刷新后重新选择。");
            foreach(var path in new[]{Path.Combine(Program.Root,"备份"),Folder,file.DirectoryName,file.FullName})
                if((File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0)throw new IOException("备份路径为链接。");
            string marker=file.FullName+".keep";
            if(keep){using(File.Open(marker,FileMode.CreateNew,FileAccess.Write,FileShare.None)){}}
            else{
                var flag=new FileInfo(marker);
                if(!flag.Exists||flag.Length!=0||(flag.Attributes&FileAttributes.ReparsePoint)!=0)
                    throw new IOException("保留标记异常，请检查备份目录。");
                flag.Delete();
            }
        }
    }
    static readonly object dailyGate=new object();
    internal static void Daily(DateTime today)
    {
        lock(dailyGate)DailyExclusive(today);
    }
    static void DailyExclusive(DateTime today)
    {
        if (!File.Exists(Live)) return;
        string folder = Path.Combine(Folder, "每日自动");
        foreach (var dir in new[] { Path.Combine(Program.Root, "备份"), Folder, folder })
            if (Directory.Exists(dir) && (File.GetAttributes(dir) & FileAttributes.ReparsePoint) != 0)
                throw new IOException("自动备份目录为链接。");
        string date = today.ToString("yyyyMMdd", CultureInfo.InvariantCulture);
        var files = !Directory.Exists(folder) ? new FileInfo[0] : Files(new DirectoryInfo(folder), false)
            .Where(f => System.Text.RegularExpressions.Regex.IsMatch(f.Name, @"^auto-[0-9]{8}-[A-F0-9]{16}(-[0-9a-f]{8})?\.zip$"))
            .OrderByDescending(f=>f.Name.Substring(5,8)).ThenByDescending(f=>f.LastWriteTimeUtc).ToArray();
        VerifyBatch(files);
        var good=files.Where(f=>!Unhealthy(f.FullName)).ToList();
        int damaged=files.Length-good.Count;
        string notice=damaged==0?"":"保留 "+damaged+" 份异常备份，已标为需检查。";
        if (!good.Any(f=>f.Name.StartsWith("auto-"+date+"-"))) {
            string mark=Node("progress",Live).Trim('"');
            if(mark.Length==16 && (good.Count==0 || !good[0].Name.Contains("-"+mark) ||
                files.Any(f=>f.Name.StartsWith("auto-"+date+"-")))) {
                using(var copy=Prepare(null)) {
                    mark=Node("progress",copy.staged).Trim('"');
                    if(mark.Length==16 && copy.Count>0) {
                        string stem=Path.Combine(folder,"auto-"+date+"-"+mark);
                        string dest=stem+".zip";
                        if(File.Exists(dest))dest=stem+"-"+Guid.NewGuid().ToString("N").Substring(0,8)+".zip";
                        copy.Export(dest);
                        var made=new FileInfo(dest);
                        if(!HealthyCopy(made))throw new IOException("新备份未通过复验。");
                        good.Insert(0,made);
                    }
                }
            }
        }
        int keep=Keep;
        foreach(var old in good.Where(f=>!Protected(f)).Skip(keep).ToArray()) {
            old.Refresh();
            if(old.Exists && HealthyCopy(old) && !Protected(old))old.Delete();
            lock(checkLock)verified.Remove(old.FullName);
        }
        DailyStatus=notice+(good.Count>0?"最近有效备份  "+good[0].LastWriteTime.ToString("yyyy-MM-dd HH:mm")+"，轮换 "+keep+" 份，长期保留另计。":"暂无有效快照，有对局后自动备份。");
    }

    // Normal local shutdown only. StopServer has drained the daily task and closed SQLite.
    internal static void SaveExit()
    {
        lock(dailyGate) {
            if(!File.Exists(Live))return;
            foreach(var dir in new[]{Path.Combine(Program.Root,"备份"),Folder}) {
                Directory.CreateDirectory(dir);
                if((File.GetAttributes(dir)&FileAttributes.ReparsePoint)!=0)throw new IOException("备份目录不能是链接。");
            }
            string file=Path.Combine(Folder,"最近退出.zip");
            string temp=Path.Combine(Folder,".exit-"+Guid.NewGuid().ToString("N")+".zip");
            using(var copy=new RoomBackup()) {
                CopyLegacy(Live,copy.staged);
                string keep=null;
                if(File.Exists(file)) {
                    if((File.GetAttributes(file)&FileAttributes.ReparsePoint)!=0)throw new IOException("退出备份不能是链接。");
                    try {
                        using(var prior=new RoomBackup()) {
                            Extract(file,prior.staged);
                            if(Hash(prior.staged)==Hash(copy.staged))return;
                            if(Node("batch",prior.staged)=="[false]")keep=NewName("异常退出备份");
                        }
                    } catch(InvalidDataException) { keep=NewName("异常退出备份"); }
                }
                if(Node("check",copy.staged)=="0")return;
                try {
                    copy.Export(temp);
                    if(File.Exists(file))File.Replace(temp,file,keep);
                    else File.Move(temp,file);
                } finally { RemoveTemp(temp); }
            }
        }
    }

    internal static string NewName(string type)
    {
        return Path.Combine(Folder, type + "-" + DateTime.Now.ToString("yyyyMMdd-HHmmss-fff") + ".zip");
    }

    static IEnumerable<FileInfo> Files(DirectoryInfo directory, bool nested)
    {
        if (!directory.Exists || (directory.Attributes & FileAttributes.ReparsePoint) != 0) yield break;
        foreach (var file in directory.EnumerateFiles()) {
            if ((file.Attributes & FileAttributes.ReparsePoint) != 0) continue;
            if (file.Extension.Equals(".sqlite", StringComparison.OrdinalIgnoreCase)
                || file.Extension.Equals(".zip", StringComparison.OrdinalIgnoreCase)) yield return file;
        }
        if (nested) foreach (var child in directory.EnumerateDirectories()) {
            if (child.Name.Equals("客户端数据", StringComparison.OrdinalIgnoreCase) ||
                child.Name.Equals("ai-cards", StringComparison.OrdinalIgnoreCase)) continue;
            foreach (var file in Files(child, true)) yield return file;
        }
    }

    internal static FileInfo[] List()
    {
        return Files(new DirectoryInfo(Folder), true)
            .Concat(Files(new DirectoryInfo(Path.Combine(Program.Game, "backups")), false))
            .OrderByDescending(file => file.LastWriteTimeUtc).ToArray();
    }

    internal static HashSet<string> Seats(Dictionary<string,string> data){
        var json=new JavaScriptSerializer();
        return new HashSet<string>(json.Deserialize<string[]>(Node("seats",Live,input:json.Serialize(data))));
    }
    internal static bool ValidPin(string key,string digest){
        return File.Exists(Live) && Node("verify-pin",Live,input:key+" "+digest)=="true";
    }
    static string Node(string command, string path, string target = null,string id=null,IEnumerable<string> extra=null,Action<string> report=null,Preparation job=null,string input=null)
    {
        var info = new ProcessStartInfo {
            FileName = Path.Combine(Program.Game, "node", "node.exe"),
            Arguments = "--no-warnings \"" + Path.Combine(Program.Components, "saves.mjs") + "\" " +
                command + " \"" + path + "\"" + (target == null ? "" : " \"" + target + "\"")+(id==null?"":" "+id),
            WorkingDirectory = Program.Game, UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardInput=input!=null, RedirectStandardOutput = true, RedirectStandardError = true,
            StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8
        };
        if(extra!=null)foreach(var arg in extra)info.Arguments+=" \""+arg+"\"";
        info.EnvironmentVariables.Remove("NODE_OPTIONS");
        using (var process = Process.Start(info)) {
            if(input!=null){process.StandardInput.WriteLine(input);process.StandardInput.Close();}
            var output = Task.Run(delegate {
                string line,last="";
                while((line=process.StandardOutput.ReadLine())!=null){
                    if(line.StartsWith("PROGRESS ")){if(report!=null)report("处理对局 "+line.Substring(9));}
                    else last=line;
                }
                return last;
            });
            var errors = process.StandardError.ReadToEndAsync();
            var watch=Stopwatch.StartNew();
            while(!process.WaitForExit(100)){
                if(job!=null)try{job.Check();}catch(OperationCanceledException){
                    try{process.Kill();}catch(InvalidOperationException){}
                    process.WaitForExit(3000);throw;
                }
                if(watch.ElapsedMilliseconds<90000)continue;
                try { process.Kill(); } catch (InvalidOperationException) { }
                process.WaitForExit(3000);
                throw new IOException("读取存档超时，请稍后重试。");
            }
            if (process.ExitCode != 0) throw new IOException(errors.Result.Trim());
            return output.Result.Trim();
        }
    }

    internal static RoomBackup Prepare(string source,Preparation job=null)
    {
        var result = new RoomBackup();
        try {
            if(source!=null)VerifyContent(new FileInfo(source),job);
            if(job!=null&&source!=null)job.Check("1/4　解压或复制备份…");
            if (source == null) Node("snapshot", Live, result.staged,job:job);
            else if (Path.GetExtension(source).Equals(".zip", StringComparison.OrdinalIgnoreCase) || source.EndsWith(".nomadroom",StringComparison.OrdinalIgnoreCase))
                result.Description=Extract(source, result.staged,job);
            else if (Path.GetExtension(source).Equals(".sqlite", StringComparison.OrdinalIgnoreCase)) {
                if (String.Equals(Path.GetFullPath(source), Live, StringComparison.OrdinalIgnoreCase))
                    throw new IOException("请选择备份文件，不能选择当前数据库。");
                CopyLegacy(source, result.staged,job);
            } else throw new InvalidDataException("请选择客户端存档 ZIP 或 SQLite 备份。");
            File.SetAttributes(result.staged, FileAttributes.Normal);
            if(job!=null&&source!=null)job.Check("2/4　校验数据库完整性…");
            result.Count = int.Parse(Node("check", result.staged,job:job), CultureInfo.InvariantCulture);
            if(source!=null) {
                if(job!=null)job.Check("3/4　读取房间标识与范围…");
                string tag=Node("roomtag",result.staged,job:job).Trim('"');
                result.OnlyOne=tag.Length>0 || source.EndsWith(".nomadroom",StringComparison.OrdinalIgnoreCase);
                if(result.OnlyOne && (result.Count!=1 || new JavaScriptSerializer().Deserialize<Row[]>(Node("summary",result.staged,job:job))[0].id!=tag))
                    throw new IOException("单房间包与标记不符。");
            }
            return result;
        } catch { result.Dispose(); throw; }
    }

    // Older backups can contain the still-uncheckpointed WAL. Only open our
    // private copy with SQLite so it cannot create a journal in the old folder.
    static void CopyChecked(Stream input,Stream output,Preparation job){
        byte[] buf=new byte[131072];int count;
        while((count=input.Read(buf,0,buf.Length))>0){
            if(job!=null)job.Check();
            output.Write(buf,0,count);
        }
    }
    static void CopyLegacy(string source, string dest,Preparation job=null)
    {
        using (var original = File.Open(source, FileMode.Open, FileAccess.Read, FileShare.Read)) {
            var journal = new FileInfo(source + "-journal");
            if (journal.Exists && journal.Length > 0)
                throw new IOException("这份旧存档还包含未完成的写入，请改用完整备份。");
            var wal = new FileInfo(source + "-wal");
            if (!wal.Exists || wal.Length == 0) {
                using (var output = File.Open(dest, FileMode.CreateNew, FileAccess.Write)) CopyChecked(original,output,job);
                return;
            }
            using (var copy = new RoomBackup()) {
                using (var output = File.Open(copy.staged, FileMode.CreateNew, FileAccess.Write)) CopyChecked(original,output,job);
                using (var log = wal.Open(FileMode.Open, FileAccess.Read, FileShare.Read))
                using (var output = File.Open(copy.staged + "-wal", FileMode.CreateNew, FileAccess.Write)) CopyChecked(log,output,job);
                Node("snapshot", copy.staged, dest,job:job);
            }
        }
    }

    static string Hash(string path,Preparation job=null)
    {
        using (var input = File.OpenRead(path))
            return BitConverter.ToString(Preparation.Digest(input,job)).Replace("-", "");
    }

    internal string[] Description {get;private set;}
    const string NoteName="description-v1.txt";
    static byte[] EncodeNote(string[] fields,string digest){
        if(fields.Length!=2||fields.Any(x=>x==null||x.Any(char.IsControl))||fields[0].Length>36||fields[1].Length>140)
            throw new InvalidDataException("备份说明格式无效。");
        var utf=new UTF8Encoding(false,true);
        var text=String.Join("\n",fields);
        using(var sha=SHA256.Create())
            return utf.GetBytes(BitConverter.ToString(sha.ComputeHash(utf.GetBytes(digest+"\n"+text))).Replace("-","")+"\n"+text);
    }
    static string[] Extract(string path, string dest,Preparation job=null)
    {
        using (var zip = ZipFile.OpenRead(path)) {
            var db = zip.GetEntry(DbName);
            var sum = zip.GetEntry(DigestName);
            var note=zip.GetEntry(NoteName);
            if (zip.Entries.Count != (note==null?2:3) || db == null || sum == null || sum.Length != 64 ||
                db.Length < 512 || db.Length > 2147483648L)
                throw new InvalidDataException("请选择本客户端导出的完整存档包。");
            string expected;
            using (var input = sum.Open()) {
                byte[] bytes;
                using (var reader = new BinaryReader(input, Encoding.ASCII, true)) bytes = reader.ReadBytes(64);
                if (input.ReadByte() != -1 || bytes.Length != 64) throw new InvalidDataException("校验文件损坏。");
                expected = Encoding.ASCII.GetString(bytes);
            }
            string[] fields=null;
            if(note!=null){
                if(note.Length<66||note.Length>1024)throw new InvalidDataException("备份说明大小异常。");
                byte[] bytes;
                using(var r=new BinaryReader(note.Open()))bytes=r.ReadBytes(1025);
                fields=new UTF8Encoding(false,true).GetString(bytes).Split('\n').Skip(1).ToArray();
                if(bytes.Length!=note.Length||!bytes.SequenceEqual(EncodeNote(fields,expected)))
                    throw new InvalidDataException("备份说明校验失败。");
            }
            using (var input = db.Open())
            using (var output = new FileStream(dest, FileMode.CreateNew, FileAccess.Write)) {
                var buffer = new byte[81920];
                int read;
                while ((read = input.Read(buffer, 0, buffer.Length)) > 0) {
                    if(job!=null)job.Check();
                    if (output.Length + read > db.Length) throw new InvalidDataException("存档大小不符。");
                    output.Write(buffer, 0, read);
                }
                if (output.Length != db.Length) throw new InvalidDataException("存档数据缺失。");
            }
            if (Hash(dest,job) != expected) throw new InvalidDataException("存档校验失败，文件可能已损坏。");
            return fields;
        }
    }

    internal void Export(string path,Preparation job=null,bool seal=true,string[] description=null)
    {
        if ((!Path.GetExtension(path).Equals(".zip", StringComparison.OrdinalIgnoreCase) && !path.EndsWith(".nomadroom",StringComparison.OrdinalIgnoreCase)) || File.Exists(path))
            throw new IOException("请使用新的 ZIP 文件名，以保留原有文件。");
        string folder = Path.GetDirectoryName(path);
        Directory.CreateDirectory(folder);
        string temp = Path.Combine(folder, Guid.NewGuid().ToString("N") + ".tmp");
        try {
            using (var zip = ZipFile.Open(temp, ZipArchiveMode.Create)) {
                using(var input=File.OpenRead(staged))
                using(var output=zip.CreateEntry(DbName,CompressionLevel.Fastest).Open()){
                    var block=new byte[131072];int n,last=-1;
                    while((n=input.Read(block,0,block.Length))>0){
                        int p=(int)(100L*input.Position/input.Length);
                        if(job!=null)job.Check(last==p?null:"正在备份 "+p+"%");last=p;
                        output.Write(block,0,n);
                    }
                }
                string digest=Hash(staged,job);
                if(description!=null)using(var stream=zip.CreateEntry(NoteName).Open()){
                    var data=EncodeNote(description,digest);
                    stream.Write(data,0,data.Length);
                }
                using (var stream = zip.CreateEntry(DigestName).Open()) {
                    var bytes = Encoding.ASCII.GetBytes(digest);
                    stream.Write(bytes, 0, bytes.Length);
                }
            }
            if(job!=null)job.Check("正在复核备份…");
            using (var test = new RoomBackup()) Extract(temp, test.staged,job);
            if(job!=null && seal)job.Seal();
            File.Move(temp, path);
        } finally { RemoveTemp(temp); }
    }

    static void RequireStopped(bool rollback)
    {
        using (File.Open(Live, FileMode.Open, FileAccess.Read, FileShare.None)) { }
        foreach (var suffix in Journals) {
            if (!File.Exists(Live + suffix)) continue;
            using (var file = File.Open(Live + suffix, FileMode.Open, FileAccess.Read, FileShare.None))
                if (!rollback && suffix != "-shm" && file.Length != 0)
                    throw new IOException("本机数据库尚未完全关闭，请重新启动游戏后重试。");
        }
    }

    // A read-only SQLite connection may leave empty WAL and shared memory
    // files behind. Never attach these to a different database. Failed starts
    // can leave a new WAL too, which belongs to the failed restore only.
    static void Replace(string path, bool rollback)
    {
        RequireStopped(rollback);
        var moved = new List<string>();
        string detached = path + ".detached";
        try {
            foreach (var suffix in Journals) {
                if (!File.Exists(Live + suffix)) continue;
                File.Move(Live + suffix, detached + suffix);
                moved.Add(suffix);
            }
            File.Replace(path, Live, null);
        } catch {
            foreach (var suffix in moved) File.Move(detached + suffix, Live + suffix);
            throw;
        }
        foreach (var suffix in moved) RemoveTemp(detached + suffix);
    }

    static readonly Dictionary<string,Tuple<string,Row[]>> timeline=new Dictionary<string,Tuple<string,Row[]>>();
    internal static int TimelineCalls;
    internal static Dictionary<string,Row[]> ScanTimeline(FileInfo[] batch,System.Threading.CancellationToken token){
        var results=new Dictionary<string,Row[]>();
        var work=new List<Tuple<FileInfo,string,RoomBackup>>();
        var job=new Preparation(s=>{});
        using(token.Register(()=>job.Cancel()))
        try{
            foreach(var f in batch){
                token.ThrowIfCancellationRequested();
                string stamp=Stamp(f);
                Tuple<string,Row[]> hit;
                lock(timeline)if(timeline.TryGetValue(f.FullName,out hit) && hit.Item1==stamp){results[f.FullName]=hit.Item2;continue;}
                var copy=new RoomBackup();
                try{
                    if(f.Extension.Equals(".sqlite",StringComparison.OrdinalIgnoreCase))CopyLegacy(f.FullName,copy.staged,job);
                    else Extract(f.FullName,copy.staged,job);
                    work.Add(Tuple.Create(f,stamp,copy));
                }catch(OperationCanceledException){copy.Dispose();throw;}catch(Exception){copy.Dispose();}
            }
            token.ThrowIfCancellationRequested();
            if(work.Count>0){
                TimelineCalls++;
                var groups=new JavaScriptSerializer{MaxJsonLength=16777216}.Deserialize<Row[][]>(Node("timelines",work[0].Item3.staged,extra:work.Skip(1).Select(x=>x.Item3.staged),job:job));
                for(int i=0;i<work.Count;i++){
                    token.ThrowIfCancellationRequested();
                    var f=work[i].Item1;f.Refresh();
                    if(groups[i]==null || !f.Exists || Stamp(f)!=work[i].Item2)continue;
                    results[f.FullName]=groups[i];
                    lock(timeline){
                        timeline.Remove(f.FullName);
                        if(groups[i].Length>12000)continue;
                        while(timeline.Count>=1024||timeline.Values.Sum(v=>v.Item2.Length)+groups[i].Length>12000)
                            timeline.Remove(timeline.Keys.First());
                        timeline[f.FullName]=Tuple.Create(work[i].Item2,groups[i]);
                    }
                }
            }
            return results;
        }finally{foreach(var e in work)e.Item3.Dispose();}
    }
    internal static Row[] TimelineRows(string source) {
        using(var copy=new RoomBackup()) {
            if(source.EndsWith(".sqlite",StringComparison.OrdinalIgnoreCase))CopyLegacy(source,copy.staged);
            else Extract(source,copy.staged);
            return new JavaScriptSerializer().Deserialize<Row[]>(Node("timeline",copy.staged));
        }
    }
    string priorPath, priorHash;
    static string Receipt {get{return Path.Combine(Folder,"最近恢复.txt");}}
    internal static string Pending {get{return Path.Combine(Folder,"恢复中.txt");}}
    string scope="";
    internal static void RecoverRestore(){
        if(!File.Exists(Pending))return;
        RequireStopped(true);
        if(new FileInfo(Pending).Length>1024)throw new IOException("恢复记录异常，请保留现场。");
        var p=File.ReadAllLines(Pending);
        string room;
        if(p.Length!=6 || ReadReceipt(p.Take(3).ToArray(),out room)==null)throw new IOException("恢复记录不完整，请保留现场。");
        Node("check",Live);
        var digest=Hash(Live);
        if(digest==p[4] || Node("progress",Live)==p[5] && digest!=p[3])WriteReceipt(p.Take(3).ToArray());
        else if(digest!=p[3])throw new IOException("存档与恢复记录不符，请保留恢复前备份和现场。");
        File.Delete(Pending);
    }
    internal void RecordRestore(string room) {
        if(!installed || priorPath==null)throw new IOException("未找到恢复前备份。");
        if(room!="")CheckId(room);
        if(added!=null)room=added;
        WriteReceipt(new[]{Path.GetFileName(priorPath),room,priorHash});
        File.Delete(Pending);
    }
    static void WriteReceipt(string[] receipt){
        string temp=Receipt+"."+Guid.NewGuid().ToString("N");
        try {
            File.WriteAllLines(temp,receipt);
            if(File.Exists(Receipt))File.Replace(temp,Receipt,null);
            else File.Move(temp,Receipt);
        } finally { RemoveTemp(temp); }
    }
    internal static FileInfo LastRestore(out string room) {
        room="";
        if(!File.Exists(Receipt) || new FileInfo(Receipt).Length>512)return null;
        return ReadReceipt(File.ReadAllLines(Receipt),out room);
    }
    static FileInfo ReadReceipt(string[] lines,out string room){
        room="";
        if(lines.Length!=3 || !System.Text.RegularExpressions.Regex.IsMatch(lines[0],@"\A恢复前-\d{8}-\d{6}-\d{3}\.zip\z"))return null;
        room=lines[1]; if(room!="" && !System.Text.RegularExpressions.Regex.IsMatch(room,@"\A\+[A-Z0-9]{6}:[a-f0-9]{64}-[a-f0-9]{64}\z"))CheckId(room);
        var file=new FileInfo(Path.Combine(Folder,lines[0]));
        if(!file.Exists || (file.Attributes & FileAttributes.ReparsePoint)!=0 || Hash(file.FullName)!=lines[2])
            throw new IOException("上次恢复前备份已变化，不能撤销。");
        return file;
    }

    internal void Install(Action<string> report)
    {
        report("正在保护当前对局…");
        RequireStopped(false);
        if (reviewed != null && Node("progress", Live) != reviewed)
            throw new IOException("预览后房间有变化，请重新核对。");
        if(mergeBaseline!=null && Hash(Live)!=mergeBaseline)throw new IOException("存档有变化。");
        previous = new RoomBackup();
        File.Copy(Live, previous.staged);
        priorPath=NewName("恢复前");
        previous.Export(priorPath);
        priorHash=Hash(priorPath);
        report("正在替换房间数据库…");
        if (Hash(Live) != Hash(previous.staged)) throw new IOException("存档在恢复期间发生变化，已停止。");
        if(!File.Exists(Migration.Pending)){
            string temp=Pending+"."+Guid.NewGuid().ToString("N");
            try{
                File.WriteAllLines(temp,new[]{Path.GetFileName(priorPath),added??scope,priorHash,Hash(previous.staged),Hash(staged),Node("progress",staged)});
                using(var f=File.OpenWrite(temp))f.Flush(true);
                File.Move(temp,Pending);
            }finally{RemoveTemp(temp);}
        }
        Replace(staged, false);
        installed = true;
    }

    internal void RecoverInterrupted()
    {
        // Preserve the interrupted database before restoring the verified pre-import snapshot.
        RequireStopped(true);
        using(var copy=Prepare(null))copy.Export(NewName("中断现场"));
        Replace(staged,true);
    }

    static void CheckId(string id)
    {
        if(!System.Text.RegularExpressions.Regex.IsMatch(id??"", @"\A[A-Z0-9]{6}\z")) throw new IOException("请选择一个有效房间。");
    }
    internal static void ExportSingle(string id,string path,string expected,Preparation job=null)
    {
        CheckId(id);
        if(!path.EndsWith(".nomadroom",StringComparison.OrdinalIgnoreCase) || File.Exists(path))
            throw new IOException("请使用新的 .nomadroom 文件名。");
        using(var current=Prepare(null,job))
        using(var single=new RoomBackup()) {
            if(expected==null || expected.Length!=31 || !new JavaScriptSerializer().Deserialize<Row[]>(Node("list",current.staged,job:job)).Any(x=>x.id==id && x.MemoKey==expected))
                throw new IOException("原对局已变化或缺少创建标识，请刷新后重新选择。");
            Node("single",current.staged,single.staged,id,job:job);
            if(Node("check",single.staged,job:job)!="1")throw new IOException("单房间包验证失败。");
            single.Export(path,job);
        }
    }
    internal void KeepRooms(string[] ids,Action<string> report,Preparation job=null){
        using(var part=new RoomBackup()){
            Node("subset",staged,part.staged,extra:ids,report:report,job:job);
            if(Node("check",part.staged,job:job)!=ids.Length.ToString())throw new IOException("导出房间数量不符。");
            File.Replace(part.staged,staged,null);
            Count=ids.Length;
        }
    }
    internal bool OnlyOne { get; private set; }
    internal void InstallSingle(string id,Action<string> report)
    {
        CheckId(id);
        scope=id;
        RequireStopped(false);
        if(reviewed==null || Node("progress",Live)!=reviewed)
            throw new IOException("预览后房间有变化，请重新核对。");
        using(var merged=new RoomBackup()) {
            // Always merge into a stopped, current copy so other rooms cannot be rolled back.
            File.Copy(Live,merged.staged);
            string before=Hash(merged.staged);
            if(!Rooms().Any(r=>r.id==id))added="+"+id+":"+Stamp(staged,id);
            Node("merge",staged,merged.staged,id);
            Node("check",merged.staged);
            if(Hash(Live)!=before)throw new IOException("当前存档有变化，已取消恢复。");
            File.Replace(merged.staged,staged,null);
            mergeBaseline=before;
        }
        Install(report);
    }
    string added,removal;
    static string Stamp(string file,string id){CheckId(id);return Node("stamp",file,id).Trim('"');}
    internal string ReviewRemoval(string id,string expected){
        reviewed=Node("progress",Live);
        removal=Stamp(Live,id);
        if(removal.Split('-')[0]!=expected.Split('-')[0] || PreviewContains(id))throw new IOException("无法确认是同一新增对局，已停止。");
        return (expected==removal?"导入后进度未变化。":"注意，导入后已有变化，撤销会丢失新进度！")+" 当前"+Rooms().Single(x=>x.id==id).progress;
    }
    bool PreviewContains(string id){return new JavaScriptSerializer().Deserialize<Row[]>(Node("summary",staged)).Any(x=>x.id==id);}
    internal void RemoveAdded(string id,Action<string> report){
        RequireStopped(false);
        scope=id;
        File.Copy(Live,staged,true);
        mergeBaseline=Hash(staged);
        if(removal==null || Stamp(staged,id)!=removal)throw new IOException("房间已变化，请重新确认。");
        Node("remove",staged,id);
        Install(report);
    }
    string mergeBaseline;
    internal void Rollback()
    {
        if (!installed) return;
        Replace(previous.staged, true);
        installed = false;
        File.Delete(Pending);
    }

    static void RemoveTemp(string path)
    {
        try { File.Delete(path); }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }

    public void Dispose()
    {
        if (previous != null) previous.Dispose();
        foreach (var suffix in Journals) RemoveTemp(staged + suffix);
        RemoveTemp(staged);
    }
}

internal sealed class ArchiveTabs:TabControl {
    protected override void WndProc(ref Message m){
        base.WndProc(ref m);
        if((m.Msg!=15&&m.Msg!=791&&m.Msg!=792)||!IsHandleCreated||DrawMode!=TabDrawMode.OwnerDrawFixed||TabCount==0)return;
        var end=GetTabRect(TabCount-1);
        if(end.Right+3>=ClientSize.Width)return;
        using(var g=m.Msg==15||m.WParam==IntPtr.Zero?Graphics.FromHwnd(Handle):Graphics.FromHdc(m.WParam))
        using(var brush=new SolidBrush(Frontier.Paper))
            g.FillRectangle(brush,end.Right+3,0,ClientSize.Width-end.Right-3,end.Bottom);
    }
    public ArchiveTabs(){
        if(!SystemInformation.HighContrast)DrawMode=TabDrawMode.OwnerDrawFixed;
    }
    protected override void OnDrawItem(DrawItemEventArgs e){
        if(e.Index<0||e.Index>=TabCount)return;
        bool selected=e.Index==SelectedIndex;
        var r=e.Bounds;
        using(var brush=new SolidBrush(selected?Frontier.Ink:Frontier.Paper))e.Graphics.FillRectangle(brush,r);
        if(selected)using(var mark=new SolidBrush(Frontier.Gold))e.Graphics.FillRectangle(mark,r.Left,r.Bottom-3,r.Width,3);
        TextRenderer.DrawText(e.Graphics,TabPages[e.Index].Text,Font,r,selected?Frontier.White:Frontier.TextInk,
            TextFormatFlags.VerticalCenter|TextFormatFlags.HorizontalCenter|TextFormatFlags.SingleLine);
        if(Focused&&selected)e.DrawFocusRectangle();
    }
}
