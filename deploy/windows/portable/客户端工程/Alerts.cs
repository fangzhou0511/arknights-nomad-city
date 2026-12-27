using System;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.WinForms;

internal sealed partial class GameWindow
{
    [StructLayout(LayoutKind.Sequential)]
    struct FlashInfo { internal uint size; internal IntPtr window; internal uint flags,count,timeout; }
    [DllImport("user32.dll")] static extern bool FlashWindowEx(ref FlashInfo info);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    string lastAction = "";
    int quiet;
    bool notifyActions, notifyDecisions,notifyReady,notifyClaim,notifyVote;
    bool AnyBoardAlert {get{return notifyActions||notifyDecisions||notifyReady||notifyClaim||notifyVote;}}
    internal void RefreshAlerts() {
        notifyActions=Desk.Option("notify-turn",false);
        notifyDecisions=Desk.Option("notify-decision",false);
        notifyReady=Desk.Option("notify-ready",false);
        // Preserve the previous combined setting once, then keep each switch independent.
        foreach(var key in new[]{"notify-claim","notify-vote"})
            if(!System.IO.File.Exists(System.IO.Path.Combine(Program.Profile,key+".txt")))Desk.SetOption(key,notifyDecisions);
        notifyClaim=Desk.Option("notify-claim",notifyDecisions);
        notifyVote=Desk.Option("notify-vote",notifyDecisions);
        lastAction="";quiet=0;
        SetCadence();
    }
    internal sealed class Invite {
        internal Action<string> Reply;
        internal void Respond(string value){if(Reply!=null)Reply(value);}
        internal Uri Address;
        internal DateTime Until;
        public override string ToString() {
            var left=Until-DateTime.UtcNow;
            return Address.Host+"  ·  "+Address.AbsolutePath.Substring(6)+"  ·  "+
                (left<=TimeSpan.Zero?"已过期":left.ToString(@"m\:ss"));
        }
    }
    internal readonly System.Collections.Generic.List<Invite> Inbox=new System.Collections.Generic.List<Invite>();
    internal string CurrentInvitation {get{ PruneInvites();return Inbox.Count==0?null:Inbox[0].Address.AbsoluteUri; }}
    internal void PruneInvites() {
        foreach(var x in Inbox)if(x.Until<=DateTime.UtcNow)x.Respond("END");
        if(Inbox.RemoveAll(x=>x.Until<=DateTime.UtcNow)>0)UpdateInviteCount();
    }
    void UpdateInviteCount() {
        network.Text=Inbox.Count==0?"联机大厅":"联机大厅 · 邀请 "+Inbox.Count;
    }
    internal void IgnoreInvite(Invite item) {
        if(item!=null)item.Respond("NO");
        Inbox.Remove(item);UpdateInviteCount();
    }

    void Flash(bool on)
    {
        if(!IsHandleCreated || IsDisposed || closing) return;
        if(on && WindowState!=FormWindowState.Minimized && (ContainsFocus || GetForegroundWindow()==Handle ||
           settings!=null && settings.ContainsFocus || Form.ActiveForm!=null)) return;
        var info=new FlashInfo { size=(uint)Marshal.SizeOf(typeof(FlashInfo)),window=Handle,flags=on?2u:0u,count=on?4u:0u };
        FlashWindowEx(ref info);
    }

    internal void ReceiveInvitation(Uri uri,Action<string> reply=null)
    {
        Uri valid;
        if(closing || IsDisposed || uri==null || !LobbyPage.TryAddress(uri.AbsoluteUri,out valid) ||
                       valid.AbsolutePath=="/")return;
        PruneInvites();
        var existing=Inbox.Find(x=>x.Address==valid);
        if(reply!=null)reply("IN");
        if(pendingSeat!=null&&pendingSeat.Address==valid&&reply!=null){
            pendingSeat.Reply=reply;pendingSeat.Until=DateTime.UtcNow.AddMinutes(5);
            pendingSeat.Respond(seatConfirmed?"OK":seatWaiting?"WAIT":"YES");return;
        }
        if(existing!=null){existing.Reply=reply;existing.Until=DateTime.UtcNow.AddMinutes(5);return;}
        Inbox.Insert(0,new Invite{Reply=reply,Address=valid,Until=DateTime.UtcNow.AddMinutes(5)});
        if(Inbox.Count>30)Inbox.RemoveAt(Inbox.Count-1);
        UpdateInviteCount();
        if (Desk.Option("notify-invite",false)) Flash(true);
    }

    internal void ClearInvitation()
    {
        foreach(var i in Inbox)i.Respond("NO");
        Inbox.Clear();UpdateInviteCount();
    }

    // Read only the board's enabled action controls. Ignore transient announcements,
    // spectators, the replay screen, and decisions belonging to another player.
    internal const string ActionProbe=@"(()=>{
      const key=(type,node,label)=>{
        // Keep local event identities in the page. Never return player or vote text.
        const state=window.__nomadDesktopEdge??={n:0,ids:new WeakMap()};
        const signature=location.pathname+type+label;
        let id=state.ids.get(node);
        if(!id||id.signature!==signature){id={signature,n:++state.n};state.ids.set(node,id)}
        return type+':'+id.n;
      };
      const modal=document.querySelector('dialog.seat-claim[open]');
      if(modal){
        const title=modal.querySelector('.modal-heading > h2')?.textContent||'';
        const event=/有人要接管席位/.test(title)?'claim':/房主想读取存档/.test(title)?'load':/房主想结束本局/.test(title)?'end':'';
        if(event)return key(event,modal,modal.querySelector('.seat-claim-body p')?.textContent||'');
      }
      const start=document.querySelector('main.assembly-lobby button.primary-button:not(:disabled)');
      if(start&&start.textContent.includes('开始拓荒'))return key('ready',start,'');
      const board=document.querySelector('main.game-layout:not(.is-reviewing)');
      if(!board||!document.querySelector('span.connection.online'))return '';
      const button=board.querySelector('.map-dock > button[aria-label=""进行行动""],.map-dock > button[aria-label=""处理事件""]');
      if(!button||button.disabled||button.getAttribute('aria-disabled')==='true')return '';
      const status=board.querySelector('.board-toolbar > div:first-child > strong')?.textContent||'';
      const text=button.querySelector('small')?.textContent.trim();
      if(text==='等待朋友'||status.includes('已确认，等待全员'))return '';
      const phase=status+(board.querySelector('.board-toolbar .muted')?.textContent||'');
      if(text==='继续选择'||status.includes('所有玩家同时选择'))return key('decision',button,phase);
      return text==='安排本轮'?key('turn',button,phase):'';
    })()";

    internal bool Edge(string next)
    {
        if(string.IsNullOrEmpty(next)) { if(++quiet>=2)lastAction=""; return false; }
        quiet=0;
        string kind=next.Split(':')[0];
        if(next==lastAction || (kind!="turn" && kind!="decision" && kind!="ready" && kind!="claim" && kind!="load" && kind!="end"))return false;
        lastAction=next;
        return true;
    }

    void CheckAlerts(string next)
    {
        PruneInvites();
        if(!AnyBoardAlert || !Edge(next))return;
        string kind=next.Split(':')[0];
        if(kind=="turn"?notifyActions:kind=="decision"?notifyDecisions:kind=="ready"?notifyReady:
            kind=="claim"?notifyClaim:notifyVote)Flash(true);
    }
}
