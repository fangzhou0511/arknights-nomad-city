using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal sealed class Migration : IDisposable
{
    internal static readonly string[] Desktop={"startup","favorites","pin","assist"};
    static readonly string[] Known=new[]{"rooms","player","creator","mods","settings","memos"}.Concat(Desktop).ToArray();
    internal static readonly string[] Preferences={"window-mode","resume-privacy","background-mute"};
    internal static string CurrentDesktop(string key){
        if(key=="assist")return String.Concat(InputHistory.Switches.Select((k,i)=>Desk.Option(k,i==0)?"1":"0"));
        if(key=="startup")return string.Concat(Preferences.Select((p,i)=>GameWindow.ReadChoice(p,i==0?4:3).ToString()));
        var file=new FileInfo(LobbyPage.FavoritesFile);
        if(!file.Exists)return "";
        if(file.Length>=8192 || (file.Attributes&FileAttributes.ReparsePoint)!=0)throw Bad();
        return String.Join("\n",File.ReadAllLines(file.FullName));
    }
    internal static void ValidateDesktop(string key,string value){
        if(value==null || value.Length>4096)throw Bad();
        if(key=="favorites"){
            var seen=new HashSet<string>();
            if(value=="")return;
            foreach(string row in value.Split('\n')){
                string[] pair=row.Split('\t');
                if(pair.Length!=2 || LobbyPage.FavoriteKey(pair[0])!=pair[0] || !LobbyPage.AliasOK(pair[1]) ||
                    !seen.Add(pair[0]) || seen.Count>24)throw Bad();
            }
        }else if(key=="pin"){
            if(value=="")return;
            var rows=value.Split(',');
            if(rows.Length>5||rows.Any(x=>!System.Text.RegularExpressions.Regex.IsMatch(x,@"\A[A-Z0-9]{6}(?:-[a-f0-9]{24})?\z"))||
                rows.Select(x=>x.Substring(0,6)).Distinct().Count()!=rows.Length)throw Bad();
        }else if(!System.Text.RegularExpressions.Regex.IsMatch(value,key=="startup"?@"\A[0-3][0-2][0-2]\z":@"\A[01]{8}\z"))throw Bad();
    }
    internal static readonly string[] Options={"space","mute","notify-turn","notify-decision","notify-invite","notify-ready","notify-claim","notify-vote"};
    internal readonly string[] Keys;
    internal readonly Dictionary<string,string> Data = new Dictionary<string,string>();
    internal RoomBackup Rooms;
    internal readonly StringBuilder Report=new StringBuilder();
    internal void Record(string action,string name){
        Report.AppendLine(action+"    "+name.Replace("\r"," ").Replace("\n"," "));
    }
    internal bool RestoreNotes;
    internal readonly Dictionary<string,string> Reviewed=new Dictionary<string,string>();
    internal static string OptionBits(){
        return string.Concat(Options.Select(o=>Desk.Option(o,o=="space" || ((o=="notify-claim"||o=="notify-vote") && Desk.Option("notify-decision",false)))?"1":"0"));
    }
    internal static string NoteMark(Dictionary<string,string> notes){
        return new JavaScriptSerializer().Serialize(notes.OrderBy(p=>p.Key).ToArray());
    }
    internal void VerifyReviewed(Migration live){
        foreach(var pair in Reviewed){
            string latest;
            if(!live.Reviewed.TryGetValue(pair.Key,out latest)||latest!=pair.Value)
                throw new IOException("预览后本机资料已改变，请重新预览。未写入资料。");
        }
    }
    internal string[] RoomIds;
    internal HashSet<string> ReviewedMemoKeys;
    internal void PrepareNotes(Migration target){
        if(!Keys.Contains("memos"))return;
        var saved=SavesPage.Notes(Data["memos"]);
        foreach(var id in SavesPage.Notes(target.Data["memos"]).Keys)if(!saved.ContainsKey(id))saved.Add(id,null);
        Data["memos"]=new JavaScriptSerializer().Serialize(saved);
        RestoreNotes=true;
    }
    internal bool CheckWorkshop;
    internal string PreviousMark, NextMark;
    internal CreatorPlan Works;
    internal string CreatorChoices, TargetWork;
    internal sealed class ModList {
        public int groups{get;set;}
        public string[] addedGroups{get;set;}
        internal int GroupCount(string[] chosen){return groups+addedGroups.Intersect(chosen).Count();}
        public string stamp{get;set;} public string[][] rows{get;set;}}
    internal ModList Mods;
    internal Preparation Job;
    internal bool Listing,Estimating;
    internal long IncomingBytes,BackupBytes,Quota=-1;
    internal void Space(long rooms,long database){
        long notes=Keys.Contains("memos")?Encoding.UTF8.GetByteCount(Data["memos"]):0;
        long original=BackupBytes+database+(Reviewed.ContainsKey("memos")?Encoding.UTF8.GetByteCount(Reviewed["memos"]):0);
        long incoming=IncomingBytes+rooms+notes;
        if(Quota>=0 && Quota<IncomingBytes)throw new IOException("浏览器可用空间不足，请减少迁移项目。");
        var drives=new Dictionary<string,long>(StringComparer.OrdinalIgnoreCase);
        var home=Path.GetPathRoot(Program.Root);var temp=Path.GetPathRoot(Path.GetTempPath());
        drives[home]=2*incoming+2*original+database;
        if(database>0)drives[temp]=(drives.ContainsKey(temp)?drives[temp]:0)+database;
        Preview.AppendLine("估算    所选及依赖 "+MB(incoming)+"，原资料 "+MB(original)+"。");
        foreach(var pair in drives){
            long need=pair.Value+32L*1024*1024;
            if(new DriveInfo(pair.Key).AvailableFreeSpace<need)throw new IOException(pair.Key+" 暂存与回退需预留约 "+MB(need)+"，请释放空间。");
            Preview.AppendLine(pair.Key+" 含暂存与回退，建议预留 "+MB(need)+"。");
        }
    }
    static string MB(long n){return (n/1048576d).ToString("0.00")+" MB";}
    internal readonly Dictionary<string,ModList> Lists=new Dictionary<string,ModList>();
    internal readonly Dictionary<string,string[]> Selected=new Dictionary<string,string[]>();
    internal string[] ModKeys;
    internal string[][] Identities;
    internal string[] IdentityKeys;
    internal string Version="旧包未标注";
    internal readonly StringBuilder Preview=new StringBuilder();
    const int Limit = 256*1024*1024;
    const string Format = "nomad-desktop-move/1";
    string scratch;
    internal Migration(string[] keys)
    {
        if(keys.Length==0 || keys.Except(Known).Any() || keys.Distinct().Count()!=keys.Length) throw Bad();
        Keys=keys;
    }
    static IOException Bad() { return new IOException("迁移文件不完整、超出大小限制或版本不兼容。"); }
    internal string[] ProfileKeys {get {return Keys.Where(k=>k!="rooms"&&k!="memos").ToArray();}}
    internal static readonly string Pending=Path.Combine(Program.Root,".nomad-move.pending");
    static string SafetyDir {get{return Path.Combine(Program.Root,"备份","迁移");}}
    static void VerifySafety(string path)
    {
        if(Path.GetDirectoryName(path)!=SafetyDir ||
           !System.Text.RegularExpressions.Regex.IsMatch(Path.GetFileName(path),@"\A迁移前-\d{8}-\d{6}-\d{3}\.nomadmove\z"))
            throw Bad();
        foreach(string part in new[]{Path.GetDirectoryName(SafetyDir),SafetyDir,path})
            if((File.GetAttributes(part)&FileAttributes.ReparsePoint)!=0)throw Bad();
    }
    static string Digest(string path)
    {
        using(var f=File.OpenRead(path))using(var h=SHA256.Create())return Convert.ToBase64String(h.ComputeHash(f));
    }
    internal static void Begin(string path)
    {
        VerifySafety(path);
        var data=Encoding.UTF8.GetBytes(Path.GetFileName(path)+"\n"+Digest(path));
        string temp=Pending+"."+Guid.NewGuid().ToString("N");
        using(var f=new FileStream(temp,FileMode.CreateNew,FileAccess.Write)){f.Write(data,0,data.Length);f.Flush(true);}
        File.Move(temp,Pending);
    }
    internal static void Complete(){File.Delete(Pending);}
    internal static Migration Interrupted()
    {
        if(!File.Exists(Pending))return null;
        if((File.GetAttributes(Pending)&FileAttributes.ReparsePoint)!=0 || new FileInfo(Pending).Length>512)throw Bad();
        var record=File.ReadAllLines(Pending);
        if(record.Length!=2 || record[0]!=Path.GetFileName(record[0]))throw Bad();
        string path=Path.Combine(SafetyDir,record[0]);
        VerifySafety(path);
        using(var held=File.OpenRead(path)) {
            if(Digest(path)!=record[1])throw Bad();
            var original=new Migration(Available(path));
            try {original.Load(path,true);original.RestoreNotes=true;return original;} catch {original.Dispose();throw;}
        }
    }
    internal static string[] Available(string path)
    {
        using(var zip=ZipFile.OpenRead(path)) return Validate(zip);
    }
    static string[] Validate(ZipArchive zip)
    {
        if(zip.Entries.Count<3 || zip.Entries.Count>2+2*Known.Length || zip.Entries.Sum(x=>x.Length)>Limit) throw Bad();
        if(Encoding.UTF8.GetString(Read(zip.GetEntry("format"),64))!=Format) throw Bad();
        var keys=Known.Where(k=>zip.GetEntry(k)!=null).ToArray();
        if(keys.Length*2+(zip.GetEntry("version")==null?1:2)!=zip.Entries.Count || keys.Any(k=>zip.GetEntry(k+".sha256")==null))throw Bad();
        return keys;
    }
    static byte[] Read(ZipArchiveEntry e,int max,Preparation job=null,bool allowEmpty=false)
    {
        if(e==null || (!allowEmpty && e.Length<1) || e.Length>max)throw Bad();
        using(var stream=e.Open()) {
            var data=ReadBlock(stream,(int)e.Length,job);
            if(data.Length!=e.Length || stream.ReadByte()!=-1)throw Bad();
            return data;
        }
    }
    static byte[] ReadBlock(Stream stream,int length,Preparation job){
        var data=new byte[length];int pos=0;
        while(pos<length){
            if(job!=null)job.Check();
            int n=stream.Read(data,pos,Math.Min(131072,length-pos));
            if(n==0)throw Bad();
            pos+=n;
        }
        return data;
    }
    static void WriteBlock(Stream stream,byte[] data,Preparation job){
        for(int pos=0;pos<data.Length;pos+=131072){
            if(job!=null)job.Check();
            stream.Write(data,pos,Math.Min(131072,data.Length-pos));
        }
    }
    static string Hash(byte[] data,Preparation job=null)
    {
        using(var s=new MemoryStream(data))return Convert.ToBase64String(Preparation.Digest(s,job));
    }
    static void Write(ZipArchive zip,string key,byte[] content,Preparation job=null)
    {
        using(var output=zip.CreateEntry(key,CompressionLevel.Fastest).Open())WriteBlock(output,content,job);
    }
    string Scratch()
    {
        return scratch ?? (scratch=Path.Combine(Path.GetTempPath(),"nomad-"+Guid.NewGuid().ToString("N")+".zip"));
    }
    internal void Save(string path,Preparation job=null,bool publish=false)
    {
        if (File.Exists(path) || !path.EndsWith(".nomadmove",StringComparison.OrdinalIgnoreCase))throw new IOException("请选择新的迁移文件名。");
        var temp=path+"."+Guid.NewGuid().ToString("N")+".tmp";
        try {
            using(var zip=ZipFile.Open(temp,ZipArchiveMode.Create)) {
                Write(zip,"format",Encoding.UTF8.GetBytes(Format));
                Write(zip,"version",Encoding.UTF8.GetBytes(Desk.VersionText()+" / 客户端 "+Program.Edition));
                foreach(var key in Keys) {
                    if(job!=null)job.Check("正在打包 "+(Array.IndexOf(Keys,key)+1)+" / "+Keys.Length);
                    byte[] bytes;
                    if(key=="rooms"){
                        Rooms.Export(Scratch(),job,false);
                        using(var input=File.OpenRead(scratch))bytes=ReadBlock(input,checked((int)input.Length),job);
                    }else bytes=Encoding.UTF8.GetBytes(Data[key]);
                    Write(zip,key,bytes,job);
                    Write(zip,key+".sha256",Encoding.ASCII.GetBytes(Hash(bytes,job)));
                }
            }
            using(var check=new Migration(Keys){Job=job})check.Load(temp,false);
            if(job!=null){job.Check();if(publish)job.Seal();}
            File.Move(temp,path);
        } finally { if(File.Exists(temp))File.Delete(temp); }
    }
    internal void Load(string path,bool prepare)
    {
        using(var zip=ZipFile.OpenRead(path)) {
            if(Keys.Except(Validate(zip)).Any())throw Bad();
            if(zip.GetEntry("version")!=null) {
                var version=Encoding.UTF8.GetString(Read(zip.GetEntry("version"),180));
                if(version.Any(char.IsControl))throw Bad();
                Version=version;
            }
            foreach(string k in Keys) {
                byte[] b=Read(zip.GetEntry(k),Desktop.Contains(k)?16384:Limit,Job,k=="favorites"||k=="pin");
                if(Hash(b,Job)!=Encoding.ASCII.GetString(Read(zip.GetEntry(k+".sha256"),64)))throw Bad();
                if(!prepare) {
                    if(k=="creator")Data[k]=new UTF8Encoding(false,true).GetString(b);
                    continue;
                }
                if(k=="rooms") {
                    using(var s=new FileStream(Scratch(),FileMode.CreateNew,FileAccess.Write))WriteBlock(s,b,Job);
                    Rooms=RoomBackup.Prepare(scratch,Job);
                    if(Rooms.OnlyOne)throw Bad();
                } else Data[k]=new UTF8Encoding(false,true).GetString(b);
            }
        }
    }
    public void Dispose()
    {
        if(Rooms!=null)Rooms.Dispose();
        if(scratch!=null && File.Exists(scratch))File.Delete(scratch);
    }
}

