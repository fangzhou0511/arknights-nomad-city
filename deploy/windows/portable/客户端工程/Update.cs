using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

internal sealed class UpdatePage : UserControl
{
    readonly GameWindow owner;
    readonly Label installed = new Label(), selected = new Label(), comparison = new Label(), message = new Label();
    readonly Button choose = new Button(), install = new Button();
    GameUpdate plan;

    internal static string VersionOf(string gameDir)
    {
        try { return GameUpdate.ReadVersion(gameDir).ToString(); }
        catch (Exception) { return "版本未识别"; }
    }

    internal UpdatePage(GameWindow owner)
    {
        this.owner = owner;
        BackColor = Color.FromArgb(246, 243, 237);
        ForeColor = Color.FromArgb(56, 51, 45);
        AutoScroll = true;
        var layout = new TableLayoutPanel {
            Dock = DockStyle.Top, ColumnCount = 1, AutoSize = true, Padding = new Padding(10, 8, 10, 6)
        };
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        Controls.Add(layout);
        AddRow(layout, installed, "当前游戏      " + VersionOf(Program.Game), 44);
        AddRow(layout, selected, "待安装         请选择游戏原包 ZIP", 44);
        AddRow(layout, comparison, "从「安装包 → 游戏原包」选择，不能使用 Windows 客户端包或资源包。", 56);
        comparison.ForeColor = Color.FromArgb(131, 88, 33);
        var actions = new FlowLayoutPanel { Dock = DockStyle.Fill, WrapContents = false, Height = 52 };
        SetButton(choose, "选择游戏原包", false);
        SetButton(install, "确认更新", true);
        install.EnabledChanged += delegate {
            install.BackColor = install.Enabled ? Color.FromArgb(127, 84, 36) : Color.FromArgb(230, 225, 214);
        };
        actions.Controls.AddRange(new Control[] { choose, install });
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 58));
        layout.Controls.Add(actions);
        AddRow(layout, message, owner.IsGuest ? "请先退出客人模式，回到本机再更新。" :
            "更新将重启服务，校验存档，保留原游戏和存档至「备份 / 旧版」。", 52);
        AddRow(layout,new Label(),"Windows 客户端   "+Program.Edition+"     ·     独立升级",40);
        AddRow(layout,new Label(),"将可信的客户端小包解压到新目录。退出游戏，双击小包中的「升级客户端.cmd」，选择原来的游城拓荒.exe。",60);
        var clientActions=new FlowLayoutPanel{ Dock=DockStyle.Fill, WrapContents=false };
        clientActions.Controls.Add(Desk.Button("客户端更新日志",delegate{
            string path=Path.Combine(Program.Root,"客户端更新日志.txt");
            try {Notice.Show(this,File.ReadAllText(path),"客户端 "+Program.Edition);}
            catch(Exception) {Notice.Show(this,"没有找到随包提供的更新日志。");}
        }));
        clientActions.Controls.Add(Desk.Button("打开安装包目录",delegate{
            string dir=Path.Combine(Program.Root,"安装包","Windows客户端");
            try {Process.Start("explorer.exe","\""+(Directory.Exists(dir)?dir:Program.Root.TrimEnd('\\'))+"\"");}
            catch(Exception){Notice.Show(this,"无法打开目录。");}
        }));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute,52));
        layout.Controls.Add(clientActions);
        message.BackColor = BackColor;
        choose.Enabled = !owner.IsGuest;
        install.Enabled = false;
        choose.Click += SelectPackage;
        install.Click += Install;
        if (Program.UpdateRequest!=null) {
            string requested=Program.UpdateRequest;
            Program.UpdateRequest=null;
            Load+=delegate { BeginInvoke(new Action(delegate {
                if(IsDisposed || !choose.Enabled)return;
                if(requested.Length==0) choose.PerformClick(); else InspectPackage(requested);
            })); };
        }
    }

    static void AddRow(TableLayoutPanel layout, Label label, string text, int height)
    {
        label.Text = text;
        label.UseMnemonic = false;
        label.AutoEllipsis = true;
        label.TextAlign = ContentAlignment.MiddleLeft;
        label.BackColor = Color.White;
        label.Padding = new Padding(12, 0, 10, 0);
        label.Margin = new Padding(3, 1, 3, 1);
        label.Dock = DockStyle.Fill;
        label.Height = height;
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, height + 2));
        layout.Controls.Add(label);
    }

    static void SetButton(Button button, string title, bool accent)
    {
        button.Text = title;
        button.FlatStyle = FlatStyle.Flat;
        button.FlatAppearance.BorderColor = Color.FromArgb(161, 119, 66);
        button.BackColor = accent ? Color.FromArgb(127, 84, 36) : Color.White;
        button.ForeColor = accent ? Color.White : Color.FromArgb(98, 68, 33);
        button.Size = new Size(144, 36);
        button.Margin = new Padding(3, 8, 9, 8);
    }

    void SelectPackage(object sender, EventArgs args)
    {
        string file;
        using (var dialog = new OpenFileDialog {
            Title = "选择可信的游戏原包", Filter = "游戏原包 (*.zip)|*.zip",
            InitialDirectory = Path.Combine(Program.Root, "安装包", "游戏原包"), RestoreDirectory = true
        })
        {
            if (dialog.ShowDialog(this) != DialogResult.OK) return;
            file = dialog.FileName;
        }
        InspectPackage(file);
    }

    async void InspectPackage(string file)
    {
        plan = null;
        install.Enabled = choose.Enabled = false;
        selected.Text = Path.GetFileName(file);
        comparison.Text = "正在检查文件和配套版本…";
        var panel=(SettingsWindow)FindForm();
        var job=panel.BeginJob("检查更新包…");
        try
        {
            var check = await Task.Run(() => GameUpdate.Inspect(file,false,job));
            job.Seal();
            if (IsDisposed) return;
            plan = check;
            selected.Text = "待安装         " + plan.Next + "     " + Path.GetFileName(file);
            comparison.Text = plan.Comparison+"\n"+plan.SpaceText;
            install.Enabled = plan.Enough;
        }
        catch (Exception ex)
        {
            if (!IsDisposed) comparison.Text = "无法使用这个包。" + ex.Message;
        }
        finally { if (!IsDisposed){panel.LockPage(false);choose.Enabled = true;} }
    }

    async void Install(object sender, EventArgs args)
    {
        var update = plan;
        if (update == null || owner.IsGuest) return;
        string prompt = "当前   " + update.Current + "\n安装   " + update.Next + "\n\n" + update.Comparison +
            "\n\n更新包包含可执行程序，请确认来源可信。会重启游戏并保留原版和存档。" +
            (owner.IsLan ? "\n局域网内的玩家会暂时断开。" : "") + "\n\n确认继续吗？";
        if (Notice.Show(this, prompt, "确认更新游戏", MessageBoxButtons.OKCancel,
            MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) != DialogResult.OK) return;
        install.Enabled = choose.Enabled = false;
        try
        {
            var panel=(SettingsWindow)FindForm();
            var job=panel.BeginJob("检查更新空间…");
            try {
                panel.SetProgress("1 / 4   保持游戏运行，检查空间、解压并核对原包…");
                await update.PrepareAsync(job);job.Seal();
            } finally { panel.LockPage(false); }
            bool ok = await owner.MaintenanceAsync("更新游戏", update.ApplyAsync, update.RollbackAsync, GameUpdate.Commit);
            if (IsDisposed) return;
            installed.Text = "当前游戏      " + VersionOf(Program.Game);
            comparison.Text = ok ? "已更新，原游戏保存在「备份 → 旧版」。" : "更新未完成。";
        }
        catch (Exception ex) { if (!IsDisposed) comparison.Text = ex.Message; }
        finally
        {
            update.ReleaseStage();
            plan = null;
            if (!IsDisposed) { selected.Text = "待安装         请选择游戏原包 ZIP"; choose.Enabled = !owner.IsGuest; }
        }
    }
}

