using System;
using System.Drawing;
using System.Text;
using System.Windows.Forms;
using System.Threading.Tasks;

// Only encode the client's short, ASCII, private IPv4 links. QR version 3,
// EC level M (one block of 44 data + 26 parity bytes), mask pattern 0.
internal static class RoomQr
{
    const int N=29;
    static int Multiply(int a,int b) {
        int product=0;
        while(b>0) {
            if((b&1)!=0)product^=a;
            a<<=1;
            if(a>=256)a^=0x11d;
            b>>=1;
        }
        return product;
    }
    static int[] Encode(string text) {
        byte[] bytes=Encoding.ASCII.GetBytes(text);
        if(bytes.Length>42 || Encoding.ASCII.GetString(bytes)!=text)throw new ArgumentException();
        int[] stream=new int[70];
        stream[0]=0x40|(bytes.Length>>4);
        stream[1]=(bytes.Length&15)<<4;
        for(int i=0;i<bytes.Length;i++) {
            stream[i+1]|=bytes[i]>>4;
            stream[i+2]=(bytes[i]&15)<<4;
        }
        for(int i=bytes.Length+2;i<44;i++)stream[i]=((i-bytes.Length)&1)==0?236:17;
        int[] g=new int[27];
        g[0]=1;
        int root=1;
        for(int i=1;i<=26;i++) {
            for(int j=i;j>0;j--)g[j]^=Multiply(root,g[j-1]);
            root=Multiply(2,root);
        }
        var remainder=(int[])stream.Clone();
        for(int i=0;i<44;i++) {
            int lead=remainder[i];
            for(int j=0;j<27;j++)remainder[i+j]^=Multiply(lead,g[j]);
        }
        Array.Copy(remainder,44,stream,44,26);
        return stream;
    }
    internal static Bitmap Draw(string link,int scale) {
        Uri uri;
        if(!LobbyPage.TryAddress(link,out uri) || uri.Port!=3000 || uri.AbsoluteUri!=link ||
           uri.AbsolutePath=="/" || scale<1 || scale>32)throw new ArgumentException("房间链接无效。");
        int[] words=Encode(link);
        bool?[,] map=new bool?[N,N];
        for(int i=0;i<N;i++)map[i,6]=map[6,i]=(i%2==0);
        foreach(Point p in new[]{new Point(3,3),new Point(N-4,3),new Point(3,N-4)})
            for(int y=-4;y<=4;y++)for(int x=-4;x<=4;x++) {
                int col=p.X+x,row=p.Y+y,d=Math.Max(Math.Abs(x),Math.Abs(y));
                if(row>=0 && row<N && col>=0 && col<N)map[col,row]=d==3 || d<=1;
            }
        for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++)
            map[22+x,22+y]=Math.Max(Math.Abs(x),Math.Abs(y))!=1;
        for(int i=0;i<15;i++) {
            bool b=(0x5412&(1<<i))!=0;
            if(i<8)map[8,i<6?i:i+1]=b;else map[8,N-15+i]=b;
            if(i<8)map[N-1-i,8]=b;else map[i==8?7:14-i,8]=b;
        }
        map[8,N-8]=true;
        int k=0;
        bool up=true;
        for(int r=N-1;r>0;r-=2) {
            if(r==6)r--;
            for(int j=0;j<N;j++)for(int x=r;x>=r-1;x--) {
                int y=up?N-1-j:j;
                if(map[x,y].HasValue)continue;
                bool bit=k<560 && (words[k/8]&(128>>(k%8)))!=0;
                map[x,y]=bit^((x+y)%2==0); k++;
            }
            up=!up;
        }
        if(k!=567)throw new InvalidOperationException();
        var image=new Bitmap((N+8)*scale,(N+8)*scale);
        using(var canvas=Graphics.FromImage(image)) {
            canvas.Clear(Color.White);
            for(int y=0;y<N;y++)for(int x=0;x<N;x++)if(map[x,y]==true)
                canvas.FillRectangle(Brushes.Black,(x+4)*scale,(y+4)*scale,scale,scale);
        }
        return image;
    }

    internal static Form Dialog(string link,Bitmap image) {
        var window=new Form{Text="扫码加入房间",Font=new Font("Microsoft YaHei UI",10),
            ClientSize=new Size(Math.Max(438,image.Width+44),image.Height+158),
            BackColor=Color.FromArgb(246,243,237),StartPosition=FormStartPosition.CenterParent,
            FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false,MinimizeBox=false,ShowInTaskbar=false};
        var heading=new Label{Dock=DockStyle.Top,Height=56,Text="房间  "+link.Substring(link.Length-6)+"    ·    手机连同一局域网后扫码",
            ForeColor=Desk.Brown,TextAlign=ContentAlignment.MiddleCenter};
        var code=new PictureBox{Image=image,Dock=DockStyle.Fill,SizeMode=PictureBoxSizeMode.CenterImage,AccessibleName="局域网房间二维码"};
        var note=new Label{Dock=DockStyle.Bottom,Height=57,Text=link+"\n请用浏览器打开，仅向可信朋友展示。",TextAlign=ContentAlignment.MiddleCenter};
        var close=Desk.Button("收起",null);close.DialogResult=DialogResult.Cancel;close.Dock=DockStyle.Bottom;
        window.CancelButton=close;
        window.Controls.Add(code);window.Controls.Add(heading);window.Controls.Add(note);window.Controls.Add(close);
        return window;
    }
}

internal sealed partial class GameWindow
{
    async Task<bool> QrAvailable(string link) {
        try {
            if(!CanInvite() || !ValidHost() || server==null || !server.Running || link!=InviteAddress+lastRoute)return false;
            if(await RoomState(view)!="online")return false;
            var room=await ProbeRoom(new Uri(local+lastRoute));
            return room!=null && CanInvite() && link==InviteAddress+lastRoute && ValidHost();
        } catch(Exception) {return false;}
    }
    internal async Task ShowQr(Control page,Label notice) {
        string link=InviteAddress+lastRoute;
        notice.Text="正在核对本机房间…";
        bool available=await QrAvailable(link);
        if(page.IsDisposed || !page.Visible)return;
        if(!available){notice.Text="请先开启联机并进入尚未结束的本机房间。";return;}
        using(var image=RoomQr.Draw(link,8))
        using(var dialog=RoomQr.Dialog(link,image))
        using(var timer=new Timer{Interval=3000}) {
            bool closed=false;
            timer.Tick+=async delegate {
                timer.Stop();
                bool valid=await QrAvailable(link);
                if(closed)return;
                if(!valid)dialog.Close();else timer.Start();
            };
            timer.Start();
            notice.Text="二维码只包含当前房间的局域网链接。";
            dialog.ShowDialog(page);
            closed=true;
        }
    }
}
