using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

// A single unicast packet carries only a protocol tag and a room code.
// No URL, player data, discovery or automatic connection.
internal sealed class InvitationInbox : IDisposable
{
    const int Port = 43857;
    const string Prefix = "NOMAD-CITY/1+ ";
    const int Length = 20;
    internal readonly LobbyNetwork Link;
    readonly Socket socket;
    volatile bool stopped;

    internal static bool Peer(LobbyNetwork link, IPAddress ip, IEnumerable<LobbyNetwork> local)
    {
        return link != null && link.Peer(ip) &&
            !local.Any(n => n.Local.Equals(ip) || n.Broadcast.Equals(ip));
    }

    internal static IPAddress Destination(LobbyNetwork link, string text, IEnumerable<LobbyNetwork> local)
    {
        IPAddress ip;
        text = (text ?? "").Trim();
        return IPAddress.TryParse(text, out ip) && ip.ToString() == text && Peer(link, ip, local) ? ip : null;
    }

    internal static byte[] Encode(string route)
    {
        if (!Regex.IsMatch(route ?? "", @"\A/room/[A-Za-z0-9]{6}\z")) return null;
        return Encoding.ASCII.GetBytes(Prefix + route.Substring(6).ToUpperInvariant());
    }

    internal static Uri Decode(byte[] data, int count, IPEndPoint from, IPAddress destination,
        int index, LobbyNetwork link, IEnumerable<LobbyNetwork> local)
    {
        if (count != Length || data.Length < count || index != link.Index || !link.Local.Equals(destination)
            || from.Port < 1024 || from.Port == Port || !Peer(link, from.Address, local)) return null;
        var text = Encoding.ASCII.GetString(data, 0, count);
        if (!text.StartsWith(Prefix, StringComparison.Ordinal)) return null;
        var code = text.Substring(Prefix.Length);
        return Regex.IsMatch(code, @"\A[A-Z0-9]{6}\z")
            ? new Uri("http://" + from.Address + ":3000/room/" + code) : null;
    }

    internal static bool Ack(byte[] packet,byte[] reply,int count){
        return count==Length && reply.Length>=count && Encoding.ASCII.GetString(reply,0,count)==Encoding.ASCII.GetString(packet).Replace("/1+ ","/1! ");
    }
    internal static bool Send(LobbyNetwork link, IPAddress peer, byte[] data)
    {
        using (var sender = new Socket(AddressFamily.InterNetwork, SocketType.Dgram, ProtocolType.Udp))
        {
            sender.Ttl = 1;
            sender.SendTimeout = 500;
            sender.Bind(new IPEndPoint(link.Local, 0));
            sender.Connect(new IPEndPoint(peer, Port));
            sender.Send(data);
            sender.ReceiveTimeout=1600;
            var reply=new byte[Length+1];
            try{return Ack(data,reply,sender.Receive(reply));}catch(SocketException){return false;}
        }
    }

    internal static string Receipt(string room,string line){
        string prefix="NOMAD-CITY/2 "+room+" ";
        if(!line.StartsWith(prefix,StringComparison.Ordinal))return null;
        switch(line.Substring(prefix.Length)){
            case "IN":return "进入收件箱";
            case "YES":return "已接受，等待入座";
            case "NO":return "已拒绝";
            case "END":return "已过期";
            case "WAIT":return "已连接，等待入座";
            case "FAIL":return "连接失败或席位失效";
            case "LEFT":return "已离开房间";
            case "OK":return "已确认入座";
            default:return null;
        }
    }
    internal static async System.Threading.Tasks.Task Track(LobbyNetwork link,IPAddress peer,string route,Action<string> update){
        using(var s=new UdpClient(new IPEndPoint(link.Local,0))){
            s.Ttl=1;s.Connect(new IPEndPoint(peer,Port));
            var data=Encode(route);
            await s.SendAsync(data,data.Length);
            var end=DateTime.UtcNow.AddMinutes(5);
            bool confirmed=false;int phase=0;
            var next=s.ReceiveAsync();
            while(DateTime.UtcNow<end){
                if(await System.Threading.Tasks.Task.WhenAny(next,System.Threading.Tasks.Task.Delay(confirmed?2000:1800))!=next){
                    if(!confirmed){update("未确认送达");return;}
                    continue;
                }
                var b=(await next).Buffer;
                if(Ack(data,b,b.Length)){
                    if(!confirmed)update("客户端已收到，等待回应（旧版仅有回执）");
                    confirmed=true;
                }else{
                    var result=Receipt(route.Substring(6).ToUpperInvariant(),Encoding.ASCII.GetString(b));
                    if(result!=null){
                        int rank=result=="进入收件箱"?1:result=="已接受，等待入座"?2:result=="已连接，等待入座"?3:result=="已确认入座"?4:5;
                        if(rank>phase && !(phase==4 && (result=="已过期"||result=="已拒绝"))){
                            confirmed=true;phase=rank;update(result);
                            if(rank==5)return;
                        }
                    }
                }
                next=s.ReceiveAsync();
            }
            if(phase<4)update("已过期，未确认加入");
        }
    }