// Each attempt owns exactly two paths. Never recover from an arbitrary "latest" backup.
internal sealed class GameUpdate
{
    internal sealed class Release
    {
        internal Version Game;
        internal int Companion;
        internal bool FromName;

        public override string ToString()
        {
            return "v" + Game + (Companion > 0 ? " · 配 V" + Companion + (FromName ? "（据文件名）" : "") : " · 配套未标注");
        }
    }

    internal Release Current, Next;
    bool repair;
    internal static volatile string ActiveStage;
    bool prepared,applying;
    static void MarkStage(string folder,string label) {
        try {
            if(folder==null || !Directory.Exists(folder))return;
            NoLink(folder);
            WriteFlushed(Path.Combine(folder,".nomad-stage"),label);
        } catch(IOException) {} catch(UnauthorizedAccessException) {}
    }
    internal void ReleaseStage() {
        if(staging==null || ActiveStage!=staging)return;
        if(!File.Exists(Marker))MarkStage(staging,prepared && !applying?"已取消":"更新失败");
        ActiveStage=null;
    }
    string file, digest, previous, staging;
    string ownTransaction,stamp;
    long unpacked;
    internal bool Enough;
    internal string SpaceText;
    static string Space(long n){return Math.Ceiling(n/1048576d).ToString("0")+" MiB";}
    static long DirectoryBytes(string path) {
        if(!HasSaveDirectory(path))return 0;
        long size=0;
        foreach(var item in Directory.EnumerateFileSystemEntries(path)) {
            NoLink(item);
            size=checked(size+(Directory.Exists(item)?DirectoryBytes(item):new FileInfo(item).Length));
        }
        return size;
    }
    internal static long Estimate(long extract,long saves,long check) {
        return checked(extract+saves+check+64L*1024*1024);
    }
    void CheckSpace(bool extracted,bool enforce)
    {
        long data=DirectoryBytes(Path.Combine(Program.Game,".data"))+DirectoryBytes(Path.Combine(Program.Game,"backups"));
        long verify=DirectoryBytes(Path.Combine(Program.Game,@".data\state"));
        long need=Estimate(extracted?0:unpacked,data,verify);
        long free=new DriveInfo(Path.GetPathRoot(Program.Root)).AvailableFreeSpace;
        Enough=free>=need;
        SpaceText="预计需 "+Space(need)+"（含 64 MiB 余量）  可用 "+Space(free)+(Enough?"":"  还差 "+Space(need-free));
        if(enforce && !Enough)throw new IOException("空间不足。"+SpaceText);
    }

