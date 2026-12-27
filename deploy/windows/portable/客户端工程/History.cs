using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.VisualBasic.FileIO;

internal sealed class HistoryPage : UserControl
{
    readonly ListView list = new ListView { Dock = DockStyle.Fill, FullRowSelect = true, CheckBoxes = true,
        View = View.Details, HideSelection = false, MultiSelect = false };
    readonly Label totals = new Label { Dock = DockStyle.Top, Height = 74, TextAlign = ContentAlignment.MiddleLeft };
    readonly Label summary = new Label { Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleLeft };
    readonly Button clean;
    readonly Button refresh;
    bool loading;

    internal HistoryPage()
    {
        list.Columns.Add("文件或目录", 326);
        list.Columns.Add("类型", 98);
        list.Columns.Add("大小", 100, HorizontalAlignment.Right);
        list.Columns.Add("版本 / 保护状态", 168);
        list.ShowItemToolTips = true;
        var bottom = new Panel { Dock = DockStyle.Bottom, Height = 42 };
        clean = Desk.Button("移至回收站", Remove);
        refresh = Desk.Button("刷新", LoadList);
        clean.Dock = refresh.Dock = DockStyle.Right;
        bottom.Controls.Add(summary);
        bottom.Controls.Add(refresh);
        bottom.Controls.Add(clean);
        var tools = new FlowLayoutPanel { Dock = DockStyle.Bottom, Height = 46 };
        var pin = Desk.Button("保留 / 取消保留", TogglePin);
        tools.Controls.AddRange(new Control[]{Desk.Button("建议清理", Suggest),Desk.Button("仅选更新残留", SelectStages),pin,Desk.Button("打开目录", OpenFolder)});
        var note = new Label { Text = "备份和回退点按类统计，勾选后可清理。暂存中的存档也会先另存，清空回收站后释放空间。",
            Dock = DockStyle.Bottom, Height = 37, ForeColor = Desk.Brown, TextAlign = ContentAlignment.MiddleLeft };
        Controls.Add(list);
        Controls.Add(totals);
        Controls.Add(tools);
        Controls.Add(note);
        Controls.Add(bottom);
        list.ItemChecked += delegate { Selection(); };
        list.ItemCheck += delegate(object s, ItemCheckEventArgs a) {
            if (a.NewValue == CheckState.Checked && ((ArchiveItem)list.Items[a.Index].Tag).Locked)
                a.NewValue = CheckState.Unchecked;
        };
        list.Resize += delegate
        {
            if (list.Columns.Count == 4) {
                list.Columns[1].Width = (int)(Font.Height * 4.4);
                list.Columns[2].Width = (int)(Font.Height * 4.8);
                list.Columns[3].Width = (int)(Font.Height * 12);
                list.Columns[0].Width = Math.Max(110, list.ClientSize.Width - list.Columns[1].Width -
                    list.Columns[2].Width - list.Columns[3].Width - SystemInformation.VerticalScrollBarWidth - 5);
            }
        };
        Load += delegate { LoadList(); };
    }

    void OpenFolder()
    {
        if (loading || list.SelectedItems.Count == 0) return;
        try { System.Diagnostics.Process.Start("explorer.exe", "/select,\"" + ((ArchiveItem)list.SelectedItems[0].Tag).PathName + "\""); }
        catch { summary.Text = "无法打开所在目录"; }
    }
    void TogglePin()
    {
        if (loading || list.SelectedItems.Count == 0) { summary.Text = "请先选中一行"; return; }
        try { ((ArchiveItem)list.SelectedItems[0].Tag).Pin(); LoadList(); }
        catch { summary.Text = "无法保存标记"; }
    }
    void SelectStages()
    {
        if(loading)return;
        foreach(ListViewItem row in list.Items) {
            var item=(ArchiveItem)row.Tag;
            row.Checked=item.Kind=="更新暂存" && !item.Locked;
        }
        Selection();
    }
    void Suggest()
    {
        if (loading) return;
        var rows = list.Items.Cast<ListViewItem>().ToArray();
        var keep = ArchiveItem.Keep(rows.Select(r => (ArchiveItem)r.Tag));
        foreach(var row in rows) row.Checked = !keep.Contains((ArchiveItem)row.Tag);
        Selection();
    }
    void Selection()
    {
        if (loading) return;
        var selected = list.CheckedItems.Cast<ListViewItem>().Select(i => (ArchiveItem)i.Tag).ToArray();
        summary.Text = "已选 " + selected.Length + " 项    预计释放 " + FormatSize(selected.Sum(v => v.Bytes - v.SavedBytes));
        clean.Enabled = selected.Length > 0;
    }

