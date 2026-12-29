using System;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Windows.Forms;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;
using System.Reflection;
using System.Collections.Generic;
internal static class Harness {
    static void Check(bool ok,string what){if(!ok)throw new Exception(what);Console.WriteLine("OK "+what);}
    static async Task LoopbackReceipt(string[] codes,string expected){
        var ip=System.Net.IPAddress.Loopback;
        using(var receiver=new System.Net.Sockets.UdpClient(new System.Net.IPEndPoint(ip,43857))){
            var link=new LobbyNetwork("test",ip,System.Net.IPAddress.Parse("255.0.0.0"),1,false);
            var log=new List<string>();
            var task=InvitationInbox.Track(link,ip,"/room/ABCDEF",log.Add);
            var incoming=receiver.ReceiveAsync();
            Check(await Task.WhenAny(incoming,Task.Delay(3500))==incoming,"loopback packet");
            foreach(string code in codes){
                var data=System.Text.Encoding.ASCII.GetBytes("NOMAD-CITY/2 ABCDEF "+code);
                await receiver.SendAsync(data,data.Length,incoming.Result.RemoteEndPoint);
            }
            Check(await Task.WhenAny(task,Task.Delay(3500))==task,"receipt finished");
            await task;
            Check(string.Join("|",log)==expected,"UDP "+expected);
        }
    }
    static System.Collections.Generic.IEnumerable<Control> All(Control c){
        yield return c;
        foreach(Control child in c.Controls)foreach(Control part in All(child))yield return part;
    }
    [System.Runtime.InteropServices.DllImport("user32.dll")]static extern int GetGuiResources(IntPtr handle,int flag);
    [System.Runtime.InteropServices.DllImport("user32.dll")]static extern IntPtr SendMessage(IntPtr h,int msg,IntPtr w,IntPtr l);
    // Test real WebView2 pause/resume on loopback. Use the client's normal download event handler.
    static async Task DownloadTest(GameWindow w,CoreWebView2Environment env){
        const int total=4194304;
        var listener=new System.Net.Sockets.TcpListener(System.Net.IPAddress.Loopback,0);
        listener.Start();
        string url="http://127.0.0.1:"+((System.Net.IPEndPoint)listener.LocalEndpoint).Port+"/pause.txt";
        string dest=Path.Combine(Path.GetTempPath(),"nomad-"+Guid.NewGuid().ToString("N")+".txt");
        bool stopping=false;
        var service=Task.Run(async delegate{
            while(!stopping){
                try{
                    using(var client=await listener.AcceptTcpClientAsync())
                    using(var stream=client.GetStream())
                    using(var reader=new StreamReader(stream)){
                        int offset=0;string line;
                        while(!String.IsNullOrEmpty(line=await reader.ReadLineAsync())){
                            if(line.StartsWith("Range: bytes=",StringComparison.OrdinalIgnoreCase))
                                offset=int.Parse(line.Split('=')[1].Split('-')[0]);
                        }
                        string header="HTTP/1.1 "+(offset>0?"206 Partial Content\r\nContent-Range: bytes "+offset+"-"+(total-1)+"/"+total:"200 OK")+
                            "\r\nContent-Type: text/plain\r\nAccept-Ranges: bytes\r\nETag: \"c182\"\r\nContent-Disposition: attachment; filename=\"pause.txt\"\r\nConnection: close\r\nContent-Length: "+(total-offset)+"\r\n\r\n";
                        var h=System.Text.Encoding.ASCII.GetBytes(header);await stream.WriteAsync(h,0,h.Length);
                        var bytes=Enumerable.Range(0,32768).Select(x=>(byte)(65+(x%16))).ToArray();
                        for(int i=offset;i<total&&!stopping;){
                            int len=Math.Min(total-i,bytes.Length-i%bytes.Length);
                            await stream.WriteAsync(bytes,i%bytes.Length,len);i+=len;await Task.Delay(20);
                        }
                    }
                }catch(Exception){if(stopping)return;}
            }
        });
        try{
            using(var v=new Microsoft.Web.WebView2.WinForms.WebView2{Visible=false}){
                w.Controls.Add(v);
                await v.EnsureCoreWebView2Async(env);
                CoreWebView2DownloadOperation op=null;
                var flags=BindingFlags.NonPublic|BindingFlags.Instance;
                var items=(System.Collections.IList)typeof(GameWindow).GetField("downloads",flags).GetValue(w);
                v.CoreWebView2.DownloadStarting+=(s,e)=>{
                    e.ResultFilePath=dest;e.Handled=true;
                    op=e.DownloadOperation;
                    typeof(GameWindow).GetMethod("BeginDownload",flags).Invoke(w,new object[]{s,e});
                };
                v.CoreWebView2.Navigate(url);
                for(int i=0;i<200&&(op==null||op.BytesReceived<65536);i++)await Task.Delay(35);
                Check(op!=null&&op.State==CoreWebView2DownloadState.InProgress,"local download in progress");
                Console.WriteLine("PROBE before "+op.State+" "+op.InterruptReason+" "+op.BytesReceived);op.Pause();
                var item=items[0];
                for(int i=0;i<80&&!(bool)item.GetType().GetField("Paused",flags).GetValue(item);i++)await Task.Delay(40);
                Check(op.CanResume&&(bool)item.GetType().GetField("Paused",flags).GetValue(item),"download paused and resumable");
                op.StateChanged+=delegate{Console.WriteLine("PROBE "+op.State+" "+op.InterruptReason+" "+op.BytesReceived);};
                await Task.Delay(500);Console.WriteLine("PROBE paused "+op.State+" "+op.InterruptReason+" "+op.BytesReceived);op.Resume();
                for(int i=0;i<400&&op.State!=CoreWebView2DownloadState.Completed;i++)await Task.Delay(40);
                Console.WriteLine("PROBE "+op.State+" "+op.InterruptReason+" "+op.BytesReceived);
                if(op.State!=CoreWebView2DownloadState.Completed)op.Cancel();
                Check(op.State==CoreWebView2DownloadState.Completed&&File.Exists(dest)&&new FileInfo(dest).Length==total&&
                    File.ReadAllBytes(dest).Select((b,i)=>b==(byte)(65+(i%16))).All(x=>x),"resumed download byte comparison");
                items.Remove(item);File.Delete(dest);
            }
        }finally{stopping=true;listener.Stop();}
        await Task.WhenAny(service,Task.Delay(1000));
    }
    static void Shot(Form dlg,string file){
        using(var bmp=new Bitmap(dlg.Width,dlg.Height)){
            dlg.DrawToBitmap(bmp,new Rectangle(Point.Empty,dlg.Size));bmp.Save(file+".png",System.Drawing.Imaging.ImageFormat.Png);
        }
    }
    static void Modal(string caption,Action open,Action<Form> inspect){
        Exception problem=null;bool seen=false;
        using(var timer=new Timer{Interval=180}){
            timer.Tick+=delegate{
                var dialog=Application.OpenForms.Cast<Form>().FirstOrDefault(x=>x.Text==caption);
                if(dialog==null)return;
                timer.Stop();seen=true;
                try{inspect(dialog);}catch(Exception e){problem=e;}
                finally{if(dialog.Visible)dialog.Close();}
            };
            timer.Start();open();
        }
        if(problem!=null)throw problem;
        Check(seen,caption+" opened");
    }
    static void CheckHostUI(SettingsWindow panel,TextBox q){
        var type=typeof(SettingsWindow);
        using(var clock=new Timer{Interval=120}){
                                bool verified=false;
                                clock.Tick+=delegate{
                                    var dlg=Application.OpenForms.Cast<Form>().FirstOrDefault(x=>x.Text=="常用主机");
                                    if(dlg==null)return;
                                    clock.Stop();
                                    try{
                                        var inputs=dlg.Controls.OfType<TextBox>().Where(t=>t.AccessibleName!="搜索主机").OrderBy(x=>x.Left).ToArray();
                                        inputs[0].Text="http://192.168.1.9:3000/room/ABCDEF";inputs[1].Text="周末联机";
                                        var buttons=All(dlg).OfType<Button>().ToDictionary(x=>x.Text);
                                        buttons["保存收藏"].PerformClick();
                                        buttons["清空最近"].PerformClick();
                                        var hosts=All(dlg).OfType<ListView>().Single();
                                        verified=buttons["检测收藏"].BackColor==Color.Khaki&&hosts.Items.Count==1 && hosts.Items[0].ToString().Contains("周末联机") && !hosts.Items[0].ToString().Contains("ABCDEF");
                                        hosts.Items[0].Selected=true;
                                        var quick=hosts.ContextMenuStrip;
                                        quick.Show(hosts,new Point(20,40));
                                        Check(quick.Visible&&quick.Items.Count==5&&quick.Items[4].Text=="置顶","host shortcuts");
                                        quick.Items[4].PerformClick();quick.Close();
                                        Check(hosts.Items[0].Text.StartsWith("置顶"),"pin favorite host");
                                        var query=All(dlg).OfType<TextBox>().Single(t=>t.AccessibleName=="搜索主机");
                                        query.Text="test-none";verified=verified&&hosts.Items.Count==0;query.Clear();
                                        hosts.Items[0].Selected=true;inputs[1].Focus();hosts.Focus();dlg.Refresh();
                                        using(var shot=new Bitmap(dlg.Width,dlg.Height)){
                                            dlg.DrawToBitmap(shot,new Rectangle(Point.Empty,dlg.Size));shot.Save("hosts-normal.png",System.Drawing.Imaging.ImageFormat.Png);
                                        }
                                        var lobby=All(panel).OfType<LobbyPage>().Single();
                                        foreach(int ms in new[]{27,32,65,-1,43,28,60,23,30})lobby.RecordLatency("192.168.1.9:3000",ms);
                                        dlg.Refresh();Shot(dlg,"trend");
                                        Check(All(dlg).Any(x=>x.AccessibleName=="延迟趋势"&&x.Visible),"latency strip");
                                        Check(InputHistory.Read("host").Single()=="192.168.1.9:3000"&&InputHistory.Read("alias").Single()=="周末联机","history host only");
                                        var ip=(SuggestBox)inputs[0];
                                        InputHistory.Change("host","192.168.1.27:3000");
                                        InputHistory.Change("host","192.168.1.36:3000");
                                        ip.Clear();ip.Focus();ip.Open(true);
                                        var popup=Application.OpenForms.OfType<SuggestBox.Suggestions>().Single();
                                        var hostHint=All(dlg).OfType<Label>().Single(x=>x.AccessibleName=="常用主机提示");
                                        Check(!popup.Bounds.IntersectsWith(hostHint.RectangleToScreen(hostHint.ClientRectangle)),"popup clears host guidance");
                                        popup.HandleKey(Keys.Down);
                                        using(var shot=new Bitmap(dlg.Width,Math.Max(dlg.Height,popup.Bottom-dlg.Top+4))){
                                            dlg.DrawToBitmap(shot,new Rectangle(Point.Empty,dlg.Size));
                                            popup.DrawToBitmap(shot,new Rectangle(popup.Left-dlg.Left,popup.Top-dlg.Top,popup.Width,popup.Height));
                                            shot.Save("hosts-fill.png",System.Drawing.Imaging.ImageFormat.Png);
                                        }
                                        popup.HandleKey(Keys.Shift|Keys.Delete);
                                        Check(InputHistory.Read("host").Length==2,"history remove one");
                                        popup.Filter("周末");Check(popup.Visible,"address suggestions match favorite name");popup.HandleKey(Keys.Down);popup.HandleKey(Keys.Enter);
                                        Check(ip.Text=="192.168.1.9:3000"&&inputs[1].Text=="周末联机"&&dlg.Visible,"keyboard history fill");
                                        ip.Clear();ip.Open(true);
                                        popup=Application.OpenForms.OfType<SuggestBox.Suggestions>().Single();
                                        typeof(SuggestBox.Suggestions).GetMethod("OnMouseDown",BindingFlags.NonPublic|BindingFlags.Instance).Invoke(popup,new object[]{new MouseEventArgs(MouseButtons.Left,1,10,10,0)});
                                        Check(ip.Text=="192.168.1.27:3000"&&dlg.Visible,"click history fill");
                                        var alias=(SuggestBox)inputs[1];alias.Focus();alias.Clear();alias.Open(true);
                                        SendMessage(alias.Handle,0x10D,IntPtr.Zero,IntPtr.Zero);alias.Open(true);
                                        Check(!Application.OpenForms.OfType<SuggestBox.Suggestions>().Any(),"IME composition hides suggestions");
                                        SendMessage(alias.Handle,0x10E,IntPtr.Zero,IntPtr.Zero);alias.Open(true);
                                        popup=Application.OpenForms.OfType<SuggestBox.Suggestions>().Single();
                                        popup.HandleKey(Keys.Down);popup.HandleKey(Keys.Tab);
                                        Check(alias.Text=="周末联机"&&ip.Text=="192.168.1.9:3000","alias linked address via Tab");
                                        typeof(SuggestBox).GetMethod("ProcessCmdKey",BindingFlags.Instance|BindingFlags.NonPublic).Invoke(alias,new object[]{new Message(),Keys.Control|Keys.Z});
                                        Check(alias.Text==""&&ip.Text=="192.168.1.27:3000","undo both fields");
                                        for(int j=1;j<=10;j++)InputHistory.Change("host","192.168.2."+j+":3000");
                                        ip.Clear();ip.Focus();ip.Open(true);
                                        popup=Application.OpenForms.OfType<SuggestBox.Suggestions>().Single();
                                        popup.HandleKey(Keys.Up);
                                        Check(InputHistory.Read("host").Length==12&&!popup.Bounds.IntersectsWith(hostHint.RectangleToScreen(hostHint.ClientRectangle)),"full suggestion list clears guidance");
                                        using(var shot=new Bitmap(popup.Width,popup.Height)){
                                            popup.DrawToBitmap(shot,new Rectangle(Point.Empty,popup.Size));shot.Save("hosts-max.png",System.Drawing.Imaging.ImageFormat.Png);
                                        }
                                        popup.HandleKey(Keys.Escape);
                                        for(int j=1;j<=10;j++)InputHistory.Change("host","192.168.2."+j+":3000",true);
                                        alias.Focus();alias.Text="自定义";ip.Text="192.168.1.9:3000";Check(alias.Text=="自定义","retain edited alias");
                                        buttons["清空最近"].PerformClick();ip.Text="192.168.1.9:3000";hosts.Focus();
                                        Check(alias.Text=="周末联机","reset manual alias when clearing recent hosts");
                                        dlg.Scale(new SizeF(1.5f,1.5f));
                                        verified=verified&&buttons.Values.All(b=>b.Bottom<=b.Parent.ClientSize.Height && b.Right<=b.Parent.ClientSize.Width);
                                        using(var shot=new Bitmap(dlg.Width,dlg.Height)){
                                            dlg.DrawToBitmap(shot,new Rectangle(Point.Empty,dlg.Size));shot.Save("hosts.png",System.Drawing.Imaging.ImageFormat.Png);
                                        }
                                        var only=All(dlg).OfType<CheckBox>().Single(x=>x.Text=="只看在线");
                                        only.Checked=true;
                                        verified=verified&&hosts.Items.Count==0&&inputs.All(x=>x.Text=="")&&buttons.ContainsKey("重测选中")&&buttons.ContainsKey("重测失败");
                                        only.Checked=false;hosts.Items[0].Selected=true;
                                        buttons["移除此条"].PerformClick();
                                        verified=verified && hosts.Items.Count==0;
                                    }finally{dlg.Close();}
                                };
                                clock.Start();q.Text="检测收藏";type.GetMethod("SearchSettings",BindingFlags.NonPublic|BindingFlags.Instance).Invoke(panel,null);q.Clear();
                                Check(verified,"favorite UI and layout 150%");
                            }

    }
    [STAThread] public static void Main(string[] args){
        Application.ThreadException+=(sender,error)=>{Console.WriteLine(error.Exception);Environment.Exit(23);};
        Application.EnableVisualStyles();
        Application.Idle += delegate {
            foreach (Form f in Application.OpenForms.Cast<Form>().ToArray())
                if (!f.IsDisposed && f.Opacity != 0) f.Opacity = 0;
        };
        var a1=new RoomBackup.Row{id="ABC123",created="a",round=3,fingerprint="1"};
        var a2=new RoomBackup.Row{id="ABC123",created="b",round=3,fingerprint="2"};
        Func<string> effect=()=>RoomBackup.Diff(new[]{a1},new[]{a2})[0][3];
        Check(effect()=="同号不同局","creation conflict");
        a2.created="";Check(RoomBackup.Conflict(effect()) && RoomBackup.Risk(effect()),"legacy identity blocked");
        a2.created="a";Check(effect().Contains("内容不同"),"same progress different data");
        a2.fingerprint="1";Check(effect()=="进度相同","equal digest");
        var wake=DateTime.UtcNow;
        Check(GameWindow.CanRebind("A","A",wake.AddSeconds(12),wake)&&!GameWindow.CanRebind("A","B",wake.AddSeconds(12),wake)&&
            !GameWindow.CanRebind("A","A",wake,wake),"wake adapter and deadline");
        var first=new TaskCompletionSource<bool>();
        var order=new List<string>();
        var queue=LobbyPage.ProbeQueue(new[]{"slow","B","C","D","E"},System.Threading.CancellationToken.None,
            hostKey=>{order.Add(hostKey);return hostKey=="slow"?first.Task:Task.FromResult(true);});
        Check(!queue.IsCompleted && order.Contains("E"),"probe slot refill");
        first.SetResult(true);queue.GetAwaiter().GetResult();
        if(!File.Exists(Path.Combine(Program.Root,"isolated-test")))throw new Exception("isolated only");
        Environment.CurrentDirectory=Program.Root;
        Check(InputHistory.Clear()&&!InputHistory.Change("host","http://192.168.1.9:3000/room/ABCDEF")&&!InputHistory.Change("memo","密码=XYZ"),"reject secrets");
        for(int n=0;n<15;n++)InputHistory.Change("alias","主机"+n);
        InputHistory.Change("alias","主机8");
        Check(InputHistory.Read("alias").Length==12&&InputHistory.Read("alias")[0]=="主机8"&&InputHistory.Read("host").Length==0,"history recency and scope");
        Desk.SetOption("suggestions",false);
        Check(InputHistory.Read("alias").Length==0&&!InputHistory.Change("alias","禁用"),"no history when off");
        Desk.SetOption("suggestions",true);
        Check(InputHistory.Clear()&&InputHistory.Read("alias").Length==0,"clear history");
        if(Environment.GetEnvironmentVariable("NOMAD_UI_ONLY")=="1"){
            using(var dummy=new GameWindow())
            using(var panel=new SettingsWindow(dummy,1){Opacity=0,ShowInTaskbar=false}){
                panel.Show();Application.DoEvents();
                var q=All(panel).OfType<TextBox>().First(x=>x.AccessibleName=="搜索设置 Ctrl+F");
                CheckHostUI(panel,q);panel.Close();
            }
            return;
        }
        var risk=RestorePreview.RiskPrompt(new[]{"移除本机房间","回退 2 回合","同号缺创建标识","进度相同"}.Select(v=>new[]{"ABC123","","",v}).ToArray(),1);
        Check(risk.Contains("2 间被筛选隐藏")&&risk.Contains("冲突 1 间")&&RestorePreview.RiskPrompt(new string[0][],0)==null,"full risk including hidden rows");
        using(var preview=new RestorePreview(new[]{new[]{"ABC123","1","1","同号不同局","—"},new[]{"ABC456","1","2","前进 1 回合","—"},new[]{"DEF123","3","2","回退 1 回合","—"}},"模拟",false,true,"ABC123")){
            preview.Opacity=0;preview.Show();Application.DoEvents();
            var rows=All(preview).OfType<ListView>().Single();
            Check(rows.Items.Count==3 && preview.Chosen==null,"conflicting single selection blocked");
            rows.Items[1].Selected=true;
            Check(preview.Chosen=="ABC456","valid single selection");
            All(preview).OfType<CheckBox>().Single().Checked=true;
            Check(rows.Items.Count==2 && preview.Chosen==null && !All(preview).OfType<Button>().Single(x=>x.DialogResult==DialogResult.OK).Enabled,"risk filter clears selection");
            All(preview).OfType<TextBox>().Single().Text="def";
            Check(rows.Items.Count==1 && rows.Items[0].Text=="DEF123","room risk search");
            rows.Items[0].Selected=true;
            using(var bmp=new Bitmap(preview.Width,preview.Height)){
                preview.DrawToBitmap(bmp,new Rectangle(Point.Empty,preview.Size));bmp.Save("preview.png",System.Drawing.Imaging.ImageFormat.Png);
            }
            preview.Close();
        }
        var yesterday=new RoomBackup.Row{players=new[]{"Alice"},updated=DateTime.UtcNow.AddDays(-2).ToString("o")};
        Check(SavesPage.Matches(yesterday,"ali",2,DateTime.Now)&&!SavesPage.Matches(yesterday,"ali",1,DateTime.Now)
            &&!SavesPage.Matches(yesterday,"bob",2,DateTime.Now),"player and date filter");
        Check(GameWindow.StepZoom(1,1)==4 && GameWindow.StepZoom(.96,-1)==2 && GameWindow.StepZoom(1.25,0)==0,"zoom shortcuts");
        if(!File.Exists(Path.Combine(Program.Root,"isolated-test")))throw new Exception("isolated only");
        Environment.CurrentDirectory=Program.Root;
        var cancel=new Preparation(s=>{});cancel.Cancel();
        try{GameUpdate.Inspect(args[0],false,cancel);throw new Exception("did not cancel");}catch(OperationCanceledException){Console.WriteLine("OK cancel");}
        var sealedJob=new Preparation(s=>{});sealedJob.Seal();Check(!sealedJob.Cancel(),"commit guard");
        var valid=GameUpdate.Inspect(args[0],false,new Preparation(s=>{}));Check(valid.Enough,"game package "+valid.Next);
        var mobile = LobbyBeacon.AnswerPhone(mode => mode == "base"
            ? "{\"rooms\":[{\"id\":\"ABC123\",\"mode\":\"base\",\"seated\":1,\"capacity\":3,\"name\":\"sensitive\"}]}" : "{}");
        string response = System.Text.Encoding.UTF8.GetString(mobile);
        Check(response.StartsWith("nomad-city!1\n3000\n") && response.Contains("ABC123") && !response.Contains("sensitive"), "phone discovery only public data");
        Check(LobbyBeacon.AnswerPhone(mode => "{\"rooms\":[]}") == null, "empty public lobby not advertised");
        var phoneIp = System.Net.IPAddress.Parse("192.168.1.9");
        Check(LobbyBeacon.DecodePhone(response.Replace("\n3000\n","\n18114\n"),phoneIp).Address == "192.168.1.9:18114/room/ABC123" &&
            LobbyBeacon.DecodePhone(response.Replace("\n3000\n","\n18115\n"),phoneIp) == null, "phone discovery ports");
        Uri target;
        Check(LobbyPage.TryAddress("nomadcitypreview://join?at=192.168.1.9:18105&room=ABC123",out target) &&
            target.AbsoluteUri == "http://192.168.1.9:18105/room/ABC123" &&
            !LobbyPage.TryAddress("nomadcitypreview://join?at=127.0.0.1:18105&room=ABC123",out target), "phone invite origin");
        var packet=InvitationInbox.Encode("/room/abcdef");
        var reply=System.Text.Encoding.ASCII.GetBytes(System.Text.Encoding.ASCII.GetString(packet).Replace("/1+ ","/1! "));
        Task.Run(async delegate{
            await LoopbackReceipt(new[]{"IN","YES","WAIT","IN","YES","OK","WAIT","LEFT"},"进入收件箱|已接受，等待入座|已连接，等待入座|已确认入座|已离开房间");
            await LoopbackReceipt(new[]{"YES","FAIL"},"已接受，等待入座|连接失败或席位失效");
        }).GetAwaiter().GetResult();
        var attendance=new GameWindow.Attendance();
        var now=DateTime.Now;
        attendance.Observe(new[]{"甲","甲","乙"},"准备",now);
        attendance.Observe(new[]{"甲","乙","丙"},"准备",now.AddSeconds(1));
        Check(attendance.Online&&attendance.Changes.Contains("离开 甲")&&attendance.Changes.Contains("进入 丙"),"duplicate names");
        attendance.Unknown=true;
        Check(!attendance.Online&&attendance.Verified==now.AddSeconds(1),"timeout keeps timestamp");
        attendance.Observe(new string[0],"准备",now.AddSeconds(3));
        attendance.Observe(new string[0],"准备",now.AddSeconds(5));
        Check(attendance.Row("ABCDEF",now.AddSeconds(65))[4]=="1 分 2 秒","offline duration");
        Check(InvitationInbox.Ack(packet,reply,reply.Length),"legacy receipt");
        Check(new[]{"IN","YES","NO","END","OK","WAIT","FAIL","LEFT"}.Select(code=>InvitationInbox.Receipt("ABCDEF","NOMAD-CITY/2 ABCDEF "+code)).Where(s=>s!=null).Distinct().Count()==8 &&
            InvitationInbox.Receipt("ZZZZZZ","NOMAD-CITY/2 ABCDEF YES")==null,"invitation states");
        var key="ABCDEF-"+new string('1',24);
        var notes=new Dictionary<string,string>{{key,"备注"}};
        SavesPage.WriteNotes(notes);Check(SavesPage.Notes()[key]=="备注","scoped note");
        try{SavesPage.Notes("{\"../abc\":\"x\"}");throw new Exception("key");}catch(IOException){Console.WriteLine("OK invalid note");}
        Directory.CreateDirectory(GameWindow.WorkshopDir);
        var js="{\"local\":[],\"drafts\":[[\"abc\",{\"id\":\"abc\",\"updated\":123,\"pack\":{\"format\":\"nomad-diy/2\",\"name\":\"示例\",\"cards\":[],\"images\":{}}}]],\"bin\":[],\"kept\":[],\"versions\":[],\"pictures\":[]}";
        var h=BitConverter.ToString(System.Security.Cryptography.SHA256.Create().ComputeHash(System.Text.Encoding.UTF8.GetBytes(js))).Replace("-","");
        string dest=Path.Combine(GameWindow.WorkshopDir,"工坊-20261227000000000-"+h+".nomadmove");
        if(!File.Exists(dest))using(var m=new Migration(new[]{"creator"})){m.Data["creator"]=js;m.Save(dest);}
        Check(GameWindow.ValidWorkshop(new FileInfo(dest)),"workshop");
        var timeline=(string[][])typeof(TransferPage).GetMethod("Timeline",BindingFlags.NonPublic|BindingFlags.Static).Invoke(null,null);
        Check(timeline.Any(r=>r[4]=="abc"),"workshop timeline");
        var index=typeof(TransferPage).GetMethod("Timeline",BindingFlags.NonPublic|BindingFlags.Static);
        Check(((string[][])index.Invoke(null,null)).Any(x=>object.ReferenceEquals(x,timeline[0])),"cached index");
        using(var t=new Migration(new[]{"creator"}){Job=cancel}){
            try{t.Load(dest,true);throw new Exception("not cancelled");}catch(OperationCanceledException){Console.WriteLine("OK cancel migration");}
            t.Data["creator"]=js;
            try{t.Save(dest+".nomadmove",cancel,true);throw new Exception("not cancelled");}catch(OperationCanceledException){}
            Check(!File.Exists(dest+".nomadmove"),"no cancelled output");
        }
        var savedBytes=File.ReadAllBytes(dest);
        File.WriteAllText(dest,"broken");
        Check(!((string[][])index.Invoke(null,null)).Any(x=>x[5]==dest),"damaged index removed");
        File.WriteAllBytes(dest,savedBytes);
        Check(((string[][])index.Invoke(null,null)).Any(x=>x[5]==dest),"rebuilt index");
        File.Delete(dest);
        Check(!((string[][])index.Invoke(null,null)).Any(x=>x[5]==dest),"deleted index removed");
        File.WriteAllBytes(dest,savedBytes);
        File.WriteAllText(Program.FirstRun,"test");
        Directory.CreateDirectory(Program.Profile);
            foreach(int ix in new[]{1,2,0})Check(GameWindow.SaveChoice("daily-keep",ix.ToString())&&RoomBackup.Keep==new[]{7,14,30}[ix],"daily retention");
        Check(LobbyPage.FavoriteKey("http://192.168.1.9:3000/room/ABCDEF")=="192.168.1.9:3000"
            && LobbyPage.FavoriteKey("http://192.168.1.9/?token=secret")==null,"favorite strips invitation");
        CoreWebView2Environment.SetLoaderDllFolderPath(Program.Components);
        Check(GameWindow.PollInterval(false,false,false,false,true)==10400&&
            GameWindow.PollInterval(false,false,true,true,true)==2600&&
            GameWindow.PollInterval(true,false,true,false,true)==2600,"idle cadence and alerts");
        var watchdog=new System.Threading.Timer(s=>Environment.Exit(21),null,720000,-1);
        Check(GameWindow.ShouldMute(true,0,false,true)&&GameWindow.ShouldMute(false,1,true,false)&&
            !GameWindow.ShouldMute(false,1,false,false)&&GameWindow.ShouldMute(false,2,false,false)&&
            !GameWindow.ShouldMute(false,2,false,true),"mute policy");
        GameWindow.SaveChoice("window-mode","3");
        GameWindow.SaveChoice("window-placement","-45000,-45000,1150,716,0,0");
        using(var w=new GameWindow{Opacity=0,ShowInTaskbar=false}){
            var sample=Path.Combine(Program.Profile,"history-test.txt");
            File.WriteAllText(sample,"sample");
            Check(!File.Exists(GameWindow.TransferFile),"history default off");
                    var previous=new FileInfo("selection.tmp");
                    File.WriteAllText(previous.FullName,"first");previous.Refresh();
                    Check(SavesPage.SameBackup(previous,new FileInfo(previous.FullName)),"same selected backup");
                    File.AppendAllText(previous.FullName," changed");
                    Check(!SavesPage.SameBackup(previous,new FileInfo(previous.FullName)),"changed backup");
                    File.Delete(previous.FullName);
                    Check(!SavesPage.SameBackup(previous,new FileInfo(previous.FullName)),"deleted backup");
            Desk.SetOption("atomic-test",true);
            using(var locked=File.Open(Path.Combine(Program.Profile,"atomic-test.txt"),FileMode.Open,FileAccess.Read,FileShare.None))
                Check(!Desk.SetOption("atomic-test",false),"refuse locked write");
            Check(Desk.Option("atomic-test",false),"preserve locked preference");
            Desk.SetOption("download-history",true);
            w.Exported(sample);
            Check(File.ReadAllText(GameWindow.TransferFile).Contains("history-test.txt"),"history persisted");
            using(var reload=new GameWindow()){
                var stored=(System.Collections.IList)typeof(GameWindow).GetField("downloads",BindingFlags.NonPublic|BindingFlags.Instance).GetValue(reload);
                Check(stored.Count==1,"reload successful export");
            }
            File.WriteAllText(GameWindow.TransferFile,new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(new[]{new[]{"已完成",sample}}));
            using(var legacy=new GameWindow()){
                Check(legacy.SaveTransferHistory()&&File.ReadAllText(GameWindow.TransferFile).Contains("history-test.txt"),"legacy download retained");
            }
            Desk.SetOption("download-history",false);
            Check(w.SaveTransferHistory()&&!File.Exists(GameWindow.TransferFile)&&File.Exists(sample),"forget history only");
            w.Shown+=async delegate{
                try{
                    for(int i=0;i<100&&File.Exists(Program.FirstRun);i++)await Task.Delay(300);
                    if (File.Exists(Program.FirstRun)) {
                        foreach (Control c in w.Controls) Console.WriteLine(c.GetType().Name+" "+c.Text);
                        var failedView=w.Controls.OfType<Microsoft.Web.WebView2.WinForms.WebView2>().FirstOrDefault();
                        if(failedView!=null && failedView.CoreWebView2!=null) Console.WriteLine(await failedView.ExecuteScriptAsync("document.body.innerText.slice(0,280)"));
                    }
                    Check(!File.Exists(Program.FirstRun),"first run board and services");
                    await Task.Delay(500);
                    Check(!String.IsNullOrEmpty(await GameWindow.RulesAt("http://127.0.0.1:3000")),"host health fallback");
                    var engine=w.Controls.OfType<Microsoft.Web.WebView2.WinForms.WebView2>().Single();
                    Check(w.IsFull,"forced fullscreen");
                    w.ToggleFullScreen();
                    Check(!w.IsFull && Screen.FromControl(w).WorkingArea.Contains(w.Bounds),"offscreen recovery");
                        int rounds=12;int requested;
                        if(int.TryParse(Environment.GetEnvironmentVariable("NOMAD_STRESS_ROUNDS"),out requested))rounds=Math.Min(180,Math.Max(12,requested));
                        var watchStress=System.Diagnostics.Stopwatch.StartNew();
                        using(var process=System.Diagnostics.Process.GetCurrentProcess()){
                            for(int n=0;n<=rounds;n++){
                                if(n%12==0||n==rounds){
                                    long heap=GC.GetTotalMemory(true);
                                    process.Refresh();
                                    Console.WriteLine("MEM cycles={0} elapsed_ms={1} managed={2} private={3} handles={4}",n,watchStress.ElapsedMilliseconds,heap,process.PrivateMemorySize64,process.HandleCount);
                                    long browser=0;
                                    foreach(var info in engine.CoreWebView2.Environment.GetProcessInfos())try{using(var child=System.Diagnostics.Process.GetProcessById(info.ProcessId))browser+=child.WorkingSet64;}catch{}
                                    var svc=(GameServer)typeof(GameWindow).GetField("server",BindingFlags.Instance|BindingFlags.NonPublic).GetValue(w);
                                    Console.WriteLine("CHILD web={0} node={1} gdi={2} user={3}",browser,svc==null?0:svc.Memory,GetGuiResources(process.Handle,0),GetGuiResources(process.Handle,1));
                                }
                                if(n==rounds)break;
                                using(var panel=new SettingsWindow(w,n%3){Opacity=0,ShowInTaskbar=false}){
                                    panel.Show(w);await Task.Delay(rounds>12?700:200);panel.Close();
                                }
                                await Task.Delay(rounds>12?300:60);
                            }
                        }
                        Check(!Application.OpenForms.Cast<Form>().Any(x=>x is SettingsWindow),"settings cycles "+rounds);
                    var strip=w.Controls.OfType<ToolStrip>().Single();
                    Check(!strip.Items.Cast<ToolStripItem>().Any(x=>x.Text.Contains("下载")||x.Text.Contains("浏览器")),"compact toolbar");
                    Check(strip.Items.Cast<ToolStripItem>().Count(x=>x.Image!=null&&x.DisplayStyle==ToolStripItemDisplayStyle.ImageAndText)>=3,"toolbar icon captions");
                    Check(strip.BackColor==Color.FromArgb(36,35,33)&&strip.ForeColor==Color.FromArgb(241,229,202),"toolbar matches game entry");
                    Check(Frontier.Paper==Color.FromArgb(231,223,207)&&Frontier.Red==Color.FromArgb(159,56,44),"printed paper and game red");
                    using(var bmp=new Bitmap(strip.Width,strip.Height)){
                        strip.DrawToBitmap(bmp,new Rectangle(Point.Empty,strip.Size));bmp.Save("toolbar.png",System.Drawing.Imaging.ImageFormat.Png);
                    }
                    await DownloadTest(w,engine.CoreWebView2.Environment);
                    await w.TrackExport(sample,async delegate{
                        Check(strip.Items.Cast<ToolStripItem>().Any(x=>x.Text.Contains("正在传输")),"active export");
                        Console.WriteLine("taskbar COM ready "+(typeof(GameWindow).GetField("shellBar",BindingFlags.NonPublic|BindingFlags.Instance).GetValue(w)!=null));
                        await Task.Delay(420);
                    });
                    Check(strip.Items.Cast<ToolStripItem>().Any(x=>x.Text.Contains("导出完成")),"export result");
                    string demo=RoomBackup.NewName("手动");
                    using(var copy=RoomBackup.Prepare(null))copy.Export(demo);
                    SavesPage.Describe(new FileInfo(demo),new[]{"周末联机","第三轮前"});
                    var annotated=Path.GetFullPath("annotated.zip");
                    using(var copy=RoomBackup.Prepare(demo)){
                        Check(copy.Description==null,"private backup by default");
                        string cancelledZip=Path.GetFullPath("cancelled.zip");
                        var aborted=new Preparation(s=>{});aborted.Cancel();
                        var initial=Directory.GetFiles(Path.GetDirectoryName(cancelledZip),"*.tmp").OrderBy(x=>x).ToArray();
                        try{copy.Export(cancelledZip,aborted);throw new Exception("export not cancelled");}
                        catch(OperationCanceledException){Check(!File.Exists(cancelledZip)&&initial.SequenceEqual(Directory.GetFiles(Path.GetDirectoryName(cancelledZip),"*.tmp").OrderBy(x=>x)),"cancel export and remove scratch");}
                        copy.Export(annotated,description:new[]{"周末联机","第三轮前"});
                    }
                    using(var copy=RoomBackup.Prepare(annotated))Check(copy.Description[1]=="第三轮前","portable description");
                    using(var z=System.IO.Compression.ZipFile.Open(annotated,System.IO.Compression.ZipArchiveMode.Update))
                    using(var stream=z.GetEntry("description-v1.txt").Open())stream.WriteByte(88);
                    try{using(RoomBackup.Prepare(annotated))throw new Exception("modified note accepted");}catch(InvalidDataException){}
                    using(var m=new Migration(new[]{"creator","mods","player"})){
                        await w.LocalProfile(m,false,true);
                        await w.LocalProfile(m,true,true);
                        Check(m.Mods!=null&&m.Identities!=null&&m.Works!=null,"webview preview");
                        m.Data["creator"]=js;await w.LocalProfile(m,true,true);
                        Check(m.Works.rows.Length==1,"creator plan");
                    }
                    using(var panel=new SettingsWindow(w,0){Opacity=0,ShowInTaskbar=false}){
                        panel.Show(w);await Task.Delay(250);
                        var type=typeof(SettingsWindow);
                        var startup=All(panel).OfType<ComboBox>().Single(x=>x.AccessibleName=="窗口启动方式");
                        var zoom=All(panel).OfType<ComboBox>().Single(x=>x.AccessibleName=="界面缩放");
                        Check(startup.SelectedIndex==3,"startup option");
                        Check(zoom.Left==startup.Left && All(panel).OfType<Label>().Any(x=>x.Text.Contains("WebView2")&&x.Bottom<=x.Parent.ClientSize.Height),"aligned and visible versions");
                        startup.SelectedIndex=0;
                        Check(All(panel).OfType<Button>().Count(x=>x.Text=="下载记录"||x.Text=="浏览器旧对局")==2,"moved actions");
                        var factors=new[]{0,.8,.9,1,1.1,1.25};
                        for(int i=1;i<factors.Length;i++){
                            zoom.SelectedIndex=i;await Task.Delay(70);
                            Check(Math.Abs(engine.ZoomFactor-factors[i])<.005&&GameWindow.ReadChoice(w.DisplayZoomKey,6)==i,"zoom "+i);
                        }
                        zoom.SelectedIndex=0;await Task.Delay(200);
                        Check(engine.ZoomFactor<=1.001,"auto zoom");
                        using(var shot=new Bitmap(panel.Width,panel.Height)){
                            panel.DrawToBitmap(shot,new Rectangle(Point.Empty,panel.Size));shot.Save("display.png",System.Drawing.Imaging.ImageFormat.Png);
                        }
                        Check(zoom is DeskSelect&&All(panel).OfType<SlideSwitch>().Count()==3,"custom controls");
                        Modal("确认检查",delegate{
                            Check(Notice.Show(panel,"取消后会保留当前设置。","确认检查",MessageBoxButtons.OKCancel,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)==DialogResult.Cancel,"warning cancelled");
                        },dlg=>{
                            Check(dlg.ActiveControl==dlg.CancelButton&&dlg.AcceptButton==dlg.CancelButton,"safe default retained");
                            Shot(dlg,"warning");dlg.CancelButton.PerformClick();
                        });
                        panel.SetProgress("已保存设置");
                        Check(All(panel).Any(x=>x.Text.Contains("✓")&&x.Text.Contains("已保存")),"success visible");
                        panel.SetProgress("设置写入失败");
                        await Task.Delay(2720);
                        Check(All(panel).Any(x=>x.Text=="设置写入失败"),"failure persists");
                        panel.SetProgress(null);
                        var star=All(panel).OfType<Button>().Single(x=>x.Text.Contains("常用设置"));
                        star.PerformClick();
                        var starMenu=star.ContextMenuStrip;
                        ((ToolStripMenuItem)starMenu.Items[0]).DropDownItems[0].PerformClick();starMenu.Close();
                        star.PerformClick();
                        Check(starMenu.Items[0].Text=="客户端外观","favorite added");
                        starMenu.Items[0].PerformClick();starMenu.Close();
                        var targetStar=(Control)type.GetField("marked",BindingFlags.NonPublic|BindingFlags.Instance).GetValue(panel);
                        Check(targetStar is Button&&targetStar.Text=="客户端外观","favorite navigates only");
                        star.PerformClick();
                        ((ToolStripMenuItem)starMenu.Items[starMenu.Items.Count-1]).DropDownItems[0].PerformClick();starMenu.Close();
                        star.PerformClick();Check(starMenu.Items.Count==2,"favorite removed");starMenu.Close();
                        await Task.Delay(2780);
                        Check(!All(panel).Any(x=>x.Text.Contains("已移除 · ")),"toast restored footer");
                        var oldSize=panel.Size;panel.Size=panel.MinimumSize;await Task.Delay(90);
                        var smallPage=(FlowLayoutPanel)zoom.Parent.Parent;
                        Check(zoom.Parent.Right<=smallPage.ClientSize.Width&&startup.Parent.Right<=smallPage.ClientSize.Width,"minimum window fits display controls");
                        using(var shot=new Bitmap(panel.Width,panel.Height)){
                            panel.DrawToBitmap(shot,new Rectangle(Point.Empty,panel.Size));shot.Save("display-small.png",System.Drawing.Imaging.ImageFormat.Png);
                        }
                        panel.Size=oldSize;
                        using(var t1=new Timer{Interval=130}){
                            bool switchedOff=false;
                            t1.Tick+=delegate{
                                var dlg=Application.OpenForms.Cast<Form>().FirstOrDefault(x=>x.Text.StartsWith("自动填充"));
                                if(dlg==null)return;
                                t1.Stop();
                                try{
                                    InputHistory.Change("memo","第三轮前");InputHistory.Change("memo","周末练习");
                                    All(dlg).OfType<ComboBox>().Single().SelectedIndex=5;
                                    var records=All(dlg).OfType<ListView>().Single();
                                    records.Items[1].Selected=true;All(dlg).OfType<Button>().Single(b=>b.Text=="置顶 / 取消").PerformClick();
                                    Check(InputHistory.Read("memo")[0]=="第三轮前","pin history item");
                                    var perField=All(dlg).OfType<CheckBox>().Single(x=>x.Text=="启用当前栏");
                                    perField.Checked=false;
                                    Check(!InputHistory.Change("memo","过滤")&&InputHistory.Read("memo").Length==0&&InputHistory.Change("player","玩家A"),"independent field switch");
                                    perField.Checked=true;
                                    var on=All(dlg).OfType<CheckBox>().Single(x=>x.Text=="保存并显示本机输入建议");on.Checked=false;
                                    switchedOff=!Desk.Option("suggestions",true);on.Checked=true;
                                    using(var shot=new Bitmap(dlg.Width,dlg.Height)){
                                        dlg.DrawToBitmap(shot,new Rectangle(Point.Empty,dlg.Size));
                                        shot.Save("autofill.png",System.Drawing.Imaging.ImageFormat.Png);
                                    }
                                }finally{dlg.Close();}
                            };
                            t1.Start();All(panel).OfType<Button>().Single(x=>x.Text=="自动填充").PerformClick();
                            Check(switchedOff&&Desk.Option("suggestions",false),"autofill control");
                        }
                        var q=(TextBox)type.GetField("query",BindingFlags.NonPublic|BindingFlags.Instance).GetValue(panel);
                        q.Text="静音";type.GetMethod("SearchSettings",BindingFlags.NonPublic|BindingFlags.Instance).Invoke(panel,null);
                        Check(type.GetField("marked",BindingFlags.NonPublic|BindingFlags.Instance).GetValue(panel) is CheckBox,"Ctrl F");
                        var results=(ListBox)type.GetField("matches",BindingFlags.NonPublic|BindingFlags.Instance).GetValue(panel);
                        q.Text="后台静音";type.GetMethod("SearchSettings",BindingFlags.NonPublic|BindingFlags.Instance).Invoke(panel,null);
                        Check(type.GetField("marked",BindingFlags.NonPublic|BindingFlags.Instance).GetValue(panel) is ComboBox,"mute choice search");
                        q.Text="声音";Check(results.Items[0].ToString().Contains("静音"),"search alias");
                        q.Text="下载";Check(results.Items[0].ToString().Contains("下载管理"),"download result");
                        q.Text="备份";Check(results.Items.Count>=2,"multiple matches");
                        using(var shot=new Bitmap(panel.Width,panel.Height)){
                            panel.DrawToBitmap(shot,new Rectangle(Point.Empty,panel.Size));
                            shot.Save("search.png",System.Drawing.Imaging.ImageFormat.Png);
                        }
                        q.Clear();
                        for(int i=1;i<=7;i++){
                            type.GetMethod("SelectPage",BindingFlags.NonPublic|BindingFlags.Instance).Invoke(panel,new object[]{i});
                            await Task.Delay(300);
                            var pages=(Control[])type.GetField("cachedPages",BindingFlags.NonPublic|BindingFlags.Instance).GetValue(panel);
                            Check(!(pages[i] is Label),"settings "+i);
                            if(i==1)CheckHostUI(panel,q);
                            if(i==2){
                                var tabs=All(pages[i]).OfType<TabControl>().Single();
                                var keep=RoomBackup.Keep;
                                q.Text="保留 30 份";type.GetMethod("SearchSettings",BindingFlags.NonPublic|BindingFlags.Instance).Invoke(panel,null);q.Clear();
                                Check(tabs.SelectedIndex==1&&RoomBackup.Keep==keep&&type.GetField("marked",BindingFlags.NonPublic|BindingFlags.Instance).GetValue(panel) is ComboBox,"retention search only");
                                foreach(string term in new[]{"只看可继续","空间统计","检查全部"}){
                                    q.Text=term;type.GetMethod("SearchSettings",BindingFlags.NonPublic|BindingFlags.Instance).Invoke(panel,null);q.Clear();
                                    var match=(Control)type.GetField("marked",BindingFlags.NonPublic|BindingFlags.Instance).GetValue(panel);
                                    Check(term=="只看可继续"?tabs.SelectedIndex==0&&match is ComboBox:tabs.SelectedIndex==1&&match is Button&&match.AccessibleName==term,"locate "+term);
                                }
                                var grid=All(tabs).OfType<ListView>().Single(x=>x.AccessibleName=="类型");
                                for(int wait=0;wait<80&&grid.Items.Count==0;wait++)await Task.Delay(100);
                                var finder=All(tabs).OfType<TextBox>().Single(x=>x.AccessibleName=="搜索备份");
                                finder.Text="第三轮";
                                Check(grid.Items.Count==1&&grid.SelectedItems.Count==0 && grid.Items[0].SubItems[3].Text.Contains("周末联机"),"named manual backup");
                                var kind=All(tabs).OfType<ComboBox>().Single(x=>x.AccessibleName=="备份分类");
                                var sort=All(tabs).OfType<ComboBox>().Single(x=>x.AccessibleName=="备份排序");
                                kind.SelectedIndex=1;
                                var byDate=All(tabs).OfType<Button>().Single(x=>x.Text=="备份日历");
                                for(int wait=0;wait<100&&!byDate.CanSelect;wait++)await Task.Delay(100);
                                Check(byDate.CanSelect,"calendar ready after loading");
                                Modal("备份日历",byDate.PerformClick,dlg=>{
                                    var cal=All(dlg).OfType<MonthCalendar>().Single();
                                    Check(cal.BoldedDates.Length>0,"backup dates");
                                    cal.SetDate(cal.BoldedDates.Min().AddDays(-1));Shot(dlg,"calendar");dlg.AcceptButton.PerformClick();
                                });
                                Check(grid.Items.Count==0,"date filter");
                                Modal("备份日历",byDate.PerformClick,dlg=>All(dlg).OfType<Button>().Single(x=>x.Text=="全部日期").PerformClick());
                                Check(grid.Items.Count==1&&kind.SelectedIndex==1&&finder.Text=="第三轮","all dates retains filters");
                                grid.Items[0].Selected=true;sort.SelectedIndex=2;
                                Check(grid.SelectedItems.Count==1,"backup sort selection");
                                if(grid.SelectedItems.Count==0)grid.Items[0].Selected=true;
                                var checkMenu=All(tabs).OfType<Button>().Single(x=>x.AccessibleName=="检查全部");
                                for(int wait=0;wait<100&&!checkMenu.Enabled;wait++)await Task.Delay(100);
                                checkMenu.PerformClick();
                                var choices=checkMenu.ContextMenuStrip.Items;
                                Console.WriteLine("ranges "+String.Join("|",choices.Cast<ToolStripItem>().Select(x=>x.Text)));Check(choices.Count==4&&choices[1].Text.EndsWith("(1)")&&choices[2].Text.EndsWith("(1)"),"backup ranges");
                                checkMenu.ContextMenuStrip.Close();
                                kind.SelectedIndex=2;Check(grid.Items.Count==0&&grid.SelectedItems.Count==0,"backup category and search");
                                kind.SelectedIndex=0;sort.SelectedIndex=0;
                                finder.Text="无对应";Check(grid.Items.Count==0,"filter backup");
                                finder.Clear();grid.Items[0].Selected=true;await Task.Delay(350);
                                using(var shot=new Bitmap(panel.Width,panel.Height)){
                                    panel.DrawToBitmap(shot,new Rectangle(Point.Empty,panel.Size));shot.Save("backups.png",System.Drawing.Imaging.ImageFormat.Png);
                                }
                                var extra=grid.Items.Add(new ListViewItem(new[]{"手动","测试"}){Tag=new FileInfo(annotated)});
                                extra.Selected=true;
                                All(tabs).OfType<Button>().Single(b=>b.Text=="反选").PerformClick();
                                Check(grid.SelectedItems.Count==0,"invert backup selection");
                                All(tabs).OfType<Button>().Single(b=>b.Text=="全选").PerformClick();
                                Check(SavesPage.Vacant(Program.Root,"annotated.zip").EndsWith("annotated (2).zip"),"duplicate export name");
                                Check(grid.SelectedItems.Count==2&&!All(tabs).OfType<Button>().Any(x=>x.Enabled&&(x.Text=="恢复整库"||x.Text=="恢复一间"||x.Text=="试开备份"))&&All(tabs).OfType<Button>().Any(x=>x.Enabled&&x.Text=="批量导出 (2)"),"multi select restore blocked");
                                grid.Items.Remove(extra);
                                tabs.SelectedIndex=0;
                            }
                            if(i==1 || i==2 || i==6 || i==7)using(var shot=new Bitmap(panel.Width,panel.Height)){
                                panel.DrawToBitmap(shot,new Rectangle(Point.Empty,panel.Size));
                                shot.Save("settings"+i+".png",System.Drawing.Imaging.ImageFormat.Png);
                            }
                        }
                        using(var timer=new Timer{Interval=180}){
                            timer.Tick+=delegate{
                                var f=Application.OpenForms.Cast<Form>().FirstOrDefault(x=>x.Text=="选择要迁移的对局");
                                if(f==null)return;
                                timer.Stop();
                                var bar=f.Controls.OfType<FlowLayoutPanel>().Single();
                                var search=bar.Controls.OfType<TextBox>().Single();
                                search.Text="BBB";bar.Controls.OfType<Button>().Single(b=>b.Text=="反选").PerformClick();search.Clear();
                                bar.Controls.OfType<Button>().Single(b=>b.Text=="全选").PerformClick();
                                bar.Controls.OfType<Button>().Single(b=>b.Text=="仅冲突").PerformClick();
                                using(var shot=new Bitmap(f.Width,f.Height)){
                                    f.DrawToBitmap(shot,new Rectangle(Point.Empty,f.Size));
                                    shot.Save("pick.png",System.Drawing.Imaging.ImageFormat.Png);
                                }
                                f.Controls.OfType<Button>().Single().PerformClick();
                            };
                            timer.Start();
                            var picks=RoomPicker.Choose(panel,new[]{new[]{"AAAAAA","—","回合 1","新增","1"},new[]{"BBBBBB","回合 1","回合 2","进度不同","2"},new[]{"CCCCCC","回合 2","—","仅本机","1"}},false);
                            Check(picks.SequenceEqual(new[]{"BBBBBB"}),"filter and bulk actions");
                        }
                        using(var timer=new Timer{Interval=180}){
                            timer.Tick+=delegate{
                                var f=Application.OpenForms.Cast<Form>().FirstOrDefault(x=>x.Text=="导入完成 · 迁移报告");
                                if(f==null)return;
                                timer.Stop();
                                f.Controls.OfType<FlowLayoutPanel>().Single().Controls.OfType<Button>().Single(b=>b.Text.StartsWith("选择迁移前")).PerformClick();
                            };
                            timer.Start();
                            Check(TransferPage.ShowResult(panel,"新增    测试作品",dest,true),"select safety backup");
                        }
                        q.Text="下载";
                        type.GetMethod("SearchSettings",BindingFlags.NonPublic|BindingFlags.Instance).Invoke(panel,null);
                        Check(panel.Pending!=null&&panel.Pending.Method.Name=="ShowTransfers","download shortcut");
                        panel.Close();
                    }
                    w.Exported(Path.Combine(Program.Profile,"missing-11.txt"));
                    using(var ui=new Timer{Interval=600}){
                        bool managed=false;
                        ui.Tick+=delegate{
                            var dlg=Application.OpenForms.Cast<Form>().FirstOrDefault(x=>x.Text.StartsWith("下载与导出"));
                            if(dlg==null)return;
                            ui.Stop();
                            try{
                                var find=dlg.Controls.OfType<TextBox>().Single();
                                var files=dlg.Controls.OfType<ListView>().Single();
                                var buttons=All(dlg).OfType<Button>().ToDictionary(x=>x.Text);
                                buttons["清理失效"].PerformClick();
                                find.Text="missing-11";
                                managed=files.Items[0].Tag==null;
                                find.Text="history-test";managed=managed && files.Items.Count>0 && files.Items[0].SubItems[2].Text=="6 B";
                                using(var shot=new Bitmap(dlg.Width,dlg.Height)){
                                    dlg.DrawToBitmap(shot,new Rectangle(Point.Empty,dlg.Size));shot.Save("downloads.png",System.Drawing.Imaging.ImageFormat.Png);
                                }
                                int count=files.Items.Count;
                                buttons["移除此条"].PerformClick();
                                managed=managed && (files.Items[0].Tag==null || files.Items.Count==count-1) && File.Exists(sample);
                            }finally{dlg.Close();}
                        };
                        ui.Start();w.ShowTransfers();
                        Check(managed,"downloads prune search and remove keeps file");
                    }
                    GameWindow.SaveChoice("background-mute","1");
                    w.WindowState=FormWindowState.Minimized;await Task.Delay(200);
                    Check(engine.CoreWebView2.IsMuted,"muted on minimize");
                    w.WindowState=FormWindowState.Normal;await Task.Delay(200);
                    Check(!engine.CoreWebView2.IsMuted,"audio restored");
                    GameWindow.SaveChoice("background-mute","0");
                    var bounds=w.Bounds;
                    w.RememberWindow();
                    using(var restored=new GameWindow())Check(restored.Bounds==bounds,"window restore");
                    w.WindowState=FormWindowState.Maximized;
                    w.ToggleFullScreen();w.RememberWindow();
                    using(var restored=new GameWindow()){
                        Check(restored.WindowState==FormWindowState.Maximized && (bool)typeof(GameWindow).GetField("launchFull",BindingFlags.Instance|BindingFlags.NonPublic).GetValue(restored),"maximized plus fullscreen restore");
                    }
                    w.ToggleFullScreen();
                    w.WindowState=FormWindowState.Normal;
                    w.Bounds=Screen.FromControl(w).WorkingArea;
                    var web=engine.CoreWebView2;
                    Console.WriteLine("ENTRY "+await web.ExecuteScriptAsync("[location.pathname,document.querySelector('.entry-bootstrap')?.dataset.bootPhase,document.body.innerText.slice(0,120)]"));
                    Check(await web.ExecuteScriptAsync("!!document.querySelector('.hero-actions') && !document.querySelector('.fullscreen-welcome,.desktop-resume')")=="true","no game shortcut on empty profile");
                    await web.ExecuteScriptAsync("document.activeElement.blur()");
                    await w.ZoomShortcut(1);
                    int step=GameWindow.ReadChoice(w.DisplayZoomKey,6);
                    Check(step>0,"shortcut changed zoom");
                    await web.ExecuteScriptAsync("let z=document.createElement('input');z.id='editTest';document.body.append(z);z.focus()");
                    await w.ZoomShortcut(0);
                    Check(step==GameWindow.ReadChoice(w.DisplayZoomKey,6),"shortcut respects editor");
                    await web.ExecuteScriptAsync("document.getElementById('editTest').remove()");
                    await w.ZoomShortcut(0);
                    Check(GameWindow.ReadChoice(w.DisplayZoomKey,6)==0,"shortcut reset");
                    await web.ExecuteScriptAsync(File.ReadAllText("resume-room.js"));
                    string detail="";
                    for(int i=0;i<50;i++){
                        await Task.Delay(250);
                        detail=await web.ExecuteScriptAsync("window.testResult||document.querySelector('.desktop-resume')?.innerText||document.readyState");
                        if(detail.Contains("继续上局"))break;
                    }
                    Console.WriteLine(detail);
                    Console.WriteLine(await web.ExecuteScriptAsync("[location.origin,location.pathname,sessionStorage.testRoom,document.querySelector('.departure-entry')?.dataset.scene,document.querySelector('.hero-actions')?.innerText,document.querySelector('.my-games')?.innerText?.slice(0,120),document.body.innerText.slice(0,180)]"));
                    Check(detail.Contains("继续上局") && detail.Contains("回合"),"live game shortcut");
                    var exampleRoom=RoomBackup.Rooms("players").First();
                    Check(exampleRoom.players.Contains("测试玩家"),"real room players");
                    SavesPage.WriteNotes(new Dictionary<string,string>{{exampleRoom.MemoKey,"周末练习"}});
                    using(var look=new SettingsWindow(w,0){Opacity=0,ShowInTaskbar=false}){
                        look.Show(w);await Task.Delay(120);
                        Modal("客户端外观",All(look).OfType<Button>().Single(x=>x.Text=="客户端外观").PerformClick,dlg=>{
                            foreach(var c in All(dlg).OfType<ComboBox>())c.SelectedIndex=c.Items.Count-1;
                            Shot(dlg,"look");dlg.AcceptButton.PerformClick();
                        });
                        Check(GameWindow.ReadChoice("desk-look",12)==11&&Frontier.Night&&Frontier.Roomy,"appearance saved");
                    }
                    using(var night=new SettingsWindow(w,0){Opacity=0,ShowInTaskbar=false}){
                        night.Show(w);await Task.Delay(200);
                        Check(night.Font.Size>10&&night.BackColor.GetBrightness()<.3,"night large");
                        Check(Frontier.Surface.R>Frontier.Surface.B&&Frontier.TextInk==Frontier.Cream&&Frontier.Highlight.R>Frontier.Highlight.B,"warm night theme");
                        Shot(night,"night");
                        var last=All(night).OfType<Label>().First(x=>x.Text.Contains("WebView2"));
                        ((ScrollableControl)last.Parent).ScrollControlIntoView(last);
                        Check(last.Bottom<=last.Parent.ClientSize.Height,"roomy scroll");
                        typeof(SettingsWindow).GetMethod("SelectPage",BindingFlags.NonPublic|BindingFlags.Instance).Invoke(night,new object[]{2});
                        All(night).OfType<TabControl>().Single().SelectedIndex=1;await Task.Delay(350);
                        Shot(night,"night-saves");
                        night.Close();
                    }
                    Frontier.Look=0;GameWindow.SaveChoice("desk-look","0");
                    using(var detailPanel=new SettingsWindow(w,2){Opacity=0,ShowInTaskbar=false}){
                        detailPanel.Show(w);detailPanel.Size=detailPanel.MinimumSize;await Task.Delay(500);
                        var roomGrid=All(detailPanel).OfType<ListView>().Single(x=>x.AccessibleName=="房间号");
                        for(int wait=0;wait<80&&roomGrid.Items.Count==0;wait++)await Task.Delay(100);
                        roomGrid.Items.Cast<ListViewItem>().First(x=>x.Text==exampleRoom.id).Selected=true;await Task.Delay(250);
                        var box=All(detailPanel).OfType<TextBox>().Single(x=>x.AccessibleName=="存档详情");
                        Check(box.Visible&&box.Text.Contains("测试玩家")&&box.Text.Contains("周末练习")&&roomGrid.Height>40,"narrow room details and scoped note");
                        Check(box.ReadOnly&&box.Height>=box.Font.Height*3&&box.Parent.Top>=roomGrid.Bottom,"copyable details below room list");
                        using(var shot=new Bitmap(detailPanel.Width,detailPanel.Height)){
                            detailPanel.DrawToBitmap(shot,new Rectangle(Point.Empty,detailPanel.Size));shot.Save("roomdetails.png",System.Drawing.Imaging.ImageFormat.Png);
                        }
                        detailPanel.Close();
                    }
                    typeof(GameWindow).GetMethod("RefreshResumeNotes",BindingFlags.NonPublic|BindingFlags.Instance).Invoke(w,null);
                    await Task.Delay(1600);
                    using(var file=File.Create("resume.png"))await web.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,file);
                    await web.ExecuteScriptAsync("document.querySelector('.desktop-recent').click()");
                    Check(await web.ExecuteScriptAsync("document.querySelectorAll('.desktop-list button').length===10")=="true","three recent games");
                    Check(await web.ExecuteScriptAsync("document.querySelector('.desktop-list').textContent.includes('周末练习')")=="true","scoped note in menu");
                    SavesPage.WriteNotes(new Dictionary<string,string>{{exampleRoom.MemoKey,null}});
                    await Task.Delay(280);
                    using(var file=File.Create("recent.png"))await web.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,file);
                    using(var noteTimer=new Timer{Interval=120}){
                        noteTimer.Tick+=delegate{
                            var edit=Application.OpenForms.Cast<Form>().FirstOrDefault(x=>x.Text.StartsWith("房间备注 · "));
                            if(edit==null)return;
                            noteTimer.Stop();
                            All(edit).OfType<TextBox>().Single().Text="首页编辑验证";
                            var saveNote=All(edit).OfType<Button>().Single(x=>x.Text=="保存");
                            saveNote.PerformClick();
                            Check(!saveNote.Enabled,"async memo guard");
                        };
                        noteTimer.Start();
                        var point=await web.ExecuteScriptAsync("(()=>{const r=document.querySelectorAll('.desktop-list button')[3].getBoundingClientRect();return {x:r.left+6,y:r.top+6}})()");
                        foreach(string mouse in new[]{"mousePressed","mouseReleased"})
                            await web.CallDevToolsProtocolMethodAsync("Input.dispatchMouseEvent",point.TrimEnd('}')+",\"button\":\"left\",\"clickCount\":1,\"type\":\""+mouse+"\"}");
                        for(int j=0;j<30 && noteTimer.Enabled;j++)await Task.Delay(100);
                        for(int t=0;t<80 && !SavesPage.Notes().Values.Contains("首页编辑验证");t++)await Task.Delay(100);
                        Check(SavesPage.Notes().Values.Contains("首页编辑验证"),"homepage note on disk");
                        for(int t=0;t<80 && await web.ExecuteScriptAsync("document.querySelector('.desktop-list')?.textContent.includes('首页编辑验证')")!="true";t++)await Task.Delay(100);
                        Check( await web.ExecuteScriptAsync("document.querySelector('.desktop-list')?.textContent.includes('首页编辑验证')")=="true","homepage note persisted");
                    }
                    await web.ExecuteScriptAsync("document.querySelectorAll('.desktop-list button')[2].click()");
                    await Task.Delay(580);
                    Check(await web.ExecuteScriptAsync("document.querySelector('.desktop-resume').innerText.includes('继续固定局')")=="true","pin game");
                    w.SetResumePrivacy(2);await Task.Delay(200);
                    Check(await web.ExecuteScriptAsync("!document.querySelector('.desktop-resume,.desktop-recent,.desktop-list')")=="true","privacy hide");
                    w.SetResumePrivacy(1);await Task.Delay(550);
                    Check(await web.ExecuteScriptAsync("document.querySelector('.desktop-resume').innerText==='继续上局' && !document.querySelector('.desktop-recent')")=="true","privacy label only");
                    await web.ExecuteScriptAsync("document.querySelector('.desktop-resume').click()");
                    for(int i=0;i<50;i++){
                        await Task.Delay(200);
                        if(await web.ExecuteScriptAsync("location.pathname==='/room/'+sessionStorage.testRoom && !document.querySelector('.departure-entry') && document.body.innerText.includes('已连接') && document.body.innerText.length>40")=="true")break;
                    }
                    Console.WriteLine(await web.ExecuteScriptAsync("document.body.innerText.slice(0,120)"));
                    Check(await web.ExecuteScriptAsync("location.pathname==='/room/'+sessionStorage.testRoom && !document.querySelector('.departure-entry') && document.body.innerText.includes('已连接')")=="true","resume correct room");
                    Check(await web.ExecuteScriptAsync("!!JSON.parse(localStorage.getItem('desktop:visits:1')||'{}')[sessionStorage.testRoom]")=="true","personal visit recorded");
                    var trialId=(await web.ExecuteScriptAsync("sessionStorage.testRoom")).Trim('"');
                    w.PowerResumed();w.PowerResumed();
                    await Task.Delay(3200);
                    Check(await web.ExecuteScriptAsync("location.pathname==='/room/'+sessionStorage.testRoom && document.body.innerText.includes('已连接')")=="true","wake keeps room and seat");
                    var direct=RoomBackup.Rooms("list").Single(x=>x.id==trialId);
                    Check(!await w.ResumeLocal(trialId+"-"+new string('0',24)),"reject replaced room");
                    try{RoomBackup.ExportSingle(trialId,Path.Combine(Program.Root,"wrong.nomadroom"),trialId+"-"+new string('0',24));throw new Exception("wrong export");}
                    catch(IOException){Check(!File.Exists("wrong.nomadroom"),"changed room not exported");}
                    var validSeats=await w.ResumeSeats();
                    Check(SavesPage.ResumeState(direct,validSeats)=="可继续" && SavesPage.ResumeState(direct,null)=="待核验" &&
                        SavesPage.ResumeState(direct,new HashSet<string>())=="缺少本人席位","seat states");
                    Check(await w.ResumeLocal(direct.MemoKey),"direct local resume");
                    await Task.Delay(1400);
                    using(var copy=await Task.Run(()=>RoomBackup.Prepare(null))){
                        var list=copy.TrialList();
                        var snapshot=(string)typeof(RoomBackup).GetField("staged",BindingFlags.NonPublic|BindingFlags.Instance).GetValue(copy);
                        var priorSnapshot=File.ReadAllBytes(snapshot);
                        await Task.Run(delegate{
                            var testJob=new Preparation(s=>{});
                            copy.Preview(testJob);
                            Check(copy.Details(trialId).Length>=4,"room impact details");
                            copy.CheckRestore(trialId,testJob);copy.CheckRestore(null,testJob);
                            Check(true,"restore preflight single and full");
                            try{RoomBackup.RequireSpace(0,1,1,true);throw new Exception("low disk");}catch(IOException){Check(true,"low disk stopped before maintenance");}
                        });
                        var info=await Task.Run(()=>copy.Trial(trialId));
                        Check(File.ReadAllBytes(snapshot).SequenceEqual(priorSnapshot),"trial keeps reviewed snapshot");
                        Check(list.Any(x=>x[0]==trialId)&&info[0].Contains("回合")&&info.Length==5&&info.Any(x=>x.Contains("测试玩家"))&&info.Any(x=>x.Contains("人机")),"trial active room and seats");
                        var compared=await Task.Run(()=>copy.Preview());
                        using(var impact=new RestorePreview(compared,"实测存档",false,true,trialId,copy){Opacity=0,ShowInTaskbar=false}){
                            impact.Show(w);await Task.Delay(150);
                            var details=All(impact).OfType<Button>().Single(x=>x.Text=="差异明细");
                            Check(details.Enabled&&details.Bottom<=details.Parent.ClientSize.Height,"detail button visible");
                            using(var shot=new Bitmap(impact.Width,impact.Height)){
                                impact.DrawToBitmap(shot,new Rectangle(Point.Empty,impact.Size));shot.Save("impact.png",System.Drawing.Imaging.ImageFormat.Png);
                            }
                            impact.Close();
                        }
                        using(var preview=new RestorePreview(list,"测试存档",false,true,trialId,copy,true){Opacity=0,ShowInTaskbar=false}){
                            preview.Show(w);await Task.Delay(200);
                            Check(!All(preview).OfType<Button>().Any(x=>x.DialogResult==DialogResult.OK),"trial cannot restore");
                            using(var shot=new Bitmap(preview.Width,preview.Height)){
                                preview.DrawToBitmap(shot,new Rectangle(Point.Empty,preview.Size));shot.Save("trial.png",System.Drawing.Imaging.ImageFormat.Png);
                            }
                            preview.Close();
                        }
                    }
                    string damaged=Path.Combine(GameWindow.WorkshopDir,"工坊-"+DateTime.Now.AddSeconds(-1).ToString("yyyyMMddHHmmssfff")+"-"+h+".nomadmove");
                    File.WriteAllText(damaged,"broken");
                    Check(!GameWindow.ValidWorkshop(new FileInfo(damaged)),"detect damage");
                    await w.BackupWorkshop(true);
                    Check(File.Exists(damaged),"keep damaged file");
                    Console.WriteLine("OK workshop check");
                    var flags=BindingFlags.Instance|BindingFlags.NonPublic;
                    typeof(GameWindow).GetMethod("Loading",flags).Invoke(w,new object[]{"test"});
                    try{
                        await (Task)typeof(GameWindow).GetMethod("StopServer",flags).Invoke(w,null);
                        using(var empty=new Migration(new[]{"pin","favorites"})){
                            empty.Data["favorites"]=empty.Data["pin"]="";
                            empty.Save("empty.nomadmove");
                            empty.Load("empty.nomadmove",true);
                            Check(empty.Data["pin"]==""&&empty.Data["favorites"]=="","empty optional preferences");
                        }
                        using(var prefs=new Migration(Migration.Desktop)){
                            await w.LocalProfile(prefs,false);
                            Check(prefs.Data["pin"].Length==31 && prefs.Data["startup"].Length==3,"valid pin and portable preferences");
                            using(var multi=new Migration(new[]{"pin"}){RestoreNotes=true}){
                                string pins=String.Join(",",Enumerable.Range(1,5).Select(n=>"A0000"+n+"-"+new string('a',24)));
                                multi.Data["pin"]=pins;await w.LocalProfile(multi,true);multi.Data.Clear();await w.LocalProfile(multi,false);
                                Check(multi.Data["pin"]==pins,"five ordered pins recovery");
                                multi.Data["pin"]=prefs.Data["pin"];await w.LocalProfile(multi,true);
                            }
                            string safety=Path.Combine(Program.Root,"备份","迁移","迁移前-20261227-200000-000.nomadmove");
                            Directory.CreateDirectory(Path.GetDirectoryName(safety));
                            prefs.Save(safety);
                            Migration.Begin(safety);
                            prefs.Data["favorites"]="192.168.1.9:3000\t联机";
                            prefs.Data["startup"]="212";prefs.Data["assist"]="01010101";
                            await w.LocalProfile(prefs,true,true);
                            await w.LocalProfile(prefs,true);
                            using(var check=new Migration(Migration.Desktop)){
                                await w.LocalProfile(check,false);
                                Check(check.Data.All(x=>x.Value==prefs.Data[x.Key]),"desktop roundtrip");
                                try{prefs.VerifyReviewed(check);throw new Exception("stale favorites");}catch(IOException){}
                            }
                            try{Migration.ValidateDesktop("favorites","192.168.1.9:3000\tC:\\test");throw new Exception("nonportable favorite");}catch(IOException){}
                            prefs.Data["pin"]="ABCDEF-"+new string('0',24);
                            await w.LocalProfile(prefs,true);
                            Check(prefs.Report.ToString().Contains("跳过"),"skip missing pin");
                            await w.RecoverTransfer(true);
                            Migration.Complete();
                            using(var initial=new Migration(Migration.Desktop))
                            using(var recovered=new Migration(Migration.Desktop)){
                                initial.Load(safety,true);
                                await w.LocalProfile(recovered,false);
                                Check(initial.Data.All(x=>x.Value==recovered.Data[x.Key]),"interrupted preferences rollback");
                            }
                            Console.WriteLine("OK desktop preferences and pin");
                        }
                        using(var s=new Migration(new[]{"settings"}){Job=new Preparation(t=>{})}){
                            await w.LocalProfile(s,false);await w.LocalProfile(s,true,true);
                            using(var current=new Migration(s.Keys){Job=s.Job}){
                                await w.LocalProfile(current,false);
                                s.VerifyReviewed(current);
                                var mute=Desk.Option("mute",false);
                                Desk.SetOption("mute",!mute);
                                await w.LocalProfile(current,false);
                                try{s.VerifyReviewed(current);throw new Exception("stale mute");}catch(IOException){Console.WriteLine("OK settings guard");}
                                finally{Desk.SetOption("mute",mute);}
                            }
                        }
                        string newKey="ABCDEF-"+new string('2',24);
                        using(var m=new Migration(new[]{"creator","player","mods","memos"}))
                        using(var prior=new Migration(new[]{"memos"})){
                            await w.LocalProfile(prior,false);
                            m.Data["creator"]=js;
                            m.Data["player"]="{\"local\":[[\"nomad:nickname\",\"测试名字\"]]}";
                            m.Data["mods"]="{\"local\":[],\"packs\":[]}";
                            m.Data["memos"]="{\""+newKey+"\":\"另一局\"}";
                            await w.LocalProfile(m,true,true);
                            m.IdentityKeys=new[]{"nomad:nickname"};m.ModKeys=new string[0];
                            m.Reviewed["mods"]=m.Mods.stamp;m.Reviewed["creator"]=m.Works.stamp;
                            m.Estimating=true;await w.LocalProfile(m,true,true);m.Estimating=false;
                            Check(m.IncomingBytes>0&&m.BackupBytes>0,"profile estimates");
                            using(var live=new Migration(m.Keys){Job=new Preparation(s=>{})}){
                                await w.LocalProfile(live,false);
                                m.VerifyReviewed(live);
                                Check(live.Reviewed.Count==4,"all reviewed");
                                foreach(var k in m.Keys){
                                    string original=live.Reviewed[k];live.Reviewed[k]="changed";
                                    try{m.VerifyReviewed(live);throw new Exception("stale "+k);}catch(IOException){}
                                    live.Reviewed[k]=original;
                                }
                                Console.WriteLine("OK changed profile guard");
                            }
                            prior.PrepareNotes(m);
                            await w.LocalProfile(m,true);
                            Check(SavesPage.Notes()[newKey]=="另一局","write notes");
                            await w.LocalProfile(prior,true);
                            Check(!SavesPage.Notes().ContainsKey(newKey)&&SavesPage.Notes()[key]=="备注","undo notes");
                        }
                        using(var x=new Migration(new[]{"creator","player"})){
                            x.Listing=true;await w.LocalProfile(x,false,true);
                            x.Listing=false;x.Selected["creator"]=new[]{"abc"};
                            await w.LocalProfile(x,false);
                            Check(x.Data["creator"].Contains("abc")&&x.Data["player"].Contains("测试名字"),"WebView selected export and readback");
                        }
                        await Task.Run(delegate{
                            string folder=Path.Combine(Program.Root,"备份","存档","每日自动");
                            Directory.CreateDirectory(folder);
                            var date=new DateTime(2026,12,27);
                            string populated=RoomBackup.NewName("手动");
                            using(var snapshot=RoomBackup.Prepare(null)){
                                Check(snapshot.Count>0,"nonempty test snapshots");
                                snapshot.Export(populated);
                            }
                            for(int d=0;d<31;d++)File.Copy(populated,Path.Combine(folder,"auto-"+date.AddDays(-d).ToString("yyyyMMdd")+"-A000000000000001.zip"));
                            var broken=Path.Combine(folder,"auto-20250101-AAAAAAAAAAAAAAAA.zip");
                            File.WriteAllText(broken,"bad");
                            var oldest=new FileInfo(Path.Combine(folder,"auto-"+date.AddDays(-30).ToString("yyyyMMdd")+"-A000000000000001.zip"));
                            var inspection=new Preparation(s=>{});
                            var bad=new FileInfo(broken);
                            Check(RoomBackup.Health(bad)=="未检测","initial health");
                            RoomBackup.InspectFile(bad,inspection);
                            Check(RoomBackup.Health(bad)=="损坏" && SavesPage.SpaceGroup(bad)=="异常","damaged backup");
                            File.AppendAllText(broken,"changed");
                            Check(RoomBackup.Health(new FileInfo(broken))=="文件已变","changed backup stamp");
                            RoomBackup.InspectFile(oldest,inspection);
                            Check(RoomBackup.Health(oldest)=="正常","valid backup");
                            var identity=RoomBackup.TimelineRows(populated).First(x=>!string.IsNullOrEmpty(x.created)).MemoKey;
                            Check(RoomBackup.CompareHistory(new FileInfo(populated),oldest,identity,inspection).Length>1,"compare history");
                            var changedCopy=new FileInfo(Path.Combine(folder,"tamper.zip"));
                            File.Copy(populated,changedCopy.FullName);changedCopy.Refresh();
                            RoomBackup.InspectFile(changedCopy,inspection);
                            var stampUtc=changedCopy.LastWriteTimeUtc;
                            using(var h1=File.OpenWrite(changedCopy.FullName))h1.WriteByte(0);
                            File.SetLastWriteTimeUtc(changedCopy.FullName,stampUtc);
                            var healthy=(bool)typeof(RoomBackup).GetMethod("HealthyCopy",BindingFlags.NonPublic|BindingFlags.Static).Invoke(null,new object[]{changedCopy});
                            Check(!healthy&&RoomBackup.Health(changedCopy)=="文件已变","daily rotation keeps changed contents");
                            using(var h1=File.OpenWrite(changedCopy.FullName))h1.WriteByte(80);
                            File.SetLastWriteTimeUtc(changedCopy.FullName,stampUtc);
                            RoomBackup.InspectFile(changedCopy,inspection);
                            using(var h1=File.OpenWrite(changedCopy.FullName))h1.WriteByte(0);
                            File.SetLastWriteTimeUtc(changedCopy.FullName,stampUtc);
                            try{RoomBackup.InspectFile(changedCopy,inspection);throw new Exception("digest missed");}
                            catch(IOException ex){Check(ex.Message.Contains("SHA-256"),"SHA-256 same metadata");}
                            string ticket=null;
                            try{RoomBackup.InspectFile(changedCopy,inspection);}catch(RoomBackup.ContentChanged ex){ticket=ex.Digest;}
                            Check(ticket!=null,"ordinary retry keeps fingerprint");
                            try{RoomBackup.InspectFile(changedCopy,inspection,ticket);throw new Exception("damaged approval");}catch(IOException){}
                            File.Copy(demo,changedCopy.FullName,true);changedCopy.Refresh();
                            string accepted=null;
                            try{RoomBackup.InspectFile(changedCopy,inspection,ticket);}catch(RoomBackup.ContentChanged ex){accepted=ex.Digest;}
                            Check(accepted!=null&&accepted!=ticket,"stale approval blocked");
                            RoomBackup.InspectFile(changedCopy,inspection,accepted);RoomBackup.SaveHealth();
                            Check(RoomBackup.Health(changedCopy)=="正常","explicit content approval");
                            File.Delete(changedCopy.FullName);
                            RoomBackup.SaveHealth();
                            Check(RoomBackup.ReadHealth().Keys.Any(k=>k.EndsWith(oldest.Name)),"reload persisted health");
                            File.WriteAllText(RoomBackup.HealthFile,"{");
                            Check(RoomBackup.ReadHealth().Count==0,"ignore corrupt health");
                            RoomBackup.InspectFile(oldest,inspection);RoomBackup.SaveHealth();
                            Check(RoomBackup.ReadHealth().Count>0,"repair persisted health");
                            try{RoomBackup.InspectFile(oldest,cancel);throw new Exception("cancel health");}catch(OperationCanceledException){}
                            try{using(var cancelledCopy=RoomBackup.Prepare(oldest.FullName,cancel))throw new Exception("cancel preview");}catch(OperationCanceledException){}
                            RoomBackup.Protect(oldest,true);
                            Check(SavesPage.SpaceGroup(oldest)=="长期保留","protected usage");
                            foreach(int ix in new[]{2,1,0}){
                                GameWindow.SaveChoice("daily-keep",ix.ToString());
                                RoomBackup.Daily(date);
                                Check(Directory.GetFiles(folder,"auto-*.zip").Length==RoomBackup.Keep+2 && File.Exists(oldest.FullName)&&File.Exists(broken)&&File.Exists(demo)&&File.Exists(populated),"keep "+RoomBackup.Keep+" and protect damaged and manual");
                            }
                            RoomBackup.Protect(oldest,false);RoomBackup.Daily(date);
                            Check(!File.Exists(oldest.FullName)&&File.Exists(broken),"unprotect and rotate");
                            for(int n=0;n<120;n++)File.Copy(populated,Path.Combine(Path.GetDirectoryName(populated),"stress-"+n+".zip"));
                            var cts=new System.Threading.CancellationTokenSource();
                            cts.Cancel();
                            try{RoomBackup.ScanTimeline(RoomBackup.List(),cts.Token);throw new Exception("cancel failed");}
                            catch(OperationCanceledException){Check(true,"timeline cancellation");}
                            cts.Dispose();
                        });
                        using(var historyPage=new SavesPage(w))
                        using(var tick=new System.Windows.Forms.Timer{Interval=120}){
                            int ticks=0;Exception problem=null;bool checkedHistory=false;
                            tick.Tick+=async delegate{
                                var modal=Application.OpenForms.Cast<Form>().FirstOrDefault(x=>x.Text.StartsWith("房间时间轴"));
                                if(modal==null)return;
                                modal.Opacity=0;
                                if(++ticks<500&&!All(modal).OfType<Label>().Any(x=>x.Text.Contains("条记录")))return;
                                tick.Stop();
                                try{
                                    var field=All(modal).OfType<TextBox>().Single();field.Clear();await Task.Delay(300);
                                    var history=All(modal).OfType<ListView>().Single();
                                    int folded=history.Items.Count;
                                    Check(folded>0 && history.Groups.Count>0,"history groups");
                                    All(modal).OfType<CheckBox>().Single().Checked=false;await Task.Delay(300);
                                    Check(history.Items.Count==100&&history.Items.Count>folded,"expand repeated snapshots");
                                    var forward=All(modal).OfType<Button>().Single(x=>x.Text=="下一页");
                                    Check(forward.Enabled&&history.Bottom<=forward.Parent.Top,"over 100 entries and pagination visible");forward.PerformClick();await Task.Delay(300);
                                    Check(history.Items.Count>0&&history.Items.Count<=100&&All(modal).OfType<Button>().Single(x=>x.Text=="上一页").Enabled,"next history page");
                                    field.Text="stale";field.Text="auto-";await Task.Delay(300);Check(history.Items.Count>0 && history.Items.Cast<ListViewItem>().All(x=>x.SubItems[4].Text.Contains("auto-")),"history source filter");
                                    using(var shot=new Bitmap(modal.Width,modal.Height)){
                                        modal.DrawToBitmap(shot,new Rectangle(Point.Empty,modal.Size));shot.Save("timeline.png",System.Drawing.Imaging.ImageFormat.Png);
                                    }
                                    checkedHistory=true;
                                }catch(Exception ex){problem=ex;}
                                finally{modal.Close();}
                            };
                            tick.Start();
                            await (Task<string>)typeof(SavesPage).GetMethod("Timeline",flags).Invoke(historyPage,null);
                            if(problem!=null)throw problem;
                            Check(checkedHistory,"history preview closed");
                        }
                    }finally{typeof(GameWindow).GetMethod("Finish",flags).Invoke(w,null);}
                }catch(Exception e){Console.WriteLine(e);Environment.Exit(1);}
                w.Close();
            };
            Application.Run(w);
        }
        watchdog.Dispose();
    }
}