    internal static readonly string Marker = Path.Combine(Program.Root, ".nomad-game.pending");
    const string Candidate = ".nomad-game.candidate";
    static string Fingerprint(string dir)
    {
        NoLink(dir);
        if (HasSaveDirectory(Path.Combine(dir, ".data"))) HasSaveDirectory(Path.Combine(dir, @".data\state"));
        var paths = new[] { "launcher.mjs", @".data\state\nomad-city.sqlite", @".data\state\nomad-city.sqlite-wal" };
        return string.Join(".", Array.ConvertAll(paths, p => {
            var name = Path.Combine(dir, p);
            if (!File.Exists(name)) return "-";
            NoLink(name);
            using (var input = File.OpenRead(name)) return Hash(input);
        }));
    }

    internal static void Journal(string stamp, string staged)
    {
        WriteJournal(stamp, staged);
    }

    static void WriteFlushed(string path, string text)
    {
        using (var stream = new FileStream(path, FileMode.CreateNew, FileAccess.Write)) {
            var bytes = Encoding.UTF8.GetBytes(text);
            stream.Write(bytes, 0, bytes.Length);
            stream.Flush(true);
        }
    }

    static string WriteJournal(string stamp, string staged)
    {
        // Different releases share launcher.mjs. Identify this exact unpacked
        // directory with a fresh token that travels with it on a directory move.
        if (File.Exists(Marker)) throw new IOException("上次更新尚未处理，请重新启动客户端。");
        string id = Guid.NewGuid().ToString("N");
        string text = stamp + "\n" + Path.GetFileName(Program.Game) + "\n" + Fingerprint(Program.Game) +
            "\n" + Fingerprint(staged).Split('.')[0] + "\n" + id;
        string tmp = Marker + "." + id;
        WriteFlushed(Path.Combine(staged, Candidate), id);
        WriteFlushed(tmp, text);
        File.Move(tmp, Marker);
        return id;
    }