    static string FormatSize(long n)
    {
        return n >= 1073741824 ? (n / 1073741824.0).ToString("0.00") + " GiB" : (n / 1048576.0).ToString("0.0") + " MiB";
    }

    async void LoadList()
    {
        if (loading || IsDisposed) return;
        loading = true;
        refresh.Enabled = clean.Enabled = false;
        list.Items.Clear();
        totals.Text = "正在统计历史文件…";
        try
        {
            var results = await Task.Run(() => ArchiveItem.Scan(Program.Root));
            if (IsDisposed) return;
            list.BeginUpdate();
            foreach (var item in results)
            {
                var row = new ListViewItem(new [] { Path.GetFileName(item.PathName), item.Category, FormatSize(item.Bytes),
                    item.Label }) { Tag = item, ToolTipText = item.Label + "   " + item.Modified.ToString("yyyy-MM-dd") };
                if (item.Locked) row.ForeColor = Desk.Brown;
                list.Items.Add(row);
            }
            list.EndUpdate();
            totals.Text = string.Join("   ",results.GroupBy(x=>x.Category).Select(g=>g.Key+" "+FormatSize(g.Sum(a=>a.Bytes))))+
                "   已保护 "+FormatSize(results.Where(v=>v.Locked).Sum(v=>v.Bytes));
            if(results.Count==0)totals.Text="暂无历史版本。";
        }
        catch (Exception ex) { if (!IsDisposed) totals.Text = "读取失败，未处理文件。" + ex.Message; }
        finally { if (!IsDisposed) { loading = false; refresh.Enabled = true; Selection(); } }
    }

    async void Remove()
    {
        if (loading) return;
        var entries = list.CheckedItems.Cast<ListViewItem>().Select(i => (ArchiveItem)i.Tag).ToList();
        if (entries.Count == 0 || entries.Any(x=>x.Locked)) return;
        string names = String.Join("\n", entries.Take(5).Select(i => Path.GetFileName(i.PathName)));
        string question = "确定将勾选的 " + entries.Count + " 项移到 Windows 回收站吗？\n\n" + names +
            (entries.Count > 5 ? "\n…" : "") + "\n\n原始包可能是复现旧版所需的唯一副本。旧版与暂存中的存档会单独留存。";
        if (Notice.Show(this, question, "确认清理历史文件", MessageBoxButtons.YesNo,
            MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) != DialogResult.Yes) return;
        var settings = FindForm() as SettingsWindow;
        if (settings == null) return;
        settings.LockPage(true);
        int done = 0;
        try
        {
            foreach (var entry in entries)
            {
                string count="  "+(done+1)+" / "+entries.Count+"   "+entry.Category+"   "+FormatSize(entry.Bytes);
                settings.SetProgress("正在核对并保护存档"+count);
                await Task.Run(() => entry.Protect(Program.Root));
                settings.SetProgress("再次校验并移至回收站"+count);
                await entry.RecycleAsync(Program.Root);
                done++;
            }
        }
        catch (Exception e) { Notice.Show(this, "已处理 " + done + " 项，此处停止。\n" + e.Message, "清理历史文件"); }
        finally { settings.LockPage(false); LoadList(); settings.SetProgress("已处理 " + done + " 项。"); }
    }
}