    internal InvitationInbox(LobbyNetwork link, List<LobbyNetwork> local, Action<InvitationInbox, Uri, Action<string>> notify)
    {
        Link = link;
        socket = new Socket(AddressFamily.InterNetwork, SocketType.Dgram, ProtocolType.Udp);
        try
        {
            socket.ExclusiveAddressUse = true;
            socket.SetSocketOption(SocketOptionLevel.IP, SocketOptionName.PacketInformation, true);
            socket.Bind(new IPEndPoint(link.Local, Port));
            new Thread(() => Listen(local, notify)) { IsBackground = true, Name = "NomadInvitations" }.Start();
        }
        catch { Dispose(); throw; }
    }

    internal sealed class Limits
    {
        readonly Queue<long> received = new Queue<long>();
        readonly Dictionary<string,long> last=new Dictionary<string,long>();
        internal bool Accept(string source, long now)
        {
            while (received.Count > 0 && now - received.Peek() >= 60000) received.Dequeue();
            long previous;
            if (received.Count >= 6 || (last.TryGetValue(source, out previous) && now - previous < 3000)) return false;
            foreach (var old in last.Where(e => now - e.Value >= 3000).ToArray()) last.Remove(old.Key);
            received.Enqueue(now);
            last[source] = now;
            return true;
        }
    }

    void Listen(List<LobbyNetwork> local, Action<InvitationInbox, Uri, Action<string>> notify)
    {
        var clock = Stopwatch.StartNew();
        var limits = new Limits();
        var data = new byte[Length + 1];
        try
        {
            while (!stopped)
            {
                EndPoint source = new IPEndPoint(IPAddress.Any, 0);
                IPPacketInformation arrival;
                var flags = SocketFlags.None;
                int count;
                try { count = socket.ReceiveMessageFrom(data, 0, data.Length, ref flags, ref source, out arrival); }
                catch (SocketException ex)
                {
                    if (ex.SocketErrorCode == SocketError.MessageSize || ex.SocketErrorCode == SocketError.ConnectionReset) continue;
                    break;
                }
                if (stopped || flags != SocketFlags.None) continue;
                var from = (IPEndPoint)source;
                Uri uri = Decode(data, count, from, arrival.Address, arrival.Interface, Link, local);
                if (uri != null && limits.Accept(uri.AbsoluteUri, clock.ElapsedMilliseconds)){

                    try{socket.SendTo(Encoding.ASCII.GetBytes("NOMAD-CITY/1! "+uri.AbsolutePath.Substring(6)),from);}
                    catch(SocketException){}
                    notify(this,uri,code=>{
                        try{if(!stopped)socket.SendTo(Encoding.ASCII.GetBytes("NOMAD-CITY/2 "+uri.AbsolutePath.Substring(6)+" "+code),from);}
                        catch(SocketException){}catch(ObjectDisposedException){}
                    });
                }
            }
        }
        catch (ObjectDisposedException) { }
        finally { if (!stopped) notify(this, null,null); }
    }

    public void Dispose()
    {
        stopped = true;
        socket.Close();
    }
}

internal sealed partial class GameWindow
{
    InvitationInbox invitationInbox;
    readonly InvitationInbox.Limits sentLimits=new InvitationInbox.Limits();
    readonly Stopwatch sentClock=Stopwatch.StartNew();
    event Action invitationStopped;

    internal void StopInvitations()
    {
        var inbox = invitationInbox;
        invitationInbox = null;
        if (inbox != null) inbox.Dispose();
    }

    void PostInvitation(InvitationInbox sender, Uri uri,Action<string> reply)
    {
        try
        {
            BeginInvoke(new Action(delegate {
                if (closing || IsDisposed || invitationInbox != sender) return;
                if (uri != null) { ReceiveInvitation(uri,reply); return; }
                StopInvitations();
                if (invitationStopped != null) invitationStopped();
            }));
        }
        catch (InvalidOperationException) { } // Window closing.
    }

    bool CanInvite()
    {
        return IsLan && !IsGuest && !closing && !busy && !faulted && InvitationInbox.Encode(lastRoute) != null;
    }

    static void InvitationRow(FlowLayoutPanel pane, params Control[] items)
    {
        var row = new FlowLayoutPanel { AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, WrapContents = false };
        row.Controls.AddRange(items);
        pane.Controls.Add(row);
    }

