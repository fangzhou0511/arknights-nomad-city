using System;
using System.Linq;
using System.Drawing;
using System.Collections.Generic;
using System.IO;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using System.Text.RegularExpressions;

// Only these explicit native fields are eligible. No WebView form interception.
internal static class InputHistory {
    static readonly string[] keys={"host","alias","friend","backup","description","memo","player"};
    internal static string[] Switches{get{return new[]{"suggestions"}.Concat(keys.Select(k=>"history-off-"+k)).ToArray();}}
    static string FileName{get{return Path.Combine(Program.Profile,"input-history-v1.json");}}
    static readonly object gate=new object();
    static bool Allowed(string key,string text){
        if(!keys.Contains(key)||String.IsNullOrWhiteSpace(text)||text.Length>140||text.Any(Char.IsControl))return false;
        if(key=="host")return LobbyPage.FavoriteKey(text)==text;
        if(key=="friend")return Regex.IsMatch(text,@"^\d{1,3}(\.\d{1,3}){3}$");
        return !(key=="alias"&&!LobbyPage.AliasOK(text))&&!Regex.IsMatch(text,@"[:：][/\\]|[/\\]room|[?#@]|password|token|secret|口令|密码|密钥|邀请码|验证码|^[A-Za-z0-9_-]{24,}$",RegexOptions.IgnoreCase);
    }
    static Dictionary<string,string[]> Load(){
        var f=new FileInfo(FileName);
        var data=new Dictionary<string,string[]>();
        if(f.Exists && f.Length<=131072){
            var raw=new JavaScriptSerializer().Deserialize<Dictionary<string,string[]>>(File.ReadAllText(f.FullName));
            if(raw!=null)foreach(var p in raw)if(p.Value!=null){
                string key=p.Key.StartsWith("pin-")?p.Key.Substring(4):p.Key;
                if(keys.Contains(key))data[p.Key]=p.Value.Where(x=>Allowed(key,x)).Distinct(StringComparer.OrdinalIgnoreCase).Take(12).ToArray();
            }
        }
        return data;
    }
    static bool Enabled(string key){return Desk.Option("suggestions",true)&&!Desk.Option("history-off-"+key,false);}
    static bool Same(string a,string b){return String.Equals(a,b,StringComparison.OrdinalIgnoreCase);}
    static string[] Values(Dictionary<string,string[]> data,string key){return data.ContainsKey(key)?data[key]:new string[0];}
    static string[] Sort(Dictionary<string,string[]> data,string key,IEnumerable<string> values){
        var pins=Values(data,"pin-"+key);
        return values.OrderByDescending(v=>pins.Any(x=>Same(x,v))).Take(12).ToArray();
    }
    static bool Toggle(string key,string value){
        lock(gate)try{
            var d=Load();
            if(!Values(d,key).Contains(value))return false;
            var pins=Values(d,"pin-"+key);
            d["pin-"+key]=pins.Any(x=>Same(x,value))?pins.Where(x=>!Same(x,value)).ToArray():pins.Concat(new[]{value}).ToArray();
            Desk.AtomicText(FileName,new JavaScriptSerializer().Serialize(d));return true;
        }catch{return false;}
    }
    internal static void Manage(Form parent,float scale){
        using(var f=new Form{Text="自动填充  ·  本机输入记录",Font=parent.Font,StartPosition=FormStartPosition.CenterParent,
            BackColor=Frontier.Paper,AutoScaleMode=AutoScaleMode.None,ClientSize=new Size(640,440)}){
            var master=new CheckBox{AutoSize=true,Text="保存并显示本机输入建议",Checked=Desk.Option("suggestions",true)};
            var field=new CheckBox{AutoSize=true,Text="启用当前栏"};
            var picker=new DeskSelect{DropDownStyle=ComboBoxStyle.DropDownList,Width=118,AccessibleName="输入栏"};
            picker.Items.AddRange(new[]{"主机地址","主机别名","朋友 IP","备份名称","备份说明","房间备注","玩家筛选"});picker.SelectedIndex=0;
            var query=new TextBox{Width=180,AccessibleName="查找记录"};
            var rows=new ListView{Dock=DockStyle.Fill,FullRowSelect=true,MultiSelect=false,HideSelection=false,View=View.Details,ShowItemToolTips=true};
            rows.Columns.Add("状态",80);rows.Columns.Add("内容",500);Frontier.Table(rows,30);
            rows.Resize+=delegate{rows.Columns[1].Width=Math.Max(120,rows.Width-rows.Columns[0].Width-24);};
            var top=new FlowLayoutPanel{AutoSize=true,Dock=DockStyle.Top,Padding=new Padding(8)};
            top.Controls.AddRange(new Control[]{master,field});top.SetFlowBreak(field,true);
            top.Controls.AddRange(new Control[]{picker,new Label{Text="搜索",AutoSize=true,Margin=new Padding(8,6,0,0)},query});
            var bar=new FlowLayoutPanel{AutoSize=true,Dock=DockStyle.Bottom,Padding=new Padding(6)};
            var info=new Label{Text="  每栏最多 12 条，明文保存在本机。请勿填写口令。关闭后已有记录保留。",Dock=DockStyle.Bottom,Height=32,TextAlign=ContentAlignment.MiddleLeft};
            bool busy=false;
            Func<string> key=()=>keys[picker.SelectedIndex];
            Action fail=()=>Notice.Show(f,"操作失败，请检查本机记录和目录权限。");
            Action render=delegate{
                busy=true;rows.Items.Clear();field.Checked=!Desk.Option("history-off-"+key(),false);field.Enabled=master.Checked;
                try{
                    var d=Load();var pins=Values(d,"pin-"+key());
                    foreach(var v in Sort(d,key(),Values(d,key())))if(v.IndexOf(query.Text.Trim(),StringComparison.OrdinalIgnoreCase)>=0)
                        rows.Items.Add(new ListViewItem(new[]{pins.Any(x=>Same(x,v))?"★ 置顶":"最近",v}){Tag=v,ToolTipText=v});
                }catch{fail();}finally{busy=false;}
            };
            master.CheckedChanged+=delegate{
                if(busy)return;
                if(!Desk.SetOption("suggestions",master.Checked)){busy=true;master.Checked=!master.Checked;busy=false;fail();}
                render();
            };
            field.CheckedChanged+=delegate{if(!busy&&!Desk.SetOption("history-off-"+key(),!field.Checked)){render();fail();}};
            picker.SelectedIndexChanged+=delegate{query.Clear();render();};query.TextChanged+=delegate{render();};
            Action<bool> modify=pin=>{
                if(rows.SelectedItems.Count!=1)return;
                string v=(string)rows.SelectedItems[0].Tag;
                if(!(pin?Toggle(key(),v):Change(key(),v,true)))fail();render();
            };
            Action<bool> erase=all=>{
                if(Notice.Show(f,all?"删除所有栏的建议和置顶？收藏及存档保留。":"清空当前栏的全部建议和置顶？","清空输入记录",MessageBoxButtons.OKCancel)!=DialogResult.OK)return;
                if(!(all?Clear():Change(key(),null,true)))fail();render();
            };
            var finish=Desk.Button("完成",delegate{f.Close();});Frontier.ActionStyle(finish,true);
            bar.Controls.AddRange(new Control[]{Desk.Button("置顶 / 取消",()=>modify(true)),Desk.Button("删除",()=>modify(false)),Desk.Button("清空此栏",()=>erase(false)),Desk.Button("清空输入记录",()=>erase(true)),finish});
            f.Controls.AddRange(new Control[]{rows,info,bar,top,Frontier.Banner("自动填充","DISTRICT 105    /    LOCAL HISTORY")});
            f.Scale(new SizeF(scale,scale));var area=Screen.FromControl(parent).WorkingArea;
            f.Size=new Size(Math.Min(f.Width,area.Width-20),Math.Min(f.Height,area.Height-20));
            Frontier.Skin(f);render();f.ShowDialog(parent);
        }
    }
    internal static string[] Read(string key){
        lock(gate)try{
            string[] values;
            var data=Load();
            if(Enabled(key)&&data.TryGetValue(key,out values))return Sort(data,key,values);
        }catch{}
        return new string[0];
    }
    internal static bool Change(string key,string value,bool remove=false){
        lock(gate)try{
            if(!remove&&(!Enabled(key)||!Allowed(key,value)))return false;
            var data=Load();string[] before;
            if(!data.TryGetValue(key,out before))before=new string[0];
            var items=before.Where(x=>!String.Equals(x,value,StringComparison.OrdinalIgnoreCase));
            if(remove&&value==null)data.Remove(key);
            else data[key]=Sort(data,key,remove?items:new[]{value}.Concat(items));
            if(remove){
                if(value==null)data.Remove("pin-"+key);
                else data["pin-"+key]=Values(data,"pin-"+key).Where(x=>!Same(x,value)).ToArray();
            }
            Desk.AtomicText(FileName,new JavaScriptSerializer().Serialize(data));
            return true;
        }catch{return false;}
    }
    internal static bool Clear(){
        lock(gate)try{File.Delete(FileName);return true;}catch(DirectoryNotFoundException){return true;}catch{return false;}
    }
    internal static void Backup(string[] fields){
        Change("backup",fields[0]);Change("description",fields[1]);
    }
}