internal sealed partial class GameWindow
{
    static async Task<string> PageValue(CoreWebView2 page,string js)
    {
        var result=page.ExecuteScriptAsync(js);
        if(await Task.WhenAny(result,Task.Delay(10000))!=result)throw new IOException("读取迁移资料超时。");
        string json=await result;
        if (json==null || json=="null") throw new IOException("本机资料读取失败。");
        return new JavaScriptSerializer().Deserialize<string>(json);
    }
    internal async Task<HashSet<string>> ResumeSeats(){
        var target=view;
        if(IsGuest||target==null||target.IsDisposed||origin!=local||target.CoreWebView2==null)return null;
        try{
            string raw=await PageValue(target.CoreWebView2,@"location.origin==='http://127.0.0.1:3000' ?
                JSON.stringify(Object.keys(localStorage).filter(k=>/^nomad:seat:[A-Z0-9]{6}$/.test(k))
                .map(k=>[k.slice(-6),localStorage.getItem(k)])) : null");
            if(target!=view||IsGuest||closing)return null;
            return await Task.Run(delegate{
                var data=new Dictionary<string,string>();
                using(var sha=SHA256.Create())
                    foreach(var pair in new JavaScriptSerializer().Deserialize<string[][]>(raw))
                        if(pair.Length==2&&!String.IsNullOrEmpty(pair[1])&&pair[1].Length<=4096)
                            data[pair[0]]=BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(pair[1]))).Replace("-","").ToLowerInvariant();
                return RoomBackup.Seats(data);
            });
        }catch(Exception){return null;}
    }
    static async Task<bool> PinMatches(CoreWebView2 page,string pin){
        if(pin.Length!=31)return false;
        string token=await PageValue(page,"localStorage.getItem('nomad:seat:"+pin.Substring(0,6)+"')||''");
        if(token.Length==0 || token.Length>4096)return false;
        using(var sha=SHA256.Create()){
            string digest=BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(token))).Replace("-","").ToLowerInvariant();
            return await Task.Run(()=>RoomBackup.ValidPin(pin,digest));
        }
    }
    static async Task<string> ValidPins(CoreWebView2 page,Migration m,string value){
        if(m.RestoreNotes)return value;
        var accepted=new List<string>();
        foreach(string pin in value.Split(',')){
            if(pin.Length!=31||(m.RoomIds!=null&&!m.RoomIds.Contains(pin.Substring(0,6)))||!await PinMatches(page,pin))continue;
            accepted.Add(pin);
        }
        return String.Join(",",accepted);
    }
    static async Task DesktopOperation(CoreWebView2 page,Migration m,string key,bool write,bool preview){
        if(m.Listing)return;
        string old=key=="pin"?await PageValue(page,@"(()=>{
            let extra=JSON.parse(localStorage.getItem('desktop:pins:2')||'[]');
            if(!Array.isArray(extra))throw Error();
            return [...new Set([localStorage.getItem('desktop:pin:1'),...extra].filter(Boolean))].join(',');
        })()"):Migration.CurrentDesktop(key);
        string value=write?m.Data[key]:old;
        Migration.ValidateDesktop(key,value);
        if(m.Estimating){
            m.IncomingBytes+=Encoding.UTF8.GetByteCount(value);m.BackupBytes+=Encoding.UTF8.GetByteCount(old);return;
        }
        string label=key=="assist"?"自动填充开关":key=="pin"?"固定局":key=="favorites"?"收藏主机":"启动与显示偏好";
        if(!write || preview)m.Reviewed[key]=old;
        if(!write){
            if(key=="pin")value=await ValidPins(page,m,value);
            m.Data[key]=value;
            m.Record(key=="pin"&&value==""?"无有效项":"导出",label);
        }else if(preview){
            m.Preview.AppendLine(label+"    "+(key=="assist"?"替换总开关和分栏开关，不含输入记录":key=="pin"?(value==""?"无可用固定局，保留原设置":"按序核验 "+String.Join(" → ",value.Split(',').Select(x=>x.Substring(0,6)))+"，首个有效局为默认"):
                key=="favorites"?"以 "+(value==""?0:value.Split('\n').Length)+" 台收藏替换本机列表":"替换启动方式、首页显示与后台静音，不含窗口位置"));
        }else{
            if(key=="pin"){
                string valid=await ValidPins(page,m,value);
                if(!m.RestoreNotes&&valid==""){m.Record("跳过","固定局为空、房间不匹配或席位失效");return;}
                if(valid!=value)m.Record("跳过","部分固定局未通过席位或房间核验");
                string json=new JavaScriptSerializer().Serialize(valid.Split(new[]{','},StringSplitOptions.RemoveEmptyEntries));
                await PageValue(page,@"(pins=>{
                    const a='desktop:pin:1',b='desktop:pins:2',old=localStorage.getItem(b);
                    if(pins.length>1)localStorage.setItem(b,JSON.stringify(pins.slice(1)));else localStorage.removeItem(b);
                    try{if(pins.length)localStorage.setItem(a,pins[0]);else localStorage.removeItem(a);}
                    catch(e){if(old===null)localStorage.removeItem(b);else localStorage.setItem(b,old);throw e;}
                    return 'ok';
                })("+json+")");
            }else if(key=="assist"){
                var flags=InputHistory.Switches;
                for(int i=0;i<flags.Length;i++)if(!Desk.SetOption(flags[i],value[i]=='1'))throw new IOException("自动填充开关保存失败。");
            }else if(key=="favorites"){
                if(File.Exists(LobbyPage.FavoritesFile) && (File.GetAttributes(LobbyPage.FavoritesFile)&FileAttributes.ReparsePoint)!=0)throw new IOException("收藏文件不可写。");
                File.WriteAllText(LobbyPage.FavoritesFile,value.Replace("\n",Environment.NewLine));
            }else{
                for(int i=0;i<Migration.Preferences.Length;i++)
                    if(!SaveChoice(Migration.Preferences[i],value[i].ToString()))throw new IOException("保存客户端偏好失败。");
            }
            m.Record("覆盖",label);
        }
    }
    static async Task ProfileOperation(CoreWebView2 page,Migration content,bool write,bool preview=false)
    {
        var json=new JavaScriptSerializer();
        foreach(string key in content.ProfileKeys.OrderBy(k=>k=="pin")) {
            if(Migration.Desktop.Contains(key)){await DesktopOperation(page,content,key,write,preview);continue;}
            if(content.Job!=null)content.Job.Check("核对资料 "+(Array.IndexOf(content.ProfileKeys,key)+1)+" / "+content.ProfileKeys.Length);
            if(content.Listing && key=="settings")continue;
            string k=json.Serialize(key);
            string code;
            const int step=120000;
            if(write) {
                string value=content.Data[key];
                if(key=="settings") {
                    int split=value.IndexOf('\n');
                    if((split!=5 && split!=Migration.Options.Length) || value.Substring(0,split).Any(c=>c!='1'&&c!='0'))throw new IOException("启动选项格式异常。");
                    value=value.Substring(split+1);
                }
                var b64=await Task.Run(()=>Convert.ToBase64String(Encoding.UTF8.GetBytes(value)));
                await PageValue(page,"window.parts=[];'ok'");
                for(int i=0;i<b64.Length;i+=step){
                    if(content.Job!=null)content.Job.Check();
                    await PageValue(page,"window.parts.push('"+b64.Substring(i,Math.Min(step,b64.Length-i))+"');'ok'");
                }
                string load="let v=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(parts.join('')),x=>x.charCodeAt(0))));parts=[];";

                code=load+(preview?"window.payload=await window.previewProfile":"await window.importProfile")+"({["+k+"]:v},["+k+"]);";
                if(content.Estimating){
                    string[] picks=key=="player"?content.IdentityKeys:key=="mods"?content.ModKeys:null;
                    if(key=="creator" && content.CreatorChoices!=null){
                        code=load+"const plan="+content.CreatorChoices+";window.payload=JSON.stringify(await window.transferSize('creator',v,plan.actions.filter(a=>a.action!=='skip').map(a=>a.id)));";
                    }else code=load+"window.payload=JSON.stringify(await window.transferSize("+k+",v,"+json.Serialize(picks)+"));";
                }
                else if(key=="mods" && preview)code=load+"window.payload=JSON.stringify(await window.modPlan(v));";
                else if(key=="mods" && content.ModKeys!=null)code=load+"await window.mergeMods(v,"+json.Serialize(content.ModKeys)+","+json.Serialize(content.Mods.stamp)+");";
                else if(key=="player" && preview)code=load+"window.payload=JSON.stringify(await window.identityPlan(v));";
                else if(key=="player" && content.IdentityKeys!=null)code=load+"await window.mergeIdentity(v,"+json.Serialize(content.IdentityKeys)+");";
                else if(key=="creator" && preview)code=load+"window.payload=JSON.stringify(await window.creatorPlan(v));";
                else if(key=="creator" && content.CreatorChoices!=null) {
                    var choices=Convert.ToBase64String(Encoding.UTF8.GetBytes(content.CreatorChoices));
                    code=load+"await window.mergeCreator(v,JSON.parse(new TextDecoder().decode(Uint8Array.from(atob('"+choices+"'),x=>x.charCodeAt(0)))));";
                }
            } else {
                var expr="v["+k+"]";
                if(content.Listing)expr="await window.exportList("+k+","+expr+","+json.Serialize(content.RoomIds)+")";
                else if(content.Selected.ContainsKey(key))expr="await window.selectedExport("+k+","+expr+","+json.Serialize(content.Selected[key])+","+json.Serialize(content.Lists[key].stamp)+")";
                code="let v=await window.exportProfile(["+k+"]);window.payload=JSON.stringify("+expr+");";
            }
            if(!write&&key=="mods"&&content.Selected.ContainsKey(key))code+="window.extra=JSON.parse(window.payload).packs.map(p=>p[0]);";
            if(!content.Estimating && preview && (key=="settings"||key=="player"))
                code="window.reviewed=await window.profileMark("+k+");"+code;
            if(!write && !content.Listing && !content.CheckWorkshop && content.Job!=null)
                code+="window.reviewed=await window.reviewDigest(v["+k+"]);";
            await PageValue(page,"window.done='busy';window.extra=[];window.payload='';(async()=>{"+code+"window.done='ok'})().catch(()=>window.done='failed');'started'");
            var clock=System.Diagnostics.Stopwatch.StartNew();
            string status;
            do {if(content.Job!=null)content.Job.Check();await Task.Delay(45);status=await PageValue(page,"window.done");} while(status=="busy"&&clock.ElapsedMilliseconds<60000);
            if(status!="ok")throw new IOException("工坊或玩家资料校验失败，或本机存储空间不足。");
            if(content.Estimating){
                var sizes=json.Deserialize<long[]>(await PageValue(page,"window.payload"));
                content.IncomingBytes+=sizes[0];content.BackupBytes+=sizes[1];content.Quota=sizes[2];continue;
            }
            if((preview && (key=="settings"||key=="player")) || (!write && !content.Listing && !content.CheckWorkshop && content.Job!=null))
                content.Reviewed[key]=(key=="settings"?Migration.OptionBits():"")+await PageValue(page,"window.reviewed");
            if(!preview&&key=="mods"&&(write?content.ModKeys!=null:content.Selected.ContainsKey(key))){
                var extra=json.Deserialize<string[]>(await PageValue(page,"JSON.stringify(window.extra)"));
                var ids=write?content.ModKeys:content.Selected[key];
                foreach(var row in (write?content.Mods:content.Lists[key]).rows)
                    content.Record(!ids.Contains(row[0])?(extra.Contains(row[0])?"附带依赖":"跳过"):!write?"导出":row[2].StartsWith("新增")?"新增":"替换同名项",row[1]);
            }
            if(content.Listing)content.Lists[key]=json.Deserialize<Migration.ModList>(await PageValue(page,"window.payload"));
            else if(preview) {
                var titles=new Dictionary<string,string>{{"player","玩家"},{"creator","工坊"},{"mods","模组"},{"settings","设置（含手动静音及提醒选项）"}};
                if(key=="mods")content.Mods=json.Deserialize<Migration.ModList>(await PageValue(page,"window.payload"));
                else if(key=="player")content.Identities=json.Deserialize<string[][]>(await PageValue(page,"window.payload"));
                else if(key=="creator") {
                    content.Works=json.Deserialize<CreatorPlan>(await PageValue(page,"window.payload"));
                    content.Preview.AppendLine("工坊    导入包有 "+content.Works.rows.Length+" 份在编草稿。");
                } else content.Preview.AppendLine(titles[key]+"    "+await PageValue(page,"window.payload"));
            } else if(!write) {
                int length=int.Parse(await PageValue(page,"String(payload.length)"));
                if(length>268435456)throw new IOException("资料过大，请分开迁移。");
                var data=new StringBuilder();
                if(key=="settings") {
                    foreach(string option in Migration.Options) data.Append(Desk.Option(option,option=="space" || ((option=="notify-claim"||option=="notify-vote") && Desk.Option("notify-decision",false)))?'1':'0');
                    data.Append('\n');
                }
                for(int i=0;i<length;i+=step){
                    if(content.Job!=null)content.Job.Check();
                    data.Append(await PageValue(page,"payload.slice("+i+","+(i+step)+")"));
                }
                content.Data[key]=data.ToString();
            } else if(key=="settings") {
                for(int n=0;n<content.Data[key].IndexOf('\n');n++)
                    if(!Desk.SetOption(Migration.Options[n],content.Data[key][n]=='1'))throw new IOException("无法写入启动设置。");
            }
        }
    }

    // Use a dedicated empty same-origin document. Never inject profile data into the game or a guest view.
    internal async Task LocalProfile(Migration content,bool write,bool preview=false)
    {
        if(IsGuest || !preview && server!=null && server.Running) throw new IOException("请先关闭游戏服务。");
        if(!content.Estimating && content.Keys.Contains("memos"))await Task.Run(delegate{
            var notes=SavesPage.Notes(write?content.Data["memos"]:null,content.RestoreNotes);
            var prior=write&&preview?SavesPage.Notes():null;
            var all=notes.Keys.ToArray();
            if(content.RoomIds!=null){
                var allowed=content.ReviewedMemoKeys ?? (content.Rooms==null?new HashSet<string>():content.Rooms.MemoKeys(content.RoomIds));
                if(write && preview)content.ReviewedMemoKeys=allowed;
                notes=notes.Where(p=>allowed.Contains(p.Key)).ToDictionary(p=>p.Key,p=>p.Value);
            }
            if(write && preview)content.Reviewed["memos"]=Migration.NoteMark(prior);
            if(write&&preview||!write&&!preview)foreach(var id in all)
                content.Record(!notes.ContainsKey(id)?"跳过":!write?"导出":prior.ContainsKey(id)?"覆盖":"新增","房间备注 "+id.Substring(0,6));
            if(!write)content.Reviewed["memos"]=Migration.NoteMark(notes);
            if(write&&!preview)SavesPage.WriteNotes(notes);
            else content.Data["memos"]=new JavaScriptSerializer().Serialize(notes);
            if(preview)content.Preview.AppendLine("备注    按同一对局合并，覆盖匹配项，共 "+notes.Count+" 条。");
        });
        if(content.ProfileKeys.Length==0)return;
        using(var bridge=new WebView2 { Bounds=new Rectangle(-100,-100,2,2) }) {
            Controls.Add(bridge);
            var env=await CoreWebView2Environment.CreateAsync(null,Program.Profile);
            await bridge.EnsureCoreWebView2Async(env);
            var page=bridge.CoreWebView2;
            page.Settings.AreHostObjectsAllowed=page.Settings.IsWebMessageEnabled=page.Settings.AreDevToolsEnabled=false;
            string url=local+"/desktop-move-"+Guid.NewGuid().ToString("N");
            var ready=new TaskCompletionSource<bool>();
            page.AddWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.All);
            page.WebResourceRequested+=delegate(object s,CoreWebView2WebResourceRequestedEventArgs e) {
                bool match=e.Request.Uri==url;
                var html=Encoding.UTF8.GetBytes("<!doctype html><title>local-transfer</title>");
                e.Response=env.CreateWebResourceResponse(new MemoryStream(html),match?200:404,match?"OK":"Not Found","Content-Type: text/html\r\nCache-Control: no-store\r\nContent-Security-Policy: default-src 'none'");
            };
            page.NavigationStarting+=delegate(object s,CoreWebView2NavigationStartingEventArgs e){e.Cancel=e.Uri!=url;};
            page.NavigationCompleted+=delegate(object s,CoreWebView2NavigationCompletedEventArgs e){ready.TrySetResult(e.IsSuccess);};
            page.Navigate(url);
            if(await Task.WhenAny(ready.Task,Task.Delay(45000))!=ready.Task)
                throw new IOException("本机资料页启动超时，请稍后重试。");
            if(!await ready.Task || page.Source!=url ||
                await PageValue(page,"document.title")!="local-transfer")throw new IOException("本机资料页初始化失败。");
            using(var script=new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("transfer.js")))
                await PageValue(page,script.ReadToEnd()+"\n;'ok'");
            if(content.CheckWorkshop){
                await PageValue(page,"window.mark='';workshopMark().then(v=>window.mark=v).catch(()=>window.mark='fail');'ok'");
                for(int i=0;i<150;i++){
                    await Task.Delay(40);
                    var mark=await PageValue(page,"window.mark");
                    if(mark=="")continue;
                    if(mark.Length==64){
                        content.NextMark=mark;
                        if(mark==content.PreviousMark)return;
                    }
                    break;
                }
            }
            await ProfileOperation(page,content,write,write && preview);
        }
    }

    internal static readonly string WorkshopDir=Path.Combine(Program.Root,"备份","工坊");
    internal static string WorkshopStatus="有变动时自动备份工坊，保留最近 20 份。";
    internal static FileInfo[] WorkshopFiles(){
        return Directory.Exists(WorkshopDir)?new DirectoryInfo(WorkshopDir).GetFiles("工坊-*.nomadmove")
            .Where(x=>System.Text.RegularExpressions.Regex.IsMatch(x.Name,@"^工坊-\d{17}-[A-F0-9]{64}\.nomadmove$"))
            .OrderByDescending(x=>x.Name).ToArray():new FileInfo[0];
    }
    static readonly Dictionary<string,string> healthy=new Dictionary<string,string>();
    internal static bool ValidWorkshop(FileInfo f){
        string stamp=f.Length+"-"+f.LastWriteTimeUtc.Ticks, prior;
        lock(healthy)if(healthy.TryGetValue(f.FullName,out prior)&&prior==stamp)return true;
        try{
            using(var data=new Migration(new[]{"creator"}))
            using(var h=SHA256.Create()){
                data.Load(f.FullName,false);
                string hash=BitConverter.ToString(h.ComputeHash(Encoding.UTF8.GetBytes(data.Data["creator"]))).Replace("-","");
                if(!f.Name.EndsWith(hash+".nomadmove"))return false;
            }
            lock(healthy)healthy[f.FullName]=stamp;
            return true;
        }catch(IOException){return false;}catch(InvalidDataException){return false;}catch(UnauthorizedAccessException){return false;}
    }
    string workshopMark, workshopFiles;
    DateTime workshopFull;
    static string FileMark(){
        return string.Join(";",WorkshopFiles().Select(x=>x.Name+"-"+x.Length+"-"+x.LastWriteTimeUtc.Ticks));
    }
    internal async Task BackupWorkshop(bool final=false){
        using(var data=new Migration(new[]{"creator"})){
            data.CheckWorkshop=true;
            if(!final && DateTime.UtcNow-workshopFull<TimeSpan.FromMinutes(15) && workshopFiles==await Task.Run(()=>FileMark()))data.PreviousMark=workshopMark;
            await LocalProfile(data,false,true);
            if(!data.Data.ContainsKey("creator"))return;
            await Task.Run(delegate{
                string value=data.Data["creator"];
                var files=WorkshopFiles();
                var good=files.Where(ValidWorkshop).ToList();
                int bad=files.Length-good.Count;
                using(var hash=SHA256.Create()){
                    string key=BitConverter.ToString(hash.ComputeHash(Encoding.UTF8.GetBytes(value))).Replace("-","");
                    if(!(value.Contains("\"drafts\":[]") && value.Contains("\"versions\":[]") && value.Contains("\"bin\":[]") && value.Contains("\"kept\":[]"))
                        && (good.Count==0 || files[0]!=good[0] || !good[0].Name.EndsWith(key+".nomadmove"))){
                        Directory.CreateDirectory(WorkshopDir);
                        var fresh=new FileInfo(Path.Combine(WorkshopDir,"工坊-"+DateTime.Now.ToString("yyyyMMddHHmmssfff")+"-"+key+".nomadmove"));
                        data.Save(fresh.FullName);
                        if(!ValidWorkshop(fresh))throw new IOException("工坊备份未通过复核。");
                        good.Insert(0,fresh);
                    }
                }
                foreach(var old in good.Skip(20))if(ValidWorkshop(new FileInfo(old.FullName)))old.Delete();
                workshopFiles=FileMark();
                workshopMark=data.NextMark;
                workshopFull=DateTime.UtcNow;
                WorkshopStatus="工坊检查 "+DateTime.Now.ToString("HH:mm")+" · 有效 "+Math.Min(20,good.Count)+" 份，异常保留 "+bad+" 份。";
            });
        }
    }

    internal async Task RecoverTransfer(bool defer=false)
    {
        if(!File.Exists(Migration.Pending))return;
        status.Text="正在核对上次未完成的迁移…";
        using(var original=await Task.Run(()=>Migration.Interrupted())) {
            if(original==null)return;
            if(original.Rooms!=null)await Task.Run(()=>original.Rooms.RecoverInterrupted());
            await LocalProfile(original,true);
            if(defer)return;
            Migration.Complete();
        }
        Notice.Show(this,"上次迁移未完成。已按迁移前备份恢复所选资料。","游城拓荒");
    }

    internal string RestorePackage;
    internal async Task<string> TransferAsync(string path,string[] keys,bool importing,string targetWork=null)
    {
        if(IsGuest || busy || settings==null) throw new IOException("请先返回单机。");
        RestorePackage=null;
        string safety=Path.Combine(Program.Root,"备份","迁移","迁移前-"+DateTime.Now.ToString("yyyyMMdd-HHmmss-fff")+".nomadmove");
        using(var selected=new Migration(keys))
        using(var current=new Migration(keys)) {
            var job=settings.Job;
            current.Job=selected.Job=job;job.Check("核对迁移内容…");
            string[] chosen=null;
            if(importing) {
                // Read only once. Install the validated in-memory categories and staged room snapshot.
                await Task.Run(()=>selected.Load(path,true));
                job.Check();
                if(selected.Rooms!=null) {
                    var rows=await Task.Run(()=>selected.Rooms.MigrationPreview());
                    chosen=RoomPicker.Choose(settings,rows,keys.Contains("player"));
                    if(chosen==null || (chosen.Length==0 && keys.Length==1))return "未迁移对局。";
                    foreach(var row in rows)selected.Record(chosen.Contains(row[0])?(row[1]=="—"?"新增":"覆盖"):"跳过","房间 "+row[0]);
                    selected.Preview.AppendLine("对局    仅导入 "+chosen.Length+" 间，其中覆盖 "+rows.Count(x=>chosen.Contains(x[0]) && x[1]!="—")+" 间。");
                    if(!keys.Contains("player"))selected.Preview.AppendLine("未迁移玩家身份，可能无法继续原席位。");
                }
                long roomBytes=selected.Rooms==null?0:await Task.Run(()=>selected.Rooms.Preflight(chosen,job));
                selected.RoomIds=chosen;
                await LocalProfile(selected,true,true);
                if(selected.Works!=null)selected.Reviewed["creator"]=selected.Works.stamp;
                if(selected.Mods!=null)selected.Reviewed["mods"]=selected.Mods.stamp;
                if(selected.Identities!=null){
                    selected.IdentityKeys=ItemPicker.Identities(settings,selected.Identities,chosen);
                    if(selected.IdentityKeys==null)return "已取消迁移。";
                    foreach(var row in selected.Identities)
                        selected.Record(!selected.IdentityKeys.Contains(row[0])?"跳过":row[1]=="新增"?"新增":row[1]=="相同"?"相同":"覆盖",ItemPicker.IdentityTitle(row[0]));
                    selected.Preview.AppendLine("玩家    合并 "+selected.IdentityKeys.Length+" 项，未选身份保留。");
                }
                if(selected.Mods!=null){
                    var candidates=selected.Mods.rows.Where(x=>!x[2].StartsWith("相同")).ToArray();
                    selected.ModKeys=ItemPicker.Choose(settings,"模组 · 勾选同名项可替换，自动保留所需依赖",candidates,r=>r[2]=="新增",true);
                    if(selected.ModKeys==null)return "已取消迁移。";
                    int groupTotal=selected.Mods.GroupCount(selected.ModKeys);
                    if(groupTotal>32)return "卡组上限为 32 组，本机 "+selected.Mods.groups+" 组，合并后 "+groupTotal+" 组。请少选 "+(groupTotal-32)+" 组再试，尚未停服。";
                    selected.Preview.AppendLine("卡组    合并后 "+groupTotal+" / 32 组。");
                    selected.Preview.AppendLine("模组    选中 "+selected.ModKeys.Length+" 项，含替换 "+candidates.Count(x=>selected.ModKeys.Contains(x[0])&&x[2].StartsWith("替换"))+" 项。");
                }
                selected.TargetWork=targetWork;
                if(targetWork!=null&&(selected.Works==null||!selected.Works.rows.Any(x=>x.id==targetWork)))throw new IOException("备份作品已变化，请重新选择。");
                if(selected.Works!=null && !selected.Works.Choose(settings,selected))return "已取消选择，未写入资料。";
                selected.Estimating=true;
                await LocalProfile(selected,true,true);
                selected.Estimating=false;
                selected.Space(roomBytes,selected.Rooms==null?0:RoomBackup.LiveSize());
                string note="迁移包    "+selected.Version+"\n本机        "+Desk.VersionText()+" / 客户端 "+Program.Edition+
                    "\n\n以下为导入范围。固定局、备注、模组、身份、工坊和对局按所选方式处理，其他选中类别整类替换，含空内容。\n"+
                    selected.Preview+"\n未勾选的类别保留。将断开联机、备份原资料并重载游戏。"+
                    "\n迁移包未加密，请确认来自本人的可信设备。继续导入吗？";
                if(Notice.Show(settings,note,"迁移前对比",System.Windows.Forms.MessageBoxButtons.OKCancel,
                    System.Windows.Forms.MessageBoxIcon.Warning,System.Windows.Forms.MessageBoxDefaultButton.Button2)!=System.Windows.Forms.DialogResult.OK)
                    return "已取消导入，未停止服务或写入资料。";
            }
            if(!importing){
                if(keys.Contains("rooms")){
                    var rows=await Task.Run(()=>RoomBackup.Rooms("list"));
                    if(rows.Length>0){
                        current.RoomIds=ItemPicker.Choose(settings,"选择导出的对局",rows.Select(r=>new[]{r.id,r.id,r.progress}).ToArray(),r=>true);
                        if(current.RoomIds==null||current.RoomIds.Length==0)return "未选择对局，已取消。";
                        foreach(var room in rows)current.Record(current.RoomIds.Contains(room.id)?"导出":"跳过","房间 "+room.id);
                    }else current.RoomIds=new string[0];
                }
                current.Listing=true;
                await LocalProfile(current,false,true);
                current.Listing=false;
                foreach(var list in current.Lists){
                    if(list.Value.rows.Length==0){current.Selected[list.Key]=new string[0];continue;}
                    var ids=ItemPicker.Choose(settings,"选择导出的"+(list.Key=="creator"?"作品":list.Key=="mods"?"模组":"玩家资料"),list.Value.rows,r=>true);
                    if(ids==null)return "已取消导出。";
                    current.Selected[list.Key]=ids;
                    if(list.Key!="mods")foreach(var row in list.Value.rows)
                        current.Record(ids.Contains(row[0])&&(row[0]!=""||ids.Length==list.Value.rows.Length)?"导出":"跳过",row[1]);
                }
            }
            job.Check();
            bool changed=false;
            if(!importing){activeExports++;DrawProgress();}
            bool ok;
            try {ok=await MaintenanceAsync(importing?"导入换机资料":"导出换机资料",async progress=>{
                job.Check("正在读取并核对选中的本机资料…");

                if(keys.Contains("rooms")) current.Rooms=await Task.Run(()=>RoomBackup.Prepare(null,job));
                if(!importing&&current.RoomIds!=null){
                    if(current.RoomIds.Length!=0)await Task.Run(()=>current.Rooms.KeepRooms(current.RoomIds,progress,job));
                    else if(current.Rooms.Count!=0)throw new IOException("房间列表已变化，请重新选择。");
                }
                if(importing)current.RestoreNotes=true;
                await LocalProfile(current,false);
                if(importing)selected.VerifyReviewed(current);
                progress(importing?"正在保护原资料…":"正在打包并核对文件…");
                await Task.Run(delegate {
                    if(importing){current.PrepareNotes(selected); Directory.CreateDirectory(Path.GetDirectoryName(safety));}
                    current.Save(importing?safety:path,job,!importing);
                });
                if(!importing)return;
                job.Seal();current.Job=selected.Job=null;
                progress("正在迁移选中的类别…");
                await Task.Run(()=>Migration.Begin(safety));
                changed=true;
                if(chosen!=null && chosen.Length>0) await Task.Run(()=>selected.Rooms.InstallChosen(chosen,progress));
                await LocalProfile(selected,true);
                lastRoute="/";
            },async delegate {
                if(!changed)return;
                Exception failure=null;
                try {if(selected.Rooms!=null)await Task.Run(()=>selected.Rooms.Rollback());}
                catch(Exception e) {failure=e;}
                await LocalProfile(current,true);
                if(failure!=null)throw failure;
                Migration.Complete();
            },importing?(Action)Migration.Complete:null);}
            finally{if(!importing){activeExports--;DrawProgress();}}
            if(!ok && !importing){
                downloads.Insert(0,new Transfer{FileName=path,State="迁移导出未完成或已取消"});
                TransferNotice("导出未完成 · 查看");
            }
            if(!ok)return "操作未完成。若已写入，原资料可在「备份 / 迁移」找回。";
            if(!importing)Exported(path);
            var report=importing?selected:current;
            if(keys.Contains("settings"))report.Record(importing?"覆盖":"导出","设置（整类）");
            if(TransferPage.ShowResult(settings,report.Report.ToString(),importing?safety:path,importing))RestorePackage=safety;
            return importing?"已导入，原资料备份至 "+safety:"已导出至 "+path;
        }
    }
}