// Every removable path must be one direct child of one of these four folders.
// Never offer current files, room backups or the WebView profile as candidates.
internal sealed class ArchiveItem
{
    internal string PathName, Kind;
    internal long Bytes;
    internal long SavedBytes;
    internal string Reason, VersionLabel;
    bool pinned;
    internal bool Locked { get { return pinned || Reason != null; } }
    internal string Label { get { return (Reason ?? (pinned ? "已保留" : SavedBytes > 0 ? "含存档" : "")) + " " + VersionLabel; } }
    string PinPath { get { return Path.Combine(Program.Profile,"保留版本",Path.GetFileName(PathName)+".keep"); } }
    internal void Pin()
    {
        if (Reason != null) return;
        Directory.CreateDirectory(Path.GetDirectoryName(PinPath));
        if (pinned) File.Delete(PinPath); else File.WriteAllText(PinPath,"keep");
        pinned = !pinned;
    }
    internal string Category
    {
        get {
            if(Kind!="安装包")return Kind;
            if(relative==Folders[1])return "游戏原包";
            return PathName.EndsWith("-独立升级.zip",StringComparison.OrdinalIgnoreCase) ||
                Path.GetFileName(PathName).StartsWith("nomad-city-windows-upgrade",StringComparison.OrdinalIgnoreCase)
                ? "独立升级" : "完整包";
        }
    }
    string SortKey {
        get {
            string name=Path.GetFileNameWithoutExtension(PathName);
            if(Kind!="安装包")return name;
            var versions=Regex.Matches(name,@"\d+").Cast<Match>().Select(m=>m.Value.PadLeft(10,'0'));
            return string.Join(".",versions);
        }
    }
    internal static IOrderedEnumerable<ArchiveItem> Ordered(IEnumerable<ArchiveItem> all) {
        return all.OrderBy(x=>x.Category).ThenByDescending(x=>x.SortKey,StringComparer.Ordinal).ThenByDescending(x=>x.Modified);
    }
    internal static HashSet<ArchiveItem> Keep(IEnumerable<ArchiveItem> all)
    {
        var keep = new HashSet<ArchiveItem>(all.Where(x=>x.Locked));
        foreach(var group in Ordered(all).GroupBy(x=>x.Category)) {
            foreach(var item in group.Take(3)) keep.Add(item);
        }
        return keep;
    }
    internal DateTime Modified;
    string relative;
    string backupRoot;
    bool prepared;
    // The top-level last-write time does not change when a nested file is edited.
    readonly Dictionary<string, Stamp> snapshot = new Dictionary<string, Stamp>(StringComparer.Ordinal);
    readonly Dictionary<string, byte[]> protectedFiles = new Dictionary<string, byte[]>(StringComparer.Ordinal);
    struct Stamp { internal long Size, Written; }
    static readonly string[] Folders = { @"安装包\Windows客户端", @"安装包\游戏原包", @"备份\旧版", @"备份\更新暂存", @"备份\工坊", @"备份\迁移", @"备份\存档", "客户端升级备份" };
    static readonly Regex Sensitive = new Regex(
        @"(^|\\)(\.data|backups?|存档|客户端数据)(\\|$)|\.(sqlite\d*|db|sav|save)([-.]|$)",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    static void CheckPath(string root, string path)
    {
        var basePath = Path.GetFullPath(root).TrimEnd('\\');
        string current = Path.GetFullPath(path);
        if (!current.StartsWith(basePath + "\\", StringComparison.OrdinalIgnoreCase)) throw new IOException("路径越界。");
        while (!String.Equals(current, basePath, StringComparison.OrdinalIgnoreCase))
        {
            if ((File.GetAttributes(current) & FileAttributes.ReparsePoint) != 0) throw new IOException("跳过链接目录。");
            current = Path.GetDirectoryName(current);
        }
    }

    static IEnumerable<FileSystemInfo> Walk(FileSystemInfo item)
    {
        if ((item.Attributes & FileAttributes.ReparsePoint) != 0) throw new IOException("发现链接，停止处理。");
        yield return item;
        var directory = item as DirectoryInfo;
        if (directory == null) yield break;
        foreach (var child in directory.EnumerateFileSystemInfos())
            foreach (var file in Walk(child)) yield return file;
    }

    bool IsFile {get{return Kind=="安装包"||Kind=="工坊备份"||Kind=="迁移备份"||Kind=="恢复前";}}
    static bool ProtectedBackup(string root,int index,string path){
        var dir=Path.GetDirectoryName(path);
        if(File.Exists(Migration.Pending)||File.Exists(RoomBackup.Pending)||File.Exists(Path.Combine(root,".nomad-client.pending")))return true;
        if(index==7 && File.Exists(Path.Combine(root,".nomad-first-run")))return true;
        if(index==6){
            var receipt=Path.Combine(dir,"最近恢复.txt");
            if(File.Exists(receipt)&&File.ReadLines(receipt).FirstOrDefault()==Path.GetFileName(path))return true;
        }
        if(index==4 && !GameWindow.ValidWorkshop(new FileInfo(path)))return true;
        var newer=Directory.EnumerateFileSystemEntries(dir).Where(p=>Candidate(index,p)
            && (index!=7||Path.GetFileName(p).StartsWith("升级前-"))
            && (File.GetAttributes(p)&FileAttributes.ReparsePoint)==0
            && String.CompareOrdinal(Path.GetFileName(p),Path.GetFileName(path))>0);
        if(index==4)newer=newer.Where(p=>GameWindow.ValidWorkshop(new FileInfo(p)));
        return !newer.Skip(1).Any();
    }
    static bool Candidate(int index, string path)
    {
        string name = Path.GetFileName(path);
        if(index==4)return File.Exists(path)&&Regex.IsMatch(name,@"^工坊-\d{17}-[A-F0-9]{64}\.nomadmove$");
        if(index==5)return File.Exists(path)&&Regex.IsMatch(name,@"^迁移前-\d{8}-\d{6}-\d{3}\.nomadmove$");
        if(index==6)return File.Exists(path)&&Regex.IsMatch(name,@"^恢复前-\d{8}-\d{6}-\d{3}\.zip$");
        if(index==7)return Directory.Exists(path)&&Regex.IsMatch(name,@"^(升级前|回退前)-\d{8}-\d{6}-\d{3}-[a-f0-9]{8}$");
        if (index < 2 && File.Exists(path) && Regex.IsMatch(name, index == 0
            ? @"^nomad-city-windows-(full|upgrade)(-v\d+\.\d+\.\d+)?\.zip$"
            : @"^nomad-city-windows-game(-v\d+\.\d+\.\d+)?\.zip$", RegexOptions.IgnoreCase)) return true;
        if (index==0 && File.Exists(path) && Regex.IsMatch(name,@"^游城拓荒-Windows客户端-v\d+\.\d+\.\d+-独立升级\.zip$"))return true;
        if (index < 2) return File.Exists(path) && Regex.IsMatch(name,
            @"^游城拓荒-v\d+(?:\.\d+){2,3}(?:-配V\d+)?(?:-Windows客户端(?:-C\d+){0,2})?\.zip$", RegexOptions.IgnoreCase);
        string prefix = index == 2 ? "旧版备份-" : "更新暂存-";
        DateTime date;
        return Directory.Exists(path) && name.StartsWith(prefix, StringComparison.Ordinal) &&
            DateTime.TryParseExact(name.Substring(prefix.Length), "yyyyMMdd-HHmmss-fff",
                System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out date);
    }

    // Check every directory, including empty ones. Only the old game's own
    // top-level .data and backups trees are eligible for automatic preservation.
    List<string> Inspect(bool initial)
    {
        var preserve = new List<string>();
        int count = 0;
        FileSystemInfo start = IsFile ? (FileSystemInfo)new FileInfo(PathName) : new DirectoryInfo(PathName);
        foreach (var entry in Walk(start))
        {
            string tail = entry == start ? "" : entry.FullName.Substring(start.FullName.Length + 1);
            var file = entry as FileInfo;
            if (!IsFile && tail.Length != 0)
            {
                string first = tail.Split('\\')[0];
                if ((Kind == "旧版" || Kind=="更新暂存") && (first.Equals(".data", StringComparison.OrdinalIgnoreCase) ||
                    first.Equals("backups", StringComparison.OrdinalIgnoreCase)) && (file == null || first != tail))
                {
                    if (file != null) { preserve.Add(tail); if (initial) SavedBytes += file.Length; }
                }
                else if (Sensitive.IsMatch(tail)) {
                    if (!initial) throw new IOException("发现未归档的存档，已保留 " + Path.GetFileName(PathName));
                    Reason = "含存档，保护";
                }
            }
            var now = new Stamp { Size = file == null ? -1 : file.Length, Written = file == null ? 0 : file.LastWriteTimeUtc.Ticks };
            Stamp prior;
            if (initial)
            {
                snapshot.Add(tail, now);
                if (file != null) Bytes += now.Size;
            }
            else if (!snapshot.TryGetValue(tail, out prior) || now.Size != prior.Size || now.Written != prior.Written)
                throw new IOException("历史文件已经变化，请刷新后重试。");
            count++;
        }
        if (count != snapshot.Count) throw new IOException("目录已经变化，请先刷新。");
        return preserve;
    }

    internal static List<ArchiveItem> Scan(string root)
    {
        var items = new List<ArchiveItem>();
        string current = UpdatePage.VersionOf(Path.Combine(root,"游戏文件"));
        for (int i = 0; i < Folders.Length; i++)
        {
            string folder = Path.Combine(root, Folders[i]);
            if (!Directory.Exists(folder)) continue;
            CheckPath(root, folder);
            foreach (string path in Directory.EnumerateFileSystemEntries(folder))
            {
                if (!Candidate(i, path)) continue;
                var a = new ArchiveItem { PathName = path, relative = Folders[i],
                    Kind = i < 2 ? "安装包" : new[]{"旧版","更新暂存","工坊备份","迁移备份","恢复前","客户端回退"}[i-2] };
                try
                {
                    a.Inspect(true);
                    a.pinned = File.Exists(a.PinPath);
                    if (i < 2) {
                        string name = Path.GetFileNameWithoutExtension(path);
                        if (name.StartsWith("nomad-city-windows-", StringComparison.OrdinalIgnoreCase)) {
                            var tag = Regex.Match(name, @"-(v\d+\.\d+\.\d+)$", RegexOptions.IgnoreCase);
                            a.VersionLabel = tag.Success ? tag.Groups[1].Value : "便携版";
                            if (!tag.Success) a.Reason = "未标注版本，保护";
                            else if (a.Category == "独立升级" ? a.VersionLabel == "v"+Program.Edition :
                                current == a.VersionLabel || current.StartsWith(a.VersionLabel+" ")) a.Reason = "当前版本";
                        } else {
                            a.VersionLabel = name.Substring("游城拓荒-".Length).Split(new[]{"-Windows客户端"},StringSplitOptions.None)[0];
                            if (i==0 && name.EndsWith("-独立升级")) {
                                a.VersionLabel = name.Substring("游城拓荒-Windows客户端-".Length).Replace("-独立升级","");
                                if(a.VersionLabel=="v"+Program.Edition) a.Reason="当前升级包";
                            }
                            if (i==1 && (current.Replace(" · 配 V","-配V").StartsWith(a.VersionLabel+" ") ||
                                current.Replace(" · 配 V","-配V")==a.VersionLabel)) a.Reason = "在用原包";
                        }
                    } else if(i<4) {
                        a.VersionLabel = UpdatePage.VersionOf(path).Replace(" · 配套未标注","").Replace(" · 配 V"," / V");
                        if (a.VersionLabel=="版本未识别")  a.VersionLabel = "未标注";
                    }
                    if(i>=4 && ProtectedBackup(root,i,path))a.Reason="恢复需要或异常，保护";
                    if(i==3) {
                        string marker=Path.Combine(path,".nomad-stage");
                        string label=File.Exists(marker) && new FileInfo(marker).Length<64?File.ReadAllText(marker):"";
                        if(label!="已取消" && label!="更新失败" && label!="已回退")
                            label=a.VersionLabel=="未标注"?"解压未完成":"未使用暂存";
                        a.VersionLabel=label+" · "+a.VersionLabel;
                        if(File.Exists(Path.Combine(root,".nomad-game.pending")) || GameUpdate.ActiveStage==path ||
                            File.Exists(Path.Combine(path,".nomad-game.candidate")))a.Reason="待恢复，保护";
                    }
                    a.Modified = File.GetLastWriteTime(path);
                    items.Add(a);
                }
                catch (IOException) { } // links, protected data, files changing during a scan
                catch (UnauthorizedAccessException) { }
            }
        }
        return Ordered(items).ToList();
    }

    void Check(string root)
    {
        if (Locked || File.Exists(PinPath) || File.Exists(GameUpdate.Marker) || GameUpdate.ActiveStage==PathName) throw new IOException("文件正在使用或已保留。");
        int index = Array.IndexOf(Folders, relative);
        if (index < 0 || Path.GetDirectoryName(PathName) != Path.Combine(root, relative) || !Candidate(index, PathName))
            throw new IOException("只能选择历史目录中的项目。");
        CheckPath(root, PathName);
        if(index>=4 && ProtectedBackup(root,index,PathName))throw new IOException("备份正在使用，已保护。");
        if (File.GetLastWriteTime(PathName) != Modified) throw new IOException("文件已经变化，请刷新后重试。");
    }

    internal void Protect(string root)
    {
        prepared = false;
        protectedFiles.Clear();
        Check(root);
        var preserve = Inspect(false);
        if (preserve.Count == 0) { prepared = true; return; }
        string parent = Path.Combine(root, @"备份\存档");
        if (!Directory.Exists(parent)) Directory.CreateDirectory(parent);
        CheckPath(root, parent);
        backupRoot = Path.Combine(parent, "清理前-" + Path.GetFileName(PathName) + "-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(backupRoot);
        CheckPath(root, backupRoot);
        using (var hash = SHA256.Create())
        foreach (var tail in preserve)
        {
            string original = Path.Combine(PathName, tail), backup = Path.Combine(backupRoot, tail);
            CheckPath(root, original);
            Directory.CreateDirectory(Path.GetDirectoryName(backup));
            CheckPath(root, Path.GetDirectoryName(backup));
            using (var input = File.Open(original, FileMode.Open, FileAccess.Read, FileShare.Read))
            {
                using (var output = File.Open(backup, FileMode.CreateNew, FileAccess.Write, FileShare.None)) input.CopyTo(output);
                input.Position = 0;
                var digest = hash.ComputeHash(input);
                using (var check = File.OpenRead(backup))
                    if (!digest.SequenceEqual(hash.ComputeHash(check))) throw new IOException("备份校验失败，未清理。");
                protectedFiles.Add(tail, digest);
            }
        }
        prepared = true;
    }

    internal void VerifyPrepared(string root)
    {
        if (!prepared) throw new IOException("请先核对并备份存档。");
        Check(root);
        var preserve = Inspect(false);
        if (preserve.Count != protectedFiles.Count) throw new IOException("存档数量已变化，未清理。");
        using (var hash = SHA256.Create())
        foreach (string tail in preserve)
        {
            byte[] digest;
            if (!protectedFiles.TryGetValue(tail, out digest)) throw new IOException("存档路径已变化，未清理。");
            foreach (var folder in new[] { PathName, backupRoot })
            {
                string file = Path.Combine(folder, tail);
                CheckPath(root, file);
                using (var input = File.OpenRead(file))
                    if (!digest.SequenceEqual(hash.ComputeHash(input)))
                        throw new IOException("存档或备份已变化，未清理。请刷新后重试。");
            }
        }
        Check(root);
    }

    internal Task RecycleAsync(string root)
    {
        var finish=new TaskCompletionSource<bool>();
        var thread=new System.Threading.Thread(delegate(){
            try { Recycle(root); finish.TrySetResult(true); }
            catch(Exception ex){finish.TrySetException(ex);}
        });
        thread.SetApartmentState(System.Threading.ApartmentState.STA);
        thread.Start();
        return finish.Task;
    }
    internal void Recycle(string root)
    {
        VerifyPrepared(root);
        prepared = false;
        if (IsFile) FileSystem.DeleteFile(PathName, UIOption.OnlyErrorDialogs, RecycleOption.SendToRecycleBin, UICancelOption.ThrowException);
        else FileSystem.DeleteDirectory(PathName, UIOption.OnlyErrorDialogs, RecycleOption.SendToRecycleBin, UICancelOption.ThrowException);
    }
}