    readonly Dictionary<string,string> sentStatus=new Dictionary<string,string>();
    readonly Dictionary<string,int> sentId=new Dictionary<string,int>();
    int sequence;
    async void TrackInvite(LobbyNetwork link,IPAddress peer,string route){
        var key=route.Substring(6)+" · "+peer;
        int id=++sequence;
        sentId[key]=id;
        Action<string> report=value=>{
            if(sentId.ContainsKey(key)&&sentId[key]==id)sentStatus[key]=value;
        };
        report("已发送");
        foreach(var old in sentId.OrderByDescending(p=>p.Value).Skip(30).ToList()){sentId.Remove(old.Key);sentStatus.Remove(old.Key);}
        try{await InvitationInbox.Track(link,peer,route,report);}
        catch(Exception){report("未确认送达或连接中断");}
    }
    internal void InvitationControls(FlowLayoutPanel pane)
    {
        Desk.Title(pane, "局域网定向邀请");
        Desk.Line(pane, "仅在可信网络开启。接收使用 UDP 43857，收到后请到联机大厅核对并手动加入。");
        var local = LobbyNetwork.Available();
        var adapter = new DeskSelect { Width = 280, DropDownStyle = ComboBoxStyle.DropDownList,
            AccessibleName = "接收邀请的本机 IPv4 地址" };
        foreach (var n in local.OrderByDescending(n => n.Local.ToString() == HostAddress).ThenByDescending(n => n.Gateway))
            adapter.Items.Add(n);
        if (invitationInbox != null) adapter.SelectedItem = local.Find(n =>
            n.Index == invitationInbox.Link.Index && n.Local.Equals(invitationInbox.Link.Local)
            && n.Broadcast.Equals(invitationInbox.Link.Broadcast));
        if (adapter.SelectedIndex < 0) {
            StopInvitations();
            if (local.Count > 0) adapter.SelectedIndex = 0;
        }
        var receive = new CheckBox { AutoSize = true, Text = "仅本次运行接收邀请",
            Margin = new Padding(3, 6, 12, 3), Checked = invitationInbox != null, Enabled = local.Count > 0 };
        adapter.Enabled = !receive.Checked && local.Count > 0;
        InvitationRow(pane, receive, adapter);
        var input = new SuggestBox("friend") { Width = 172, MaxLength = 64, AccessibleName = "朋友的 IPv4 地址",
            Margin = new Padding(3, 8, 9, 3) };
        var send = Desk.Button("发送房间邀请", null);
        input.Enabled = send.Enabled = CanInvite();
        InvitationRow(pane, new Label { Text = "朋友的 IPv4", AutoSize = true, Margin = new Padding(3, 11, 5, 3) }, input, send);
        var status = Desk.Line(pane, local.Count == 0 ? "没有可用的内网网卡，请连接后重新打开本页。" :
            send.Enabled ? "让朋友开启接收，填入对方所选的同网段地址。只发送当前房间号。" :
            "在联机大厅开启联机并进入本机房间后，即可邀请朋友。");
        var log=Desk.Line(pane,"");
        var timer=new System.Windows.Forms.Timer{Interval=700};
        timer.Tick+=delegate{log.Text=string.Join("\n",sentId.OrderByDescending(x=>x.Value).Take(6).Select(x=>x.Key+" · "+sentStatus[x.Key]));};
        timer.Start();pane.Disposed+=delegate{timer.Dispose();};
        Action lost = delegate {
            receive.Checked = false;
            status.Text = "接收已停止，请检查网卡后重新开启。";
        };
        invitationStopped += lost;
        pane.Disposed += delegate { invitationStopped -= lost; };
        receive.CheckedChanged += delegate {
            StopInvitations();
            adapter.Enabled = !receive.Checked;
            if (!receive.Checked) { status.Text = "已停止接收邀请。"; return; }
            try
            {
                var link = (LobbyNetwork)adapter.SelectedItem;
                invitationInbox = new InvitationInbox(link, local, PostInvitation);
                status.Text = "已开启接收。请告诉朋友本机地址 " + link.Local + "，退出客户端后自动关闭。";
            }
            catch (Exception)
            {
                receive.Checked = false;
                status.Text = "无法接收，请检查所选网卡和 UDP 43857 端口是否可用。";
            }
        };
        send.Click += async delegate {
            if (!CanInvite()) { status.Text = "请先进入本机联机房间。"; return; }
            var route = lastRoute;
            var host = HostAddress;
            input.Enabled = send.Enabled = false;
            try
            {
                var links = LobbyNetwork.Available();
                var link = links.Find(n => n.Local.ToString() == host);
                var peer = InvitationInbox.Destination(link, input.Text, links);
                if (peer == null) { status.Text = "请输入与房主同网段的一台朋友电脑的 IPv4 地址。"; return; }
                var state = await RoomState(view);
                if (pane.IsDisposed || closing) return;
                if (state != "online" || !CanInvite() || route != lastRoute || host != HostAddress) {
                    status.Text = "未发送，请确认当前房间仍在线。"; return;
                }
                if(!sentLimits.Accept(peer.ToString()+route,sentClock.ElapsedMilliseconds)){
                    status.Text="同一目标和房间请间隔 3 秒，每分钟最多 6 次。";return;
                }
                status.Text="正在发送并等待回执…";
                TrackInvite(link,peer,route);InputHistory.Change("friend",peer.ToString());
                status.Text="已发送，送达和加入状态见下方。";
            }
            catch (Exception) { if (!pane.IsDisposed) status.Text = "发送失败，请检查本机网卡和朋友的内网地址。"; }
            finally { if (!pane.IsDisposed) input.Enabled = send.Enabled = CanInvite(); }
        };
    }
}