internal sealed class SuggestBox:TextBox {
    internal Func<string,string> Describe=x=>x;
    internal Action<string> Picked;
    readonly string field;
    Suggestions menu;
    bool filling,composing;
    string undo;
    internal Func<Action> BeforePick;
    Action undoLinked;
    protected override void WndProc(ref Message m){
        if(m.Msg==0x10D){composing=true;Dismiss();}
        base.WndProc(ref m);
        if(m.Msg==0x10E){
            composing=false;
            if(Focused&&Modified&&!IsDisposed)Open(false);
        }
    }
    internal SuggestBox(string key){field=key;}
    [System.Runtime.InteropServices.DllImport("user32.dll",CharSet=System.Runtime.InteropServices.CharSet.Unicode)]
    static extern IntPtr SendMessage(IntPtr h,int msg,IntPtr w,string text);
    internal static void Cue(TextBox box,string text){
        box.HandleCreated+=delegate{SendMessage(box.Handle,0x1501,(IntPtr)1,text);};
        if(box.IsHandleCreated)SendMessage(box.Handle,0x1501,(IntPtr)1,text);
    }
    protected override void OnHandleCreated(EventArgs e){
        base.OnHandleCreated(e);
        if(field=="host"||field=="alias")SendMessage(Handle,0x1501,(IntPtr)1,field=="host"?"例如 192.168.1.8:3000":"例如 周末联机");
    }
    protected override void OnClick(EventArgs e){base.OnClick(e);Open(!Modified);}
    protected override void OnEnter(EventArgs e){base.OnEnter(e);Open(true);}
    protected override void OnLeave(EventArgs e){composing=false;Dismiss();base.OnLeave(e);}
    protected override void OnTextChanged(EventArgs e){
        if(!filling){undo=null;undoLinked=null;}
        base.OnTextChanged(e);
        if(!filling&&Focused&&Modified)Open(false);
    }
    protected override void Dispose(bool disposing){if(disposing)Dismiss();base.Dispose(disposing);}
    internal void Dismiss(){if(menu!=null){var old=menu;menu=null;old.Dispose();}}
    internal void Open(bool all){
        Form form=FindForm();if(form==null||!form.Visible||!Enabled||ReadOnly||filling||composing)return;
        if(menu==null||menu.IsDisposed){
            var items=InputHistory.Read(field);
            if(items.Length==0)return;
            menu=new Suggestions(this,form,items);
        }
        menu.Filter(all?"":Text.Trim());
    }
    protected override bool ProcessCmdKey(ref Message msg,Keys key){
        if(composing)return base.ProcessCmdKey(ref msg,key);
        if(key==(Keys.Control|Keys.Z)&&undo!=null){
            filling=true;
            try{Dismiss();Text=undo;undo=null;if(undoLinked!=null)undoLinked();undoLinked=null;Select(TextLength,0);}
            finally{filling=false;}
            return true;
        }
        if(menu==null&&(key==Keys.Down||key==(Keys.Alt|Keys.Down)))Open(true);
        if(menu!=null && menu.Visible && menu.HandleKey(key))return true;
        return base.ProcessCmdKey(ref msg,key);
    }
    internal sealed class Suggestions:Form {
        readonly SuggestBox box;
        readonly Form parent;
        readonly int row;
        string[] source,items;
        int index=-1,first;
        int page=5;
        string query;
        readonly ToolTip tip=new ToolTip{ShowAlways=true};
        int Count{get{return Math.Min(page,items.Length);}}
        internal Suggestions(SuggestBox target,Form owner,string[] values){
            box=target;parent=owner;source=values;
            AutoScaleMode=AutoScaleMode.None;FormBorderStyle=FormBorderStyle.None;
            ShowInTaskbar=false;StartPosition=FormStartPosition.Manual;
            Font=box.Font;row=Math.Max(30,Font.Height*2);DoubleBuffered=true;BackColor=Frontier.Surface;
            Cursor=Cursors.Hand;Text="本机输入建议";AccessibleName=Text;
            parent.Deactivate+=CloseMenu;parent.LocationChanged+=CloseMenu;parent.Resize+=CloseMenu;
            box.LocationChanged+=CloseMenu;box.VisibleChanged+=CloseMenu;
            box.MouseWheel+=Wheel;
        }
        void CloseMenu(object s,EventArgs e){box.Dismiss();}
        protected override void Dispose(bool disposing){
            if(disposing){
                tip.Dispose();parent.Deactivate-=CloseMenu;parent.LocationChanged-=CloseMenu;parent.Resize-=CloseMenu;
                box.LocationChanged-=CloseMenu;box.VisibleChanged-=CloseMenu;box.MouseWheel-=Wheel;
            }
            base.Dispose(disposing);
        }
        protected override bool ShowWithoutActivation{get{return true;}}
        protected override CreateParams CreateParams{get{var p=base.CreateParams;p.ExStyle|=0x08000080;return p;}}
        protected override void WndProc(ref Message m){
            if(m.Msg==0x21){m.Result=(IntPtr)3;return;}
            base.WndProc(ref m);
        }
        internal void Filter(string term){
            query=term;tip.Hide(this);
            items=source.Where(x=>x.IndexOf(term,StringComparison.OrdinalIgnoreCase)>=0||
                box.Describe(x).IndexOf(term,StringComparison.OrdinalIgnoreCase)>=0).ToArray();
            if(items.Length==0){box.Dismiss();return;}
            index=-1;first=0;
            var area=Screen.FromControl(box).WorkingArea;
            var anchor=box.RectangleToScreen(box.ClientRectangle);
            int below=area.Bottom-anchor.Bottom-5,upper=anchor.Top-area.Top-row-5;
            int desired=(Math.Min(5,items.Length)+1)*row+2;
            bool above=(below<desired&&upper>below)||
                (anchor.Bottom+desired+5>parent.Bottom&&upper>=desired&&anchor.Top-row-5-desired>=parent.Top);
            page=Math.Min(5,((above?upper:below)-2)/row-1);
            if(page<1){box.Dismiss();return;}
            int h=(Count+1)*row+2,w=Math.Min(area.Width,Math.Max(box.Width,row*(box.field=="host"||box.field=="alias"?11:8)));
            int y=above?anchor.Top-row-5-h:anchor.Bottom+5;
            Bounds=new Rectangle(Math.Max(area.Left,Math.Min(area.Right-w,anchor.Left-1)),Math.Max(area.Top,y),w,h);
            if(!Visible)Show(parent);Invalidate();
        }
        void Fill(int n){
            var value=items[n];box.filling=true;
            box.undo=box.Text;box.undoLinked=box.BeforePick==null?null:box.BeforePick();
            try{box.Dismiss();box.Focus();box.Text=value;if(box.Picked!=null)box.Picked(value);box.Select(box.TextLength,0);}
            finally{box.filling=false;}
        }
        void Forget(int n){
            if(!InputHistory.Change(box.field,n<0?null:items[n],true)){
                box.Dismiss();Notice.Show(parent,"删除失败，请检查客户端数据目录权限。");return;
            }
            if(n<0){box.Dismiss();return;}
            source=source.Where(x=>x!=items[n]).ToArray();Filter(query);
        }
        internal bool HandleKey(Keys key){
            if(key==Keys.Escape){box.Dismiss();return true;}
            if((key==Keys.Enter||key==Keys.Tab) && index>=0){Fill(index);return true;}
            if(key==(Keys.Shift|Keys.Delete)&&index>=0){Forget(index);return true;}
            if(key!=Keys.Up&&key!=Keys.Down&&key!=(Keys.Alt|Keys.Down))return false;
            index=index<0?(key==Keys.Up?items.Length-1:0):(index+(key==Keys.Up?-1:1)+items.Length)%items.Length;
            tip.Hide(this);first=Math.Max(index-Count+1,Math.Min(index,first));Invalidate();return true;
        }
        void Wheel(object s,MouseEventArgs e){
            tip.Hide(this);first=Math.Max(0,Math.Min(items.Length-Count,first-Math.Sign(e.Delta)));index=-1;Invalidate();
        }
        protected override void OnMouseWheel(MouseEventArgs e){Wheel(this,e);}
        protected override void OnMouseLeave(EventArgs e){index=-1;Invalidate();base.OnMouseLeave(e);}
        protected override void OnMouseMove(MouseEventArgs e){int next=e.Y/row<Count?first+e.Y/row:-1;
            if(next==index)return;
            index=next;tip.Hide(this);
            if(index>=0&&TextRenderer.MeasureText(box.Describe(items[index]),Font).Width>Width-row-14)
                tip.Show(box.Describe(items[index]),this,8,(index-first+1)*row,5000);
            Invalidate();}
        protected override void OnMouseDown(MouseEventArgs e){
            if(e.Button!=MouseButtons.Left)return;
            int n=e.Y/row;
            if(n>=Count){if(e.X>Width-row*3)Forget(-1);else box.Dismiss();}
            else if(e.X>=Width-row)Forget(first+n);else Fill(first+n);
        }
        protected override void OnPaint(PaintEventArgs e){
            var g=e.Graphics;
            var flags=TextFormatFlags.VerticalCenter|TextFormatFlags.EndEllipsis|TextFormatFlags.NoPrefix|TextFormatFlags.SingleLine;
            using(var bg=new SolidBrush(Frontier.Ink))
            using(var active=new SolidBrush(Frontier.Highlight))
            using(var line=new Pen(Frontier.Edge)){
                for(int i=0;i<Count;i++){
                    int y=i*row+1;
                    if(index==first+i)g.FillRectangle(active,0,y,Width,row);
                    var label=box.Describe(items[first+i]);
                    var area=new Rectangle(10,y,Width-row-14,row);
                    int split=label.LastIndexOf(" · ",StringComparison.Ordinal);
                    if(split>0&&label!=items[first+i]&&TextRenderer.MeasureText(label,Font).Width+8<=area.Width){
                        var address=label.Substring(split+3);
                        int width=TextRenderer.MeasureText(address,Font).Width;
                        TextRenderer.DrawText(g,address,Font,area,Desk.Brown,flags|TextFormatFlags.Right);
                        area.Width-=width+6;
                        label=label.Substring(0,split);
                    }
                    TextRenderer.DrawText(g,label,Font,area,Frontier.TextInk,flags);
                    TextRenderer.DrawText(g,"×",Font,new Rectangle(Width-row,y,row,row),Frontier.TextInk,flags|TextFormatFlags.HorizontalCenter);
                    g.DrawLine(line,10,y+row-1,Width-10,y+row-1);
                }
                var footer=new Rectangle(0,1+Count*row,Width,row);
                g.FillRectangle(bg,footer);
                string range=(first>0?" ↑ ":"  ")+(first+Count<items.Length?"↓ ":"")+"本机记录  "+(first+1)+"–"+(first+Count)+" / "+items.Length;
                int left=TextRenderer.MeasureText(range,Font).Width+5;
                int right=row*3;
                var center=new Rectangle(left,footer.Y,Width-left-right,row);
                var clear=new Rectangle(Width-right,footer.Y,right,row);
                TextRenderer.DrawText(g,range,Font,new Rectangle(0,footer.Y,Width-right,row),Frontier.Gold,flags);
                string keys="↑↓ 选择   Tab 填入";
                if(center.Width>=TextRenderer.MeasureText(keys,Font).Width)
                    TextRenderer.DrawText(g,keys,Font,center,Frontier.White,flags|TextFormatFlags.HorizontalCenter);
                TextRenderer.DrawText(g,"清空此栏  ",Font,clear,Frontier.White,flags|TextFormatFlags.Right);
                g.DrawRectangle(line,0,0,Width-1,Height-1);
            }
        }
    }
}