    static bool Matches(string folder, string id)
    {
        NoLink(folder);
        string path = Path.Combine(folder, Candidate);
        if (!File.Exists(path)) return false;
        NoLink(path);
        return new FileInfo(path).Length == 32 && File.ReadAllText(path) == id;
    }

    static void FinishJournal(string folder, string id)
    {
        // Removing the root marker commits the switch. A leftover tag after
        // that point must never turn a completed update into a rollback.
        File.Delete(Marker);
        try {
            if (Directory.Exists(folder) && Matches(folder, id)) File.Delete(Path.Combine(folder, Candidate));
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }

    static string[] ReadJournal()
    {
        NoLink(Marker);
        if (new FileInfo(Marker).Length > 1024) throw new IOException("更新记录异常，请保留备份并核对游戏目录。");
        var parts = File.ReadAllLines(Marker);
        const string sha = @"[A-Za-z0-9+/]{43}=";
        DateTime stamp;
        Guid id;
        if (parts.Length != 5 || !DateTime.TryParseExact(parts[0], "yyyyMMdd-HHmmss-fff", CultureInfo.InvariantCulture,
                DateTimeStyles.None, out stamp) ||
            parts[1] != "游戏文件" ||
            !Regex.IsMatch(parts[2], "^(?:" + sha + @"|-)(?:\.(?:" + sha + "|-)){2}$") ||
            !Regex.IsMatch(parts[3], "^" + sha + "$") || parts[4].Length != 32 || !Guid.TryParseExact(parts[4], "N", out id))
            throw new IOException("更新记录异常，请保留备份并核对游戏目录。");
        return parts;
    }

    internal static void Commit()
    {
        var parts = ReadJournal();
        if (Path.GetFileName(Program.Game) != parts[1] || !Matches(Program.Game, parts[4]))
            throw new IOException("更新标记与当前游戏不一致，请保留备份。");
        FinishJournal(Program.Game, parts[4]);
    }

    internal static bool Recover() { return RecoverTransaction(null); }

    static bool RecoverTransaction(string expected)
    {
        if (expected == null && !File.Exists(Marker)) return false;
        var parts = ReadJournal();
        var problem = new IOException("未完成的更新与当前目录不一致。已保留文件，请核对「备份 / 旧版」与「更新暂存」。");
        if (expected != null && parts[4] != expected) throw problem;
        string active = Path.Combine(Program.Root, parts[1]);
        string backup = Folder(Program.Root, "备份");
        string old = Path.Combine(Folder(backup, "旧版"), "旧版备份-" + parts[0]);
        string staged = Path.Combine(Folder(backup, "更新暂存"), "更新暂存-" + parts[0]);
        if (Directory.Exists(active)) NoLink(active);
        if (Directory.Exists(staged)) NoLink(staged);
        if (!Directory.Exists(old)) {
            if (!Directory.Exists(active) || Matches(active, parts[4]) || Fingerprint(active) != parts[2]) throw problem;
            FinishJournal(staged, parts[4]);
            return false;
        }
        NoLink(old);
        if (Fingerprint(old) != parts[2]) throw problem;
        if (Directory.Exists(active)) {
            if (!Matches(active, parts[4]) || Fingerprint(active).Split('.')[0] != parts[3]) throw problem;
            if (Directory.Exists(staged)) {
                if (Directory.GetFileSystemEntries(staged).Length != 0) throw problem;
                Directory.Delete(staged);
            }
            Directory.Move(active, staged);
        }
        Directory.Move(old, active);
        FinishJournal(staged, parts[4]);
        MarkStage(staged,"已回退");
        return true;
    }

    internal string Comparison
    {
        get
        {
            int order = Next.Game.CompareTo(Current.Game);
            if (order == 0)
            {
                if (Next.Companion == 0 || Current.Companion == 0)
                    return "游戏版本一致，缺少配套版本信息，请核对来源。";
                order = Next.Companion.CompareTo(Current.Companion);
            }
            if (order < 0) return "选择的是较旧版本。旧版可能无法读取新规则、模组或对局。";
            return order == 0 ? "已安装相同版本。继续将重新安装游戏文件。" : "可以升级到所选版本。";
        }
    }

    static Release Parse(string manifest, string notes)
    {
        var json = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(manifest);
        object name, version;
        Version parsed;
        if (json == null || !json.TryGetValue("name", out name) || name as string != "nomad-city-windows-runtime" ||
            !json.TryGetValue("version", out version) || !Version.TryParse(version as string, out parsed))
            throw new InvalidDataException("未找到正确的电脑版游戏版本。");
        var match = Regex.Match(notes, @"配套版本[\s：:]*[Vv]([0-9]+)");
        int companion;
        int.TryParse(match.Groups[1].Value, out companion);
        return new Release { Game = parsed, Companion = companion };
    }

    internal static Release ReadVersion(string gameDir)
    {
        string notes = Path.Combine(gameDir, "使用说明.txt");
        return Parse(File.ReadAllText(Path.Combine(gameDir, "package.json")),
            File.Exists(notes) ? File.ReadAllText(notes) : "");
    }

    static readonly Regex BadPath = new Regex(
        @"[\\:*?""<>|\x00-\x1f]|//|[. ](/|$)|(^|/)(\.data|backups?|saves?|存档|客户端数据|\.git)(/|$)" +
        @"|\.(sqlite\d*|db|sql|bak|sav|save)([-./]|$)|(^|/)(con|prn|aux|nul|com\d|lpt\d)([./]|$)",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    static string Prefix(ZipArchive archive)
    {
        if (archive.Entries.Count == 0 || archive.Entries.Count > 30000)
            throw new InvalidDataException("压缩包条目数量异常。");
        string root = archive.Entries[0].FullName.Split('/')[0];
        if (!Regex.IsMatch(root, @"^NomadCity-Portable-v\d+\.\d+\.\d+$"))
            throw new InvalidDataException("请选择电脑版游戏原包。");
        string prefix = root + "/";
        var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        long remaining = 2L << 30;
        foreach (var entry in archive.Entries)
        {
            string path = entry.FullName;
            int mode = (entry.ExternalAttributes >> 16) & 0xf000;
            if (!path.StartsWith(prefix, StringComparison.Ordinal) || BadPath.IsMatch(path) ||
                !names.Add(path.TrimEnd('/')) || (entry.ExternalAttributes & 0x400) != 0 ||
                (mode != 0 && mode != 0x4000 && mode != 0x8000))
                throw new InvalidDataException("原包含有存档、重复文件、链接或不安全的路径。");
            if (entry.Length < 0 || entry.Length > remaining || (entry.Name.Length == 0 && entry.Length != 0))
                throw new InvalidDataException("原包文件大小异常或超过 2 GB。");
            remaining -= entry.Length;
        }
        foreach (string path in new[] { "launcher.mjs", "node/node.exe", "开始游戏.cmd", "局域网联机.cmd",
            "apps/web/dist/index.html", "apps/server/src/index.ts", "node_modules/ws/package.json",
            "package.json", "使用说明.txt", "portable-runtime.json", "licenses/node.txt" })
        {
            var entry = archive.GetEntry(prefix + path);
            if (entry == null || entry.Length == 0) throw new InvalidDataException("原包缺少 " + path);
        }
        var stamp = new JavaScriptSerializer().Deserialize<Dictionary<string, string>>(
            TextOf(archive.GetEntry(prefix + "portable-runtime.json")));
        string channel;
        if (stamp == null || !stamp.TryGetValue("channel", out channel) || channel != Program.Channel)
            throw new InvalidDataException("需要同一便携版系列的游戏原包。");
        return prefix;
    }

    static void ReadEntry(ZipArchiveEntry entry, Stream output,Preparation job=null)
    {
        using (var input = entry.Open())
        {
            byte[] block = new byte[65536];
            long remaining = entry.Length;
            int count;
            while ((count = input.Read(block, 0, block.Length)) != 0)
            {
                if(job!=null)job.Check();
                if (count > remaining) throw new InvalidDataException("压缩包文件长度异常。");
                output.Write(block, 0, count);
                remaining -= count;
            }
            if (remaining != 0) throw new InvalidDataException("压缩包文件不完整。");
        }
    }

    static string TextOf(ZipArchiveEntry entry)
    {
        if (entry.Length > 1048576) throw new InvalidDataException("版本说明文件过大。");
        using (var content = new MemoryStream())
        {
            ReadEntry(entry, content);
            return Encoding.UTF8.GetString(content.ToArray()).TrimStart('\uFEFF');
        }
    }

    static string Hash(Stream source)
    {
        using (var sha = SHA256.Create()) return Convert.ToBase64String(sha.ComputeHash(source));
    }

    static string PackageHash(Stream stream,Preparation job){
        if(job==null)return Hash(stream);
        using(var sha=SHA256.Create()){
            var b=new byte[262144];int n,last=-1;
            while((n=stream.Read(b,0,b.Length))>0){
                int p=(int)(100L*stream.Position/stream.Length);
                job.Check(p==last?null:"校验更新包 "+p+"%");last=p;
                sha.TransformBlock(b,0,n,b,0);
            }
            sha.TransformFinalBlock(b,0,0);return Convert.ToBase64String(sha.Hash);
        }
    }
    internal static GameUpdate Inspect(string file,bool repair=false,Preparation job=null)
    {
        if (!String.Equals(Path.GetExtension(file), ".zip", StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException("请选择 ZIP 文件。");
        var plan = new GameUpdate { file = file, repair=repair, Current = repair?null:ReadVersion(Program.Game) };
        using (var stream = File.OpenRead(file))
        {
            if (stream.Length > (2L << 30)) throw new InvalidDataException("原包超过 2 GB。");
            plan.digest = PackageHash(stream,job);
            stream.Position = 0;
            using (var zip = new ZipArchive(stream, ZipArchiveMode.Read))
            {
                string prefix = Prefix(zip);
                foreach(var item in zip.Entries)plan.unpacked+=item.Length+4096;
                plan.Next = Parse(TextOf(zip.GetEntry(prefix + "package.json")), TextOf(zip.GetEntry(prefix + "使用说明.txt")));
                if (plan.Next.Companion == 0)
                {
                    var match = Regex.Match(Path.GetFileNameWithoutExtension(file), @"配[Vv]([0-9]+)$");
                    plan.Next.FromName = int.TryParse(match.Groups[1].Value, out plan.Next.Companion);
                }
            }
        }
        plan.CheckSpace(false,false);
        return plan;
    }

    static void NoLink(string path)
    {
        if ((File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
            throw new IOException("目录或文件是链接，无法安全更新。");
    }

    static string Folder(string parent, string name)
    {
        string path = Path.Combine(parent, name);
        Directory.CreateDirectory(path);
        NoLink(path);
        return path;
    }

    void Extract(Preparation job)
    {
        using (var stream = File.OpenRead(file))
        {
            if (PackageHash(stream,job) != digest) throw new InvalidDataException("原包在选择后发生变化，请重新选择。");
            stream.Position = 0;
            using (var zip = new ZipArchive(stream, ZipArchiveMode.Read))
            {
                string prefix = Prefix(zip);
                Directory.CreateDirectory(staging);
                NoLink(staging);
                int index=0;
                foreach (var entry in zip.Entries)
                {
                    if(job!=null){index++;job.Check(index%50==1||index==zip.Entries.Count?"正在解压 "+index+" / "+zip.Entries.Count:null);}
                    string relative = entry.FullName.Substring(prefix.Length);
                    if (relative.Length == 0) continue;
                    string target = Path.GetFullPath(Path.Combine(staging, relative));
                    if (!target.StartsWith(staging + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                        throw new InvalidDataException("文件路径超出更新暂存目录。");
                    if (entry.Name.Length == 0) { Directory.CreateDirectory(target); continue; }
                    Directory.CreateDirectory(Path.GetDirectoryName(target));
                    using (var writer = new FileStream(target, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                        ReadEntry(entry, writer,job);
                }
            }
        }
    }

    static void CopySaves(string source, string target)
    {
        NoLink(source);
        Directory.CreateDirectory(target);
        NoLink(target);
        foreach (var path in Directory.EnumerateFileSystemEntries(source))
        {
            NoLink(path);
            string dest = Path.Combine(target, Path.GetFileName(path));
            if (Directory.Exists(path)) { CopySaves(path, dest); continue; }
            using (var input = File.Open(path, FileMode.Open, FileAccess.Read, FileShare.None))
            {
                using (var output = File.Open(dest, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                    input.CopyTo(output);
                input.Position = 0;
                using (var verify = File.OpenRead(dest))
                    if (Hash(input) != Hash(verify)) throw new IOException("存档副本与原文件不一致。");
            }
            File.SetLastWriteTimeUtc(dest, File.GetLastWriteTimeUtc(path));
        }
    }

    static bool HasSaveDirectory(string path)
    {
        // Directory.Exists also returns false on access errors. Never silently skip
        // an inaccessible save tree and start the player with an empty database.
        FileAttributes attributes;
        try { attributes = File.GetAttributes(path); }
        catch (FileNotFoundException) { return false; }
        catch (DirectoryNotFoundException) { return false; }
        if ((attributes & (FileAttributes.ReparsePoint | FileAttributes.Directory)) != FileAttributes.Directory)
            throw new IOException("存档目录异常，未切换游戏。");
        return true;
    }

    void VerifyDatabase()
    {
        string db = Path.Combine(staging, @".data\state\nomad-city.sqlite");
        if (!File.Exists(db)) return;
        // SQLite may update shared-memory files even on a read-only connection.
        // Repair must work even if the previous runtime is missing.
        string probe = Folder(staging, "校验-" + Guid.NewGuid().ToString("N"));
        string temp = Path.Combine(probe, "nomad-city.sqlite");
        foreach (string ext in new[] { "", "-wal", "-shm", "-journal" })
            if (File.Exists(db + ext)) File.Copy(db + ext, temp + ext);
        string script = "const db=new(require('node:sqlite').DatabaseSync)(process.env.NOMAD_PROBE,{readOnly:true});" +
            "if(db.prepare('pragma integrity_check').get().integrity_check!=='ok')process.exit(1);" +
            "db.prepare('select count(*) from rooms').get();db.close()";
        var info = new ProcessStartInfo(Path.Combine(repair?staging:Program.Game, @"node\node.exe"), "--no-warnings -e \"" + script + "\"") {
            UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = Program.Game
        };
        info.EnvironmentVariables.Remove("NODE_OPTIONS");
        info.EnvironmentVariables["NOMAD_PROBE"] = temp;
        using (var process = Process.Start(info))
        {
            if (!process.WaitForExit(30000))
            {
                process.Kill();
                throw new IOException("存档校验超时。");
            }
            if (process.ExitCode != 0) throw new IOException("存档数据库未通过完整性检查。");
        }
        foreach (var path in Directory.GetFiles(probe)) File.Delete(path);
        Directory.Delete(probe);
    }

    static void VerifyInterfaces(string path){
        var info=new ProcessStartInfo(Path.Combine(path,@"node\node.exe"),"--no-warnings \""+Path.Combine(Program.Components,"desktop.mjs")+"\" --compat"){
            WorkingDirectory=path,UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true
        };
        info.EnvironmentVariables.Remove("NODE_OPTIONS");
        var probe=Path.Combine(Path.GetTempPath(),"nomad-check-"+Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(probe);
        info.EnvironmentVariables["TMP"]=info.EnvironmentVariables["TEMP"]=probe;
        // The launcher finishes draining SQLite asynchronously during process exit.
        info.EnvironmentVariables["NOMAD_COMPAT_CLEANUP"]="parent";
        try{
        using(var p=Process.Start(info)){
            var result=p.StandardOutput.ReadToEndAsync();
            if(!p.WaitForExit(30000)){p.Kill();throw new IOException("原包单机及联机接口检查超时。");}
            if(p.ExitCode!=0 || !result.Result.Contains("NOMAD_COMPAT_OK"))throw new IOException("原包单机启动或联机服务接口不兼容。已保留原游戏。");
        }
        }finally{
            try{NoLink(probe);Directory.Delete(probe,true);}
            catch(IOException){}catch(UnauthorizedAccessException){}
        }
    }
    internal Task PrepareAsync(Preparation job=null)
    {
        return Task.Run(delegate
        {
            CheckSpace(false,true);
            NoLink(Program.Game);
            if (!repair && ReadVersion(Program.Game).ToString() != Current.ToString())
                throw new IOException("当前版本已经变化，请重新选择更新包。");
            string backup = Folder(Program.Root, "备份");
            stamp = DateTime.Now.ToString("yyyyMMdd-HHmmss-fff", CultureInfo.InvariantCulture);
            previous = Path.Combine(Folder(backup, "旧版"), "旧版备份-" + stamp);
            staging = Path.Combine(Folder(backup, "更新暂存"), "更新暂存-" + stamp);
            if (Directory.Exists(staging) || Directory.Exists(previous)) throw new IOException("本次备份目录已存在。");
            ActiveStage=staging;
            Extract(job);
            if(job!=null)job.Check("正在验证单机及联机服务兼容性…");
            if(ReadVersion(staging).Game!=Next.Game)throw new IOException("解压后版本不匹配。");
            VerifyInterfaces(staging);
            CheckSpace(true,true); prepared=true;
        });
    }

    internal async Task ApplyAsync(Action<string> report)
    {
        if(staging==null)await PrepareAsync();
        applying=true;
        await Task.Run(delegate
        {
            NoLink(staging);
            if ((!repair && ReadVersion(Program.Game).ToString()!=Current.ToString()) || ReadVersion(staging).Game!=Next.Game)
                throw new IOException("版本已变化，请重新选择。");
            CheckSpace(true,true);
            report("2 / 4   复制存档和历史备份，逐项比对文件…");
            foreach (var name in new[] { ".data", "backups" })
            {
                string path = Path.Combine(Program.Game, name);
                if (HasSaveDirectory(path)) CopySaves(path, Path.Combine(staging, name));
            }
            report("3 / 4   检查数据库完整性…");
            VerifyDatabase();
            report("4 / 4   保留旧版并切换到 " + Next + "…");
            ownTransaction = WriteJournal(stamp, staging);
            Directory.Move(Program.Game, previous);
            Directory.Move(staging, Program.Game);
        });
    }

    internal Task RollbackAsync()
    {
        return Task.Run(delegate
        {
            if (ownTransaction == null) return;
            RecoverTransaction(ownTransaction);
            ownTransaction = null;
        });
    }
}
